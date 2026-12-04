import { prepareRecord, type AllRecords, type RecordRow } from "../app/records";
import type { Value } from "../expression/evaluator";
import { locate } from "../fusion/source";
import type { FusionDocument, FusionTable } from "../fusion/types";
import { columnLocation } from "../fusion/weavespec";
import type { Entity, WeaveSpecDocument } from "../weavespec/schema";

/**
 * Starting records for a demo, read from the data tables of its spreadsheets and CSV files. The same record checks
 * as the generated application run on every row (`prepareRecord`): field types, unique keys, references and approved
 * constraint rules. A row that fails is skipped and reported, never stored half-valid.
 *
 * Only entities of data tables without a workflow are seeded. A record that belongs to a workflow has to be started
 * through the workflow engine, and a table found inside a prose document is an example on a form, not data.
 */

export interface SeedSource {
  revisionId: string;
  document: FusionDocument;
}

export interface SeededRecord {
  entityId: string;
  fields: Record<string, Value>;
}

export interface SeedReport {
  records: SeededRecord[];
  /** Records stored per entity name. */
  perEntity: Record<string, number>;
  /** Rows refused for a structural problem: a wrong type, a repeated key, or a reference to nothing. */
  skipped: Array<{ entity: string; row: number; message: string }>;
  /**
   * Stored rows that already break an approved rule as of `now`. They are kept, because a file holds history and a
   * rule that depends on the date (such as days since a service) cannot hold for old rows. The app applies the rule
   * to every change made from now on.
   */
  outsideRules: Array<{ entity: string; row: number; message: string }>;
}

const isDataTable = (t: FusionTable): boolean => t.source.kind === "sheet" || t.source.kind === "csv" || t.source.kind === "json";

function tableOf(entity: Entity, sources: readonly SeedSource[]): { table: FusionTable } | null {
  const ref = entity.sourceReferences[0];
  if (!ref) return null;
  const source = sources.find((s) => s.revisionId === ref.documentRevisionId);
  if (!source) return null;
  for (const block of source.document.blocks) {
    if (block.kind === "table" && isDataTable(block.table) && locate(block.table.source) === ref.location) return { table: block.table };
  }
  return null;
}

/**
 * The rows of the table an entity was built from, as field values by field name, with the source row number. Tables
 * found inside prose documents are included when asked: the scenario generator reads them as example requests, which
 * are never stored as records.
 */
export function sourceRows(entity: Entity, sources: readonly SeedSource[], options: { includeDocumentTables?: boolean } = {}): Array<{ row: number; revisionId: string; location: string; values: Record<string, string> }> {
  const ref = entity.sourceReferences[0];
  if (!ref) return [];
  const source = sources.find((s) => s.revisionId === ref.documentRevisionId);
  if (!source) return [];
  const table = source.document.blocks.find((b): b is Extract<typeof b, { kind: "table" }> => b.kind === "table" && (isDataTable(b.table) || options.includeDocumentTables === true) && locate(b.table.source) === ref.location)?.table;
  if (!table) return [];
  const columns = entity.fields.map((f) => ({ field: f, index: table.columns.findIndex((_, i) => columnLocation(table, i) === f.sourceReferences[0]?.location) }));
  return table.rows.map((cells, r) => {
    const values: Record<string, string> = {};
    for (const c of columns) if (c.index >= 0) values[c.field.name] = cells[c.index]?.raw ?? "";
    // A data table is numbered by its rows in the file. A table inside a document is numbered by its data rows, which is
    // what the trace's `row N` location and the explorer's highlight read.
    const data = isDataTable(table);
    const row = data ? (table.sourceRows[r] ?? r + 1) : r + 1;
    return { row, revisionId: ref.documentRevisionId, location: `${ref.location} row ${row}`, values };
  });
}

export function seedRecords(doc: WeaveSpecDocument, sources: readonly SeedSource[], now: string): SeedReport {
  const withWorkflow = new Set(doc.workflows.flatMap((w) => (w.entityId ? [w.entityId] : [])));
  const eligible = doc.entities.flatMap((entity) => {
    if (withWorkflow.has(entity.id)) return [];
    const found = tableOf(entity, sources);
    return found ? [{ entity, table: found.table }] : [];
  });
  const eligibleIds = new Set(eligible.map((e) => e.entity.id));

  // An entity is filled after the entities its foreign keys name, so a reference finds its target.
  const ordered: typeof eligible = [];
  const done = new Set<string>();
  let remaining = [...eligible];
  while (remaining.length > 0) {
    const ready = remaining.filter((e) => e.entity.fields.every((f) => !f.foreignKey || f.foreignKey.entityId === e.entity.id || !eligibleIds.has(f.foreignKey.entityId) || done.has(f.foreignKey.entityId)));
    const next = ready.length > 0 ? ready : remaining;
    for (const e of next) {
      ordered.push(e);
      done.add(e.entity.id);
    }
    remaining = remaining.filter((e) => !next.includes(e));
  }

  // Loading checks structure only. The same document with no rules is used for that, then each stored row is checked
  // against the approved rules for the report.
  const structural: WeaveSpecDocument = { ...doc, businessRules: [] };
  const stored: Record<string, RecordRow[]> = {};
  const report: SeedReport = { records: [], perEntity: {}, skipped: [], outsideRules: [] };
  for (const { entity, table } of ordered) {
    const columns = entity.fields.map((f) => {
      const location = f.sourceReferences[0]?.location;
      return { field: f, index: table.columns.findIndex((_, i) => columnLocation(table, i) === location) };
    });
    table.rows.forEach((cells, r) => {
      const input: Record<string, unknown> = {};
      for (const c of columns) if (c.index >= 0) input[c.field.name] = cells[c.index]?.raw ?? "";
      const all: AllRecords = stored;
      const row = table.sourceRows[r] ?? r + 1;
      const prepared = prepareRecord(structural, entity.id, input, { all, now });
      if (!prepared.ok) {
        report.skipped.push({ entity: entity.name, row, message: prepared.problems[0]?.message ?? "The row is not valid." });
        return;
      }
      const ruled = prepareRecord(doc, entity.id, input, { all, now });
      if (!ruled.ok) report.outsideRules.push({ entity: entity.name, row, message: ruled.problems[0]?.message ?? "The row breaks an approved rule." });
      (stored[entity.id] ??= []).push({ id: `seed-${entity.id}-${r}`, entityId: entity.id, fields: prepared.fields, createdAt: now });
      report.records.push({ entityId: entity.id, fields: prepared.fields });
      report.perEntity[entity.name] = (report.perEntity[entity.name] ?? 0) + 1;
    });
  }
  return report;
}
