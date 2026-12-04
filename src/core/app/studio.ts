import { newIdIn } from "../schema/edit";
import { sameRole } from "../flow/kinds";
import type { FlowEditResult } from "../flow/edit";
import { widgetProblem } from "../insights/widgets";
import { ACCENTS, type AppConfig, type AppPage, type DashboardWidget, type RoleAccess, type WeaveSpecDocument } from "../weavespec/schema";
import { completeConfig } from "./resolve";
import type { Preset } from "./access";

/**
 * WeaveStudio edits: pure functions from one draft to the next. Every one starts from the complete configuration (what
 * the model leaves out is filled in first), so a person always edits something explicit. The storage layer validates
 * the result before saving it, so an invalid configuration is never stored.
 */

const refuse = (message: string, code = "SCHEMA_VIOLATION"): FlowEditResult => ({ ok: false, issues: [{ code, message }] });
const ok = (doc: WeaveSpecDocument, id?: string): FlowEditResult => ({ ok: true, doc, ...(id ? { id } : {}) });

const trimmed = (s: string, min: number, max: number, what: string): string | FlowEditResult => {
  const t = s.trim();
  return t.length < min || t.length > max ? refuse(`${what} needs ${min === 1 ? "1" : min} to ${max} characters.`) : t;
};

function pagesOf(doc: WeaveSpecDocument): AppPage[] {
  return doc.appConfig?.pages ?? [];
}

function withConfig(doc: WeaveSpecDocument, change: (full: WeaveSpecDocument, config: AppConfig) => WeaveSpecDocument | FlowEditResult): FlowEditResult {
  const full = completeConfig(doc);
  const next = change(full, structuredClone(full.appConfig as AppConfig));
  return "ok" in next ? next : ok(next);
}

/** Moves an item one place in an ordered list, then renumbers `order` from zero. */
function reorder<T extends { order: number }>(items: T[], index: number, dir: -1 | 1): T[] | null {
  const sorted = [...items].sort((a, b) => a.order - b.order);
  const to = index + dir;
  if (index < 0 || to < 0 || to >= sorted.length) return null;
  const [moved] = sorted.splice(index, 1);
  sorted.splice(to, 0, moved as T);
  return sorted.map((x, i) => ({ ...x, order: i }));
}

// ---------- generation, pages and navigation ----------

/** Writes the derived forms, tables, dashboard and pages into the draft so they can be edited. Idempotent. */
export function generateApp(doc: WeaveSpecDocument): FlowEditResult {
  if (doc.entities.length === 0) return refuse("Add at least one entity before generating an application.");
  return ok(completeConfig(doc));
}

export function addPage(doc: WeaveSpecDocument, input: { kind: AppPage["kind"]; title: string; entityId?: string }): FlowEditResult {
  const title = trimmed(input.title, 1, 60, "A page title");
  if (typeof title !== "string") return title;
  if (input.kind === "records" && !input.entityId) return refuse("Choose the entity this page lists.");
  if (input.entityId && !doc.entities.some((e) => e.id === input.entityId)) return refuse("The entity no longer exists.");
  if (pagesOf(doc).some((p) => p.title.trim().toLowerCase() === title.toLowerCase())) return refuse(`A page titled "${title}" already exists.`);
  let id = "";
  const r = withConfig(doc, (full, config) => {
    id = newIdIn(full, "page", `${input.kind}:${title}`);
    const form = input.entityId ? full.formDefinitions.find((f) => f.entityId === input.entityId) : undefined;
    const table = input.entityId ? full.tableDefinitions.find((t) => t.entityId === input.entityId) : undefined;
    const dash = full.dashboardDefinitions[0];
    const page: AppPage = {
      id,
      title,
      kind: input.kind,
      ...(input.kind === "records" && input.entityId ? { entityId: input.entityId, ...(form ? { formId: form.id } : {}), ...(table ? { tableId: table.id } : {}), layout: "table" as const } : {}),
      ...(input.kind === "dashboard" && dash ? { dashboardId: dash.id, columns: 2 } : {}),
    };
    return { ...full, appConfig: { ...config, pages: [...config.pages, page] } };
  });
  return r.ok ? { ...r, id } : r;
}

export function removePage(doc: WeaveSpecDocument, pageId: string): FlowEditResult {
  const pages = pagesOf(completeConfig(doc));
  if (!pages.some((p) => p.id === pageId)) return refuse("The page no longer exists.");
  if (pages.length <= 1) return refuse("An application needs at least one page.");
  return withConfig(doc, (full, config) => ({ ...full, appConfig: { ...config, pages: config.pages.filter((p) => p.id !== pageId) } }));
}

