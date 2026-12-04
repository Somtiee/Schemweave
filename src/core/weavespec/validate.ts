import { parseExpression } from "../expression/parser";
import { CODES } from "../registry/codes";
import { isApprovedActionName } from "../workflow/catalog";
import type { WeaveSpecDocument } from "./schema";

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning" | "info";
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortIssues(issues: ValidationIssue[]): ValidationIssue[] {
  return [...issues].sort((a, b) => cmp(a.path, b.path) || cmp(a.code, b.code) || cmp(a.message, b.message));
}

function checkDuplicateIds(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  const seen = new Set<string>();
  const visit = (id: string, path: string) => {
    if (seen.has(id)) {
      out.push({
        code: CODES.DUPLICATE_ID,
        severity: "error",
        path,
        message: `identifier "${id}" is used by more than one element`,
      });
    } else {
      seen.add(id);
    }
  };
  visit(doc.workspaceMeta.id, "workspaceMeta.id");
  doc.importedDocuments.forEach((e, i) => visit(e.id, `importedDocuments[${i}].id`));
  doc.documentRevisions.forEach((e, i) => visit(e.id, `documentRevisions[${i}].id`));
  doc.entities.forEach((e, i) => {
    visit(e.id, `entities[${i}].id`);
    e.fields.forEach((f, j) => visit(f.id, `entities[${i}].fields[${j}].id`));
  });
  doc.relationships.forEach((e, i) => visit(e.id, `relationships[${i}].id`));
  doc.businessRules.forEach((e, i) => visit(e.id, `businessRules[${i}].id`));
  doc.roles.forEach((e, i) => visit(e.id, `roles[${i}].id`));
  doc.workflows.forEach((w, i) => {
    visit(w.id, `workflows[${i}].id`);
    w.states.forEach((s, j) => visit(s.id, `workflows[${i}].states[${j}].id`));
    w.transitions.forEach((t, j) => visit(t.id, `workflows[${i}].transitions[${j}].id`));
  });
  doc.formDefinitions.forEach((e, i) => visit(e.id, `formDefinitions[${i}].id`));
  doc.tableDefinitions.forEach((e, i) => visit(e.id, `tableDefinitions[${i}].id`));
  doc.dashboardDefinitions.forEach((d, i) => {
    visit(d.id, `dashboardDefinitions[${i}].id`);
    d.widgets.forEach((w, j) => visit(w.id, `dashboardDefinitions[${i}].widgets[${j}].id`));
  });
  doc.applicationVersions.forEach((e, i) => visit(e.id, `applicationVersions[${i}].id`));
  doc.simulationScenarios.forEach((s, i) => {
    visit(s.id, `simulationScenarios[${i}].id`);
    s.assertions.forEach((a, j) => visit(a.id, `simulationScenarios[${i}].assertions[${j}].id`));
  });
  doc.auditEvents.forEach((e, i) => visit(e.id, `auditEvents[${i}].id`));
  doc.appConfig?.pages.forEach((p, i) => {
    visit(p.id, `appConfig.pages[${i}].id`);
    p.blocks?.forEach((b, j) => {
      visit(b.id, `appConfig.pages[${i}].blocks[${j}].id`);
      if (b.kind === "metric") visit(b.widget.id, `appConfig.pages[${i}].blocks[${j}].widget.id`);
    });
  });
}

