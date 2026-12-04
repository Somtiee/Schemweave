import { CODES } from "../registry/codes";
import type { ValidationIssue } from "../weavespec/validate";

/** A date range of whole calendar days in the browser's local time zone, both ends included. Either end may be open. */
export interface DateRange {
  from?: string;
  to?: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDay(text: string): boolean {
  if (!ISO_DAY.test(text)) return false;
  const d = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** Requirement 21.7: an end date before the start date is an error and the previous range stays. */
export function validateRange(range: DateRange): ValidationIssue | null {
  for (const key of ["from", "to"] as const) {
    const v = range[key];
    if (v !== undefined && v !== "" && !isIsoDay(v)) return { code: CODES.INVALID_DATE_RANGE, severity: "error", path: `range.${key}`, message: `the ${key} date is not a calendar date written YYYY-MM-DD` };
  }
  if (range.from && range.to && range.to < range.from) return { code: CODES.INVALID_DATE_RANGE, severity: "error", path: "range", message: "the end date is earlier than the start date" };
  return null;
}

/** The local calendar day of an ISO timestamp. `offsetMinutes` is `Date.getTimezoneOffset()` (minutes behind UTC). */
export function localDay(iso: string, offsetMinutes: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return new Date(ms - offsetMinutes * 60000).toISOString().slice(0, 10);
}

export function inRange(day: string, range: DateRange): boolean {
  if (day === "") return false;
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

/** Whole days from `a` to `b` (both YYYY-MM-DD). Negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / 86400000);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * 86400000).toISOString().slice(0, 10);
}
