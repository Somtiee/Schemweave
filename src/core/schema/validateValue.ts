import { isValidIsoDate } from "../expression/ast";
import * as D from "../numeric/decimal";
import type { Entity, Field } from "../weavespec/schema";

/**
 * Field-level validation of a value against its Field definition: type, required, enumeration, format, numeric
 * range (exact decimals) and length. Formats are checked by fixed code, never by a pattern taken from imported text.
 * Returns a message, or null when the value is acceptable. An empty value is acceptable unless the field is required.
 */

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@.]{2,24}$/;
const URL_TEXT = /^https?:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:[/?#]\S{0,2000})?$/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

function asDecimal(value: unknown): D.Decimal | null {
  if (typeof value === "number") return D.fromNumber(value);
  if (typeof value === "string") return D.parseDecimal(value.trim().replace(/^[$€£¥]\s?/, "").replace(/,/g, "").replace(/^\+/, ""));
  return null;
}

const isEmpty = (v: unknown): boolean => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

export function validateFieldValue(field: Field, value: unknown): string | null {
  if (isEmpty(value)) return field.required === true || field.isPrimaryKey ? `${field.name} is required` : null;
  const text = typeof value === "string" ? value.trim() : String(value);
  switch (field.fieldType) {
    case "integer": {
      const d = asDecimal(value);
      if (!d || d.scale !== 0) return `${field.name} must be a whole number`;
      break;
    }
    case "decimal":
    case "currency":
      if (!asDecimal(value)) return `${field.name} must be a number`;
      break;
    case "boolean":
      if (!(typeof value === "boolean" || /^(true|false|yes|no)$/i.test(text))) return `${field.name} must be true or false`;
      break;
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !isValidIsoDate(text)) return `${field.name} must be a date written YYYY-MM-DD`;
      break;
    case "datetime":
      if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text) || !isValidIsoDate(text.slice(0, 10))) return `${field.name} must be a date and time`;
      break;
    case "enum":
      if (!(field.enumValues ?? []).includes(text)) return `${field.name} must be one of ${(field.enumValues ?? []).join(", ")}`;
      break;
    default:
      break;
  }
  if (field.format === "email" && !EMAIL.test(text)) return `${field.name} must be an email address`;
  if (field.format === "url" && !URL_TEXT.test(text)) return `${field.name} must be a web address starting with http:// or https://`;
  if (field.format === "identifier" && !IDENTIFIER.test(text)) return `${field.name} must be a code of letters, digits, dot, dash or underscore`;
  const v = field.validation;
  if (v?.maxLength !== undefined && text.length > v.maxLength) return `${field.name} must have at most ${v.maxLength} characters`;
  if ((v?.min !== undefined || v?.max !== undefined) && (field.fieldType === "integer" || field.fieldType === "decimal" || field.fieldType === "currency")) {
    const n = asDecimal(value);
    const min = v.min !== undefined ? D.parseDecimal(v.min) : null;
    const max = v.max !== undefined ? D.parseDecimal(v.max) : null;
    if (n && min && D.cmp(n, min) < 0) return `${field.name} must be at least ${v.min}`;
    if (n && max && D.cmp(n, max) > 0) return `${field.name} must be at most ${v.max}`;
  }
  return null;
}

export interface RecordIssue {
  fieldId: string;
  field: string;
  message: string;
}

/** Validates every field of a record. The order is the entity's field order, so the result is stable. */
export function validateRecord(entity: Entity, record: Record<string, unknown>): RecordIssue[] {
  const out: RecordIssue[] = [];
  for (const f of entity.fields) {
    const raw = Object.prototype.hasOwnProperty.call(record, f.name) ? record[f.name] : undefined;
    const value = isEmpty(raw) && f.defaultValue !== undefined ? f.defaultValue : raw;
    const message = validateFieldValue(f, value);
    if (message) out.push({ fieldId: f.id, field: f.name, message });
  }
  return out;
}
