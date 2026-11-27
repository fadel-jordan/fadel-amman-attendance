// Excel export: same layout as the hand-made sheet (one tab per month,
// Date | Day | one column per person, week totals, monthly total), plus
// a Summary tab and a Raw Data tab.
import { DAY_KEYS, DAY_NAMES, MONTHS, fromISO, toISO, weekOf, shiftWeek, fmtShort, monthWeekdays } from "./dates.js";
import { EXPECTED_OFFICE_DAYS, REDUCED_OFFICE_DAYS, START_WEEK } from "./config.js";
import { weekStats, daysFor } from "./compliance.js";
import { sortPeople } from "./sheet.js";

const LIB = "https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js";
export const STATUS_TEXT = { office: "Office", home: "Home", vacation: "Vacation/Holiday/Sick", sick: "Vacation/Holiday/Sick", holiday: "Holiday" };

let libPromise;
function loadLib() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  libPromise ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = LIB;
    s.onload = () => res(window.XLSX);
    s.onerror = () => rej(new Error("Could not load the Excel library. Check your connection."));
    document.head.appendChild(s);
  });
  return libPromise;
}

const border = { style: "thin", color: { rgb: "D5DBE5" } };
const BOX = { top: border, bottom: border, left: border, right: border };
const ST = {
  head: { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "0B2545" } }, alignment: { horizontal: "center", vertical: "center", wrapText: true }, border: BOX },
  date: { numFmt: "dd-mmm-yyyy", alignment: { horizontal: "left" }, border: BOX },
  cell: { alignment: { horizontal: "center" }, border: BOX },
  office: { fill: { fgColor: { rgb: "B7E1CD" } }, font: { color: { rgb: "0B5D3B" }, bold: true }, alignment: { horizontal: "center" }, border: BOX },
  home: { font: { color: { rgb: "51607A" } }, alignment: { horizontal: "center" }, border: BOX },
  away: { fill: { fgColor: { rgb: "FCE8B2" } }, alignment: { horizontal: "center" }, border: BOX },
  holiday: { fill: { fgColor: { rgb: "E4DFF5" } }, font: { italic: true, color: { rgb: "5B4B9A" } }, alignment: { horizontal: "center" }, border: BOX },
  total: { font: { bold: true }, fill: { fgColor: { rgb: "EEF2F7" } }, alignment: { horizontal: "center" }, border: BOX },
  totalLabel: { font: { bold: true }, fill: { fgColor: { rgb: "EEF2F7" } }, border: BOX },
  grand: { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "13315C" } }, alignment: { horizontal: "center" }, border: BOX },
  grandLabel: { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "13315C" } }, border: BOX },
  pct: { numFmt: "0%", alignment: { horizontal: "center" }, border: BOX },
  text: { border: BOX },
};

const styleFor = (v) =>
  v === "Office" ? ST.office : v === "Home" ? ST.home : v === "Holiday" ? ST.holiday : v ? ST.away : ST.cell;

/** Excel serial date (so Excel treats it as a real date). */
const serial = (iso) => {
  const d = fromISO(iso);
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 864e5);
};

/**
 * @param {object} o
 * @param {string} o.from  "YYYY-MM"
 * @param {string} o.to    "YYYY-MM"
 * @param {Array}  o.users people [{id,name,team}]
 * @param {Array}  o.plans plan docs covering the range
 * @param {Array}  o.holidays [{date,name,type}]
 */