export interface PagePatch {
  title?: string;
  layout?: "table" | "cards";
  columns?: 1 | 2 | 3;
  nav?: boolean;
  roles?: string[] | null;
  formId?: string;
  tableId?: string;
  dashboardId?: string;
}

export function updatePage(doc: WeaveSpecDocument, pageId: string, patch: PagePatch): FlowEditResult {
  let title: string | undefined;
  if (patch.title !== undefined) {
    const t = trimmed(patch.title, 1, 60, "A page title");
    if (typeof t !== "string") return t;
    title = t;
    if (pagesOf(doc).some((p) => p.id !== pageId && p.title.trim().toLowerCase() === t.toLowerCase())) return refuse(`A page titled "${t}" already exists.`);
  }
  return withConfig(doc, (full, config) => {
    const i = config.pages.findIndex((p) => p.id === pageId);
    const page = config.pages[i];
    if (!page) return refuse("The page no longer exists.");
    if (patch.formId !== undefined && !full.formDefinitions.some((f) => f.id === patch.formId && f.entityId === page.entityId)) return refuse("That form does not belong to this page's entity.");
    if (patch.tableId !== undefined && !full.tableDefinitions.some((t) => t.id === patch.tableId && t.entityId === page.entityId)) return refuse("That table does not belong to this page's entity.");
    if (patch.dashboardId !== undefined && !full.dashboardDefinitions.some((d) => d.id === patch.dashboardId)) return refuse("The dashboard no longer exists.");
    const next: AppPage = { ...page };
    if (title !== undefined) next.title = title;
    if (patch.layout !== undefined) next.layout = patch.layout;
    if (patch.columns !== undefined) next.columns = patch.columns;
    if (patch.nav !== undefined) next.nav = patch.nav;
    if (patch.formId !== undefined) next.formId = patch.formId;
    if (patch.tableId !== undefined) next.tableId = patch.tableId;
    if (patch.dashboardId !== undefined) next.dashboardId = patch.dashboardId;
    if (patch.roles !== undefined) {
      if (patch.roles === null || patch.roles.length === 0) delete next.roles;
      else next.roles = [...new Set(patch.roles)].slice(0, 20);
    }
    const pages = [...config.pages];
    pages[i] = next;
    return { ...full, appConfig: { ...config, pages } };
  });
}

export function movePage(doc: WeaveSpecDocument, pageId: string, dir: -1 | 1): FlowEditResult {
  return withConfig(doc, (full, config) => {
    const i = config.pages.findIndex((p) => p.id === pageId);
    const to = i + dir;
    if (i < 0) return refuse("The page no longer exists.");
    if (to < 0 || to >= config.pages.length) return refuse(dir < 0 ? "The page is already first." : "The page is already last.");
    const pages = [...config.pages];
    const [moved] = pages.splice(i, 1);
    pages.splice(to, 0, moved as AppPage);
    return { ...full, appConfig: { ...config, pages } };
  });
}

export interface BrandingPatch {
  name?: string | null;
  tagline?: string | null;
  logoText?: string | null;
  accent?: (typeof ACCENTS)[number];
  density?: "comfortable" | "compact";
  navigation?: "sidebar" | "top";
}

export function setBranding(doc: WeaveSpecDocument, patch: BrandingPatch): FlowEditResult {
  for (const [key, max] of [["name", 60], ["tagline", 120], ["logoText", 3]] as const) {
    const v = patch[key];
    if (typeof v === "string" && v.trim().length > max) return refuse(`The ${key === "logoText" ? "logo text" : key} has at most ${max} characters.`);
  }
  if (patch.accent !== undefined && !ACCENTS.includes(patch.accent)) return refuse("Choose one of the listed accent colors.");
  return withConfig(doc, (full, config) => {
    const next: AppConfig = { ...config };
    for (const key of ["name", "tagline", "logoText"] as const) {
      const v = patch[key];
      if (v === undefined) continue;
      if (v === null || v.trim() === "") delete next[key];
      else next[key] = v.trim();
    }
    if (patch.accent !== undefined) next.accent = patch.accent;
    if (patch.density !== undefined) next.density = patch.density;
    if (patch.navigation !== undefined) next.navigation = patch.navigation;
    return { ...full, appConfig: next };
  });
}

// ---------- forms ----------

