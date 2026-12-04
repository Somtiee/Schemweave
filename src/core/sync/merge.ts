import { allFindings } from "../guard/findings";
import { canonicalJson } from "../weavespec/serialize";
import { WeaveSpecDocumentSchema, type Entity, type WeaveSpecDocument } from "../weavespec/schema";
import { validate, type ValidationIssue } from "../weavespec/validate";

/**
 * Local three-way merge of two configurations that grew from one base (Phase 08A). Pure and deterministic.
 *
 * Elements are matched by their stable identifiers. For every element: if only one side changed it, that change is
 * taken; if both made the same change, it is taken once; if both changed it differently, or one changed what the other
 * deleted, it is a conflict and nothing is chosen for the person. Entities are merged field by field, so two people
 * adding different fields to one entity do not conflict. Document references and revisions are only ever added.
 *
 * This merges files or versions on one device. It is not real-time editing by several people.
 */

export type ElementKind = "entity" | "field" | "relationship" | "rule" | "role" | "workflow" | "form" | "table" | "dashboard" | "report" | "scenario" | "application" | "workspace";

export interface MergeConflict {
  id: string;
  kind: ElementKind;
  /** The element's name for people. */
  label: string;
  /** What happened on each side. */
  current: "changed" | "deleted" | "added";
  incoming: "changed" | "deleted" | "added";
  base: unknown;
  currentValue: unknown;
  incomingValue: unknown;
}

export type Resolution = { take: "current" } | { take: "incoming" } | { take: "manual"; value: unknown };

export interface MergePlan {
  conflicts: MergeConflict[];
  /** Changes taken without a question, for the summary. */
  automatic: Array<{ kind: ElementKind; label: string; from: "current" | "incoming" | "both"; change: "added" | "changed" | "deleted" }>;
}

export type MergeOutcome =
  | { ok: true; doc: WeaveSpecDocument; plan: MergePlan; warnings: ValidationIssue[] }
  | { ok: false; reason: "UNRESOLVED"; plan: MergePlan; unresolved: string[] }
  | { ok: false; reason: "INVALID"; plan: MergePlan; issues: ValidationIssue[] };

const same = (a: unknown, b: unknown): boolean => canonicalJson(a ?? null) === canonicalJson(b ?? null);
type WithId = { id: string };

const labelOf = (x: unknown): string => {
  const o = (x ?? {}) as Record<string, unknown>;
  return String(o.name ?? o.title ?? o.expression ?? o.id ?? "(unnamed)").slice(0, 80);
};

interface ListMerge<T> {
  items: T[];
  conflicts: MergeConflict[];
  automatic: MergePlan["automatic"];
}

/**
 * Merges one list of identified elements. `inner` merges two changed versions of one element further (entities by
 * field); when it returns null the element is a conflict as a whole.
 */
function mergeList<T extends WithId>(kind: ElementKind, base: readonly T[], current: readonly T[], incoming: readonly T[], prefix: string, inner?: (b: T, c: T, i: T) => ListMerge<T> | null): ListMerge<T> {
  const B = new Map(base.map((x) => [x.id, x]));
  const C = new Map(current.map((x) => [x.id, x]));
  const I = new Map(incoming.map((x) => [x.id, x]));
  const order = [...current.map((x) => x.id), ...incoming.map((x) => x.id).filter((id) => !C.has(id))];
  const items: T[] = [];
  const conflicts: MergeConflict[] = [];
  const automatic: MergePlan["automatic"] = [];
  for (const id of order) {
    const b = B.get(id);
    const c = C.get(id);
    const i = I.get(id);
    const key = `${prefix}${kind}:${id}`;
    if (c && i && same(c, i)) {
      items.push(c);
      if (!b) automatic.push({ kind, label: labelOf(c), from: "both", change: "added" });
      else if (!same(b, c)) automatic.push({ kind, label: labelOf(c), from: "both", change: "changed" });
      continue;
    }
    if (!b) {
      // Added on one side, or added differently on both.
      if (c && !i) items.push(c);
      else if (i && !c) {
        items.push(i);
        automatic.push({ kind, label: labelOf(i), from: "incoming", change: "added" });
      } else if (c && i) {
        conflicts.push({ id: key, kind, label: labelOf(c), current: "added", incoming: "added", base: null, currentValue: c, incomingValue: i });
        items.push(c);
      }
      continue;
    }
    const cChanged = !c || !same(b, c);
    const iChanged = !i || !same(b, i);
    if (!iChanged) {
      if (c) items.push(c);
      continue;
    }
    if (!cChanged) {
      if (i) {
        items.push(i);
        automatic.push({ kind, label: labelOf(i), from: "incoming", change: "changed" });
      } else automatic.push({ kind, label: labelOf(b), from: "incoming", change: "deleted" });
      continue;
    }
    // Both sides changed the element.
    if (c && i && inner) {
      const deeper = inner(b, c, i);
      if (deeper) {
        items.push(...deeper.items);
        conflicts.push(...deeper.conflicts);
        automatic.push(...deeper.automatic);
        continue;
      }
    }
    if (!c && !i) {
      automatic.push({ kind, label: labelOf(b), from: "both", change: "deleted" });
      continue;
    }
    conflicts.push({ id: key, kind, label: labelOf(c ?? i ?? b), current: c ? "changed" : "deleted", incoming: i ? "changed" : "deleted", base: b, currentValue: c ?? null, incomingValue: i ?? null });
    if (c) items.push(c);
  }
  return { items, conflicts, automatic };
}

