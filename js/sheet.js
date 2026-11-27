// Month sheet: the old Excel layout as a web table, plus image / PDF snapshots for HR.
import { DAY_KEYS, DAY_NAMES, MONTHS, fromISO, toISO, weekOf, fmtShort, monthWeekdays, pad } from "./dates.js";
import { EXPECTED_OFFICE_DAYS, REDUCED_OFFICE_DAYS, TEAMS, START_WEEK } from "./config.js";
import { weekStats, daysFor } from "./compliance.js";

const H2C = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
const JSPDF = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
const TXT = { office: "Office", home: "Home", vacation: "Off", sick: "Off", holiday: "Holiday" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const teamRank = (t) => { const i = TEAMS.indexOf(t); return i < 0 ? TEAMS.length : i; };
export const sortPeople = (list) =>
  [...list].sort((a, b) => teamRank(a.team) - teamRank(b.team) || (a.team || "").localeCompare(b.team || "") || a.name.localeCompare(b.name));

/** First and last Monday whose plans are needed to draw a month. */
export function monthWeekRange(year, month) {
  return { from: weekOf(new Date(year, month, 1)), to: weekOf(new Date(year, month + 1, 0)) };
}

/**
 * @returns {string} HTML of a self-contained, light-themed sheet (class "snap").
 */
export function sheetHTML({ year, month, people, plans, holidays, editable = false }) {
  const natHol = new Map(holidays.filter((h) => h.type !== "optional").map((h) => [h.date, h.name]));
  const isHol = (iso) => natHol.has(iso);
  const byKey = new Map(plans.map((p) => [`${p.week}_${p.person}`, p]));
  const byId = new Map(people.map((p) => [p.id, p]));
  const plan = (person, week) => daysFor(byId.get(person), week, byKey.get(`${week}_${person}`)).days;
  const status = (person, iso) => {
    if (isHol(iso)) return "holiday";
    return plan(person, weekOf(fromISO(iso)))?.[DAY_KEYS[fromISO(iso).getDay() - 1]] || "";
  };
  const ppl = sortPeople(people);
  const days = monthWeekdays(year, month).filter((iso) => iso >= START_WEEK);
  const today = toISO(new Date());
  const nowWeek = weekOf();
  const monthCount = ppl.map(() => 0);
  const weeksMet = ppl.map(() => 0);
  let weeksCounted = 0;
  let body = "";

  days.forEach((iso, i) => {
    const dow = fromISO(iso).getDay();
    const hol = natHol.get(iso);
    body += `<tr class="${iso === today ? "is-today" : ""}">
      <td class="d">${fmtShort(iso)}</td>
      <td class="dn">${DAY_NAMES[dow - 1]}${hol ? `<small>${esc(hol)}</small>` : ""}</td>
      ${ppl.map((p, j) => {
        const st = status(p.id, iso);
        if (st === "office") monthCount[j]++;
        const can = editable && st !== "holiday";
        return `<td class="c ${st || "none"} ${can ? "edit" : ""}" ${can ? `data-person="${esc(p.id)}" data-date="${iso}"` : ""}>${TXT[st] || ""}</td>`;
      }).join("")}
    </tr>`;
    const next = days[i + 1];
    if (!next || fromISO(next).getDay() === 1) {
      const week = weekOf(fromISO(iso));
      const counts = week.slice(0, 7) === `${year}-${pad(month + 1)}` && week <= nowWeek;
      if (counts) weeksCounted++;
      const future = week > nowWeek;
      body += `<tr class="wk"><td colspan="2">Week of ${fmtShort(week)}<small>${future ? "planned" : "office / required"}</small></td>
        ${ppl.map((p, j) => {
          const s = weekStats(week, plan(p.id, week), isHol);
          if (counts && s.met) weeksMet[j]++;
          const cls = s.target === 0 ? "off" : future ? "future" : s.met ? "met" : "missed";
          return `<td class="${cls}" title="${s.reason ? `Reduced to ${s.target}: ${s.reason}` : ""}">${s.target === 0 ? "Off" : `${s.office}/${s.target} ${future ? "" : s.met ? "✓" : "✗"}`}</td>`;
        }).join("")}</tr>`;
    }
  });

  return `<div class="snap">
    <div class="snap-head">
      <span class="snap-logo"><svg viewBox="0 0 40 40" width="24" height="24"><path d="M20 7 33 32H7Z" fill="none" stroke="#fff" stroke-width="3.4"/></svg></span>
      <div><b>FADEL Amman · Office Attendance Portal</b><span>${MONTHS[month]} ${year}</span></div>
      <em>Generated ${fmtShort(today)} ${today.slice(0, 4)}</em>
    </div>
    <table class="sheet">
      <thead>
        <tr><th>Date</th><th>Day</th>${ppl.map((p) => `<th>${esc(p.name)}</th>`).join("")}</tr>
        <tr class="teams"><th></th><th>Team</th>${ppl.map((p) => `<th>${esc(p.team || "")}</th>`).join("")}</tr>
      </thead>
      <tbody>${body}</tbody>
      <tfoot>
        <tr class="tot"><td colspan="2">Monthly office days</td>${monthCount.map((n) => `<td>${n}</td>`).join("")}</tr>
        <tr class="tot2"><td colspan="2">Weeks meeting requirement</td>${weeksMet.map((n) =>
          `<td class="${weeksCounted && n === weeksCounted ? "met" : weeksCounted ? "missed" : ""}">${weeksCounted ? `${n}/${weeksCounted}` : "–"}</td>`).join("")}</tr>
      </tfoot>
    </table>
    <div class="snap-foot">
      <span class="k office">Office</span><span class="k home">Home</span><span class="k vacation">Off = vacation/holiday/sick</span><span class="k holiday">Public holiday</span>
      <span class="rule">Requirement: ${EXPECTED_OFFICE_DAYS} office days per week (${REDUCED_OFFICE_DAYS} in holiday/leave weeks)</span>
    </div>
  </div>`;
}

// ── snapshots ──
const scripts = {};
function loadScript(src) {
  scripts[src] ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error("Could not load the export library. Check your connection."));
    document.head.appendChild(s);
  });
  return scripts[src];
}

/** Render sheet HTML off-screen at full width and return a canvas. */
export async function sheetCanvas(html) {
  await loadScript(H2C);
  const host = document.createElement("div");
  host.className = "snap-host";
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    const el = host.firstElementChild;
    return await window.html2canvas(el, { scale: 2, backgroundColor: "#ffffff", logging: false, windowWidth: el.scrollWidth + 40 });
  } finally {
    host.remove();
  }
}

export async function downloadPNG(html, filename) {
  const c = await sheetCanvas(html);
  const a = document.createElement("a");
  a.href = c.toDataURL("image/png");
  a.download = filename;
  a.click();
}

export async function copyImage(html) {
  const c = await sheetCanvas(html);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("Your browser can't copy images. Use Download PNG instead.");
  await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
}

/** One landscape A4 page per sheet. */
export async function downloadPDF(htmlList, filename) {
  await loadScript(JSPDF);
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const Hh = pdf.internal.pageSize.getHeight();
  const m = 24;
  for (let i = 0; i < htmlList.length; i++) {
    const c = await sheetCanvas(htmlList[i]);
    const r = Math.min((W - 2 * m) / c.width, (Hh - 2 * m) / c.height);
    if (i) pdf.addPage();
    pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", (W - c.width * r) / 2, m, c.width * r, c.height * r);
  }
  pdf.save(filename);
}
