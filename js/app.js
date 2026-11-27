// FADEL Office Attendance Portal: one simple page.
//   • Everyone: the week / month log (public, read-only).
//   • Opened with your personal link: "My days" (usual days + this/next week).
//   • Opened with the admin link: click any cell to override, image / PDF / Excel,
//     people & links, holidays.
import { createStore, slug, loadLocalRoster, linkURL } from "./store.js";
import { isDemo, TEAMS, TEAM_ALIASES, EXPECTED_OFFICE_DAYS, REDUCED_OFFICE_DAYS, START_WEEK, OLD_DATA_URL } from "./config.js";
const START_MONTH = START_WEEK.slice(0, 7);
const startLabel = () => fmtShort(START_WEEK) + " " + START_WEEK.slice(0, 4);
import { weekStats, daysFor, defaultFor, withDefault } from "./compliance.js";
import { DAY_KEYS, DAY_NAMES, MONTHS, weekOf, shiftWeek, weekDates, fmtShort, fmtWeekRange, relWeekLabel, fromISO, toISO, pad } from "./dates.js";
import { sheetHTML, monthWeekRange, sortPeople, downloadPNG, copyImage, downloadPDF } from "./sheet.js";

const MAX_CHANGES = 2; // after the first save of a week (also enforced in firestore.rules)
const now0 = new Date();
const S = {
  store: null,
  me: null,          // {token, personId?, admin?}
  person: null,      // my people entry
  admin: false,
  people: [],
  holidays: [],
  view: "week",      // "week" | "month"
  week: weekOf(),
  y: now0.getFullYear(),
  m: now0.getMonth(),
  myWeek: weekOf(),  // week shown in "My days" (last, this or next)
};

const LABEL = { office: "Office", home: "Home", vacation: "Vacation/Holiday/Sick", sick: "Vacation/Holiday/Sick", holiday: "Public holiday" };
const ICON = { office: "🏢", home: "🏠", vacation: "🌴", sick: "🌴", holiday: "🎉" };
const CYCLE = ["", "office", "home", "vacation"];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const holidayOn = (iso) => S.holidays.find((h) => h.date === iso);
const isHol = (iso) => holidayOn(iso)?.type === "national";
const DELTA = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 7 33 32H7Z" fill="none" stroke="#fff" stroke-width="3.2"/></svg>`;

function toast(msg, isErr = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast show" + (isErr ? " error" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = "toast"), 3000);
}
const errText = (e) => (String(e?.code || "").includes("permission-denied") ? "Not allowed. Your link may have been replaced." : e?.message || "Something went wrong.");
async function busy(btn, label, fn) {
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = label;
  try { await fn(); } catch (e) { console.error(e); toast(errText(e), true); } finally { btn.disabled = false; btn.innerHTML = old; }
}

