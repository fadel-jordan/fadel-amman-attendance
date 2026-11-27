// Data layer. Two interchangeable back-ends with the same API:
//   • Firebase (anonymous Auth + Firestore): the real, shared, free back-end
//   • Demo (localStorage): used automatically until config.js is filled in
//
// No logins. Each person has a private link:  https://site/#k=<token>
// Opening it stores the token on that device, signs in anonymously and
// writes sessions/{uid} = {token}. The security rules look the token up in
// links/{token} to know who you are (and whether you're the admin).
//
// Collections
//   people/{personId}      {name, team, defaults?}              public read
//   plans/{week_personId}  {person, week, days, notes, edits}   public read
//   settings/holidays      {list:[{date,name,type}]}            public read
//   links/{token}          {personId?, admin?}                  get by exact token only
//   sessions/{uid}         {token}                              private
import { firebaseConfig, isDemo, DEFAULT_HOLIDAYS } from "./config.js";
import { weekOf, shiftWeek, fromISO } from "./dates.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2";
const TOKEN_KEY = "fadelAttendanceLink";

export const slug = (name) =>
  String(name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "person";

/** 24-character random token (≈143 bits). */
export function makeToken() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint32Array(24))].map((n) => abc[n % abc.length]).join("");
}
export const linkURL = (token) => `${location.origin}${location.pathname}#k=${token}`;

/** Token from the URL (#k=…) is saved on this device, then removed from the address bar. */
function takeToken() {
  const m = location.hash.match(/k=([A-Za-z0-9]+)/);
  let t = null;
  try { t = localStorage.getItem(TOKEN_KEY); } catch { /* ignore */ }
  if (m) {
    t = m[1];
    try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ }
    history.replaceState(null, "", location.pathname + location.search);
  }
  return t;
}
function dropToken() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }

/** Optional local roster (git-ignored), used for demo data and to pre-fill "Add people". */
export async function loadLocalRoster() {
  try {
    const r = await fetch("roster.local.json", { cache: "no-store" });
    if (!r.ok) return null;
    const list = await r.json();
    return Array.isArray(list) ? list.filter((p) => p?.name) : null;
  } catch {
    return null;
  }
}

// ─────────────────────────── Firebase ───────────────────────────
async function createFirebaseStore() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${FB}/firebase-app.js`),
    import(`${FB}/firebase-auth.js`),
    import(`${FB}/firebase-firestore.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const pid = (week, person) => `${week}_${person}`;

  return {
    mode: "firebase",
    /** Who is this device? → {token, personId, admin} or null (just viewing). */
    async whoAmI() {
      const token = takeToken();
      if (!token) return null;
      const s = await F.getDoc(F.doc(db, "links", token));
      if (!s.exists()) { dropToken(); return { invalid: true }; }
      if (!auth.currentUser) await A.signInAnonymously(auth);
      await F.setDoc(F.doc(db, "sessions", auth.currentUser.uid), { token });
      return { token, ...s.data() };
    },
    async forgetMe() { dropToken(); try { await A.signOut(auth); } catch { /* ignore */ } },

    async listLinks() {
      const s = await F.getDocs(F.collection(db, "links"));
      return s.docs.map((d) => ({ token: d.id, ...d.data() }));
    },
    async createLink(data) {
      const token = makeToken();
      await F.setDoc(F.doc(db, "links", token), data);
      return token;
    },
    async deleteLink(token) { await F.deleteDoc(F.doc(db, "links", token)); },

    async listPeople() {
      const s = await F.getDocs(F.collection(db, "people"));
      return s.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async savePerson(id, data) { await F.setDoc(F.doc(db, "people", id), data, { merge: true }); },
    async deletePerson(id) { await F.deleteDoc(F.doc(db, "people", id)); },

    async getPlan(week, person) {
      const s = await F.getDoc(F.doc(db, "plans", pid(week, person)));
      return s.exists() ? s.data() : null;
    },
    async savePlan(p) {
      await F.setDoc(F.doc(db, "plans", pid(p.week, p.person)), {
        person: p.person,
        week: p.week,
        weekStart: F.Timestamp.fromDate(fromISO(p.week)),
        days: p.days,
        notes: p.notes || "",
        edits: p.edits || 0,
        updatedAt: F.serverTimestamp(),
      });
    },
    async deletePlansBefore(week) {
      const q = F.query(F.collection(db, "plans"), F.where("week", "<", week));
      const docs = (await F.getDocs(q)).docs;
      for (let i = 0; i < docs.length; i += 20) await Promise.all(docs.slice(i, i + 20).map((d) => F.deleteDoc(d.ref)));
      return docs.length;
    },
    async listPlansRange(fromWeek, toWeek) {
      const q = F.query(F.collection(db, "plans"), F.where("week", ">=", fromWeek), F.where("week", "<=", toWeek));
      return (await F.getDocs(q)).docs.map((d) => d.data());
    },
    async getHolidays() {
      const s = await F.getDoc(F.doc(db, "settings", "holidays"));
      return s.exists() ? s.data().list || [] : DEFAULT_HOLIDAYS;
    },
    async saveHolidays(list) {
      await F.setDoc(F.doc(db, "settings", "holidays"), { list, updatedAt: F.serverTimestamp() });
    },
  };
}

