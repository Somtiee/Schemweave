import { analyseTable, type RawCell } from "./analyse";
import { MAX_JSON_DEPTH, MAX_JSON_ELEMENTS } from "./limits";
import type { FusionBlock, FusionIssue, FusionTable, SourceRef } from "./types";

/**
 * JSON documents. Arrays of objects become tables; objects become field lists. Every value keeps its JSON
 * path. Nothing is evaluated: JSON.parse only reads data.
 */

export type JsonParse =
  | { ok: true; value: unknown }
  | { ok: false; issue: FusionIssue };

export function parseJsonText(text: string): JsonParse {
  try {
    const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
    const shape = measure(value);
    if (shape.depth > MAX_JSON_DEPTH) {
      return { ok: false, issue: { code: "IMPORT_LIMIT_EXCEEDED", severity: "error", path: "$", message: `nesting exceeds ${MAX_JSON_DEPTH} levels` } };
    }
    if (shape.elements > MAX_JSON_ELEMENTS) {
      return { ok: false, issue: { code: "IMPORT_LIMIT_EXCEEDED", severity: "error", path: "$", message: `more than ${MAX_JSON_ELEMENTS} elements` } };
    }
    return { ok: true, value };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    const at = /position (\d+)/.exec(message);
    const position = at ? Number(at[1]) : 0;
    const before = text.slice(0, position);
    const line = before.split("\n").length;
    const column = position - (before.lastIndexOf("\n") + 1) + 1;
    return {
      ok: false,
      issue: { code: "FILE_UNPARSABLE", severity: "error", path: `line ${line}`, message: `invalid JSON at line ${line}, column ${column}` },
    };
  }
}

/** Iterative walk: deepest nesting and total element count. */
export function measure(root: unknown): { depth: number; elements: number } {
  let depth = 0;
  let elements = 0;
  const stack: Array<{ v: unknown; d: number }> = [{ v: root, d: 1 }];
  while (stack.length > 0) {
    const { v, d } = stack.pop()!;
    depth = Math.max(depth, d);
    if (v !== null && typeof v === "object") {
      const children = Array.isArray(v) ? v : Object.values(v as object);
      elements += children.length;
      if (depth > MAX_JSON_DEPTH || elements > MAX_JSON_ELEMENTS) return { depth, elements };
      for (const c of children) stack.push({ v: c, d: d + 1 });
    }
  }
  return { depth, elements };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function toRaw(v: unknown): RawCell["raw"] {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

export interface JsonBuild {
  blocks: FusionBlock[];
  tables: FusionTable[];
  issues: FusionIssue[];
}

/**
 * Builds blocks from a parsed JSON value. `makeId` numbers blocks. Field blocks are capped so a huge object
 * cannot flood the model; the cap is reported.
 */
export function buildJson(root: unknown, makeId: () => string): JsonBuild {
  const blocks: FusionBlock[] = [];
  const tables: FusionTable[] = [];
  const issues: FusionIssue[] = [];
  let fields = 0;
  const FIELD_CAP = 5000;

  const table = (rows: Record<string, unknown>[], path: string) => {
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
    const grid: Array<Array<RawCell | null>> = [keys.map((k) => ({ raw: k }))];
    rows.forEach((r) => grid.push(keys.map((k) => ({ raw: toRaw(r[k]) }))));
    const built = analyseTable({ rows: grid, title: path, kind: "csv", idPrefix: `t${tables.length + 1}`, issuePath: path, forceHeader: true });
    // Cell refs become JSON paths: the element index and the key.
    // Grid row 1 is the header; element i sits on grid row i + 2. Empty objects leave no content row,
    // so the element index comes from the recorded source row, never from the position in the table.
    built.table.rows.forEach((cells, k) => {
      const element = (built.table.sourceRows[k] ?? 2) - 2;
      cells.forEach((cell, c) => {
        cell.ref = `${path}[${element}].${keys[c] ?? ""}`;
      });
    });
    const source: SourceRef = { kind: "json", path };
    built.table.source = source;
    tables.push(built.table);
    blocks.push({ kind: "table", id: makeId(), table: built.table, source });
    issues.push(...built.issues);
  };

  const walk = (value: unknown, path: string) => {
    if (fields >= FIELD_CAP) return;
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every(isPlainObject)) {
        table(value as Record<string, unknown>[], path);
      } else {
        table(value.map((v) => ({ value: v })), path);
      }
      return;
    }
    if (isPlainObject(value)) {
      for (const [k, v] of Object.entries(value)) {
        const child = `${path}.${k}`;
        if (Array.isArray(v) || isPlainObject(v)) walk(v, child);
        else {
          fields++;
          blocks.push({
            kind: "field",
            id: makeId(),
            label: child,
            value: v === null || v === undefined ? null : String(v),
            fieldKind: "text",
            source: { kind: "json", path: child },
          });
        }
      }
      return;
    }
    fields++;
    blocks.push({ kind: "field", id: makeId(), label: path, value: value === null ? null : String(value), fieldKind: "text", source: { kind: "json", path } });
  };

  walk(root, "$");
  if (fields >= FIELD_CAP) issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path: "$", message: `only the first ${FIELD_CAP} values were listed` });
  return { blocks, tables, issues };
}