export function updateForm(doc: WeaveSpecDocument, formId: string, patch: { title?: string | null; submitLabel?: string | null }): FlowEditResult {
  for (const [key, max] of [["title", 100], ["submitLabel", 40]] as const) {
    const v = patch[key];
    if (typeof v === "string" && v.trim().length > max) return refuse(`The ${key === "title" ? "form title" : "button label"} has at most ${max} characters.`);
  }
  return withConfig(doc, (full) => {
    const i = full.formDefinitions.findIndex((f) => f.id === formId);
    const form = full.formDefinitions[i];
    if (!form) return refuse("The form no longer exists.");
    const next = { ...form };
    for (const key of ["title", "submitLabel"] as const) {
      const v = patch[key];
      if (v === undefined) continue;
      if (v === null || v.trim() === "") delete next[key];
      else next[key] = v.trim();
    }
    const forms = [...full.formDefinitions];
    forms[i] = next;
    return { ...full, formDefinitions: forms };
  });
}

export interface InputPatch {
  label?: string | null;
  help?: string | null;
  hidden?: boolean;
}

export function updateFormInput(doc: WeaveSpecDocument, formId: string, fieldId: string, patch: InputPatch): FlowEditResult {
  if (typeof patch.label === "string" && patch.label.trim().length > 100) return refuse("A label has at most 100 characters.");
  if (typeof patch.help === "string" && patch.help.trim().length > 200) return refuse("Help text has at most 200 characters.");
  return withConfig(doc, (full) => {
    const fi = full.formDefinitions.findIndex((f) => f.id === formId);
    const form = full.formDefinitions[fi];
    if (!form) return refuse("The form no longer exists.");
    const entity = full.entities.find((e) => e.id === form.entityId);
    const field = entity?.fields.find((f) => f.id === fieldId);
    const ii = form.inputs.findIndex((x) => x.fieldId === fieldId);
    const input = form.inputs[ii];
    if (!entity || !field || !input) return refuse("The field is not an input of this form.");
    // A required field that is hidden and has no default could never be filled in, so no record could be saved.
    if (patch.hidden === true && field.required === true && field.defaultValue === undefined) {
      return refuse(`${field.name} is required and has no default value, so it cannot be hidden. Give it a default value or make it optional first.`);
    }
    const next = { ...input };
    if (patch.label !== undefined) {
      if (patch.label === null || patch.label.trim() === "") delete next.label;
      else next.label = patch.label.trim();
    }
    if (patch.help !== undefined) {
      if (patch.help === null || patch.help.trim() === "") delete next.help;
      else next.help = patch.help.trim();
    }
    if (patch.hidden !== undefined) {
      if (patch.hidden) next.hidden = true;
      else delete next.hidden;
    }
    const inputs = [...form.inputs];
    inputs[ii] = next;
    const forms = [...full.formDefinitions];
    forms[fi] = { ...form, inputs };
    return { ...full, formDefinitions: forms };
  });
}

export function moveFormInput(doc: WeaveSpecDocument, formId: string, fieldId: string, dir: -1 | 1): FlowEditResult {
  return withConfig(doc, (full) => {
    const fi = full.formDefinitions.findIndex((f) => f.id === formId);
    const form = full.formDefinitions[fi];
    if (!form) return refuse("The form no longer exists.");
    const sorted = [...form.inputs].sort((a, b) => a.order - b.order);
    const inputs = reorder(form.inputs, sorted.findIndex((x) => x.fieldId === fieldId), dir);
    if (!inputs) return refuse("The field cannot move further that way.");
    const forms = [...full.formDefinitions];
    forms[fi] = { ...form, inputs };
    return { ...full, formDefinitions: forms };
  });
}

// ---------- tables ----------

export interface TablePatch {
  pageSize?: number | null;
  sortFieldId?: string | null;
  sortDirection?: "asc" | "desc";
}

export function updateTable(doc: WeaveSpecDocument, tableId: string, patch: TablePatch): FlowEditResult {
  if (typeof patch.pageSize === "number" && (!Number.isInteger(patch.pageSize) || patch.pageSize < 5 || patch.pageSize > 100)) return refuse("A page size is a whole number from 5 to 100.");
  return withConfig(doc, (full) => {
    const ti = full.tableDefinitions.findIndex((t) => t.id === tableId);
    const table = full.tableDefinitions[ti];
    if (!table) return refuse("The table no longer exists.");
    const next = { ...table };
    if (patch.pageSize !== undefined) {
      if (patch.pageSize === null) delete next.pageSize;
      else next.pageSize = patch.pageSize;
    }
    if (patch.sortFieldId !== undefined) {
      if (patch.sortFieldId === null) {
        delete next.sortFieldId;
        delete next.sortDirection;
      } else {
        if (!full.entities.find((e) => e.id === table.entityId)?.fields.some((f) => f.id === patch.sortFieldId)) return refuse("The sort field no longer exists.");
        next.sortFieldId = patch.sortFieldId;
      }
    }
    if (patch.sortDirection !== undefined) next.sortDirection = patch.sortDirection;
    const tables = [...full.tableDefinitions];
    tables[ti] = next;
    return { ...full, tableDefinitions: tables };
  });
}

