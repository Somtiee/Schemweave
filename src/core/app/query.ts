import * as D from "../numeric/decimal";
import type { Entity, Field } from "../weavespec/schema";
import { isNumeric } from "./resolve";
import { valueToText, type RecordRow } from "./records";

/**
 * Search, filter, sort and paginate the records of one entity. Pure and deterministic: ordering is total (ties are
 * broken by creation time and id), so pages never repeat or skip a record.
 */

export type FilterOp = "eq" | "contains" | "gte" | "lte" | "empty" | "notEmpty";
export interface Filter {
  field: string;
  op: FilterOp;
  value?: string;
}
export interface Query {
  search?: string;
  filters?: Filter[];
  sort?: { field: string; direction: "asc" | "desc" };
  page?: number;
  pageSize?: number;
}
export interface QueryResult {
  rows: RecordRow[];
  /** Rows that match, before pagination. */
  total: number;
  page: number;
  pages: number;
  pageSize: number;
}

export const MAX_PAGE_SIZE = 100;
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const fieldNamed = (entity: Entity, name: string): Field | undefined => entity.fields.find((f) => f.name === name);

/** Which filter operators make sense for a field type. */
export function operatorsFor(field: Field): FilterOp[] {
  if (isNumeric(field.fieldType) || field.fieldType === "date" || field.fieldType === "datetime") return ["eq", "gte", "lte", "empty", "notEmpty"];
  if (field.fieldType === "boolean" || field.fieldType === "enum" || field.fieldType === "reference") return ["eq", "empty", "notEmpty"];
  return ["contains", "eq", "empty", "notEmpty"];
}

function toDecimal(text: string): D.Decimal | null {
  return D.parseDecimal(text.trim().replace(/^[$€£¥]\s?/, "").replace(/,/g, "").replace(/^\+/, ""));
}

/** Compares two stored values of one field type. Blank values sort last in both directions' ascending base order. */
function compareValues(field: Field, a: string, b: string): number {
  if (a === "" || b === "") return a === b ? 0 : a === "" ? 1 : -1;
  if (isNumeric(field.fieldType)) {
    const x = toDecimal(a);
    const y = toDecimal(b);
    if (x && y) return D.cmp(x, y);
  }
  if (field.fieldType === "date" || field.fieldType === "datetime") return a < b ? -1 : a > b ? 1 : 0;
  return collator.compare(a, b);
}

function matchesFilter(entity: Entity, row: RecordRow, f: Filter): boolean {
  const field = fieldNamed(entity, f.field);
  if (!field) return false;
  const have = valueToText(row.fields[field.name]);
  const want = (f.value ?? "").trim();
  switch (f.op) {
    case "empty":
      return have === "";
    case "notEmpty":
      return have !== "";
    case "contains":
      return have.toLowerCase().includes(want.toLowerCase());
    case "eq":
      if (want === "") return true;
      return isNumeric(field.fieldType) ? compareValues(field, have, want) === 0 && have !== "" : have.toLowerCase() === want.toLowerCase();
    case "gte":
      return want === "" || (have !== "" && compareValues(field, have, want) >= 0);
    case "lte":
      return want === "" || (have !== "" && compareValues(field, have, want) <= 0);
  }
}

/** Runs a query. `labels` lets a search match the name of a referenced record as well as its key. */
export function runQuery(entity: Entity, rows: readonly RecordRow[], query: Query, labels?: (field: Field, key: string) => string): QueryResult {
  const needle = (query.search ?? "").trim().toLowerCase();
  const filters = (query.filters ?? []).filter((f) => f.op === "empty" || f.op === "notEmpty" || (f.value ?? "").trim() !== "");
  const matched = rows.filter((row) => {
    if (needle !== "") {
      const hit = entity.fields.some((f) => {
        const text = valueToText(row.fields[f.name]);
        return text.toLowerCase().includes(needle) || (labels ? labels(f, text).toLowerCase().includes(needle) : false);
      });
      if (!hit) return false;
    }
    return filters.every((f) => matchesFilter(entity, row, f));
  });
  const sortField = query.sort ? fieldNamed(entity, query.sort.field) : undefined;
  const dir = query.sort?.direction === "desc" ? -1 : 1;
  const sorted = [...matched].sort((a, b) => {
    if (sortField) {
      const x = valueToText(a.fields[sortField.name]);
      const y = valueToText(b.fields[sortField.name]);
      // Blank values stay last whichever way the column is sorted.
      const blank = (x === "" ? 1 : 0) - (y === "" ? 1 : 0);
      if (blank !== 0) return blank;
      const c = compareValues(sortField, x, y) * dir;
      if (c !== 0) return c;
    }
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? 10)));
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const page = Math.min(pages, Math.max(1, Math.floor(query.page ?? 1)));
  return { rows: sorted.slice((page - 1) * pageSize, page * pageSize), total: sorted.length, page, pages, pageSize };
}
