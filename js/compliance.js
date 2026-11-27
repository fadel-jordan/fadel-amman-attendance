// The one rule the portal exists for: did each person come in enough days this week?
import { EXPECTED_OFFICE_DAYS, REDUCED_OFFICE_DAYS } from "./config.js";
import { DAY_KEYS, weekDates } from "./dates.js";

const OFF = new Set(["holiday", "vacation", "sick"]);

/**
 * The days that apply to a person for a week: their saved week if any,
 * otherwise their default days (from the week they set them onwards).
 * @returns {{days: object|null, source: "plan"|"default"|"none"}}
 */
export function daysFor(person, week, plan) {
  if (plan?.days) return { days: plan.days, source: "plan" };
  const def = defaultFor(person, week);
  if (def?.length) {
    return { days: Object.fromEntries(DAY_KEYS.map((k) => [k, def.includes(k) ? "office" : "home"])), source: "default" };
  }
  return { days: null, source: "none" };
}

/**
 * person.defaults = [{ since: "YYYY-MM-DD" (a Monday), days: ["tue","thu"] }, …]
 * The latest entry starting on or before the week applies, so changing a
 * default never rewrites earlier weeks.
 */
export function defaultFor(person, week) {
  const list = (person?.defaults || []).filter((d) => d.since <= week).sort((a, b) => a.since.localeCompare(b.since));
  return list.length ? list[list.length - 1].days : null;
}

/** New defaults list after setting `days` from `week` onwards. */
export function withDefault(person, week, days) {
  const rest = (person?.defaults || []).filter((d) => d.since < week);
  return [...rest, { since: week, days: DAY_KEYS.filter((k) => days.includes(k)) }];
}

/**
 * @param {string} week      Monday "YYYY-MM-DD"
 * @param {object} days      {mon:'office'|'home'|'vacation'|'sick'|'holiday'|'', …}
 * @param {(iso:string)=>boolean} isHoliday  national-holiday check
 * @returns {{office:number, off:number, target:number, met:boolean, reason:string}}
 */
export function weekStats(week, days, isHoliday) {
  const dates = weekDates(week);
  let office = 0;
  let off = 0;
  let hol = 0;
  DAY_KEYS.forEach((k, i) => {
    const v = isHoliday(dates[i]) ? "holiday" : days?.[k];
    if (v === "office") office++;
    else if (OFF.has(v)) { off++; if (v === "holiday") hol++; }
  });
  const target = off === 0 ? EXPECTED_OFFICE_DAYS : off >= 5 ? 0 : REDUCED_OFFICE_DAYS;
  const reason = off === 0 ? "" : off >= 5 ? "whole week off"
    : hol && off > hol ? "holiday + leave this week" : hol ? "holiday this week" : "leave this week";
  return { office, off, target, met: office >= target, reason };
}
