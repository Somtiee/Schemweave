import { stableId, words } from "../schema/ids";
import type { AppPage, DashboardDefinition, DashboardWidget, Entity, FormDefinition, TableDefinition, WeaveSpecDocument } from "../weavespec/schema";
import { isFlowWorkflow } from "../flow/analyze";
import type { Accent } from "./themes";

/**
 * Turns any WeaveSpec into the description of an application: its pages, navigation, forms, tables and dashboards.
 * Nothing here knows a business domain. Entities, fields, workflows and roles come from the model; what the model
 * leaves out (forms, tables, dashboards, pages) is derived from its shape, so every valid model yields an application.
 */

export const NUMERIC_TYPES = new Set(["integer", "decimal", "currency"]);
export const MAX_DEFAULT_COLUMNS = 6;
export const DEFAULT_PAGE_SIZE = 10;

export interface ResolvedPage {
  page: AppPage;
  entity: Entity | null;
  form: FormDefinition | null;
  table: TableDefinition | null;
  dashboard: DashboardDefinition | null;
}

export interface ResolvedApp {
  name: string;
  tagline: string;
  logoText: string;
  accent: Accent;
  density: "comfortable" | "compact";
  navigation: "sidebar" | "top";
  pages: ResolvedPage[];
  /** True when the model has no explicit pages and everything was derived. */
  derived: boolean;
}

const unique = (taken: Set<string>, id: string): string => {
  let out = id;
  for (let n = 1; taken.has(out); n++) out = stableId(id.split("-")[0] ?? "x", id, n);
  taken.add(out);
  return out;
};

export function allIds(doc: WeaveSpecDocument): Set<string> {
  const ids = new Set<string>([doc.workspaceMeta.id]);
  const add = (x: { id: string }) => ids.add(x.id);
  doc.importedDocuments.forEach(add);
  doc.documentRevisions.forEach(add);
  doc.entities.forEach((e) => {
    add(e);
    e.fields.forEach(add);
  });
  doc.relationships.forEach(add);
  doc.businessRules.forEach(add);
  doc.roles.forEach(add);
  doc.workflows.forEach((w) => {
    add(w);
    w.states.forEach(add);
    w.transitions.forEach(add);
  });
  doc.formDefinitions.forEach(add);
  doc.tableDefinitions.forEach(add);
  doc.dashboardDefinitions.forEach((d) => {
    add(d);
    d.widgets.forEach(add);
  });
  doc.applicationVersions.forEach(add);
  doc.simulationScenarios.forEach((s) => {
    add(s);
    s.assertions.forEach(add);
  });
  doc.auditEvents.forEach(add);
  doc.appConfig?.pages.forEach((p) => {
    add(p);
    p.blocks?.forEach((b) => {
      add(b);
      if (b.kind === "metric") add(b.widget);
    });
  });
  return ids;
}

export const isNumeric = (type: string): boolean => NUMERIC_TYPES.has(type);

/** The field that names a record to a person: the first text field that is not the key, else the key. */
export function labelField(entity: Entity): Entity["fields"][number] | undefined {
  return entity.fields.find((f) => !f.isPrimaryKey && f.fieldType === "string") ?? entity.fields.find((f) => f.isPrimaryKey) ?? entity.fields[0];
}

export function defaultForm(entity: Entity, id: string): FormDefinition {
  return { id, entityId: entity.id, inputs: entity.fields.map((f, i) => ({ fieldId: f.id, order: i })) };
}

export function defaultTable(entity: Entity, id: string): TableDefinition {
  return { id, entityId: entity.id, columns: entity.fields.map((f, i) => ({ fieldId: f.id, visible: i < MAX_DEFAULT_COLUMNS, order: i })) };
}

/** Widgets that mean something for the shape of the model: counts, distributions of enumerations, workflow figures. */
export function defaultWidgets(doc: WeaveSpecDocument, taken: Set<string>): DashboardWidget[] {
  const out: DashboardWidget[] = [];
  const wid = (key: string) => unique(taken, stableId("wdg", key));
  for (const e of doc.entities) {
    out.push({ id: wid(`${e.id}:count`), kind: "recordCount", entityId: e.id });
    const status = e.fields.find((f) => f.fieldType === "enum");
    if (status) out.push({ id: wid(`${e.id}:dist`), kind: "statusDistribution", entityId: e.id, fieldId: status.id });
    const amount = e.fields.find((f) => !f.isPrimaryKey && isNumeric(f.fieldType));
    if (status && amount) out.push({ id: wid(`${e.id}:total`), kind: "groupedTotal", entityId: e.id, fieldId: amount.id, groupFieldId: status.id, aggregate: "sum" });
  }
  for (const w of doc.workflows) {
    if (!w.entityId || !isFlowWorkflow(w)) continue;
    out.push({ id: wid(`${w.id}:pending`), kind: "pending", entityId: w.entityId, workflowId: w.id });
    out.push({ id: wid(`${w.id}:completion`), kind: "completion", entityId: w.entityId, workflowId: w.id });
    out.push({ id: wid(`${w.id}:turnaround`), kind: "turnaround", entityId: w.entityId, workflowId: w.id });
  }
  return out.slice(0, 16);
}

export const flowWorkflows = (doc: WeaveSpecDocument) => doc.workflows.filter((w) => w.entityId !== undefined && isFlowWorkflow(w));

/**
 * Everything the application needs that the model does not state, as new definitions with deterministic ids.
 * `completeConfig` is idempotent: it adds only what is missing and never changes what exists.
 */
