import { locate } from "../fusion/source";
import { columnLocation } from "../fusion/weavespec";
import type { FusionBlock, FusionDocument, FusionTable } from "../fusion/types";
import { splitSentences } from "../rules/extract";
import { diffSequences, similarity, wordDiff, type Segment } from "./textdiff";

/**
 * The structured difference of two revisions of one file, as WeaveSync reads them. Text is compared statement by statement,
 * tables column by column and row by row. Nothing here reads storage or the clock.
 */

export type UnitKind = "heading" | "paragraph" | "statement" | "step" | "field";

export interface Unit {
  kind: UnitKind;
  text: string;
  /** The WeaveSpec source location string of the block the unit came from. */
  location: string;
}

export interface UnitChange {
  status: "same" | "added" | "removed" | "changed";
  old?: Unit;
  new?: Unit;
  /** For a changed unit: the words that stay, go and arrive. */
  segments?: Segment[];
  similarity?: number;
}

export interface TableCellChange {
  rowKey: string;
  /** The cell in the original and in the revision (A1 or R1C1 notation, or a JSON path). */
  oldRef?: string;
  newRef?: string;
  column: string;
  from: string | null;
  to: string | null;
}

export interface TableChange {
  title: string;
  /** Where the table is in each revision: absent on the side where it is not. */
  oldLocation?: string;
  newLocation?: string;
  location: string;
  status: "same" | "added" | "removed" | "changed";
  columnsAdded: string[];
  columnsRemoved: string[];
  /** The Source_Reference of each added column (into the revision) and each removed column (into the original). */
  columnRefs: Record<string, { oldRef?: string; newRef?: string }>;
  typeChanges: Array<{ column: string; from: string; to: string }>;
  rowsAdded: number;
  rowsRemoved: number;
  rowsChanged: number;
  cells: TableCellChange[];
  cellsTruncated: boolean;
}

export interface DocumentDiff {
  /** The bytes of both revisions have the same SHA-256. */
  identical: boolean;
  /** The structure fingerprints are equal: the same block kinds and table headers. */
  sameStructure: boolean;
  approximate: boolean;
  units: UnitChange[];
  tables: TableChange[];
  counts: { added: number; removed: number; changed: number; same: number; tablesChanged: number };
}

const PAIR_THRESHOLD = 0.4;
const MAX_CELL_CHANGES = 200;

/** The statements of a document in reading order. Prose is split into sentences so one edited sentence is one change. */
export function unitsOf(doc: FusionDocument): Unit[] {
  const out: Unit[] = [];
  const add = (kind: UnitKind, text: string, location: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (t !== "") out.push({ kind, text: t, location });
  };
  for (const b of doc.blocks) {
    const location = locate(b.source);
    switch (b.kind) {
      case "heading":
        add("heading", b.text, location);
        break;
      case "paragraph":
        for (const s of splitSentences(b.text)) add("paragraph", s, location);
        break;
      case "statement":
        for (const s of splitSentences(b.text)) add("statement", s, location);
        break;
      case "procedure":
        for (const s of b.steps) add("step", `${s.number}. ${s.text}`, `${location} step ${s.number}`);
        break;
      case "field":
        add("field", `${b.label}: ${b.value ?? ""}`, location);
        break;
      case "table":
        break;
    }
  }
  return out;
}

function pairRun(removed: Unit[], added: Unit[]): UnitChange[] {
  const out: UnitChange[] = [];
  const taken = new Set<number>();
  for (const r of removed) {
    let best = -1;
    let bestScore = PAIR_THRESHOLD;
    added.forEach((a, i) => {
      if (taken.has(i) || a.kind !== r.kind) return;
      const s = similarity(r.text, a.text);
      if (s >= bestScore) {
        best = i;
        bestScore = s;
      }
    });
    if (best >= 0) {
      taken.add(best);
      const a = added[best] as Unit;
      out.push({ status: "changed", old: r, new: a, segments: wordDiff(r.text, a.text), similarity: bestScore });
    } else out.push({ status: "removed", old: r });
  }
  added.forEach((a, i) => {
    if (!taken.has(i)) out.push({ status: "added", new: a });
  });
  return out;
}

function tableOf(b: FusionBlock): FusionTable | null {
  return b.kind === "table" ? b.table : null;
}

function cellText(raw: string | null | undefined): string {
  return (raw ?? "").trim();
}

