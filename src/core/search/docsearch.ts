import { locate } from "../fusion/source";
import type { FusionBlock, FusionDocument, FusionTable } from "../fusion/types";
import { columnLetters } from "../fusion/weavespec";

/**
 * Project-wide document search over the stored extractions. Pure and deterministic.
 *
 * Every searchable unit carries the same location string the provenance system writes (`locate()` and the cell and
 * step forms the trace reads), so a result opens the document at the place it came from. The index is keyed by
 * revision: `sync` adds the revisions it has not seen and drops the ones that are gone, which is the incremental
 * update after an import, a revision or a deletion. It only ever holds what the caller passes in, so one project's
 * index cannot hold another project's content.
 */

export interface SearchUnit {
  revisionId: string;
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  location: string;
  /** Human label of the location, such as "Products C4" or "page 2". */
  where: string;
  kind: "heading" | "paragraph" | "statement" | "step" | "field" | "cell" | "header";
  text: string;
  /** The text in lower case, for case-insensitive matching. */
  lower: string;
}

export interface IndexedRevision {
  revisionId: string;
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  document: FusionDocument;
}

export const MAX_UNITS_PER_REVISION = 50_000;
export const MAX_RESULTS = 200;
export const MAX_QUERY = 200;
const SNIPPET = 60;

function tableUnits(base: Omit<SearchUnit, "location" | "where" | "kind" | "text" | "lower">, block: Extract<FusionBlock, { kind: "table" }>, out: SearchUnit[]): void {
  const t: FusionTable = block.table;
  const src = t.source;
  const header = t.headerRow ?? (t.sourceRows[0] ?? 2) - 1;
  const at = (r: number, c: number): { location: string; where: string } => {
    if (src.kind === "sheet") {
      const cell = `${columnLetters(c)}${r}`;
      return { location: `sheet:${src.sheet}!${cell}:${cell}`, where: `${src.sheet} ${cell}` };
    }
    if (src.kind === "csv") return { location: `csv:R${r}C${c + 1}:R${r}C${c + 1}`, where: `row ${r}, column ${c + 1}` };
    return { location: `${locate(src)} row ${r}`, where: `table row ${r}, column ${c + 1}` };
  };
  t.columns.forEach((col, c) => {
    if (col.name.trim() === "") return;
    const p = src.kind === "sheet" || src.kind === "csv" ? at(header > 0 ? header : 1, c) : { location: `${locate(src)} column ${c + 1}`, where: `table column ${c + 1}` };
    out.push({ ...base, ...p, kind: "header", text: col.name, lower: col.name.toLowerCase() });
  });
  t.rows.forEach((row, k) => {
    const r = src.kind === "sheet" || src.kind === "csv" ? (t.sourceRows[k] ?? k + 1) : k + 1;
    row.forEach((cell, c) => {
      const text = (cell.raw ?? "").trim();
      if (text === "") return;
      out.push({ ...base, ...at(r, c), kind: "cell", text, lower: text.toLowerCase() });
    });
  });
}

/** The searchable units of one revision, in document order. */
export function unitsOf(rev: IndexedRevision): SearchUnit[] {
  const base = { revisionId: rev.revisionId, importedDocumentId: rev.importedDocumentId, fileName: rev.fileName, fileType: rev.fileType };
  const out: SearchUnit[] = [];
  const push = (location: string, where: string, kind: SearchUnit["kind"], text: string) => {
    const t = text.trim();
    if (t !== "") out.push({ ...base, location, where, kind, text: t, lower: t.toLowerCase() });
  };
  for (const b of rev.document.blocks) {
    if (out.length >= MAX_UNITS_PER_REVISION) break;
    const loc = locate(b.source);
    const where = whereOf(b);
    switch (b.kind) {
      case "heading":
      case "paragraph":
      case "statement":
        push(loc, where, b.kind, b.text);
        break;
      case "field":
        push(loc, where, "field", `${b.label}: ${b.value ?? ""}`);
        break;
      case "procedure":
        b.steps.forEach((s, i) => push(`${loc} step ${i + 1}`, `${where}, step ${s.number}`, "step", s.text));
        break;
      case "table":
        tableUnits(base, b, out);
        break;
    }
  }
  return out.slice(0, MAX_UNITS_PER_REVISION);
}

function whereOf(b: FusionBlock): string {
  const s = b.source;
  switch (s.kind) {
    case "sheet":
      return `${s.sheet} ${s.range}`;
    case "csv":
      return `row ${s.row}`;
    case "pdf":
      return `page ${s.page}`;
    case "docx":
    case "doc":
      return `paragraph ${s.paragraph}`;
    case "json":
      return s.path;
    case "lines":
      return s.start === s.end ? `line ${s.start}` : `lines ${s.start}-${s.end}`;
  }
}

// ---------- query ----------

export interface ParsedQuery {
  /** Lower-case terms; a quoted phrase is one term that must appear as written. */
  terms: string[];
  phrases: string[];
}

