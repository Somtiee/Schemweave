import { parseExpression } from "../expression/parser";
import { locate } from "../fusion/source";
import type { FusionBlock, FusionDocument, FusionTable } from "../fusion/types";
import { fieldIdentifier, referencedFields } from "../rules/compile";
import type { BusinessRule, Entity, Field, RuleHistoryEntry, SourceReference, WeaveSpecDocument } from "../weavespec/schema";

/**
 * WeaveTrace: from a selected entity, field, relationship or rule to where it came from. Pure. The caller loads the
 * stored extraction for each revision; a revision whose content is not available gives `excerpt unavailable`, and a
 * revision that the project does not know gives `unresolved`. Source references are never changed or removed here.
 */

export const EXCERPT_LIMIT = 500;

export type ElementKind = "entity" | "field" | "relationship" | "rule";
export interface ElementRef {
  kind: ElementKind;
  id: string;
}

export type SourceKind = "Worksheet and cell range" | "CSV row and column" | "PDF page and excerpt" | "DOCX paragraph and section" | "DOC paragraph and section" | "JSON path" | "Text line range" | "Unrecognized location";

export type Excerpt = { state: "ok"; text: string; truncated: boolean } | { state: "unavailable" };

export interface TraceEntry {
  reference: SourceReference;
  fileName: string | null;
  revision: "resolved" | "unresolved";
  sourceKind: SourceKind;
  excerpt: Excerpt;
}

export interface WorkflowRef {
  workflowId: string;
  workflowName: string;
  kind: "state" | "transition";
  id: string;
  label: string;
}

export interface TraceDetail {
  element: { kind: ElementKind; id: string; name: string };
  entries: TraceEntry[];
  extractionMethod: string;
  reviewStatus: string;
  entities: Array<{ id: string; name: string }>;
  workflowRefs: WorkflowRef[];
  history: RuleHistoryEntry[];
  confidence: { score: number; evidence: Array<{ signal: string; matched: string; weight: number }> } | null;
  sourceText: string | null;
}

/** Revision id to its stored extraction. `null` means the revision is known but its content is not stored. */
export type TraceSources = ReadonlyMap<string, FusionDocument | null>;

export function sourceKindOf(location: string): SourceKind {
  if (location.startsWith("sheet:")) return "Worksheet and cell range";
  if (location.startsWith("csv:")) return "CSV row and column";
  if (location.startsWith("pdf:")) return "PDF page and excerpt";
  if (location.startsWith("docx:")) return "DOCX paragraph and section";
  if (location.startsWith("doc:")) return "DOC paragraph and section";
  if (location.startsWith("json:")) return "JSON path";
  if (location.startsWith("lines:")) return "Text line range";
  return "Unrecognized location";
}

/** Text cut at 500 characters with a visible mark when it was cut (Requirements 16.2 and 23.3). */
export const clip = (text: string): { text: string; truncated: boolean } => (text.length > EXCERPT_LIMIT ? { text: `${text.slice(0, EXCERPT_LIMIT)}…`, truncated: true } : { text, truncated: false });

function lettersToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const cell = (row: FusionTable["rows"][number], i: number): string => (row[i]?.raw ?? "").trim();

function describeTable(t: FusionTable, onlyRow?: number): string {
  const header = t.columns.map((c) => c.name).join(" | ");
  if (onlyRow !== undefined) {
    const row = t.rows[onlyRow - 1];
    return row ? t.columns.map((c, i) => `${c.name}: ${cell(row, i)}`).join(" | ") : "";
  }
  const rows = t.rows.slice(0, 3).map((r) => t.columns.map((_, i) => cell(r, i)).join(" | "));
  return [header, ...rows].join("\n");
}

function column(t: FusionTable, index: number, first?: number, last?: number): string {
  const c = t.columns[index];
  if (!c) return "";
  const values: string[] = [];
  t.rows.forEach((r, k) => {
    const src = t.sourceRows[k] ?? k + 1;
    if ((first === undefined || src >= first) && (last === undefined || src <= last)) values.push(cell(r, index));
  });
  const shown = values.filter((v) => v !== "").slice(0, 8);
  return `${c.name}: ${shown.join(", ")}${values.length > shown.length ? ", …" : ""}`;
}

function blockText(b: FusionBlock): string {
  switch (b.kind) {
    case "heading":
    case "paragraph":
    case "statement":
      return b.text;
    case "procedure":
      return b.steps.map((s) => `${s.number}. ${s.text}`).join("\n");
    case "field":
      return `${b.label}: ${b.value ?? "(no value in the file)"}`;
    case "table":
      return describeTable(b.table);
  }
}

