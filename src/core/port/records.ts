import { toCsv } from "../insights/csv";
import type { Entity } from "../weavespec/schema";

/** Record exports (CSV and JSON). Pure: they format what they are given and read nothing else. */

type Cell = string | number | boolean | { kind: "date"; iso: string } | null | undefined;
export interface ExportRow {
  id: string;
  fields: Record<string, unknown>;
  createdAt?: string;
}

const text = (v: unknown): string => {
  const c = v as Cell;
  if (c === null || c === undefined) return "";
  if (typeof c === "object") return c.iso;
  return String(c);
};

/** One row per record, one column per field, in the entity's field order. Cells that a spreadsheet would run as a formula are neutralized. */
export function recordsToCsv(entity: Entity, rows: readonly ExportRow[]): string {
  return toCsv(entity.fields.map((f) => f.name), rows.map((r) => entity.fields.map((f) => text(r.fields[f.name]))));
}

/** The same records as JSON text, with every value written as the text a form shows. */
export function recordsToJson(entity: Entity, rows: readonly ExportRow[]): string {
  const body = {
    format: "schemweave-records",
    entity: entity.name,
    fields: entity.fields.map((f) => ({ name: f.name, type: f.fieldType })),
    records: rows.map((r) => ({ id: r.id, ...(r.createdAt ? { createdAt: r.createdAt } : {}), fields: Object.fromEntries(entity.fields.map((f) => [f.name, text(r.fields[f.name])])) })),
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}
