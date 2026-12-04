import type { Entity, Field, Transition, WeaveSpecDocument, WorkflowState } from "../../../src/core/weavespec/schema";

/**
 * A second synthetic model for proving the application generator is generic: allotment garden plots, their gardeners
 * and the allocation of a plot for a season, with a warden's approval. It is none of the five planned examples and not
 * the venue sample, and it contains no real data.
 */
const f = (id: string, name: string, fieldType: Field["fieldType"], extra: Partial<Field> = {}): Field => ({ id, name, fieldType, isPrimaryKey: false, sourceReferences: [], ...extra });
const st = (id: string, label: string, kind: NonNullable<WorkflowState["kind"]>, extra: Partial<WorkflowState> = {}): WorkflowState => ({
  id,
  label,
  isInitial: kind === "start",
  isFinal: kind === "completion" || kind === "rejection",
  kind,
  provenance: { origin: "manual" },
  ...extra,
});
const tr = (id: string, from: string, to: string, event: string, extra: Partial<Transition> = {}): Transition => ({ id, from, to, event, priority: 0, actions: [], provenance: { origin: "manual" }, ...extra });
const status = (value: string) => ({ name: "setField", params: { entityId: "g-allocation", recordId: "$record", field: "Decision", value } });

export function gardenDoc(): WeaveSpecDocument {
  const plot: Entity = {
    id: "g-plot",
    name: "Plot",
    sourceReferences: [],
    fields: [f("g-plot-code", "Plot code", "string", { isPrimaryKey: true }), f("g-plot-bed", "Bed type", "enum", { enumValues: ["Raised", "Ground", "Container"], required: true }), f("g-plot-area", "Area m2", "decimal", { required: true, validation: { min: "1" } }), f("g-plot-water", "Water check due", "date")],
  };
  const gardener: Entity = {
    id: "g-gardener",
    name: "Gardener",
    sourceReferences: [],
    fields: [f("g-gardener-id", "Member number", "string", { isPrimaryKey: true }), f("g-gardener-name", "Full name", "string", { required: true }), f("g-gardener-mail", "Email", "string", { format: "email" })],
  };
  const allocation: Entity = {
    id: "g-allocation",
    name: "Allocation",
    sourceReferences: [],
    fields: [
      f("g-alloc-id", "Allocation number", "string", { isPrimaryKey: true }),
      f("g-alloc-plot", "Plot", "reference", { required: true, foreignKey: { entityId: "g-plot", fieldId: "g-plot-code" } }),
      f("g-alloc-gardener", "Gardener", "reference", { required: true, foreignKey: { entityId: "g-gardener", fieldId: "g-gardener-id" } }),
      f("g-alloc-season", "Season", "enum", { enumValues: ["Spring", "Summer", "Autumn"], required: true }),
      f("g-alloc-fee", "Fee", "decimal", { required: true, validation: { min: "0" } }),
      f("g-alloc-decision", "Decision", "enum", { enumValues: ["Pending", "Approved", "Refused"], defaultValue: "Pending", required: true }),
    ],
  };
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "ws-garden", name: "Allotment gardens (synthetic)" },
    importedDocuments: [],
    documentRevisions: [],
    entities: [plot, gardener, allocation],
    relationships: [
      { id: "g-rel-plot", fromEntityId: "g-plot", toEntityId: "g-allocation", cardinality: "one-to-many", sourceReferences: [] },
      { id: "g-rel-gardener", fromEntityId: "g-gardener", toEntityId: "g-allocation", cardinality: "one-to-many", sourceReferences: [] },
    ],
    businessRules: [],
    roles: [
      { id: "g-role-coordinator", name: "Coordinator", access: { preset: "administrator" } },
      { id: "g-role-warden", name: "Warden", access: { preset: "reviewer" } },
      { id: "g-role-applicant", name: "Applicant", access: { preset: "custom", entities: { "g-plot": ["read"], "g-gardener": ["read"], "g-allocation": ["read", "create"] } } },
    ],
    workflows: [
      {
        id: "g-wf",
        name: "Allocation approval",
        entityId: "g-allocation",
        states: [
          st("g-start", "Start", "start"),
          st("g-apply", "Apply for a plot", "trigger", { role: "Applicant" }),
          st("g-review", "Warden review", "approval", { role: "Warden" }),
          st("g-approved", "Approved", "completion", { entryActions: [status("Approved")] }),
          st("g-refused", "Refused", "rejection", { entryActions: [status("Refused")] }),
        ],
        transitions: [tr("g-t1", "g-start", "g-apply", "auto"), tr("g-t2", "g-apply", "g-review", "submit"), tr("g-t3", "g-review", "g-approved", "approve"), tr("g-t4", "g-review", "g-refused", "reject", { priority: 1 })],
      },
    ],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  };
}
