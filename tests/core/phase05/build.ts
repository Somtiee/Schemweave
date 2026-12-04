import type { BusinessRule, Transition, WeaveSpecDocument, Workflow, WorkflowState } from "../../../src/core/weavespec/schema";
import { emptyDocument } from "../../../src/storage/repositories/projects";

/** A small hand-built model: a Request (with a link to a Budget) and roles Requester, Manager and Finance. */
export function baseDoc(): WeaveSpecDocument {
  const doc = emptyDocument("Flow tests");
  doc.entities.push(
    {
      id: "ent-budget",
      name: "Budget",
      fields: [
        { id: "f-b-code", name: "Code", fieldType: "string", isPrimaryKey: true, sourceReferences: [] },
        { id: "f-b-left", name: "Left", fieldType: "decimal", isPrimaryKey: false, sourceReferences: [] },
      ],
      sourceReferences: [],
    },
    {
      id: "ent-request",
      name: "Request",
      fields: [
        { id: "f-r-id", name: "Number", fieldType: "string", isPrimaryKey: true, sourceReferences: [] },
        { id: "f-r-amount", name: "Amount", fieldType: "decimal", isPrimaryKey: false, required: true, sourceReferences: [] },
        { id: "f-r-budget", name: "Budget Code", fieldType: "reference", isPrimaryKey: false, foreignKey: { entityId: "ent-budget" }, sourceReferences: [] },
      ],
      sourceReferences: [],
    },
  );
  doc.roles.push({ id: "role-req", name: "Requester" }, { id: "role-man", name: "Manager" }, { id: "role-fin", name: "Finance" });
  return doc;
}

export function rule(id: string, expression: string, status: BusinessRule["status"] = "approved", extra: Partial<NonNullable<BusinessRule["details"]>> = {}): BusinessRule {
  return {
    id,
    status,
    expression,
    sourceReferences: [],
    manualAuthorship: true,
    details: { kind: "manual", mode: "constraint", sourceText: expression, targetField: "(see expression)", fieldResolution: "explicit", action: "validate", critical: false, extractionMethod: "test", ...extra },
  };
}

export const st = (id: string, kind: WorkflowState["kind"], extra: Partial<WorkflowState> = {}): WorkflowState => ({
  id,
  label: extra.label ?? id,
  isInitial: kind === "start",
  isFinal: kind === "completion" || kind === "rejection" || kind === "end",
  ...(kind ? { kind } : {}),
  ...extra,
});

let n = 0;
export const tr = (from: string, to: string, event: string, extra: Partial<Transition> = {}): Transition => ({ id: extra.id ?? `t${++n}-${from}-${to}`, from, to, event, priority: 0, actions: [], ...extra });

/** start -> submit (Requester) -> manager approval -> done, with reject -> rejected. */
export function simpleFlow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: "wf-simple",
    name: "Simple",
    entityId: "ent-request",
    states: [st("start", "start"), st("submit", "trigger", { role: "Requester" }), st("approve", "approval", { role: "Manager" }), st("done", "completion"), st("rejected", "rejection")],
    transitions: [tr("start", "submit", "auto"), tr("submit", "approve", "submit"), tr("approve", "done", "approve"), tr("approve", "rejected", "reject", { priority: 1 })],
    ...overrides,
  };
}

export function docWith(workflow: Workflow, rules: BusinessRule[] = []): WeaveSpecDocument {
  const doc = baseDoc();
  doc.businessRules.push(...rules);
  doc.workflows.push(workflow);
  return doc;
}