export function updateColumn(doc: WeaveSpecDocument, tableId: string, fieldId: string, patch: { visible?: boolean; label?: string | null }): FlowEditResult {
  if (typeof patch.label === "string" && patch.label.trim().length > 100) return refuse("A column heading has at most 100 characters.");
  return withConfig(doc, (full) => {
    const ti = full.tableDefinitions.findIndex((t) => t.id === tableId);
    const table = full.tableDefinitions[ti];
    const ci = table?.columns.findIndex((c) => c.fieldId === fieldId) ?? -1;
    const column = table?.columns[ci];
    if (!table || !column) return refuse("The column no longer exists.");
    if (patch.visible === false && table.columns.filter((c) => c.visible).length <= 1 && column.visible) return refuse("A table needs at least one visible column.");
    const next = { ...column };
    if (patch.visible !== undefined) next.visible = patch.visible;
    if (patch.label !== undefined) {
      if (patch.label === null || patch.label.trim() === "") delete next.label;
      else next.label = patch.label.trim();
    }
    const columns = [...table.columns];
    columns[ci] = next;
    const tables = [...full.tableDefinitions];
    tables[ti] = { ...table, columns };
    return { ...full, tableDefinitions: tables };
  });
}

export function moveColumn(doc: WeaveSpecDocument, tableId: string, fieldId: string, dir: -1 | 1): FlowEditResult {
  return withConfig(doc, (full) => {
    const ti = full.tableDefinitions.findIndex((t) => t.id === tableId);
    const table = full.tableDefinitions[ti];
    if (!table) return refuse("The table no longer exists.");
    const sorted = [...table.columns].sort((a, b) => a.order - b.order);
    const columns = reorder(table.columns, sorted.findIndex((c) => c.fieldId === fieldId), dir);
    if (!columns) return refuse("The column cannot move further that way.");
    const tables = [...full.tableDefinitions];
    tables[ti] = { ...table, columns };
    return { ...full, tableDefinitions: tables };
  });
}

// ---------- dashboards ----------

export type WidgetInput = Omit<DashboardWidget, "id">;

export function addWidget(doc: WeaveSpecDocument, dashboardId: string, input: WidgetInput): FlowEditResult {
  const problem = widgetProblem(doc, { ...input, id: "pending" });
  if (problem) return refuse(problem);
  let id = "";
  const r = withConfig(doc, (full) => {
    const di = full.dashboardDefinitions.findIndex((d) => d.id === dashboardId);
    const dash = full.dashboardDefinitions[di];
    if (!dash) return refuse("The dashboard no longer exists.");
    if (dash.widgets.length >= 40) return refuse("A dashboard has at most 40 metrics.");
    id = newIdIn(full, "wdg", `${dashboardId}:${input.kind}:${dash.widgets.length}`);
    const dashboards = [...full.dashboardDefinitions];
    dashboards[di] = { ...dash, widgets: [...dash.widgets, { ...input, id }] };
    return { ...full, dashboardDefinitions: dashboards };
  });
  return r.ok ? { ...r, id } : r;
}

export function updateWidget(doc: WeaveSpecDocument, dashboardId: string, widgetId: string, patch: Partial<WidgetInput>): FlowEditResult {
  return withConfig(doc, (full) => {
    const di = full.dashboardDefinitions.findIndex((d) => d.id === dashboardId);
    const dash = full.dashboardDefinitions[di];
    const wi = dash?.widgets.findIndex((w) => w.id === widgetId) ?? -1;
    const widget = dash?.widgets[wi];
    if (!dash || !widget) return refuse("The metric no longer exists.");
    const merged: DashboardWidget = { ...widget, ...patch, id: widget.id };
    for (const key of Object.keys(merged) as Array<keyof DashboardWidget>) if (merged[key] === undefined) delete merged[key];
    const problem = widgetProblem(full, merged);
    if (problem) return refuse(problem);
    const widgets = [...dash.widgets];
    widgets[wi] = merged;
    const dashboards = [...full.dashboardDefinitions];
    dashboards[di] = { ...dash, widgets };
    return { ...full, dashboardDefinitions: dashboards };
  });
}