function checkReferences(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  const entityById = new Map(doc.entities.map((e) => [e.id, e]));
  const workflowIds = new Set(doc.workflows.map((w) => w.id));
  const importedIds = new Set(doc.importedDocuments.map((d) => d.id));
  const dangling = (path: string, what: string, id: string) =>
    out.push({
      code: CODES.DANGLING_REFERENCE,
      severity: "error",
      path,
      message: `${what} "${id}" does not exist`,
    });

  doc.entities.forEach((e, i) =>
    e.fields.forEach((f, j) => {
      if (f.foreignKey && !entityById.has(f.foreignKey.entityId)) {
        dangling(`entities[${i}].fields[${j}].foreignKey.entityId`, "entity", f.foreignKey.entityId);
      } else if (f.foreignKey?.fieldId !== undefined) {
        const target = entityById.get(f.foreignKey.entityId);
        if (target && !target.fields.some((tf) => tf.id === f.foreignKey?.fieldId)) {
          dangling(`entities[${i}].fields[${j}].foreignKey.fieldId`, "field", f.foreignKey.fieldId);
        }
      }
    }),
  );
  doc.relationships.forEach((r, i) => {
    if (!entityById.has(r.fromEntityId)) dangling(`relationships[${i}].fromEntityId`, "entity", r.fromEntityId);
    if (!entityById.has(r.toEntityId)) dangling(`relationships[${i}].toEntityId`, "entity", r.toEntityId);
  });
  doc.documentRevisions.forEach((r, i) => {
    if (!importedIds.has(r.importedDocumentId)) {
      dangling(`documentRevisions[${i}].importedDocumentId`, "imported document", r.importedDocumentId);
    }
  });
  doc.workflows.forEach((w, i) => {
    const stateIds = new Set(w.states.map((s) => s.id));
    w.transitions.forEach((t, j) => {
      if (!stateIds.has(t.from)) dangling(`workflows[${i}].transitions[${j}].from`, "state", t.from);
      if (!stateIds.has(t.to)) dangling(`workflows[${i}].transitions[${j}].to`, "state", t.to);
    });
  });
  const checkFieldRef = (entityId: string, fieldId: string, path: string, skip = false) => {
    if (skip) return;
    const entity = entityById.get(entityId);
    if (entity && !entity.fields.some((f) => f.id === fieldId)) dangling(path, "field", fieldId);
  };
  doc.formDefinitions.forEach((f, i) => {
    if (!entityById.has(f.entityId)) dangling(`formDefinitions[${i}].entityId`, "entity", f.entityId);
    f.inputs.forEach((input, j) => checkFieldRef(f.entityId, input.fieldId, `formDefinitions[${i}].inputs[${j}].fieldId`));
  });
  doc.tableDefinitions.forEach((t, i) => {
    if (!entityById.has(t.entityId)) dangling(`tableDefinitions[${i}].entityId`, "entity", t.entityId);
    t.columns.forEach((c, j) => checkFieldRef(t.entityId, c.fieldId, `tableDefinitions[${i}].columns[${j}].fieldId`));
    checkFieldRef(t.entityId, t.sortFieldId ?? "", `tableDefinitions[${i}].sortFieldId`, t.sortFieldId === undefined);
  });
  doc.dashboardDefinitions.forEach((d, i) => {
    if (!entityById.has(d.entityId)) dangling(`dashboardDefinitions[${i}].entityId`, "entity", d.entityId);
    d.widgets.forEach((w, j) => {
      const base = `dashboardDefinitions[${i}].widgets[${j}]`;
      if (!entityById.has(w.entityId)) dangling(`${base}.entityId`, "entity", w.entityId);
      else {
        checkFieldRef(w.entityId, w.fieldId ?? "", `${base}.fieldId`, w.fieldId === undefined);
        checkFieldRef(w.entityId, w.groupFieldId ?? "", `${base}.groupFieldId`, w.groupFieldId === undefined);
        checkFieldRef(w.entityId, w.dateFieldId ?? "", `${base}.dateFieldId`, w.dateFieldId === undefined);
      }
      if (w.workflowId !== undefined && !workflowIds.has(w.workflowId)) dangling(`${base}.workflowId`, "workflow", w.workflowId);
    });
  });
  const formIds = new Set(doc.formDefinitions.map((f) => f.id));
  const tableIds = new Set(doc.tableDefinitions.map((t) => t.id));
  const dashboardIds = new Set(doc.dashboardDefinitions.map((d) => d.id));
  doc.appConfig?.pages.forEach((p, i) => {
    const base = `appConfig.pages[${i}]`;
    if (p.entityId !== undefined && !entityById.has(p.entityId)) dangling(`${base}.entityId`, "entity", p.entityId);
    if (p.formId !== undefined && !formIds.has(p.formId)) dangling(`${base}.formId`, "form definition", p.formId);
    if (p.tableId !== undefined && !tableIds.has(p.tableId)) dangling(`${base}.tableId`, "table definition", p.tableId);
    if (p.dashboardId !== undefined && !dashboardIds.has(p.dashboardId)) dangling(`${base}.dashboardId`, "dashboard definition", p.dashboardId);
    if (p.kind === "records" && p.entityId === undefined) {
      out.push({ code: CODES.DANGLING_REFERENCE, severity: "error", path: `${base}.entityId`, message: `the page "${p.title}" lists records but names no entity` });
    }
    p.blocks?.forEach((b, j) => {
      const at = `${base}.blocks[${j}]`;
      if (b.kind === "records" && !entityById.has(b.entityId)) dangling(`${at}.entityId`, "entity", b.entityId);
      if (b.kind !== "metric") return;
      const w = b.widget;
      if (!entityById.has(w.entityId)) dangling(`${at}.widget.entityId`, "entity", w.entityId);
      else {
        checkFieldRef(w.entityId, w.fieldId ?? "", `${at}.widget.fieldId`, w.fieldId === undefined);
        checkFieldRef(w.entityId, w.groupFieldId ?? "", `${at}.widget.groupFieldId`, w.groupFieldId === undefined);
        checkFieldRef(w.entityId, w.dateFieldId ?? "", `${at}.widget.dateFieldId`, w.dateFieldId === undefined);
      }
      if (w.workflowId !== undefined && !workflowIds.has(w.workflowId)) dangling(`${at}.widget.workflowId`, "workflow", w.workflowId);
    });
  });
  doc.simulationScenarios.forEach((s, i) => {
    if (!workflowIds.has(s.workflowId)) dangling(`simulationScenarios[${i}].workflowId`, "workflow", s.workflowId);
    for (const key of Object.keys(s.initialRecords)) {
      if (!entityById.has(key)) dangling(`simulationScenarios[${i}].initialRecords.${key}`, "entity", key);
    }
  });
}