/** The values of the column a location names, without joining them into text. Null when it is not a column location. */
export function columnValuesFor(doc: FusionDocument, location: string, limit = 5): string[] | null {
  const tables = doc.blocks.filter((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table").map((b) => b.table);
  let table: FusionTable | undefined;
  let index = -1;
  let first: number | undefined;
  let last: number | undefined;
  const sheet = /^sheet:(.+)!([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(location);
  const csv = /^csv:R(\d+)C(\d+):R(\d+)C(\d+)$/.exec(location);
  if (sheet && sheet[2] === sheet[4]) {
    table = tables.find((t) => t.source.kind === "sheet" && t.source.sheet === sheet[1] && lettersToIndex(sheet[2] as string) < t.columns.length);
    index = lettersToIndex(sheet[2] as string);
    first = Number(sheet[3]);
    last = Number(sheet[5]);
  } else if (csv && csv[2] === csv[4]) {
    table = tables.find((t) => t.source.kind === "csv");
    index = Number(csv[2]) - 1;
    first = Number(csv[1]);
    last = Number(csv[3]);
  } else {
    const generic = /^(.*) column (\d+)$/.exec(location);
    if (!generic) return null;
    const found = doc.blocks.find((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table" && locate(b.source) === generic[1] && b.table.columns.length >= Number(generic[2]));
    table = found?.table;
    index = Number(generic[2]) - 1;
  }
  if (!table || index < 0 || index >= table.columns.length) return null;
  const out: string[] = [];
  table.rows.forEach((r, k) => {
    const src = table?.sourceRows[k] ?? k + 1;
    if ((first === undefined || src >= first) && (last === undefined || src <= last)) {
      const v = cell(r, index);
      if (v !== "") out.push(v);
    }
  });
  return out.slice(0, limit);
}

/** Reads the text at a location back from a stored extraction. Null when the location cannot be found. */
export function excerptFor(doc: FusionDocument, location: string): string | null {
  const tables = doc.blocks.filter((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table").map((b) => b.table);

  const sheet = /^sheet:(.+)!([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(location);
  if (sheet) {
    const [, name, c1, r1, c2, r2] = sheet as unknown as [string, string, string, string, string, string];
    const candidates = tables.filter((t) => t.source.kind === "sheet" && t.source.sheet === name);
    for (const t of candidates) {
      if (t.source.kind === "sheet" && t.source.range === `${c1}${r1}:${c2}${r2}`) return describeTable(t);
    }
    for (const t of candidates) {
      if (c1 === c2) {
        const idx = lettersToIndex(c1);
        if (idx < t.columns.length) return column(t, idx, Number(r1), Number(r2));
      }
    }
    return null;
  }

  const csv = /^csv:R(\d+)C(\d+)(?::R(\d+)C(\d+))?$/.exec(location);
  if (csv) {
    const t = tables.find((x) => x.source.kind === "csv");
    if (!t) return null;
    if (csv[3] === undefined) return describeTable(t);
    return column(t, Number(csv[2]) - 1, Number(csv[1]), Number(csv[3]));
  }

  // Everything else was produced by locate(), so an exact match on a block's own location finds it.
  const suffix = /^(.*) (row|step|column) (\d+)$/.exec(location);
  const base = suffix ? (suffix[1] as string) : location;
  const n = suffix ? Number(suffix[3]) : 0;
  const kind = suffix ? (suffix[2] as string) : "";
  for (const b of doc.blocks) {
    if (locate(b.source) !== base) continue;
    if (b.kind === "table" && kind === "row") return describeTable(b.table, n);
    if (b.kind === "table" && kind === "column") return column(b.table, n - 1);
    if (b.kind === "procedure" && kind === "step") {
      const cur = b.steps[n - 1] ?? b.steps.find((s) => s.number === n);
      const prev = b.steps[(b.steps.indexOf(cur as never) as number) - 1];
      if (cur) return prev ? `${prev.number}. ${prev.text}\n${cur.number}. ${cur.text}` : `${cur.number}. ${cur.text}`;
    }
    if (kind === "") return blockText(b);
  }
  // A JSON table column is named `json:$ column 2`; the generic path above already handles it.
  return null;
}

function revisionName(doc: WeaveSpecDocument, revisionId: string): string | null {
  const revision = doc.documentRevisions.find((r) => r.id === revisionId);
  if (!revision) return null;
  return doc.importedDocuments.find((d) => d.id === revision.importedDocumentId)?.fileName ?? null;
}

export function traceEntry(doc: WeaveSpecDocument, sources: TraceSources, reference: SourceReference): TraceEntry {
  const known = doc.documentRevisions.some((r) => r.id === reference.documentRevisionId);
  const base = { reference, fileName: revisionName(doc, reference.documentRevisionId), sourceKind: sourceKindOf(reference.location) };
  if (!known) return { ...base, revision: "unresolved", excerpt: { state: "unavailable" } };
  const fusion = sources.get(reference.documentRevisionId) ?? null;
  if (!fusion) return { ...base, revision: "resolved", excerpt: { state: "unavailable" } };
  const text = excerptFor(fusion, reference.location);
  if (text === null || text === "") return { ...base, revision: "resolved", excerpt: { state: "unavailable" } };
  return { ...base, revision: "resolved", excerpt: { state: "ok", ...clip(text) } };
}

function methodFor(refs: SourceReference[], kind: ElementKind): string {
  if (refs.length === 0) return "No extraction method is recorded. The element was created by hand.";
  const k = sourceKindOf((refs[0] as SourceReference).location);
  const how =
    k === "Worksheet and cell range" || k === "CSV row and column" || k === "JSON path"
      ? "table read by WeaveFusion; the type, key and constraints were inferred by WeaveSchema from the column values"
      : "table found in the text of a document by WeaveFusion";
  if (kind === "relationship") return "Overlap of distinct values between two columns, found by WeaveSchema and accepted by a person.";
  return `Spreadsheet or document ${how}.`;
}

function entitiesOfRule(doc: WeaveSpecDocument, rule: BusinessRule): Entity[] {
  if (rule.details?.entityId) {
    const e = doc.entities.find((x) => x.id === rule.details?.entityId);
    return e ? [e] : [];
  }
  const parsed = parseExpression(rule.expression);
  if (!parsed.ok) return [];
  const names = new Set(referencedFields(parsed.ast).filter((r) => r.qualifier === undefined).map((r) => r.name.toLowerCase()));
  return doc.entities.filter((e) => e.fields.some((f) => names.has(fieldIdentifier(f.name).toLowerCase())));
}

function workflowRefsFor(doc: WeaveSpecDocument, entity: ElementRef, subject: { identifiers: string[]; labels: string[]; entityIds: string[] }): WorkflowRef[] {
  const out: WorkflowRef[] = [];
  const labels = subject.labels.map((l) => l.trim().toLowerCase()).filter(Boolean);
  for (const w of doc.workflows) {
    for (const s of w.states) {
      if (labels.includes(s.label.trim().toLowerCase()) || labels.includes(s.id.toLowerCase())) out.push({ workflowId: w.id, workflowName: w.name, kind: "state", id: s.id, label: s.label });
    }
    for (const t of w.transitions) {
      let hit = false;
      if (t.guard) {
        const parsed = parseExpression(t.guard);
        if (parsed.ok) hit = referencedFields(parsed.ast).some((r) => subject.identifiers.includes(r.name.toLowerCase()));
      }
      for (const a of t.actions) if (typeof a.params.entityId === "string" && subject.entityIds.includes(a.params.entityId)) hit = true;
      if (hit) out.push({ workflowId: w.id, workflowName: w.name, kind: "transition", id: t.id, label: t.label ?? t.event });
    }
  }
  void entity;
  return out;
}

export function traceElement(doc: WeaveSpecDocument, sources: TraceSources, ref: ElementRef): TraceDetail | null {
  const base = (refs: SourceReference[]) => refs.map((r) => traceEntry(doc, sources, r));
  if (ref.kind === "entity") {
    const e = doc.entities.find((x) => x.id === ref.id);
    if (!e) return null;
    const related = doc.relationships.filter((r) => r.fromEntityId === e.id || r.toEntityId === e.id).flatMap((r) => [r.fromEntityId, r.toEntityId]);
    const ids = [...new Set([e.id, ...related])];
    return {
      element: { kind: "entity", id: e.id, name: e.name },
      entries: base(e.sourceReferences),
      extractionMethod: methodFor(e.sourceReferences, "entity"),
      reviewStatus: e.sourceReferences.length > 0 ? "accepted into the draft" : "created by hand",
      entities: doc.entities.filter((x) => ids.includes(x.id)).map((x) => ({ id: x.id, name: x.name })),
      workflowRefs: workflowRefsFor(doc, ref, { identifiers: [], labels: [], entityIds: [e.id] }),
      history: [],
      confidence: null,
      sourceText: null,
    };
  }
  if (ref.kind === "field") {
    for (const e of doc.entities) {
      const f: Field | undefined = e.fields.find((x) => x.id === ref.id);
      if (!f) continue;
      return {
        element: { kind: "field", id: f.id, name: `${e.name}.${f.name}` },
        entries: base(f.sourceReferences),
        extractionMethod: methodFor(f.sourceReferences, "field"),
        reviewStatus: f.sourceReferences.length > 0 ? "accepted into the draft" : "created by hand",
        entities: [{ id: e.id, name: e.name }],
        workflowRefs: workflowRefsFor(doc, ref, { identifiers: [fieldIdentifier(f.name).toLowerCase()], labels: [], entityIds: [] }),
        history: [],
        confidence: null,
        sourceText: null,
      };
    }
    return null;
  }
  if (ref.kind === "relationship") {
    const r = doc.relationships.find((x) => x.id === ref.id);
    if (!r) return null;
    const from = doc.entities.find((e) => e.id === r.fromEntityId);
    const to = doc.entities.find((e) => e.id === r.toEntityId);
    return {
      element: { kind: "relationship", id: r.id, name: `${from?.name ?? r.fromEntityId} ${r.cardinality} ${to?.name ?? r.toEntityId}` },
      entries: base(r.sourceReferences),
      extractionMethod: methodFor(r.sourceReferences, "relationship"),
      reviewStatus: r.sourceReferences.length > 0 ? "accepted into the draft" : "created by hand",
      entities: [from, to].filter((e): e is Entity => !!e).map((e) => ({ id: e.id, name: e.name })),
      workflowRefs: [],
      history: [],
      confidence: null,
      sourceText: null,
    };
  }
  const rule = doc.businessRules.find((x) => x.id === ref.id);
  if (!rule) return null;
  const entities = entitiesOfRule(doc, rule);
  const parsed = parseExpression(rule.expression);
  const identifiers = parsed.ok ? referencedFields(parsed.ast).filter((r) => r.qualifier === undefined).map((r) => r.name.toLowerCase()) : [];
  return {
    element: { kind: "rule", id: rule.id, name: rule.details?.sourceText ? rule.details.sourceText.slice(0, 80) : rule.expression },
    entries: base(rule.sourceReferences),
    extractionMethod: rule.details?.extractionMethod ?? (rule.manualAuthorship ? "written by hand" : "No extraction method is recorded."),
    reviewStatus: rule.status,
    entities: entities.map((e) => ({ id: e.id, name: e.name })),
    workflowRefs: workflowRefsFor(doc, ref, { identifiers, labels: [rule.details?.actionValue ?? "", rule.details?.value ?? ""], entityIds: entities.map((e) => e.id) }),
    history: rule.history ?? [],
    confidence: rule.details?.confidence ?? null,
    sourceText: rule.details?.sourceText ?? null,
  };
}

/** Every element that can be selected, in a stable order, for the inspector's list. */
export function listElements(doc: WeaveSpecDocument): Array<ElementRef & { name: string; group: string; sources: number }> {
  const out: Array<ElementRef & { name: string; group: string; sources: number }> = [];
  for (const e of doc.entities) {
    out.push({ kind: "entity", id: e.id, name: e.name, group: "Entities", sources: e.sourceReferences.length });
    for (const f of e.fields) out.push({ kind: "field", id: f.id, name: `${e.name}.${f.name}`, group: "Fields", sources: f.sourceReferences.length });
  }
  for (const r of doc.relationships) {
    const from = doc.entities.find((e) => e.id === r.fromEntityId)?.name ?? r.fromEntityId;
    const to = doc.entities.find((e) => e.id === r.toEntityId)?.name ?? r.toEntityId;
    out.push({ kind: "relationship", id: r.id, name: `${from} to ${to}`, group: "Relationships", sources: r.sourceReferences.length });
  }
  for (const r of doc.businessRules) out.push({ kind: "rule", id: r.id, name: r.details?.sourceText?.slice(0, 80) ?? r.expression, group: "Rules", sources: r.sourceReferences.length });
  return out;
}

/** The first values of a field's source column, for the data preview in the field inspector. */
export function previewValues(doc: WeaveSpecDocument, sources: TraceSources, field: Field, limit = 5): string[] {
  void doc;
  for (const ref of field.sourceReferences) {
    const fusion = sources.get(ref.documentRevisionId);
    if (!fusion) continue;
    const values = columnValuesFor(fusion, ref.location, limit);
    if (values && values.length > 0) return values;
  }
  return [];
}
