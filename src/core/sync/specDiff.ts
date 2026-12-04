import { canonicalJson } from "../weavespec/serialize";
import type { Entity, Field, WeaveSpecDocument, Workflow } from "../weavespec/schema";

/**
 * The difference between two WeaveSpec documents, found by stable identifier, not by position or by name. It is the
 * one comparison behind the schema, rule, workflow and application-configuration views of a change, and behind the
 * comparison of two published versions. Pure and deterministic: the same two documents give the same list in the same order.
 */

export type ChangeArea = "entity" | "field" | "relationship" | "rule" | "role" | "workflow" | "state" | "transition" | "form" | "table" | "dashboard" | "page" | "branding" | "scenario";
export type ChangeOp = "added" | "removed" | "changed";

export interface SpecChange {
  area: ChangeArea;
  op: ChangeOp;
  id: string;
  /** Human label of the element, for example "Entity.Field". */
  label: string;
  /** What differs, one phrase each: "type: integer to decimal". */
  details: string[];
  /** The owner of the element (an entity for a field, a workflow for a state), when it has one. */
  parentId?: string;
}

export interface SpecDiff {
  changes: SpecChange[];
  counts: Record<ChangeArea, number>;
}

const AREAS: ChangeArea[] = ["entity", "field", "relationship", "rule", "role", "workflow", "state", "transition", "form", "table", "dashboard", "page", "branding", "scenario"];

const j = (v: unknown): string => (v === undefined ? "(none)" : typeof v === "string" ? v : canonicalJson(v).trim());
const same = (a: unknown, b: unknown): boolean => canonicalJson(a ?? null) === canonicalJson(b ?? null);

function compare<T extends { id: string }>(
  area: ChangeArea,
  a: readonly T[],
  b: readonly T[],
  label: (x: T) => string,
  details: (x: T, y: T) => string[],
  parentId?: (x: T) => string | undefined,
  out: SpecChange[] = [],
): SpecChange[] {
  const ma = new Map(a.map((x) => [x.id, x]));
  const mb = new Map(b.map((x) => [x.id, x]));
  for (const x of a) {
    const y = mb.get(x.id);
    const parent = parentId?.(x);
    if (!y) out.push({ area, op: "removed", id: x.id, label: label(x), details: [], ...(parent ? { parentId: parent } : {}) });
    else {
      const d = details(x, y);
      if (d.length > 0) out.push({ area, op: "changed", id: x.id, label: label(y), details: d, ...(parent ? { parentId: parent } : {}) });
    }
  }
  for (const y of b) if (!ma.has(y.id)) {
    const parent = parentId?.(y);
    out.push({ area, op: "added", id: y.id, label: label(y), details: [], ...(parent ? { parentId: parent } : {}) });
  }
  return out;
}

const field = (x: Field, y: Field): string[] => {
  const d: string[] = [];
  const check = (name: string, a: unknown, b: unknown) => {
    if (!same(a, b)) d.push(`${name}: ${j(a)} to ${j(b)}`);
  };
  check("name", x.name, y.name);
  check("type", x.fieldType, y.fieldType);
  check("primary key", x.isPrimaryKey, y.isPrimaryKey);
  check("required", x.required ?? false, y.required ?? false);
  check("unique", x.unique ?? false, y.unique ?? false);
  check("default", x.defaultValue, y.defaultValue);
  check("format", x.format, y.format);
  check("minimum", x.validation?.min, y.validation?.min);
  check("maximum", x.validation?.max, y.validation?.max);
  check("maximum length", x.validation?.maxLength, y.validation?.maxLength);
  check("values", x.enumValues, y.enumValues);
  check("points at", x.foreignKey, y.foreignKey);
  return d;
};