function checkStructure(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  doc.entities.forEach((e, i) => {
    if (!e.fields.some((f) => f.isPrimaryKey)) {
      out.push({
        code: CODES.MISSING_PRIMARY_KEY,
        severity: "error",
        path: `entities[${i}]`,
        message: `entity "${e.name}" has no primary key field`,
      });
    }
    (e.uniqueConstraints ?? []).forEach((u, k) => {
      const path = `entities[${i}].uniqueConstraints[${k}]`;
      const missing = u.fieldIds.filter((id) => !e.fields.some((f) => f.id === id));
      if (missing.length > 0) out.push({ code: CODES.DANGLING_REFERENCE, severity: "error", path, message: `unique combination of "${e.name}" names fields that are not in the entity: ${missing.join(", ")}` });
      if (new Set(u.fieldIds).size !== u.fieldIds.length) out.push({ code: CODES.SCHEMA_VIOLATION, severity: "error", path, message: `unique combination of "${e.name}" names the same field twice` });
    });
  });
  doc.workflows.forEach((w, i) => {
    const initial = w.states.filter((s) => s.isInitial).length;
    if (initial !== 1) {
      out.push({
        code: CODES.INVALID_INITIAL_STATE,
        severity: "error",
        path: `workflows[${i}]`,
        message: `workflow "${w.name}" has ${initial} initial states, expected exactly 1`,
      });
    }
  });
}

function checkExpressions(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  const check = (text: string, path: string) => {
    const parsed = parseExpression(text);
    if (!parsed.ok) {
      out.push({
        code: CODES.INVALID_EXPRESSION,
        severity: "error",
        path,
        message: `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`,
      });
    }
  };
  doc.workflows.forEach((w, i) =>
    w.transitions.forEach((t, j) => {
      if (t.guard !== undefined) check(t.guard, `workflows[${i}].transitions[${j}].guard`);
    }),
  );
  doc.businessRules.forEach((r, i) => check(r.expression, `businessRules[${i}].expression`));
}

function checkProvenance(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  doc.businessRules.forEach((r, i) => {
    if (r.status === "approved" && r.sourceReferences.length === 0 && !r.manualAuthorship) {
      out.push({
        code: CODES.MISSING_PROVENANCE,
        severity: "warning",
        path: `businessRules[${i}]`,
        message: `approved rule "${r.id}" has no source reference and no manual-authorship marker`,
      });
    }
  });
}

/**
 * Requirement 23.7: a source reference whose document revision does not exist is a warning with the path of that
 * reference. The reference itself is never changed or removed.
 */
function checkSourceReferences(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  const revisions = new Set(doc.documentRevisions.map((r) => r.id));
  const check = (refs: Array<{ documentRevisionId: string; location: string }> | undefined, base: string) =>
    (refs ?? []).forEach((r, k) => {
      if (!revisions.has(r.documentRevisionId)) {
        out.push({
          code: CODES.UNRESOLVED_SOURCE,
          severity: "warning",
          path: `${base}.sourceReferences[${k}]`,
          message: `the source "${r.location}" names a document revision that does not exist`,
        });
      }
    });
  doc.entities.forEach((e, i) => {
    check(e.sourceReferences, `entities[${i}]`);
    e.fields.forEach((f, j) => check(f.sourceReferences, `entities[${i}].fields[${j}]`));
  });
  doc.relationships.forEach((r, i) => check(r.sourceReferences, `relationships[${i}]`));
  doc.businessRules.forEach((r, i) => check(r.sourceReferences, `businessRules[${i}]`));
  doc.formDefinitions.forEach((f, i) => check(f.sourceReferences, `formDefinitions[${i}]`));
}

function checkActions(doc: WeaveSpecDocument, out: ValidationIssue[]): void {
  const unknown = (name: string, path: string) =>
    out.push({ code: CODES.UNKNOWN_ACTION, severity: "error", path, message: `action "${name}" is not in the Approved_Action catalog` });
  doc.workflows.forEach((w, i) => {
    w.transitions.forEach((t, j) =>
      t.actions.forEach((a, k) => {
        if (!isApprovedActionName(a.name)) unknown(a.name, `workflows[${i}].transitions[${j}].actions[${k}].name`);
      }),
    );
    // Phase 05: entry actions of a node run as part of every transition into it, so they obey the same catalog.
    w.states.forEach((s, j) =>
      (s.entryActions ?? []).forEach((a, k) => {
        if (!isApprovedActionName(a.name)) unknown(a.name, `workflows[${i}].states[${j}].entryActions[${k}].name`);
      }),
    );
  });
}

/**
 * Referential and semantic validation. Assumes `doc` already passed the Zod schema.
 * Pure: identical input gives identical, identically ordered output (Req 2.9).
 */
export function validate(doc: WeaveSpecDocument): ValidationResult {
  const issues: ValidationIssue[] = [];
  checkDuplicateIds(doc, issues);
  checkReferences(doc, issues);
  checkStructure(doc, issues);
  checkExpressions(doc, issues);
  checkProvenance(doc, issues);
  checkSourceReferences(doc, issues);
  checkActions(doc, issues);
  const sorted = sortIssues(issues);
  return { valid: !sorted.some((i) => i.severity === "error"), issues: sorted };
}