export async function exportExcel({ from, to, users, plans, holidays }) {
  const XLSX = await loadLib();
  const wb = XLSX.utils.book_new();
  const people = sortPeople(users);
  const natHol = new Map(holidays.filter((h) => h.type !== "optional").map((h) => [h.date, h.name]));

  // status lookup: date → uid → text
  const byId = new Map(people.map((p) => [p.id, p]));
  const effDays = (id, w) => daysFor(byId.get(id), w, plans.find((x) => x.person === id && x.week === w)).days;
  const status = (id, iso) => {
    if (natHol.has(iso)) return "Holiday";
    const v = effDays(id, weekOf(fromISO(iso)))?.[DAY_KEYS[fromISO(iso).getDay() - 1]];
    return v ? STATUS_TEXT[v] || v : "";
  };

  const months = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    months.push([y, m - 1]);
    if (++m > 12) { m = 1; y++; }
  }

  const summary = people.map(() => []); // per person: office count per month
  const raw = [];

  for (const [yy, mm] of months) {
    const days = monthWeekdays(yy, mm).filter((iso) => iso >= START_WEEK);
    const rows = [];
    const merges = [];
    const header = ["Date", "Day", ...people.map((p) => p.name)];
    rows.push(header.map((v) => ({ v, t: "s", s: ST.head })));
    const teamRow = ["", "Team", ...people.map((p) => p.team || "")];
    rows.push(teamRow.map((v) => ({ v, t: "s", s: { ...ST.head, fill: { fgColor: { rgb: "13315C" } }, font: { color: { rgb: "C9D6EA" }, sz: 9 } } })));

    let weekNo = 0;
    let weekCounts = people.map(() => 0);
    const monthCounts = people.map(() => 0);
    const flushWeek = () => {
      weekNo++;
      const r = rows.length;
      rows.push([{ v: `Week ${weekNo} Total`, t: "s", s: ST.totalLabel }, { v: "", t: "s", s: ST.totalLabel },
        ...weekCounts.map((c) => ({ v: c, t: "n", s: ST.total }))]);
      merges.push({ s: { r, c: 0 }, e: { r, c: 1 } });
      weekCounts = people.map(() => 0);
    };

    days.forEach((iso, i) => {
      const dow = fromISO(iso).getDay();
      const row = [{ v: serial(iso), t: "n", s: ST.date }, { v: DAY_NAMES[dow - 1], t: "s", s: ST.cell }];
      people.forEach((p, j) => {
        const v = status(p.id, iso);
        if (v === "Office") { weekCounts[j]++; monthCounts[j]++; }
        row.push({ v, t: "s", s: styleFor(v) });
        if (v) raw.push([iso, DAY_NAMES[dow - 1], p.name, p.team || "", v]);
      });
      rows.push(row);
      const next = days[i + 1];
      if (!next || fromISO(next).getDay() === 1) flushWeek();
    });

    const r = rows.length;
    rows.push([{ v: "Monthly Total", t: "s", s: ST.grandLabel }, { v: "", t: "s", s: ST.grandLabel },
      ...monthCounts.map((c) => ({ v: c, t: "n", s: ST.grand }))]);
    merges.push({ s: { r, c: 0 }, e: { r, c: 1 } });
    monthCounts.forEach((c, j) => summary[j].push(c));

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!merges"] = merges;
    ws["!cols"] = [{ wch: 13 }, { wch: 11 }, ...people.map((p) => ({ wch: Math.max(12, p.name.length + 2) }))];
    ws["!freeze"] = { xSplit: 2, ySplit: 2 };
    ws["!views"] = [{ state: "frozen", xSplit: 2, ySplit: 2 }];
    XLSX.utils.book_append_sheet(wb, ws, `${MONTHS[mm].slice(0, 3).toUpperCase()} ${String(yy).slice(2)}`);
  }

  // ── Weekly compliance: the 2-days-a-week check ──
  // A week belongs to the month its Monday falls in. Future weeks are left out.
  const first = toISO(new Date(+from.slice(0, 4), +from.slice(5) - 1, 1));
  const last = toISO(new Date(ty, tm, 0));
  const nowWeek = weekOf();
  const weeks = [];
  for (let w = weekOf(fromISO(first)); w <= last && w <= nowWeek; w = shiftWeek(w, 1)) if (w >= first && w >= START_WEEK) weeks.push(w);
  const isHol = (iso) => natHol.has(iso);
  const planOf = (id, w) => { const d = effDays(id, w); return d ? { days: d } : null; };
  const grid = people.map((p) => weeks.map((w) => {
    const plan = planOf(p.id, w);
    return { ...weekStats(w, plan?.days, isHol), noPlan: !plan };
  }));
  const MET = { ...ST.office };
  const MISS = { fill: { fgColor: { rgb: "F8D3DA" } }, font: { color: { rgb: "9B1C36" }, bold: true }, alignment: { horizontal: "center" }, border: BOX };
  const OK0 = { ...ST.holiday };

  const wHead = ["Team", "Employee", ...weeks.map((w) => `Week of ${fmtShort(w)}`), "Weeks Met", "Weeks", "Compliance"];
  const wRows = [wHead.map((v) => ({ v, t: "s", s: ST.head }))];
  people.forEach((p, j) => {
    const met = grid[j].filter((g) => g.met).length;
    wRows.push([
      { v: p.team || "", t: "s", s: ST.text }, { v: p.name, t: "s", s: ST.text },
      ...grid[j].map((g) => ({
        v: g.noPlan ? `No plan (0/${g.target})` : g.target === 0 ? "Off week" : `${g.office}/${g.target}${g.met ? " ✓" : " ✗"}`,
        t: "s", s: g.target === 0 ? OK0 : g.met ? MET : MISS,
      })),
      { v: met, t: "n", s: ST.total }, { v: weeks.length, t: "n", s: ST.cell },
      { v: weeks.length ? met / weeks.length : 0, t: "n", s: ST.pct },
    ]);
  });
  wRows.push([]);
  wRows.push([{ v: `Rule: ${EXPECTED_OFFICE_DAYS} office days per week; ${REDUCED_OFFICE_DAYS} if the week has any public holiday, vacation or sick day; 0 if the whole week is off.`, t: "s", s: { font: { italic: true, color: { rgb: "5D6B82" } } } }]);
  const cws = XLSX.utils.aoa_to_sheet(wRows);
  cws["!cols"] = [{ wch: 14 }, { wch: 22 }, ...weeks.map(() => ({ wch: 15 })), { wch: 11 }, { wch: 8 }, { wch: 12 }];
  cws["!views"] = [{ state: "frozen", xSplit: 2, ySplit: 1 }];

  // ── Summary: one row per person, weeks met per month ──
  const sumHead = ["Team", "Employee", ...months.map(([yy, mm]) => `${MONTHS[mm].slice(0, 3)} ${yy} (weeks met)`),
    "Office Days", "Required Days", "Weeks Met", "Weeks", "Compliance"];
  const sumRows = [sumHead.map((v) => ({ v, t: "s", s: ST.head }))];
  people.forEach((p, j) => {
    const perMonth = months.map(([yy, mm]) => {
      const idx = weeks.map((w, i) => [w, i]).filter(([w]) => +w.slice(0, 4) === yy && +w.slice(5, 7) - 1 === mm).map(([, i]) => i);
      const met = idx.filter((i) => grid[j][i].met).length;
      return idx.length ? { v: `${met}/${idx.length}`, t: "s", s: met === idx.length ? MET : MISS } : { v: "—", t: "s", s: ST.cell };
    });
    const office = grid[j].reduce((a, g) => a + g.office, 0);
    const required = grid[j].reduce((a, g) => a + g.target, 0);
    const met = grid[j].filter((g) => g.met).length;
    sumRows.push([
      { v: p.team || "", t: "s", s: ST.text }, { v: p.name, t: "s", s: ST.text }, ...perMonth,
      { v: office, t: "n", s: ST.cell }, { v: required, t: "n", s: ST.cell },
      { v: met, t: "n", s: ST.total }, { v: weeks.length, t: "n", s: ST.cell },
      { v: weeks.length ? met / weeks.length : 0, t: "n", s: { ...ST.pct, font: { bold: true } } },
    ]);
  });
  const sws = XLSX.utils.aoa_to_sheet(sumRows);
  sws["!cols"] = [{ wch: 14 }, { wch: 22 }, ...months.map(() => ({ wch: 18 })), { wch: 12 }, { wch: 14 }, { wch: 11 }, { wch: 8 }, { wch: 12 }];

  const monthTabs = wb.SheetNames.slice();
  XLSX.utils.book_append_sheet(wb, sws, "Summary");
  XLSX.utils.book_append_sheet(wb, cws, "Weekly Compliance");
  wb.SheetNames = ["Summary", "Weekly Compliance", ...monthTabs];

  // Raw data tab (easy to pivot)
  const rws = XLSX.utils.aoa_to_sheet([
    ["Date", "Day", "Employee", "Team", "Status"].map((v) => ({ v, t: "s", s: ST.head })),
    ...raw.map(([iso, ...rest]) => [{ v: serial(iso), t: "n", s: ST.date }, ...rest.map((v) => ({ v, t: "s", s: ST.text }))]),
  ]);
  rws["!cols"] = [{ wch: 13 }, { wch: 11 }, { wch: 22 }, { wch: 14 }, { wch: 10 }];
  rws["!autofilter"] = { ref: `A1:E${raw.length + 1}` };
  XLSX.utils.book_append_sheet(wb, rws, "Raw Data");

  const name = from === to
    ? `FADEL Amman Office Attendance ${MONTHS[+from.slice(5) - 1]} ${from.slice(0, 4)}.xlsx`
    : `FADEL Amman Office Attendance ${from} to ${to}.xlsx`;
  XLSX.writeFile(wb, name);
}