function diffTable(a: FusionTable, b: FusionTable): TableChange {
  const colsA = a.columns.map((c) => c.name);
  const colsB = b.columns.map((c) => c.name);
  const columnsAdded = colsB.filter((c) => !colsA.includes(c));
  const columnsRemoved = colsA.filter((c) => !colsB.includes(c));
  const typeChanges = a.columns.flatMap((c) => {
    const other = b.columns.find((x) => x.name === c.name);
    return other && other.type !== c.type ? [{ column: c.name, from: c.type, to: other.type }] : [];
  });
  const shared = colsA.filter((c) => colsB.includes(c));
  const keyOf = (t: FusionTable): Array<string> | null => {
    const first = t.columns[0];
    if (!first) return null;
    const keys = t.rows.map((r) => cellText(r[0]?.raw));
    return keys.every((k) => k !== "") && new Set(keys).size === keys.length ? keys : null;
  };
  const keysA = keyOf(a);
  const keysB = keyOf(b);
  // Rows are matched by the first column when it is a key in both revisions, otherwise by position.
  const byKey = keysA !== null && keysB !== null && colsA[0] === colsB[0];
  const rowA = new Map<string, FusionTable["rows"][number]>();
  const rowB = new Map<string, FusionTable["rows"][number]>();
  a.rows.forEach((r, i) => rowA.set(byKey ? (keysA as string[])[i] as string : String(i + 1), r));
  b.rows.forEach((r, i) => rowB.set(byKey ? (keysB as string[])[i] as string : String(i + 1), r));
  let rowsAdded = 0;
  let rowsRemoved = 0;
  let rowsChanged = 0;
  const cells: TableCellChange[] = [];
  let truncated = false;
  for (const [k, ra] of rowA) {
    const rb = rowB.get(k);
    if (!rb) {
      rowsRemoved++;
      continue;
    }
    let changed = false;
    for (const col of shared) {
      const from = cellText(ra[colsA.indexOf(col)]?.raw);
      const to = cellText(rb[colsB.indexOf(col)]?.raw);
      if (from !== to) {
        changed = true;
        if (cells.length < MAX_CELL_CHANGES) cells.push({ rowKey: k, column: col, from: from === "" ? null : from, to: to === "" ? null : to, oldRef: ra[colsA.indexOf(col)]?.ref ?? "", newRef: rb[colsB.indexOf(col)]?.ref ?? "" });
        else truncated = true;
      }
    }
    if (changed) rowsChanged++;
  }
  for (const k of rowB.keys()) if (!rowA.has(k)) rowsAdded++;
  const same = columnsAdded.length + columnsRemoved.length + typeChanges.length + rowsAdded + rowsRemoved + rowsChanged === 0;
  const columnRefs: TableChange["columnRefs"] = {};
  for (const c of columnsAdded) columnRefs[c] = { newRef: columnLocation(b, colsB.indexOf(c)) };
  for (const c of columnsRemoved) columnRefs[c] = { oldRef: columnLocation(a, colsA.indexOf(c)) };
  return { title: b.title, location: locate(b.source), oldLocation: locate(a.source), newLocation: locate(b.source), status: same ? "same" : "changed", columnsAdded, columnsRemoved, columnRefs, typeChanges, rowsAdded, rowsRemoved, rowsChanged, cells, cellsTruncated: truncated };
}

export function diffDocuments(oldDoc: FusionDocument, newDoc: FusionDocument): DocumentDiff {
  const a = unitsOf(oldDoc);
  const b = unitsOf(newDoc);
  const script = diffSequences(a, b, (u) => `${u.kind}|${u.text}`);
  const units: UnitChange[] = [];
  let run: { removed: Unit[]; added: Unit[] } = { removed: [], added: [] };
  const flush = () => {
    if (run.removed.length > 0 || run.added.length > 0) units.push(...pairRun(run.removed, run.added));
    run = { removed: [], added: [] };
  };
  for (const e of script.edits) {
    if (e.op === "same") {
      flush();
      units.push({ status: "same", old: e.a, new: e.b });
    } else if (e.op === "remove") run.removed.push(e.a);
    else run.added.push(e.b);
  }
  flush();

  const tablesA = oldDoc.blocks.map(tableOf).filter((t): t is FusionTable => t !== null);
  const tablesB = newDoc.blocks.map(tableOf).filter((t): t is FusionTable => t !== null);
  const tables: TableChange[] = [];
  const usedB = new Set<number>();
  for (const ta of tablesA) {
    // Tables are matched by title, then by the same column names in the same order.
    let j = tablesB.findIndex((tb, i) => !usedB.has(i) && tb.title === ta.title);
    if (j < 0) j = tablesB.findIndex((tb, i) => !usedB.has(i) && tb.columns.map((c) => c.name).join("\u0001") === ta.columns.map((c) => c.name).join("\u0001"));
    if (j < 0) {
      tables.push({ title: ta.title, location: locate(ta.source), oldLocation: locate(ta.source), status: "removed", columnsAdded: [], columnsRemoved: ta.columns.map((c) => c.name), columnRefs: Object.fromEntries(ta.columns.map((c, i) => [c.name, { oldRef: columnLocation(ta, i) }])), typeChanges: [], rowsAdded: 0, rowsRemoved: ta.rows.length, rowsChanged: 0, cells: [], cellsTruncated: false });
      continue;
    }
    usedB.add(j);
    tables.push(diffTable(ta, tablesB[j] as FusionTable));
  }
  tablesB.forEach((tb, i) => {
    if (!usedB.has(i)) tables.push({ title: tb.title, location: locate(tb.source), newLocation: locate(tb.source), status: "added", columnsAdded: tb.columns.map((c) => c.name), columnsRemoved: [], columnRefs: Object.fromEntries(tb.columns.map((c, i) => [c.name, { newRef: columnLocation(tb, i) }])), typeChanges: [], rowsAdded: tb.rows.length, rowsRemoved: 0, rowsChanged: 0, cells: [], cellsTruncated: false });
  });

  const count = (s: UnitChange["status"]) => units.filter((u) => u.status === s).length;
  return {
    identical: oldDoc.contentHash === newDoc.contentHash,
    sameStructure: oldDoc.structureFingerprint === newDoc.structureFingerprint,
    approximate: script.approximate,
    units,
    tables,
    counts: { added: count("added"), removed: count("removed"), changed: count("changed"), same: count("same"), tablesChanged: tables.filter((t) => t.status !== "same").length },
  };
}
