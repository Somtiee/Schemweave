import { CODES } from "../registry/codes";
import { fieldIdentifier } from "../rules/compile";
import type { WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";

/**
 * WeaveGuard's unsafe-change analysis (Requirement 24.5). The draft is compared with the newest published version. For
 * each entity or field that the draft removes and that the published version still relies on, one error says which
 * element goes and which elements rely on it: a form, a table, a dashboard metric, an approved rule, a workflow or a
 * field that points at it. Pure and deterministic: the same two documents give the same issues in the same order.
 */
export function unsafeChanges(published: WeaveSpecDocument, draft: WeaveSpecDocument): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const keptEntities = new Set(draft.entities.map((e) => e.id));
  const nameOf = (id: string) => published.entities.find((e) => e.id === id)?.name ?? id;

  const usersOfEntity = (entityId: string): string[] => {
    const users: string[] = [];
    for (const f of published.formDefinitions) if (f.entityId === entityId) users.push(`the form of ${nameOf(f.entityId)}`);
    for (const t of published.tableDefinitions) if (t.entityId === entityId) users.push(`the table of ${nameOf(t.entityId)}`);
    for (const d of published.dashboardDefinitions) if (d.entityId === entityId || d.widgets.some((w) => w.entityId === entityId)) users.push(`the dashboard ${d.title ?? nameOf(d.entityId)}`);
    for (const r of published.businessRules) if (r.status === "approved" && r.details?.entityId === entityId) users.push(`the approved rule "${r.expression.slice(0, 80)}"`);
    for (const w of published.workflows) if (w.entityId === entityId) users.push(`the workflow ${w.name}`);
    for (const e of published.entities) for (const f of e.fields) if (f.foreignKey?.entityId === entityId && e.id !== entityId) users.push(`${e.name}.${f.name}`);
    for (const r of published.relationships) if (r.fromEntityId === entityId || r.toEntityId === entityId) users.push(`the relationship ${nameOf(r.fromEntityId)} to ${nameOf(r.toEntityId)}`);
    for (const p of published.appConfig?.pages ?? []) if (p.entityId === entityId) users.push(`the page ${p.title}`);
    return users;
  };

  published.entities.forEach((e, i) => {
    if (keptEntities.has(e.id)) return;
    const users = usersOfEntity(e.id);
    out.push({ code: CODES.UNSAFE_CHANGE, severity: "error", path: `entities[${i}]`, message: `the draft removes the entity ${e.name}${users.length > 0 ? `, which the published version uses in ${users.join(", ")}` : ", which nothing else in the published version uses"}` });
  });

  for (const [i, e] of published.entities.entries()) {
    const next = draft.entities.find((x) => x.id === e.id);
    if (!next) continue;
    const kept = new Set(next.fields.map((f) => f.id));
    for (const f of e.fields) {
      if (kept.has(f.id)) continue;
      const users: string[] = [];
      for (const form of published.formDefinitions) if (form.entityId === e.id && form.inputs.some((x) => x.fieldId === f.id)) users.push(`the form of ${e.name}`);
      for (const t of published.tableDefinitions) if (t.entityId === e.id && t.columns.some((c) => c.fieldId === f.id)) users.push(`the table of ${e.name}`);
      for (const d of published.dashboardDefinitions) if (d.widgets.some((w) => [w.fieldId, w.groupFieldId, w.dateFieldId].includes(f.id))) users.push(`the dashboard ${d.title ?? nameOf(d.entityId)}`);
      const id = fieldIdentifier(f.name);
      for (const r of published.businessRules) {
        if (r.status !== "approved") continue;
        if (r.details?.fieldId === f.id || (r.details?.entityId === e.id && new RegExp(`(^|[^\\w.])${id}($|[^\\w])`).test(r.expression))) users.push(`the approved rule "${r.expression.slice(0, 80)}"`);
      }
      for (const other of published.entities) for (const g of other.fields) if (g.foreignKey?.fieldId === f.id) users.push(`${other.name}.${g.name}`);
      out.push({ code: CODES.UNSAFE_CHANGE, severity: "error", path: `entities[${i}].fields[${e.fields.indexOf(f)}]`, message: `the draft removes the field ${e.name}.${f.name}${users.length > 0 ? `, which the published version uses in ${[...new Set(users)].join(", ")}` : ", which nothing else in the published version uses"}` });
    }
  }
  return out;
}
