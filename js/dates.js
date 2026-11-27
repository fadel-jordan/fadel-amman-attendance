// Date helpers. Everything is keyed by local calendar dates as "YYYY-MM-DD".

export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri"];
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

export const pad = (n) => String(n).padStart(2, "0");

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromISO(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Monday of the week containing d, as ISO string. Weekend → next Monday. */
export function weekOf(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = x.getDay(); // 0 Sun … 6 Sat
  if (dow === 6) return toISO(addDays(x, 2));
  if (dow === 0) return toISO(addDays(x, 1));
  return toISO(addDays(x, 1 - dow));
}

export function shiftWeek(week, n) {
  return toISO(addDays(fromISO(week), 7 * n));
}

/** The five weekday ISO dates of a week. */
export function weekDates(week) {
  const m = fromISO(week);
  return DAY_KEYS.map((_, i) => toISO(addDays(m, i)));
}

export function fmtShort(iso) {
  const d = fromISO(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}

export function fmtWeekRange(week) {
  const ds = weekDates(week);
  const a = fromISO(ds[0]);
  const b = fromISO(ds[4]);
  const sameMonth = a.getMonth() === b.getMonth();
  return sameMonth
    ? `${a.getDate()} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`
    : `${a.getDate()} ${MONTHS[a.getMonth()].slice(0, 3)} – ${b.getDate()} ${MONTHS[b.getMonth()].slice(0, 3)} ${b.getFullYear()}`;
}

export function relWeekLabel(week) {
  const diff = Math.round((fromISO(week) - fromISO(weekOf())) / (7 * 864e5));
  if (diff === 0) return "This week";
  if (diff === 1) return "Next week";
  if (diff === -1) return "Last week";
  return diff > 0 ? `In ${diff} weeks` : `${-diff} weeks ago`;
}

/** True if the week is before the current week (locked for non-admins). */
export function isPastWeek(week) {
  return week < weekOf();
}

/** Weekday ISO dates in a given month (month 0-11). */
export function monthWeekdays(year, month) {
  const out = [];
  for (let d = new Date(year, month, 1); d.getMonth() === month; d = addDays(d, 1)) {
    const dow = d.getDay();
    if (dow >= 1 && dow <= 5) out.push(toISO(d));
  }
  return out;
}
