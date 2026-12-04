import type { ColumnType } from "./types";

/**
 * Value normalization. Every rule is explicit and conservative: a string that does not match a rule
 * stays a string, and an ambiguous date is never guessed.
 */

export interface NormalizedValue {
  type: ColumnType | null;
  value: string | number | boolean | null;
  currency?: string;
  ambiguous?: boolean;
}

const MISSING: NormalizedValue = { type: null, value: null };
const CURRENCY_SYMBOLS: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };
// Only these codes count as currency. Any other three capitals (SKU, REF) stay text.
const ISO_CODES = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "SEK", "NOK", "DKK", "CAD", "AUD", "NZD", "INR", "CNY", "BRL", "MXN", "ZAR", "KRW", "PLN", "CZK", "HUF", "TRY", "SGD", "HKD"]);
const ACCOUNTING = /^\(\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*\)$/;

const NUMBER = /^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
// Amount with a currency symbol or ISO code before or after, optional parentheses for negatives.
const CURRENCY = /^(?:(\$|€|£|¥)|([A-Z]{3})\s?)?\s*(-)?\(?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*\)?\s*(?:(\$|€|£|¥)|([A-Z]{3}))?$/;

function isCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1 || y > 9999) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= (dim[m - 1] ?? 0);
}

function isoDate(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseNumberText(text: string): number {
  return Number(text.replace(/,/g, ""));
}

/** Normalizes one cell's text. Booleans and numbers that arrive typed from a file pass straight through. */
export function normalizeValue(raw: string | number | boolean | null): NormalizedValue {
  if (raw === null) return MISSING;
  if (typeof raw === "boolean") return { type: "boolean", value: raw };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return MISSING;
    return { type: Number.isInteger(raw) ? "integer" : "decimal", value: raw };
  }
  const text = raw.trim();
  if (text === "") return MISSING;

  const word = text.toLowerCase();
  if (["true", "yes"].includes(word)) return { type: "boolean", value: true };
  if (["false", "no"].includes(word)) return { type: "boolean", value: false };

  const iso = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(text);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    // An impossible date (2024-02-30) is kept as text: it is present, so it is not a missing value.
    return isCalendarDate(y, m, d) ? { type: "date", value: isoDate(y, m, d) } : { type: "string", value: text };
  }

  const slash = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = Number(slash[3]);
    // dd/mm or mm/dd: only an unambiguous reading is accepted (one part above 12).
    if (a > 12 && isCalendarDate(y, b, a)) return { type: "date", value: isoDate(y, b, a) };
    if (b > 12 && isCalendarDate(y, a, b)) return { type: "date", value: isoDate(y, a, b) };
    if (a <= 12 && b <= 12) return { type: "string", value: text, ambiguous: true };
    return { type: "string", value: text };
  }

  const currency = CURRENCY.exec(text);
  const symbol = currency?.[1] ?? currency?.[4];
  const code = currency?.[2] ?? currency?.[5];
  const knownCode = code !== undefined && ISO_CODES.has(code);
  if (currency && (symbol || knownCode)) {
    const amount = parseNumberText(text.replace(/[^\d.,]/g, ""));
    if (Number.isFinite(amount)) {
      const negative = currency[3] === "-" || (text.includes("(") && text.includes(")"));
      const cur = symbol ? (CURRENCY_SYMBOLS[symbol] ?? symbol) : code;
      return { type: "currency", value: negative ? -amount : amount, currency: cur };
    }
  }
  const accounting = ACCOUNTING.exec(text);
  if (accounting) {
    const n = -parseNumberText(accounting[1] ?? "0") - (accounting[2] ? Number(accounting[2]) : 0);
    return { type: accounting[2] ? "decimal" : "integer", value: n };
  }

  if (NUMBER.test(text)) {
    const n = parseNumberText(text);
    if (Number.isFinite(n)) return { type: Number.isInteger(n) && !text.includes(".") ? "integer" : "decimal", value: n };
  }
  return { type: "string", value: text };
}

/**
 * The column type is the one type every non-missing value shares. Integers and decimals together form
 * a decimal column. Anything else is text, and the number of differing cells is reported.
 */
export function inferColumnType(types: Array<ColumnType | null>): { type: ColumnType; mixed: number } {
  const present = types.filter((t): t is ColumnType => t !== null);
  if (present.length === 0) return { type: "string", mixed: 0 };
  const counts = new Map<ColumnType, number>();
  for (const t of present) counts.set(t, (counts.get(t) ?? 0) + 1);
  const numeric = (counts.get("integer") ?? 0) + (counts.get("decimal") ?? 0);
  if (counts.size === 1) return { type: present[0] as ColumnType, mixed: 0 };
  if (counts.size === 2 && numeric === present.length) return { type: "decimal", mixed: 0 };
  // Mixed: the dominant type wins only as an explanation; the column is text so no value is reinterpreted.
  return { type: "string", mixed: present.length - Math.max(...counts.values()) };
}