// ───────────────────────── boot ─────────────────────────
(async function boot() {
  $$(".delta").forEach((el) => (el.innerHTML = DELTA));
  try {
    S.store = await createStore();
    if (isDemo) {
      $("#demo-banner").hidden = false;
      $("#demo-reset").onclick = () => S.store.resetDemo();
      $("#demo-admin").href = S.store.demoAdminURL();
      $("#demo-admin").onclick = () => setTimeout(() => location.reload(), 10);
    }
    const [me, people, holidays] = await Promise.all([S.store.whoAmI(), S.store.listPeople(), S.store.getHolidays()]);
    S.people = people;
    S.holidays = holidays;
    if (me?.invalid) toast("That personal link is no longer valid. Ask the admin for a new one.", true);
    S.me = me?.invalid ? null : me;
    S.admin = !!S.me?.admin;
    S.person = S.me?.personId ? people.find((p) => p.id === S.me.personId) || null : null;
    drawWho();
    render();
  } catch (e) {
    console.error(e);
    $("#main").innerHTML = `<div class="card card-pad verify"><div class="big">⚠️</div><h2>Could not load</h2><p class="muted">${esc(errText(e))}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
  }
})();

function drawWho() {
  const who = $("#who");
  if (!S.me) { who.hidden = true; return; }
  who.hidden = false;
  who.innerHTML = `<span class="avatar">${esc(initials(S.person?.name || "Admin"))}</span>
    <span class="who-name">${esc(S.person?.name || "Admin")}</span>${S.admin ? `<span class="badge brand">Admin</span>` : ""}`;
}

function render() {
  $("#main").innerHTML = `
    ${S.person ? `<section class="card card-pad mine" id="mine"></section>` : ""}
    <section class="card board-card" id="board"></section>
    ${S.admin ? `<section id="manage"></section>` : ""}`;
  if (S.person) renderMine();
  renderBoard();
  if (S.admin) renderManage();
}

const reloadPeople = async () => { S.people = await S.store.listPeople(); S.person = S.people.find((p) => p.id === S.me?.personId) || S.person; };

// ───────────────────────── My days ─────────────────────────
async function renderMine() {
  const box = $("#mine");
  const me = S.person.id;
  const week = S.myWeek;
  const dates = weekDates(week);
  const plan = await S.store.getPlan(week, me);
  const src = daysFor(S.person, week, plan);
  let edits = plan ? plan.edits || 0 : -1;
  const locked = !S.admin && edits >= MAX_CHANGES;
  const start = Object.fromEntries(DAY_KEYS.map((k, i) => {
    const v = src.days?.[k];
    return [k, isHol(dates[i]) ? "holiday" : v && v !== "home" ? v : ""];
  }));
  let draft = { ...start };
  let defDraft = [...(defaultFor(S.person, weekOf()) || [])];
  const savedDef = () => defaultFor(S.person, weekOf()) || [];
  const dirty = () => JSON.stringify(draft) !== JSON.stringify(start);

  const draw = () => {
    const s = weekStats(week, draft, isHol);
    const left = MAX_CHANGES - Math.max(edits, 0);
    const defChanged = JSON.stringify(DAY_KEYS.filter((k) => defDraft.includes(k))) !== JSON.stringify(DAY_KEYS.filter((k) => savedDef().includes(k)));
    let status;
    if (locked) status = "🔒 You've used both changes for this week.";
    else if (dirty()) status = edits < 0 ? "Not saved yet." : `Saving uses 1 of your ${left} change${left === 1 ? "" : "s"}.`;
    else if (src.source === "default" && edits < 0) status = "⭐ Using your usual days. Nothing to do.";
    else if (edits >= 0) status = S.admin ? "✓ Saved." : `✓ Saved · ${left} change${left === 1 ? "" : "s"} left.`;
    else status = "Pick the days you're coming in, or set your usual days.";

    box.innerHTML = `
      <div class="mine-head">
        <h2>Hi ${esc(S.person.name.split(" ")[0])} 👋</h2>
        <span class="req ${s.met ? "met" : "missed"}">${s.met ? "✓" : "✗"} ${s.office}/${s.target} ${relWeekLabel(week).toLowerCase()}</span>
      </div>
      <div class="mine-row">
        <div class="mine-label">⭐ Usually in</div>
        <div class="chips">${DAY_KEYS.map((k, i) => `<button type="button" class="chip ${defDraft.includes(k) ? "on" : ""}" data-def="${k}">${DAY_NAMES[i].slice(0, 3)}</button>`).join("")}</div>
        <button class="btn btn-dark btn-sm" id="def-save" ${defChanged ? "" : "hidden"}>Save usual days</button>
        <span class="small muted mine-note">${savedDef().length ? "Used automatically every week." : "Set once and every week fills itself."}</span>
      </div>
      <div class="mine-row">
        <div class="mine-label">
          <div class="seg seg-sm">
            ${shiftWeek(weekOf(), -1) >= START_WEEK ? `<button type="button" data-w="-1" class="${week === shiftWeek(weekOf(), -1) ? "active" : ""}">Last week</button>` : ""}
            <button type="button" data-w="0" class="${week === weekOf() ? "active" : ""}">This week</button>
            <button type="button" data-w="1" class="${week === shiftWeek(weekOf(), 1) ? "active" : ""}">Next week</button>
          </div>
          <span class="small muted">${fmtWeekRange(week)}</span>
        </div>
        <div class="chips">${DAY_KEYS.map((k, i) => {
          const st = draft[k];
          const hol = holidayOn(dates[i]);
          if (st === "holiday") return `<span class="chip holiday" title="${esc(hol?.name)}">${DAY_NAMES[i].slice(0, 3)}<small>🎉</small></span>`;
          return `<button type="button" class="chip day ${st ? "st-" + st : ""}" data-day="${k}" ${locked ? "disabled" : ""} title="Tap: in office → on leave → home">
            ${DAY_NAMES[i].slice(0, 3)} ${fromISO(dates[i]).getDate()}<small>${st ? ICON[st] : "🏠"}</small></button>`;
        }).join("")}</div>
        <button class="btn btn-primary btn-sm" id="week-save" ${dirty() && !locked ? "" : "hidden"}>Save</button>
        <span class="small muted mine-note">${status}</span>
      </div>
      <p class="small muted legend-line">Tap a day: 🏢 in office → 🌴 vacation/holiday/sick → 🏠 home. Required: ${EXPECTED_OFFICE_DAYS} days a week.</p>`;

    $$("[data-def]", box).forEach((b) => (b.onclick = () => {
      const k = b.dataset.def;
      defDraft = defDraft.includes(k) ? defDraft.filter((x) => x !== k) : [...defDraft, k];
      draw();
    }));
    $$("[data-day]", box).forEach((b) => (b.onclick = () => {
      const k = b.dataset.day;
      draft[k] = { "": "office", home: "office", office: "vacation", vacation: "", sick: "" }[draft[k] || ""];
      draw();
    }));
    $$("[data-w]", box).forEach((b) => (b.onclick = () => { S.myWeek = shiftWeek(weekOf(), +b.dataset.w); renderMine(); }));
    $("#def-save", box).onclick = (e) => busy(e.currentTarget, "Saving…", async () => {
      const defaults = withDefault(S.person, weekOf(), defDraft);
      await S.store.savePerson(me, { defaults });
      await reloadPeople();
      toast("Usual days saved ⭐");
      renderMine(); renderBoard();
    });
    $("#week-save", box).onclick = (e) => {
      const next = S.admin ? Math.max(edits, 0) : edits + 1;
      if (!S.admin && edits >= 0 && !confirm(`This uses 1 of your ${MAX_CHANGES} changes for this week. Save?`)) return;
      busy(e.currentTarget, "Saving…", async () => {
        const days = Object.fromEntries(DAY_KEYS.map((k) => [k, draft[k] || "home"]));
        await S.store.savePlan({ person: me, week, days, notes: plan?.notes || "", edits: next });
        toast("Saved ✅");
        renderMine(); renderBoard();
      });
    };
  };
  draw();
}

// ───────────────────────── Board (week / month) ─────────────────────────
async function renderBoard() {
  const box = $("#board");
  const view = S.view;
  const isWeek = view === "week";
  const atStart = isWeek ? S.week <= START_WEEK : `${S.y}-${pad(S.m + 1)}` <= START_MONTH;
  const label = isWeek ? `<b>${relWeekLabel(S.week)}</b><span>${fmtWeekRange(S.week)}</span>` : `<b>${MONTHS[S.m]} ${S.y}</b><span>${S.y === now0.getFullYear() && S.m === now0.getMonth() ? "This month" : "&nbsp;"}</span>`;
  box.innerHTML = `
    <div class="board-head">
      <div class="seg seg-sm" role="tablist">
        <button type="button" data-view="week" class="${isWeek ? "active" : ""}">Week</button>
        <button type="button" data-view="month" class="${!isWeek ? "active" : ""}">Month</button>
      </div>
      <div class="week-nav">
        <button class="btn icon-btn" id="b-prev" aria-label="Previous" ${atStart ? "disabled" : ""}>‹</button>
        <div class="week-label">${label}</div>
        <button class="btn icon-btn" id="b-next" aria-label="Next">›</button>
        <button class="btn btn-sm" id="b-today" ${(isWeek ? S.week === weekOf() : S.y === now0.getFullYear() && S.m === now0.getMonth()) ? "hidden" : ""}>Today</button>
      </div>
      <a class="link small old-data" href="${OLD_DATA_URL}" target="_blank" rel="noopener">📁 Before ${startLabel()}: old sheet ↗</a>
      ${S.admin ? `<div class="share">
        <button class="btn btn-sm" id="s-copy" title="Copy the month sheet as an image">📋 Copy image</button>
        <button class="btn btn-sm" id="s-png">🖼 PNG</button>
        <button class="btn btn-sm" id="s-pdf">📄 PDF</button>
        <button class="btn btn-sm" id="s-xlsx">📊 Excel</button>
      </div>` : ""}
    </div>
    <div id="board-body"><div class="loading" style="min-height:200px"><span class="spinner"></span></div></div>`;

  $$("[data-view]", box).forEach((b) => (b.onclick = () => { S.view = b.dataset.view; renderBoard(); }));
  const step = (n) => {
    if (n < 0 && atStart) return;
    if (isWeek) S.week = shiftWeek(S.week, n);
    else { const d = new Date(S.y, S.m + n, 1); S.y = d.getFullYear(); S.m = d.getMonth(); }
    renderBoard();
  };
  $("#b-prev").onclick = () => step(-1);
  $("#b-next").onclick = () => step(1);
  $("#b-today").onclick = () => { S.week = weekOf(); S.y = now0.getFullYear(); S.m = now0.getMonth(); renderBoard(); };

  // Share buttons always use a month (the week's month in week view).
  const shareMonth = () => (isWeek ? [fromISO(S.week).getFullYear(), fromISO(S.week).getMonth()] : [S.y, S.m]);
  if (S.admin) {
    const html = async () => { const [y, m] = shareMonth(); return sheetHTML(await monthData(y, m)); };
    const file = (ext) => { const [y, m] = shareMonth(); return `FADEL Amman Attendance ${MONTHS[m]} ${y}.${ext}`; };
    $("#s-copy").onclick = (e) => busy(e.currentTarget, "Copying…", async () => { await copyImage(await html()); toast("Image copied. Paste it into Outlook or Teams."); });
    $("#s-png").onclick = (e) => busy(e.currentTarget, "Preparing…", async () => downloadPNG(await html(), file("png")));
    $("#s-pdf").onclick = (e) => busy(e.currentTarget, "Preparing…", async () => downloadPDF([await html()], file("pdf")));
    $("#s-xlsx").onclick = (e) => busy(e.currentTarget, "Preparing…", () => { const [y, m] = shareMonth(); const k = `${y}-${pad(m + 1)}`; return exportRange(k, k, "xlsx"); });
  }

  if (isWeek) await drawWeek($("#board-body"));
  else await drawMonth($("#board-body"));
}

async function monthData(y, m) {
  const { from, to } = monthWeekRange(y, m);
  return { year: y, month: m, people: S.people, plans: await S.store.listPlansRange(from, to), holidays: S.holidays };
}

async function drawWeek(body) {
  const week = S.week;
  const dates = weekDates(week);
  const plans = await S.store.listPlansRange(week, week);
  if (S.view !== "week" || S.week !== week) return;
  const byP = Object.fromEntries(plans.map((p) => [p.person, p]));
  const people = sortPeople(S.people);
  const eff = Object.fromEntries(people.map((p) => [p.id, daysFor(p, week, byP[p.id])]));
  const statusOf = (id, i) => (isHol(dates[i]) ? "holiday" : eff[id].days?.[DAY_KEYS[i]] || "");
  const stats = Object.fromEntries(people.map((p) => [p.id, weekStats(week, eff[p.id].days, isHol)]));
  const counts = DAY_KEYS.map((_, i) => people.filter((p) => statusOf(p.id, i) === "office").length);
  const metN = people.filter((p) => stats[p.id].met).length;
  const today = toISO(new Date());
  let lastTeam = null;

  body.innerHTML = people.length ? `
    <div class="table-wrap">
      <table class="board">
        <thead>
          <tr><th>${metN}/${people.length} on track</th>${DAY_KEYS.map((_, i) => `<th class="${dates[i] === today ? "td-today" : ""}">${DAY_NAMES[i].slice(0, 3)} ${fromISO(dates[i]).getDate()}</th>`).join("")}<th>Week</th></tr>
        </thead>
        <tbody>
          ${people.map((p) => {
            const head = p.team !== lastTeam ? `<tr class="team-row"><td colspan="7">${esc(p.team || "")}</td></tr>` : "";
            lastTeam = p.team;
            const ws = stats[p.id];
            return `${head}<tr class="${p.id === S.person?.id ? "is-me" : ""}">
              <td><div class="person"><span class="avatar">${esc(initials(p.name))}</span><span class="nm">${esc(p.name)}</span>${eff[p.id].source === "default" ? `<span class="tiny" title="Usual days">⭐</span>` : ""}</div></td>
              ${DAY_KEYS.map((k, i) => {
                const st = statusOf(p.id, i);
                const txt = st ? `${ICON[st]} ${st === "vacation" || st === "sick" ? "Off" : LABEL[st]}` : "—";
                return `<td class="${dates[i] === today ? "td-today" : ""}">${S.admin && st !== "holiday"
                  ? `<button type="button" class="pill ${st || "none"}" data-person="${esc(p.id)}" data-day="${k}" title="Click to change">${txt}</button>`
                  : `<span class="pill ${st || "none"}">${txt}</span>`}</td>`;
              }).join("")}
              <td><span class="req ${ws.met ? "met" : "missed"}">${ws.met ? "✓" : "✗"} ${ws.office}/${ws.target}</span></td>
            </tr>`;
          }).join("")}
        </tbody>
        <tfoot><tr><td>In the office</td>${counts.map((n, i) => `<td class="${dates[i] === today ? "td-today" : ""}">${isHol(dates[i]) ? "🎉" : `<b>${n}</b>`}</td>`).join("")}<td></td></tr></tfoot>
      </table>
    </div>
    <div class="legend">${["office", "home", "vacation", "holiday"].map((s) => `<span class="pill ${s}">${ICON[s]} ${s === "vacation" ? "Off = Vacation/Holiday/Sick" : LABEL[s]}</span>`).join("")}<span class="small muted">⭐ = usual days</span></div>`
    : `<div class="empty">No one on the list yet.</div>`;

  if (S.admin) {
    $(".board", body)?.addEventListener("click", async (e) => {
      const b = e.target.closest("button.pill");
      if (!b) return;
      b.disabled = true;
      try { await overrideDay(b.dataset.person, week, b.dataset.day, byP[b.dataset.person]); renderBoard(); if (S.person) renderMine(); }
      catch (ex) { toast(errText(ex), true); b.disabled = false; }
    });
  }
}

async function drawMonth(body) {
  const y = S.y;
  const m = S.m;
  const data = await monthData(y, m);
  if (S.view !== "month" || S.y !== y || S.m !== m) return;
  body.innerHTML = `<div class="sheet-wrap">${sheetHTML({ ...data, editable: S.admin })}</div>`;
  if (!S.admin) return;
  $(".sheet", body)?.addEventListener("click", async (e) => {
    const td = e.target.closest("td.edit");
    if (!td) return;
    const iso = td.dataset.date;
    const week = weekOf(fromISO(iso));
    td.classList.add("saving");
    try {
      await overrideDay(td.dataset.person, week, DAY_KEYS[fromISO(iso).getDay() - 1], data.plans.find((p) => p.person === td.dataset.person && p.week === week));
      renderBoard();
    } catch (ex) { toast(errText(ex), true); td.classList.remove("saving"); }
  });
}

/** Admin override: cycle one person's day to the next status. */
async function overrideDay(person, week, day, existing) {
  let plan = existing || (await S.store.getPlan(week, person));
  if (!plan) plan = { person, week, days: { ...(daysFor(S.people.find((p) => p.id === person), week, null).days || {}) }, notes: "" };
  const cur = plan.days?.[day] || "";
  const next = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
  await S.store.savePlan({ ...plan, person, week, days: { ...plan.days, [day]: next }, edits: plan.edits || 0 });
}

async function exportRange(from, to, kind) {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  if (kind === "pdf") {
    const pages = [];
    for (let d = new Date(fy, fm - 1, 1); d <= new Date(ty, tm - 1, 1); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      pages.push(sheetHTML(await monthData(d.getFullYear(), d.getMonth())));
    }
    await downloadPDF(pages, from === to ? `FADEL Amman Attendance ${MONTHS[fm - 1]} ${fy}.pdf` : `FADEL Amman Attendance ${from} to ${to}.pdf`);
  } else {
    const plans = await S.store.listPlansRange(weekOf(new Date(fy, fm - 1, 1)), weekOf(new Date(ty, tm, 0)));
    const { exportExcel } = await import("./export.js");
    await exportExcel({ from, to, users: S.people, plans, holidays: S.holidays });
  }
  toast(kind === "pdf" ? "PDF downloaded ✅" : "Excel downloaded ✅");
}

// ───────────────────────── Admin: manage ─────────────────────────
async function renderManage() {
  const box = $("#manage");
  const [links, localRoster] = await Promise.all([S.store.listLinks(), loadLocalRoster()]);
  const people = sortPeople(S.people);
  const linkOf = (id) => links.find((l) => l.personId === id && !l.admin);
  const adminLink = links.find((l) => l.admin && l.token === S.me.token) || links.find((l) => l.admin);
  const missingLocal = (localRoster || []).filter((r) => !people.some((p) => p.id === slug(r.name)));
  const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const thisM = ym(now0);
  const hols = [...S.holidays].sort((a, b) => a.date.localeCompare(b.date)).filter((h) => h.date >= `${now0.getFullYear()}-01-01`);

  box.innerHTML = `
  <h2 class="section-title">Admin</h2>
  <div class="admin-grid">
    <section class="card card-pad span-2">
      <div class="row"><h2 class="grow">🔗 People &amp; personal links</h2><span class="small muted">${people.filter(linkOf).length}/${people.length} have a link</span></div>
      <p class="sub">Send each person their own link. Whoever opens it can set that person's days, so it's private, like a password. If one leaks, click <b>New link</b> and the old one stops working.</p>
      <div class="list links-list">
        ${people.map((p) => {
          const l = linkOf(p.id);
          return `<div class="list-item">
            <span class="avatar sm">${esc(initials(p.name))}</span>
            <div class="meta"><b>${esc(p.name)}</b><span>${esc(p.team || "")}</span></div>
            ${l ? `<button class="btn btn-sm btn-primary" data-copy="${esc(p.id)}">📋 Copy link</button>
                   <button class="btn btn-sm" data-renew="${esc(p.id)}" title="Make a new link and cancel the old one">New link</button>`
                : `<button class="btn btn-sm btn-primary" data-create="${esc(p.id)}">Create link</button>`}
            <button class="btn btn-sm btn-ghost" data-edit="${esc(p.id)}" title="Edit">✏️</button>
            <button class="btn btn-sm btn-ghost btn-danger" data-del="${esc(p.id)}" title="Remove">✕</button>
          </div>`;
        }).join("") || `<div class="empty">No one yet. Add the team below.</div>`}
      </div>
      <form id="add-form" class="row" style="margin-top:12px;align-items:flex-start">
        <textarea class="input grow" id="add-lines" rows="2" placeholder="Add people, one per line:  Name, Team   (Team: Product, QA, Dev or CloudOps)"></textarea>
        <button class="btn btn-dark">Add</button>
        ${missingLocal.length ? `<button type="button" class="btn" id="add-local">Add from roster.local.json (${missingLocal.length})</button>` : ""}
      </form>
      ${adminLink ? `<p class="small muted" style="margin-top:12px">🔐 <b>Your admin link</b> (keep it private): <button class="link" id="copy-admin">copy</button></p>` : ""}
    </section>

    <section class="card card-pad">
      <h2>📊 Export several months</h2>
      <div class="row" style="margin-top:12px">
        <input class="input grow" type="month" id="x-from" min="${START_MONTH}" value="${START_MONTH}" aria-label="From month">
        <span class="muted">to</span>
        <input class="input grow" type="month" id="x-to" min="${START_MONTH}" value="${thisM}" aria-label="To month">
      </div>
      <div class="row" style="margin-top:10px">
        <button class="btn btn-primary" id="x-xlsx">📊 Excel</button>
        <button class="btn" id="x-pdf">📄 PDF</button>
      </div>
      <p class="small muted" style="margin-top:10px">Excel: Summary, Weekly Compliance, a tab per month, Raw Data. PDF: one page per month.</p>
    </section>

    <section class="card card-pad">
      <h2>📁 Old data</h2>
      <p class="small muted" style="margin-top:6px">The portal starts on ${startLabel()}. Everything before that is in the <a class="link" href="${OLD_DATA_URL}" target="_blank" rel="noopener">old Google Sheet ↗</a>.</p>
      <div class="row" style="margin-top:10px">
        <button class="btn btn-danger" id="old-clear">🗑 Remove data before ${startLabel()}</button>
      </div>
      <p class="small muted" style="margin-top:14px">Import weeks from ${startLabel()} onwards (.json file). Weeks someone already saved here are kept as they are.</p>
      <div class="row" style="margin-top:12px">
        <input class="input grow" type="file" id="imp-file" accept=".json,application/json" aria-label="Import file">
        <button class="btn btn-primary" id="imp-go">Import</button>
      </div>
    </section>

    <section class="card card-pad">
      <h2>🎉 Public holidays</h2>
      <form class="row" id="h-form" style="margin-top:12px">
        <input class="input" type="date" id="h-date" required style="flex:1 1 130px">
        <input class="input" id="h-name" placeholder="Name" required style="flex:2 1 130px">
        <button class="btn btn-dark">Add</button>
      </form>
      <div class="list" style="max-height:220px">
        ${hols.map((h) => `<div class="list-item">
          <div class="meta"><b>${esc(h.name)}</b><span>${fmtShort(h.date)} ${h.date.slice(0, 4)}${h.type === "optional" ? " · optional" : ""}</span></div>
          <button class="btn btn-sm btn-ghost btn-danger" data-hdel="${esc(h.date)}|${esc(h.name)}" title="Remove">✕</button>
        </div>`).join("")}
      </div>
    </section>
  </div>`;

  const refresh = async () => { await reloadPeople(); renderManage(); renderBoard(); };
  const message = (p, token) => `Hi ${p.name.split(" ")[0]},\n\nThis is your personal link for the FADEL Amman Office Attendance Portal:\n${linkURL(token)}\n\nOpen it once and pick your usual office days, and that's it. Please keep the link to yourself.`;
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); }
    catch { prompt("Copy this:", text); }
  };

  $$("[data-create]", box).forEach((b) => (b.onclick = (e) => busy(e.currentTarget, "Creating…", async () => {
    const p = people.find((x) => x.id === b.dataset.create);
    const token = await S.store.createLink({ personId: p.id });
    await copy(message(p, token), `${p.name.split(" ")[0]}'s link message`);
    renderManage();
  })));
  $$("[data-copy]", box).forEach((b) => (b.onclick = () => {
    const p = people.find((x) => x.id === b.dataset.copy);
    copy(message(p, linkOf(p.id).token), `${p.name.split(" ")[0]}'s link message`);
  }));
  $$("[data-renew]", box).forEach((b) => (b.onclick = (e) => {
    const p = people.find((x) => x.id === b.dataset.renew);
    if (!confirm(`Make a new link for ${p.name}? Their current link stops working.`)) return;
    busy(e.currentTarget, "…", async () => {
      for (const l of links.filter((x) => x.personId === p.id && !x.admin)) await S.store.deleteLink(l.token);
      const token = await S.store.createLink({ personId: p.id });
      await copy(message(p, token), "New link message");
      renderManage();
    });
  }));
  $("#copy-admin")?.addEventListener("click", () => copy(linkURL(adminLink.token), "Admin link"));

  const addPeople = async (rows) => {
    let n = 0;
    for (const { name, team } of rows) {
      const id = slug(name);
      if (!name || S.people.some((p) => p.id === id)) continue;
      const raw = String(team || "").trim().toLowerCase();
      const t = TEAMS.find((x) => x.toLowerCase() === raw) || TEAM_ALIASES[raw] || (team ? String(team).trim() : "Other");
      await S.store.savePerson(id, { name: name.trim(), team: t });
      n++;
    }
    toast(n ? `Added ${n} ${n === 1 ? "person" : "people"}` : "Nothing new to add");
    await refresh();
  };
  $("#add-form").onsubmit = (e) => {
    e.preventDefault();
    const rows = $("#add-lines").value.split("\n").map((l) => l.split(/[,\t]/)).map(([name, team]) => ({ name: (name || "").trim(), team })).filter((r) => r.name);
    busy(e.submitter, "Adding…", () => addPeople(rows));
  };
  $("#add-local")?.addEventListener("click", (e) => busy(e.currentTarget, "Adding…", () => addPeople(missingLocal)));

  $$("[data-del]", box).forEach((b) => (b.onclick = async () => {
    const p = people.find((x) => x.id === b.dataset.del);
    if (!confirm(`Remove ${p.name}? Their link stops working and they disappear from the log. Saved weeks stay in the database.`)) return;
    try {
      for (const l of links.filter((x) => x.personId === p.id && !x.admin)) await S.store.deleteLink(l.token);
      await S.store.deletePerson(p.id);
      toast("Removed");
      await refresh();
    } catch (ex) { toast(errText(ex), true); }
  }));
  $$("[data-edit]", box).forEach((b) => (b.onclick = () => {
    const p = people.find((x) => x.id === b.dataset.edit);
    const d = $("#dialog");
    d.innerHTML = `
    <form method="dialog">
      <h2>Edit ${esc(p.name)}</h2>
      <div class="field"><label for="ae-name">Name</label><input class="input" id="ae-name" value="${esc(p.name)}" required></div>
      <div class="field"><label for="ae-team">Team</label><select class="input" id="ae-team">${[...new Set([...TEAMS, p.team].filter(Boolean))].map((t) => `<option ${t === p.team ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      <div class="field"><label>Usual days</label><div class="chips">${DAY_KEYS.map((k, i) => `<label class="chip-check"><input type="checkbox" value="${k}" ${(defaultFor(p, weekOf()) || []).includes(k) ? "checked" : ""}> ${DAY_NAMES[i].slice(0, 3)}</label>`).join("")}</div></div>
      <div class="actions"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn btn-primary" value="ok">Save</button></div>
    </form>`;
    d.showModal();
    d.onclose = async () => {
      if (d.returnValue !== "ok") return;
      const def = $$(".chip-check input:checked", d).map((i) => i.value);
      const changedDef = JSON.stringify(def) !== JSON.stringify(DAY_KEYS.filter((k) => (defaultFor(p, weekOf()) || []).includes(k)));
      try {
        await S.store.savePerson(p.id, {
          name: $("#ae-name").value.trim() || p.name,
          team: $("#ae-team").value,
          ...(changedDef ? { defaults: withDefault(p, weekOf(), def) } : {}),
        });
        toast("Saved");
        await refresh();
        if (p.id === S.person?.id) renderMine();
      } catch (ex) { toast(errText(ex), true); }
    };
  }));

  const range = () => {
    const f = $("#x-from").value;
    const t = $("#x-to").value;
    if (!f || !t || f > t) { toast("Pick a valid month range.", true); return null; }
    return [f < START_MONTH ? START_MONTH : f, t];
  };
  $("#x-xlsx").onclick = (e) => { const r = range(); if (r) busy(e.currentTarget, "Preparing…", () => exportRange(r[0], r[1], "xlsx")); };
  $("#x-pdf").onclick = (e) => { const r = range(); if (r) busy(e.currentTarget, "Preparing…", () => exportRange(r[0], r[1], "pdf")); };

  $("#imp-go").onclick = (e) => {
    const file = $("#imp-file").files[0];
    if (!file) { toast("Pick the import file first.", true); return; }
    const btn = e.currentTarget;
    busy(btn, "Importing…", async () => {
      let data;
      try { data = JSON.parse(await file.text()); } catch { toast("That file isn't a valid import file.", true); return; }
      const all = Array.isArray(data?.plans) ? data.plans : [];
      const ids = new Set(S.people.map((p) => p.id));
      const valid = all.filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.week) && p.week >= START_WEEK && ids.has(p.person) && p.days);
      if (!valid.length) { toast("Nothing to import. Add the people first, then import.", true); return; }
      const weeks = valid.map((p) => p.week).sort();
      const existing = new Set((await S.store.listPlansRange(weeks[0], weeks[weeks.length - 1])).map((p) => `${p.week}_${p.person}`));
      const todo = valid.filter((p) => !existing.has(`${p.week}_${p.person}`));
      const skippedPeople = all.filter((p) => p.week >= START_WEEK).length - valid.length;
      if (!todo.length) { toast("Everything in this file is already here."); return; }
      if (!confirm(`Import ${todo.length} person-weeks (${weeks[0]} to ${weeks[weeks.length - 1]})?`)) return;
      let done = 0;
      for (let i = 0; i < todo.length; i += 20) {
        await Promise.all(todo.slice(i, i + 20).map((p) =>
          S.store.savePlan({ person: p.person, week: p.week, days: p.days, notes: String(p.notes || "").slice(0, 500), edits: 0 })));
        done = Math.min(i + 20, todo.length);
        btn.textContent = `Importing… ${done}/${todo.length}`;
      }
      toast(`Imported ${done} person-weeks.${skippedPeople ? ` Skipped ${skippedPeople} for people not on the list.` : ""}`);
      renderBoard();
    });
  };

  $("#old-clear").onclick = (e) => {
    if (!confirm(`Permanently delete every saved week before ${startLabel()}? This can't be undone. (The old Google Sheet isn't touched.)`)) return;
    busy(e.currentTarget, "Removing…", async () => {
      const n = await S.store.deletePlansBefore(START_WEEK);
      toast(n ? `Removed ${n} old person-weeks.` : "Nothing before that date.");
      renderBoard();
    });
  };

  $("#h-form").onsubmit = async (e) => {
    e.preventDefault();
    const h = { date: $("#h-date").value, name: $("#h-name").value.trim(), type: "national" };
    if (!h.date || !h.name) return;
    S.holidays = [...S.holidays.filter((x) => !(x.date === h.date && x.name === h.name)), h];
    try { await S.store.saveHolidays(S.holidays); toast("Holiday added"); renderManage(); renderBoard(); } catch (ex) { toast(errText(ex), true); }
  };
  $$("[data-hdel]", box).forEach((b) => (b.onclick = async () => {
    const [date, ...rest] = b.dataset.hdel.split("|");
    const name = rest.join("|");
    if (!confirm(`Remove "${name}" on ${date}?`)) return;
    S.holidays = S.holidays.filter((x) => !(x.date === date && x.name === name));
    try { await S.store.saveHolidays(S.holidays); toast("Holiday removed"); renderManage(); renderBoard(); } catch (ex) { toast(errText(ex), true); }
  }));
}
