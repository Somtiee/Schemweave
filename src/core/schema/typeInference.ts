import { isValidIsoDate } from "../expression/ast";
import type { FieldFormat } from "../weavespec/schema";

/**
 * Field type inference (Requirement 15.7). Empty values are ignored. The first type, in the order
 * boolean, integer, decimal, currency, date, datetime, enum, string, for which every non-empty value conforms
 * is assigned. A column with no non-empty value is `string`.
 *
 * Two deliberate readings, both heuristics only (Requirement 15.10):
 * - integer and decimal values may use comma thousands grouping (`1,250`), because spreadsheets export them;
 * - a column of plain integers and decimals together is `decimal`, so `12` and `12.5` do not force text.
 */

export type InferredType = "boolean" | "integer" | "decimal" | "currency" | "date" | "datetime" | "enum" | "string";

const GROUPED = String.raw`\d{1,3}(?:,\d{3})+`;
const INTEGER = new RegExp(`^[+-]?(?:\\d+|${GROUPED})$`);
const DECIMAL = new RegExp(`^[+-]?(?:\\d+|${GROUPED})(?:\\.\\d+)?$`);
const CURRENCY = new RegExp(`^[+-]?[$€£¥]\\s?(?:\\d+|${GROUPED})(?:\\.\\d+)?$|^[$€£¥]\\s?[+-](?:\\d+|${GROUPED})(?:\\.\\d+)?$`);
const BOOLEAN = /^(?:true|false|yes|no)$/i;
const DATE = /^(\d{4}-\d{2}-\d{2})$/;
const DATETIME = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@.]{2,24}$/;
const URL_TEXT = /^https?:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:[/?#]\S{0,2000})?$/;
const IDENTIFIER_VALUE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const ID_NAME = /(?:^|[\s_-])(?:id|code|sku|key|ref|reference|number|no)$|[a-z0-9](?:Id|ID|Code|Sku|SKU|Key|Ref|No)$/;

export const ENUM_MIN_VALUES = 20;
export const ENUM_MAX_DISTINCT = 10;

export interface TypeResult {
  fieldType: InferredType;
  enumValues?: string[];
  format?: FieldFormat;
  /** One sentence naming the rule that decided the type. */
  evidence: string;
}

const present = (values: ReadonlyArray<string | null>): string[] => values.map((v) => (v ?? "").trim()).filter((v) => v !== "");

/** Normalizes a numeric text for comparison and for key matching: no grouping, no plus sign, no currency symbol. */
export function numericKey(text: string): string {
  return text.replace(/[$€£¥\s,]/g, "").replace(/^\+/, "");
}

export function inferType(values: ReadonlyArray<string | null>, columnName = ""): TypeResult {
  const v = present(values);
  if (v.length === 0) return { fieldType: "string", evidence: "no non-empty values, so the type is string" };
  const all = (test: (s: string) => boolean) => v.every(test);
  if (all((s) => BOOLEAN.test(s))) return { fieldType: "boolean", evidence: `all ${v.length} values are true, false, yes or no` };
  if (all((s) => INTEGER.test(s))) return { fieldType: "integer", evidence: `all ${v.length} values are whole numbers` };
  if (all((s) => DECIMAL.test(s))) return { fieldType: "decimal", evidence: `all ${v.length} values are decimal numbers` };
  if (all((s) => CURRENCY.test(s))) return { fieldType: "currency", evidence: `all ${v.length} values are amounts with a currency symbol` };
  const isDate = (s: string) => {
    const m = DATE.exec(s);
    return m !== null && isValidIsoDate(m[1] as string);
  };
  if (all(isDate)) return { fieldType: "date", evidence: `all ${v.length} values are ISO dates (YYYY-MM-DD)` };
  if (all((s) => {
    const m = DATETIME.exec(s);
    return m !== null && isValidIsoDate(m[1] as string);
  })) return { fieldType: "datetime", evidence: `all ${v.length} values are ISO dates with a time` };
  const distinct = [...new Set(v)];
  if (v.length >= ENUM_MIN_VALUES && distinct.length >= 2 && distinct.length <= ENUM_MAX_DISTINCT) {
    return {
      fieldType: "enum",
      enumValues: distinct.sort(),
      evidence: `${distinct.length} distinct values across ${v.length} values (2 to ${ENUM_MAX_DISTINCT} distinct among at least ${ENUM_MIN_VALUES})`,
    };
  }
  if (all((s) => EMAIL.test(s))) return { fieldType: "string", format: "email", evidence: `all ${v.length} values look like email addresses` };
  if (all((s) => URL_TEXT.test(s))) return { fieldType: "string", format: "url", evidence: `all ${v.length} values look like web addresses` };
  const unique = distinct.length === v.length;
  if (unique && all((s) => IDENTIFIER_VALUE.test(s)) && (ID_NAME.test(columnName.trim()) || all((s) => /^[A-Za-z]{1,8}[-_]?\d{2,}$/.test(s)))) {
    return { fieldType: "string", format: "identifier", evidence: `${v.length} distinct code-like values without spaces` };
  }
  return { fieldType: "string", evidence: v.length === 0 ? "no values" : "at least one value does not fit a more specific type" };
}

/** True when a decimal-looking enum or key value should be compared as a number (so 7 and 7.0 match). */
export function isNumericType(t: string): boolean {
  return t === "integer" || t === "decimal" || t === "currency";
}