function workflowParts(a: Workflow[], b: Workflow[], out: SpecChange[]): void {
  const mb = new Map(b.map((w) => [w.id, w]));
  for (const x of a) {
    const y = mb.get(x.id);
    if (!y) continue;
    compare("state", x.states, y.states, (s) => `${x.name}: ${s.label}`, (p, q) => {
      const d: string[] = [];
      const check = (name: string, u: unknown, v: unknown) => {
        if (!same(u, v)) d.push(`${name}: ${j(u)} to ${j(v)}`);
      };
      check("label", p.label, q.label);
      check("role", p.role, q.role);
      check("kind", p.kind, q.kind);
      check("initial", p.isInitial, q.isInitial);
      check("final", p.isFinal, q.isFinal);
      check("visit limit", p.maxVisits, q.maxVisits);
      check("entry actions", p.entryActions, q.entryActions);
      return d;
    }, () => x.id, out);
    compare("transition", x.transitions, y.transitions, (t) => `${x.name}: ${t.label ?? t.event}`, (p, q) => {
      const d: string[] = [];
      const check = (name: string, u: unknown, v: unknown) => {
        if (!same(u, v)) d.push(`${name}: ${j(u)} to ${j(v)}`);
      };
      check("event", p.event, q.event);
      check("from", p.from, q.from);
      check("to", p.to, q.to);
      check("guard", p.guard, q.guard);
      check("rules", p.ruleIds, q.ruleIds);
      check("rule mode", p.ruleMode, q.ruleMode);
      check("priority", p.priority, q.priority);
      check("actions", p.actions, q.actions);
      return d;
    }, () => x.id, out);
  }
  // States and transitions of a whole added or removed workflow are described by the workflow itself.
}