export function completeConfig(doc: WeaveSpecDocument): WeaveSpecDocument {
  const taken = allIds(doc);
  const forms = [...doc.formDefinitions];
  const tables = [...doc.tableDefinitions];
  const dashboards = [...doc.dashboardDefinitions];
  for (const e of doc.entities) {
    if (!forms.some((f) => f.entityId === e.id)) forms.push(defaultForm(e, unique(taken, stableId("form", e.id))));
    if (!tables.some((t) => t.entityId === e.id)) tables.push(defaultTable(e, unique(taken, stableId("table", e.id))));
  }
  const first = doc.entities[0];
  if (first && dashboards.length === 0) dashboards.push({ id: unique(taken, stableId("dash", first.id)), entityId: first.id, title: "Overview", widgets: defaultWidgets(doc, taken) });
  const pages: AppPage[] = [...(doc.appConfig?.pages ?? [])];
  if (pages.length === 0) {
    const dash = dashboards[0];
    if (dash) pages.push({ id: unique(taken, stableId("page", "overview")), title: "Overview", kind: "dashboard", dashboardId: dash.id, columns: 2 });
    for (const e of doc.entities) {
      const form = forms.find((f) => f.entityId === e.id);
      const table = tables.find((t) => t.entityId === e.id);
      pages.push({ id: unique(taken, stableId("page", e.id)), title: words(e.name).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ").slice(0, 60) || "Records", kind: "records", entityId: e.id, ...(form ? { formId: form.id } : {}), ...(table ? { tableId: table.id } : {}), layout: "table" });
    }
    if (flowWorkflows(doc).length > 0) pages.push({ id: unique(taken, stableId("page", "approvals")), title: "Approvals", kind: "approvals" });
    pages.push({ id: unique(taken, stableId("page", "activity")), title: "Activity", kind: "activity" });
    pages.push({ id: unique(taken, stableId("page", "reports")), title: "Reports", kind: "reports" });
  }
  return { ...doc, formDefinitions: forms, tableDefinitions: tables, dashboardDefinitions: dashboards, appConfig: { ...(doc.appConfig ?? {}), pages } };
}

/** The application for a model. Pure and total: any valid WeaveSpec resolves, with or without explicit configuration. */
export function resolveApp(doc: WeaveSpecDocument): ResolvedApp {
  const derived = (doc.appConfig?.pages.length ?? 0) === 0;
  const full = derived ? completeConfig(doc) : doc;
  const config = full.appConfig;
  const entity = (id: string | undefined) => (id ? (full.entities.find((e) => e.id === id) ?? null) : null);
  const pages = (config?.pages ?? []).map((page): ResolvedPage => {
    const e = entity(page.entityId);
    const form = e ? (full.formDefinitions.find((f) => f.id === page.formId) ?? full.formDefinitions.find((f) => f.entityId === e.id) ?? defaultForm(e, `derived-form-${e.id}`)) : null;
    const table = e ? (full.tableDefinitions.find((t) => t.id === page.tableId) ?? full.tableDefinitions.find((t) => t.entityId === e.id) ?? defaultTable(e, `derived-table-${e.id}`)) : null;
    const dashboard = page.kind === "dashboard" ? (full.dashboardDefinitions.find((d) => d.id === page.dashboardId) ?? full.dashboardDefinitions[0] ?? null) : null;
    return { page, entity: e, form, table, dashboard };
  });
  return {
    name: config?.name ?? doc.workspaceMeta.name,
    tagline: config?.tagline ?? "",
    logoText: config?.logoText ?? (doc.workspaceMeta.name.trim().slice(0, 2).toUpperCase() || "AP"),
    accent: config?.accent ?? "forest",
    density: config?.density ?? "comfortable",
    navigation: config?.navigation ?? "sidebar",
    pages,
    derived,
  };
}

export const pageVisibleTo = (rp: ResolvedPage, roleName: string): boolean => {
  const roles = rp.page.roles;
  return !roles || roles.length === 0 || roles.some((r) => r.trim().toLowerCase() === roleName.trim().toLowerCase());
};

/** Pages shown in the navigation for a role. Pages with `nav: false` stay reachable by link only. */
export const navPages = (app: ResolvedApp, roleName: string): ResolvedPage[] => app.pages.filter((p) => p.page.nav !== false && pageVisibleTo(p, roleName));

/** Form inputs of a definition in display order, with their fields. Fields the entity no longer has are dropped. */
export function orderedInputs(entity: Entity, form: FormDefinition): Array<{ field: Entity["fields"][number]; label: string; help?: string; hidden: boolean }> {
  return [...form.inputs]
    .sort((a, b) => a.order - b.order)
    .flatMap((input) => {
      const field = entity.fields.find((f) => f.id === input.fieldId);
      return field ? [{ field, label: input.label ?? field.name, ...(input.help ? { help: input.help } : {}), hidden: input.hidden === true }] : [];
    });
}

/** Table columns in display order. */
export function orderedColumns(entity: Entity, table: TableDefinition, visibleOnly = true): Array<{ field: Entity["fields"][number]; label: string; visible: boolean }> {
  return [...table.columns]
    .sort((a, b) => a.order - b.order)
    .flatMap((c) => {
      const field = entity.fields.find((f) => f.id === c.fieldId);
      return field && (!visibleOnly || c.visible) ? [{ field, label: c.label ?? field.name, visible: c.visible }] : [];
    });
}

export function workflowForEntity(doc: WeaveSpecDocument, entityId: string) {
  return flowWorkflows(doc).find((w) => w.entityId === entityId) ?? null;
}