// ───────────────────────────── Demo ─────────────────────────────
async function createDemoStore() {
  const KEY = "fadelAttendanceDemo_v5";
  const pid = (w, p) => `${w}_${p}`;
  let db = null;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { /* ignore */ }
  if (!db) db = seed((await loadLocalRoster()) || SAMPLE);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* private mode */ } };
  save();
  const wait = (v) => new Promise((r) => setTimeout(() => r(v), 60));

  function seed(roster) {
    const people = {};
    const plans = {};
    const w0 = weekOf();
    const opts = ["office", "home", "home", "office", "home", "office", "home", "vacation"];
    roster.forEach((r, i) => {
      const id = slug(r.name);
      people[id] = { name: r.name, team: r.team || "Other" };
      if (i === 0) return;
      const withDefault = i % 3 === 1;
      if (withDefault) people[id].defaults = [{ since: shiftWeek(w0, -9), days: [["mon", "wed"], ["tue", "thu"], ["wed", "thu"]][i % 3] }];
      for (let off = -9; off <= 1; off++) {
        if (withDefault && off % 3 !== 0) continue;
        if (off === 1 && i % 3 === 0) continue;
        const week = shiftWeek(w0, off);
        const days = {};
        ["mon", "tue", "wed", "thu", "fri"].forEach((k, j) => (days[k] = opts[(i * 5 + j * 3 + off * 7 + 80) % opts.length]));
        plans[pid(week, id)] = { person: id, week, days, notes: "" };
      }
    });
    const adminToken = "demoAdminLink";
    const first = slug(roster[0].name);
    return { people, plans, links: { [adminToken]: { admin: true, personId: first } }, holidays: null };
  }

  return {
    mode: "demo",
    demoAdminURL: () => linkURL("demoAdminLink"),
    async whoAmI() {
      const token = takeToken();
      if (!token) return null;
      const l = db.links[token];
      if (!l) { dropToken(); return { invalid: true }; }
      return { token, ...l };
    },
    async forgetMe() { dropToken(); },
    async listLinks() { return Object.entries(db.links).map(([token, l]) => ({ token, ...l })); },
    async createLink(data) { const t = makeToken(); db.links[t] = data; save(); return t; },
    async deleteLink(token) { delete db.links[token]; save(); },
    async listPeople() { return wait(Object.entries(db.people).map(([id, p]) => ({ id, ...p }))); },
    async savePerson(id, data) { db.people[id] = { ...db.people[id], ...data }; save(); },
    async deletePerson(id) { delete db.people[id]; save(); },
    async getPlan(week, person) { return wait(db.plans[pid(week, person)] || null); },
    async savePlan(p) {
      db.plans[pid(p.week, p.person)] = { person: p.person, week: p.week, days: p.days, notes: p.notes || "", edits: p.edits || 0 };
      save(); return wait();
    },
    async deletePlansBefore(w) { const ks = Object.keys(db.plans).filter((k) => db.plans[k].week < w); ks.forEach((k) => delete db.plans[k]); save(); return wait(ks.length); },
    async listPlansRange(a, b) { return wait(Object.values(db.plans).filter((p) => p.week >= a && p.week <= b)); },
    async getHolidays() { return db.holidays || DEFAULT_HOLIDAYS; },
    async saveHolidays(list) { db.holidays = list; save(); },
    resetDemo() { localStorage.removeItem(KEY); dropToken(); location.hash = ""; location.reload(); },
  };
}

const SAMPLE = [
  { name: "Sample Person", team: "Product Management" }, { name: "Omar Khalil", team: "Quality Assurance Engineers" },
  { name: "Lina Saleh", team: "Quality Assurance Engineers" }, { name: "Rami Aziz", team: "Development Engineers" },
  { name: "Dana Yousef", team: "Development Engineers" }, { name: "Tariq Nassar", team: "CloudOps Engineers" },
];

export async function createStore() {
  return isDemo ? createDemoStore() : createFirebaseStore();
}