/** Merges two changed versions of one entity: its own attributes as one element, its fields one by one. */
function mergeEntity(b: Entity, c: Entity, i: Entity): ListMerge<Entity> | null {
  const head = (e: Entity) => ({ ...e, fields: [] as Entity["fields"] });
  const conflicts: MergeConflict[] = [];
  const automatic: MergePlan["automatic"] = [];
  let attrs: Entity;
  if (same(head(c), head(i)) || !same(head(b), head(i))) {
    if (!same(head(c), head(i)) && !same(head(b), head(c))) {
      conflicts.push({ id: `entity:${c.id}:attributes`, kind: "entity", label: `${c.name} (name, keys or sources)`, current: "changed", incoming: "changed", base: head(b), currentValue: head(c), incomingValue: head(i) });
      attrs = head(c);
    } else attrs = same(head(b), head(c)) ? head(i) : head(c);
  } else attrs = head(c);
  const fields = mergeList("field", b.fields, c.fields, i.fields, `entity:${c.id}:`);
  conflicts.push(...fields.conflicts.map((x) => ({ ...x, label: `${c.name}.${x.label}` })));
  automatic.push(...fields.automatic.map((x) => ({ ...x, label: `${c.name}.${x.label}` })));
  return { items: [{ ...attrs, fields: fields.items }], conflicts, automatic };
}

const LISTS = [
  ["relationships", "relationship"],
  ["businessRules", "rule"],
  ["roles", "role"],
  ["workflows", "workflow"],
  ["formDefinitions", "form"],
  ["tableDefinitions", "table"],
  ["dashboardDefinitions", "dashboard"],
  ["simulationScenarios", "scenario"],
] as const;