export function diffSpecs(a: WeaveSpecDocument, b: WeaveSpecDocument): SpecDiff {
  const out: SpecChange[] = [];
  compare("entity", a.entities, b.entities, (e) => e.name, (x, y) => (x.name !== y.name ? [`name: ${x.name} to ${y.name}`] : []), undefined, out);
  const entityName = new Map([...a.entities, ...b.entities].map((e) => [e.id, e.name]));
  const bEntities = new Map(b.entities.map((e) => [e.id, e]));
  for (const ea of a.entities) {
    const eb = bEntities.get(ea.id);
    compare("field", ea.fields, eb?.fields ?? [], (f) => `${ea.name}.${f.name}`, field, () => ea.id, out);
  }
  for (const eb of b.entities) if (!a.entities.some((e) => e.id === eb.id)) {
    for (const f of eb.fields) out.push({ area: "field", op: "added", id: f.id, label: `${eb.name}.${f.name}`, details: [], parentId: eb.id });
  }
  compare("relationship", a.relationships, b.relationships, (r) => `${entityName.get(r.fromEntityId) ?? r.fromEntityId} to ${entityName.get(r.toEntityId) ?? r.toEntityId}`, (x, y) => {
    const d: string[] = [];
    if (x.cardinality !== y.cardinality) d.push(`cardinality: ${x.cardinality} to ${y.cardinality}`);
    if (x.fromEntityId !== y.fromEntityId || x.toEntityId !== y.toEntityId) d.push("endpoints changed");
    return d;
  }, undefined, out);
  compare("rule", a.businessRules, b.businessRules, (r) => r.expression, (x, y) => {
    const d: string[] = [];
    if (x.expression !== y.expression) d.push(`expression: ${x.expression} to ${y.expression}`);
    if (x.status !== y.status) d.push(`status: ${x.status} to ${y.status}`);
    return d;
  }, undefined, out);
  compare("role", a.roles, b.roles, (r) => r.name, (x, y) => {
    const d: string[] = [];
    if (x.name !== y.name) d.push(`name: ${x.name} to ${y.name}`);
    if (!same(x.access, y.access)) d.push(`access: ${j(x.access?.preset ?? "staff")} to ${j(y.access?.preset ?? "staff")}${same(x.access?.entities, y.access?.entities) ? "" : " (entity actions changed)"}`);
    return d;
  }, undefined, out);
  compare("workflow", a.workflows, b.workflows, (w) => w.name, (x, y) => {
    const d: string[] = [];
    if (x.name !== y.name) d.push(`name: ${x.name} to ${y.name}`);
    if (x.entityId !== y.entityId) d.push(`entity: ${j(x.entityId)} to ${j(y.entityId)}`);
    return d;
  }, undefined, out);
  workflowParts(a.workflows, b.workflows, out);
  const entityOf = (id: string) => entityName.get(id) ?? id;
  compare("form", a.formDefinitions, b.formDefinitions, (f) => `${entityOf(f.entityId)} form`, (x, y) => {
    const d: string[] = [];
    if (!same(x.inputs, y.inputs)) d.push("inputs changed (order, labels, help, hidden)");
    if (x.title !== y.title) d.push(`title: ${j(x.title)} to ${j(y.title)}`);
    if (x.submitLabel !== y.submitLabel) d.push(`button: ${j(x.submitLabel)} to ${j(y.submitLabel)}`);
    return d;
  }, undefined, out);
  compare("table", a.tableDefinitions, b.tableDefinitions, (t) => `${entityOf(t.entityId)} table`, (x, y) => {
    const d: string[] = [];
    if (!same(x.columns, y.columns)) d.push("columns changed (visibility, order, labels)");
    if (x.pageSize !== y.pageSize) d.push(`rows per page: ${j(x.pageSize)} to ${j(y.pageSize)}`);
    if (x.sortFieldId !== y.sortFieldId || x.sortDirection !== y.sortDirection) d.push("sort order changed");
    return d;
  }, undefined, out);
  compare("dashboard", a.dashboardDefinitions, b.dashboardDefinitions, (d) => d.title ?? `${entityOf(d.entityId)} dashboard`, (x, y) => {
    const d: string[] = [];
    if (x.title !== y.title) d.push(`title: ${j(x.title)} to ${j(y.title)}`);
    if (!same(x.widgets, y.widgets)) d.push(`metrics changed (${x.widgets.length} to ${y.widgets.length})`);
    return d;
  }, undefined, out);
  const pa = a.appConfig?.pages ?? [];
  const pb = b.appConfig?.pages ?? [];
  compare("page", pa, pb, (p) => p.title, (x, y) => {
    const d: string[] = [];
    for (const k of ["title", "kind", "layout", "nav", "columns"] as const) if (!same(x[k], y[k])) d.push(`${k}: ${j(x[k])} to ${j(y[k])}`);
    if (!same(x.roles, y.roles)) d.push(`visible to: ${j(x.roles ?? "everyone")} to ${j(y.roles ?? "everyone")}`);
    return d;
  }, undefined, out);
  const brand: string[] = [];
  for (const k of ["name", "tagline", "logoText", "accent", "density", "navigation"] as const) {
    if (!same(a.appConfig?.[k], b.appConfig?.[k])) brand.push(`${k}: ${j(a.appConfig?.[k])} to ${j(b.appConfig?.[k])}`);
  }
  if (brand.length > 0) out.push({ area: "branding", op: "changed", id: "branding", label: "Branding and theme", details: brand });
  compare("scenario", a.simulationScenarios, b.simulationScenarios, (s) => s.name ?? s.id, (x, y) => (same(x, y) ? [] : ["scenario changed"]), undefined, out);

  const counts = Object.fromEntries(AREAS.map((area) => [area, out.filter((c) => c.area === area).length])) as Record<ChangeArea, number>;
  return { changes: out, counts };
}

/** The entity a field belongs to, for a change that names a field. */
export const entityOfField = (doc: WeaveSpecDocument, fieldId: string): Entity | undefined => doc.entities.find((e) => e.fields.some((f) => f.id === fieldId));

export const isEmptyDiff = (d: SpecDiff): boolean => d.changes.length === 0;