export function removeWidget(doc: WeaveSpecDocument, dashboardId: string, widgetId: string): FlowEditResult {
  return withConfig(doc, (full) => {
    const di = full.dashboardDefinitions.findIndex((d) => d.id === dashboardId);
    const dash = full.dashboardDefinitions[di];
    if (!dash?.widgets.some((w) => w.id === widgetId)) return refuse("The metric no longer exists.");
    const dashboards = [...full.dashboardDefinitions];
    dashboards[di] = { ...dash, widgets: dash.widgets.filter((w) => w.id !== widgetId) };
    return { ...full, dashboardDefinitions: dashboards };
  });
}

export function moveWidget(doc: WeaveSpecDocument, dashboardId: string, widgetId: string, dir: -1 | 1): FlowEditResult {
  return withConfig(doc, (full) => {
    const di = full.dashboardDefinitions.findIndex((d) => d.id === dashboardId);
    const dash = full.dashboardDefinitions[di];
    const i = dash?.widgets.findIndex((w) => w.id === widgetId) ?? -1;
    if (!dash || i < 0) return refuse("The metric no longer exists.");
    const to = i + dir;
    if (to < 0 || to >= dash.widgets.length) return refuse("The metric cannot move further that way.");
    const widgets = [...dash.widgets];
    const [moved] = widgets.splice(i, 1);
    widgets.splice(to, 0, moved as DashboardWidget);
    const dashboards = [...full.dashboardDefinitions];
    dashboards[di] = { ...dash, widgets };
    return { ...full, dashboardDefinitions: dashboards };
  });
}

// ---------- roles ----------

const roleNameProblem = (doc: WeaveSpecDocument, name: string, exceptId?: string): string | null => {
  const t = name.trim();
  if (t.length < 1 || t.length > 64) return "A role name needs 1 to 64 characters.";
  if (doc.roles.some((r) => r.id !== exceptId && sameRole(r.name, t))) return `A role named "${t}" already exists.`;
  return null;
};

export function addRole(doc: WeaveSpecDocument, name: string, preset: Preset = "custom"): FlowEditResult {
  const problem = roleNameProblem(doc, name);
  if (problem) return refuse(problem);
  const access: RoleAccess = preset === "custom" ? { preset: "custom", entities: {} } : { preset };
  const id = newIdIn(doc, "role", name.trim());
  return ok({ ...doc, roles: [...doc.roles, { id, name: name.trim(), access }] }, id);
}

/** Adds the roles that are missing from the five standard ones, each with its preset. */
export function addStandardRoles(doc: WeaveSpecDocument, standard: ReadonlyArray<{ name: string; preset: Exclude<Preset, "custom"> }>): FlowEditResult {
  let next = doc;
  for (const s of standard) if (!next.roles.some((r) => sameRole(r.name, s.name))) {
    const r = addRole(next, s.name, s.preset);
    if (!r.ok) return r;
    next = r.doc;
  }
  return ok(next);
}

export function setRoleAccess(doc: WeaveSpecDocument, roleId: string, access: RoleAccess): FlowEditResult {
  const i = doc.roles.findIndex((r) => r.id === roleId);
  const role = doc.roles[i];
  if (!role) return refuse("The role no longer exists.");
  const entities = access.preset === "custom" ? Object.fromEntries(Object.entries(access.entities ?? {}).filter(([id]) => doc.entities.some((e) => e.id === id))) : undefined;
  const next: RoleAccess = { preset: access.preset, ...(entities ? { entities } : {}), ...(access.preset === "custom" && access.reports !== undefined ? { reports: access.reports } : {}) };
  const roles = [...doc.roles];
  roles[i] = { ...role, access: next };
  return ok({ ...doc, roles });
}

export function removeRole(doc: WeaveSpecDocument, roleId: string): FlowEditResult {
  const role = doc.roles.find((r) => r.id === roleId);
  if (!role) return refuse("The role no longer exists.");
  const usedBy = doc.workflows.flatMap((w) => w.states.filter((s) => sameRole(s.role, role.name)).map((s) => `${w.name}: ${s.label}`));
  if (usedBy.length > 0) return refuse(`${role.name} is used by ${usedBy.slice(0, 3).join(", ")}${usedBy.length > 3 ? " and more" : ""}. Change those nodes first.`);
  const pagesUsing = (doc.appConfig?.pages ?? []).filter((p) => p.roles?.some((r) => sameRole(r, role.name)));
  if (pagesUsing.length > 0) return refuse(`${role.name} limits the page ${pagesUsing[0]?.title}. Remove that restriction first.`);
  return ok({ ...doc, roles: doc.roles.filter((r) => r.id !== roleId) });
}