/** Works out what merges by itself and what needs a decision. */
export function planMerge(base: WeaveSpecDocument, current: WeaveSpecDocument, incoming: WeaveSpecDocument): { plan: MergePlan; draft: WeaveSpecDocument } {
  const conflicts: MergeConflict[] = [];
  const automatic: MergePlan["automatic"] = [];
  const take = <T,>(m: ListMerge<T>) => {
    conflicts.push(...m.conflicts);
    automatic.push(...m.automatic);
    return m.items;
  };
  const draft: WeaveSpecDocument = structuredClone(current);
  draft.entities = take(mergeList<Entity>("entity", base.entities, current.entities, incoming.entities, "", mergeEntity));
  for (const [key, kind] of LISTS) (draft as unknown as Record<string, unknown>)[key] = take(mergeList(kind, (base[key] ?? []) as WithId[], (current[key] ?? []) as WithId[], (incoming[key] ?? []) as WithId[], ""));
  const reports = take(mergeList("report", base.reportLayouts ?? [], current.reportLayouts ?? [], incoming.reportLayouts ?? [], ""));
  if (reports.length > 0) draft.reportLayouts = reports;
  else delete draft.reportLayouts;

  // The application settings and the workspace name are single elements.
  for (const [key, kind] of [["appConfig", "application"], ["workspaceMeta", "workspace"]] as const) {
    const b = base[key];
    const c = current[key];
    const i = incoming[key];
    if (same(c, i) || same(b, i)) continue;
    if (same(b, c)) {
      (draft as unknown as Record<string, unknown>)[key] = i;
      automatic.push({ kind, label: kind === "application" ? "Application settings" : "Workspace name", from: "incoming", change: "changed" });
    } else conflicts.push({ id: `${kind}:settings`, kind, label: kind === "application" ? "Application settings" : "Workspace name", current: "changed", incoming: "changed", base: b ?? null, currentValue: c ?? null, incomingValue: i ?? null });
  }

  // Provenance is never lost: every document, revision and audit event of either side is kept.
  const union = <T extends WithId>(a: readonly T[], b: readonly T[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
  draft.importedDocuments = union(current.importedDocuments, incoming.importedDocuments);
  draft.documentRevisions = union(current.documentRevisions, incoming.documentRevisions);
  draft.applicationVersions = union(current.applicationVersions, incoming.applicationVersions);
  draft.auditEvents = union(current.auditEvents, incoming.auditEvents).sort((x, y) => x.timestamp.localeCompare(y.timestamp) || x.id.localeCompare(y.id));
  return { plan: { conflicts, automatic }, draft };
}

function setElement(doc: WeaveSpecDocument, c: MergeConflict, value: unknown): void {
  const [scope, ...rest] = c.id.split(":");
  const remove = value === null || value === undefined;
  if (c.kind === "application" || c.kind === "workspace") {
    const key = c.kind === "application" ? "appConfig" : "workspaceMeta";
    if (remove && key === "appConfig") delete doc.appConfig;
    else (doc as unknown as Record<string, unknown>)[key] = value;
    return;
  }
  if (scope === "entity" && rest[1] === "attributes") {
    const e = doc.entities.find((x) => x.id === rest[0]);
    if (e && !remove) Object.assign(e, { ...(value as Entity), fields: e.fields });
    return;
  }
  if (scope === "entity" && rest[1] === "field") {
    const e = doc.entities.find((x) => x.id === rest[0]);
    if (!e) return;
    const id = rest.slice(2).join(":");
    e.fields = e.fields.filter((f) => f.id !== id);
    if (!remove) e.fields.push(value as Entity["fields"][number]);
    return;
  }
  const key = c.kind === "entity" ? "entities" : c.kind === "report" ? "reportLayouts" : (LISTS.find(([, k]) => k === c.kind)?.[0] as string);
  const id = rest.join(":");
  const list = ((doc as unknown as Record<string, WithId[]>)[key] ?? []).filter((x) => x.id !== id);
  const at = ((doc as unknown as Record<string, WithId[]>)[key] ?? []).findIndex((x) => x.id === id);
  if (!remove) list.splice(at < 0 ? list.length : at, 0, value as WithId);
  (doc as unknown as Record<string, unknown>)[key] = list;
}

/**
 * Applies the person's decisions and validates the result. Every conflict needs a decision; a manual value must be a
 * valid element. The merged configuration is refused if the validator finds an error, and policy conflicts the merge
 * brought together are returned as warnings to look at.
 */
export function applyMerge(base: WeaveSpecDocument, current: WeaveSpecDocument, incoming: WeaveSpecDocument, decisions: Readonly<Record<string, Resolution>>): MergeOutcome {
  const { plan, draft } = planMerge(base, current, incoming);
  const unresolved = plan.conflicts.filter((c) => !decisions[c.id]).map((c) => c.id);
  if (unresolved.length > 0) return { ok: false, reason: "UNRESOLVED", plan, unresolved };
  const doc = structuredClone(draft);
  for (const c of plan.conflicts) {
    const d = decisions[c.id] as Resolution;
    setElement(doc, c, d.take === "current" ? c.currentValue : d.take === "incoming" ? c.incomingValue : d.value);
  }
  const parsed = WeaveSpecDocumentSchema.safeParse(doc);
  if (!parsed.success) return { ok: false, reason: "INVALID", plan, issues: parsed.error.issues.slice(0, 20).map((i) => ({ code: "SCHEMA_VIOLATION", severity: "error" as const, path: i.path.join("."), message: i.message })) };
  const result = validate(parsed.data);
  if (!result.valid) return { ok: false, reason: "INVALID", plan, issues: result.issues.filter((i) => i.severity === "error") };
  const warnings = allFindings(parsed.data).map((f) => f.issue).filter((i) => /POLICY_CONFLICT|CONFLICTING_THRESHOLD/.test(i.code));
  return { ok: true, doc: parsed.data, plan, warnings };
}