/** Words and "quoted phrases". Every term must appear in the unit (AND). */
export function parseQuery(text: string): ParsedQuery {
  const q = text.slice(0, MAX_QUERY).toLowerCase();
  const phrases: string[] = [];
  const rest = q.replace(/"([^"]*)"/g, (_, p: string) => {
    const t = p.trim().replace(/\s+/g, " ");
    if (t !== "") phrases.push(t);
    return " ";
  });
  const terms = rest.split(/\s+/).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter((t) => t !== "");
  return { terms: [...new Set(terms)], phrases: [...new Set(phrases)] };
}

export interface SearchFilters {
  fileTypes?: readonly string[];
  importedDocumentIds?: readonly string[];
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
}

export interface SearchHit {
  unit: Omit<SearchUnit, "lower">;
  /** The first match with up to 60 characters of context on each side. */
  snippet: Snippet;
  /** Every match range in the unit text, for highlighting: [start, end). */
  ranges: Array<[number, number]>;
}

export interface SearchResult {
  query: ParsedQuery;
  hits: SearchHit[];
  /** Matching units before the result limit. */
  total: number;
  truncated: boolean;
  /** Matching units per imported file. */
  perDocument: Array<{ importedDocumentId: string; fileName: string; count: number }>;
}

function rangesOf(lower: string, needles: readonly string[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const n of needles) {
    let from = 0;
    while (out.length < 50) {
      const i = lower.indexOf(n, from);
      if (i < 0) break;
      out.push([i, i + n.length]);
      from = i + Math.max(1, n.length);
    }
  }
  out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  // Merge overlaps so a highlight never splits a character twice.
  const merged: Array<[number, number]> = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

function snippetOf(text: string, range: [number, number]): Snippet {
  const start = Math.max(0, range[0] - SNIPPET);
  const end = Math.min(text.length, range[1] + SNIPPET);
  return { before: `${start > 0 ? "…" : ""}${text.slice(start, range[0])}`, match: text.slice(range[0], range[1]), after: `${text.slice(range[1], end)}${end < text.length ? "…" : ""}` };
}

export class DocumentSearchIndex {
  private readonly byRevision = new Map<string, SearchUnit[]>();

  /** Makes the index hold exactly these revisions. Returns how many were added and removed. */
  sync(revisions: readonly IndexedRevision[]): { added: number; removed: number } {
    const wanted = new Set(revisions.map((r) => r.revisionId));
    let removed = 0;
    for (const id of [...this.byRevision.keys()]) {
      if (!wanted.has(id)) {
        this.byRevision.delete(id);
        removed++;
      }
    }
    let added = 0;
    for (const r of revisions) {
      if (this.byRevision.has(r.revisionId)) continue;
      this.byRevision.set(r.revisionId, unitsOf(r));
      added++;
    }
    return { added, removed };
  }

  get revisionCount(): number {
    return this.byRevision.size;
  }

  get unitCount(): number {
    let n = 0;
    for (const u of this.byRevision.values()) n += u.length;
    return n;
  }

  search(text: string, filters: SearchFilters = {}): SearchResult {
    const query = parseQuery(text);
    const needles = [...query.phrases, ...query.terms];
    const empty: SearchResult = { query, hits: [], total: 0, truncated: false, perDocument: [] };
    if (needles.length === 0) return empty;
    const types = filters.fileTypes && filters.fileTypes.length > 0 ? new Set(filters.fileTypes) : null;
    const docs = filters.importedDocumentIds && filters.importedDocumentIds.length > 0 ? new Set(filters.importedDocumentIds) : null;
    const hits: SearchHit[] = [];
    const per = new Map<string, { importedDocumentId: string; fileName: string; count: number }>();
    let total = 0;
    const revisions = [...this.byRevision.entries()].sort((a, b) => (a[1][0]?.fileName ?? "").localeCompare(b[1][0]?.fileName ?? "") || a[0].localeCompare(b[0]));
    for (const [, units] of revisions) {
      for (const u of units) {
        if (types && !types.has(u.fileType)) continue;
        if (docs && !docs.has(u.importedDocumentId)) continue;
        if (!needles.every((n) => u.lower.includes(n))) continue;
        total++;
        const p = per.get(u.importedDocumentId) ?? { importedDocumentId: u.importedDocumentId, fileName: u.fileName, count: 0 };
        p.count++;
        per.set(u.importedDocumentId, p);
        if (hits.length < MAX_RESULTS) {
          const ranges = rangesOf(u.lower, needles);
          const { lower: _lower, ...unit } = u;
          void _lower;
          hits.push({ unit, ranges, snippet: snippetOf(u.text, ranges[0] ?? [0, 0]) });
        }
      }
    }
    return { query, hits, total, truncated: total > hits.length, perDocument: [...per.values()].sort((a, b) => b.count - a.count || a.fileName.localeCompare(b.fileName)) };
  }
}

/** Match ranges of a query in any text, for highlighting the open file. */
export function highlightRanges(text: string, query: string): Array<[number, number]> {
  const q = parseQuery(query);
  return rangesOf(text.toLowerCase(), [...q.phrases, ...q.terms]);
}
