import { z } from "zod";

/** Strict MAJOR.MINOR.PATCH with no leading zeros (Req 1.2). Single definition, reused by the loader. */
export const SEMVER_REGEX = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const CURRENT_SPEC_VERSION = "1.0.0";
export const LOWEST_SUPPORTED_SPEC_VERSION = "0.9.0";

export const Id = z.string().min(1).max(128);
export const SeveritySchema = z.enum(["error", "warning", "info"]);
export const FieldTypeSchema = z.enum([
  "string",
  "integer",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "enum",
  "reference",
  "currency",
]);
export const RuleStatusSchema = z.enum(["candidate", "approved", "rejected"]);
const Sha256Hex = z.string().regex(/^[0-9a-f]{64}$/);

export const SourceReferenceSchema = z.object({
  documentRevisionId: Id,
  location: z.string(),
});

/** Closed set of built-in value formats. A format is checked by code in src/core/schema, never by an imported pattern. */
export const FieldFormatSchema = z.enum(["email", "url", "identifier"]);

/**
 * Additive Phase 04 field properties. Every one is optional, so documents written before Phase 04 parse and
 * serialize exactly as before. Numeric limits are decimal text so that monetary bounds stay exact.
 */
export const FieldValidationSchema = z.object({
  min: z.string().max(40).optional(),
  max: z.string().max(40).optional(),
  maxLength: z.number().int().positive().max(100000).optional(),
});

export const FieldSchema = z.object({
  id: Id,
  name: z.string().min(1).max(64),
  fieldType: FieldTypeSchema,
  isPrimaryKey: z.boolean().default(false),
  foreignKey: z.object({ entityId: Id, fieldId: Id.optional() }).optional(),
  enumValues: z.array(z.string()).max(50).optional(),
  format: FieldFormatSchema.optional(),
  required: z.boolean().optional(),
  unique: z.boolean().optional(),
  defaultValue: z.string().max(200).optional(),
  validation: FieldValidationSchema.optional(),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
});

/**
 * Additive in Phase 08A: a combination of fields whose values together must be unique. `nulls: "distinct"` (the SQL
 * default) means a record with any empty field in the combination is never a duplicate; `"equal"` compares empty as a
 * value like any other. Optional with no default, so documents without it serialize unchanged.
 */
export const UniqueConstraintSchema = z.object({
  id: Id,
  name: z.string().min(1).max(64).optional(),
  fieldIds: z.array(Id).min(2).max(8),
  nulls: z.enum(["distinct", "equal"]),
});
export const EntitySchema = z.object({
  id: Id,
  name: z.string().min(1).max(64),
  fields: z.array(FieldSchema),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
  uniqueConstraints: z.array(UniqueConstraintSchema).max(20).optional(),
});

export const RelationshipSchema = z.object({
  id: Id,
  fromEntityId: Id,
  toEntityId: Id,
  cardinality: z.enum(["one-to-one", "one-to-many", "many-to-many"]),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
});

export const RuleKindSchema = z.enum([
  "threshold-approval",
  "limit",
  "inventory-limit",
  "budget-limit",
  "approval",
  "required-document",
  "role-responsibility",
  "date-window",
  "date-bound",
  "enumeration",
  "required-field",
  "status-change",
  "sequence",
  "manual",
]);

/**
 * Typed meaning of a rule, kept next to its expression. The expression is always derived from these fields
 * by `buildExpression` (or typed by a person and parsed by the safe parser), never executed as code.
 * `mode` says how to read the expression: a `constraint` must be true for a record to be valid, and a
 * `trigger` applies its action to a record when it is true.
 */
export const RuleDetailsSchema = z.object({
  kind: RuleKindSchema,
  mode: z.enum(["constraint", "trigger"]),
  sourceText: z.string().max(1000),
  targetField: z.string().max(130),
  entityId: Id.optional(),
  fieldId: Id.optional(),
  fieldResolution: z.enum(["schema", "default", "explicit", "none"]).default("none"),
  operator: z.enum([">", ">=", "<", "<=", "==", "!=", "in", "required"]).optional(),
  value: z.string().max(200).optional(),
  action: z.enum(["require-approval", "require-document", "reject", "validate", "set-status", "perform", "complete-first"]),
  actionValue: z.string().max(100).optional(),
  requiredRole: z.string().max(64).optional(),
  critical: z.boolean().default(false),
  extractionMethod: z.string().max(80),
  confidence: z
    .object({
      score: z.number().min(0).max(1),
      evidence: z.array(z.object({ signal: z.string().max(120), matched: z.string().max(200), weight: z.number() })).max(20),
    })
    .optional(),
  approval: z.object({ actor: z.string().max(64), at: z.string(), criticalAcknowledged: z.boolean() }).optional(),
});

export const RuleHistoryEntrySchema = z.object({
  at: z.string(),
  actor: z.string().max(64),
  change: z.enum(["extracted", "corrected", "approved", "rejected", "reopened"]),
  previousExpression: z.string().max(2000).optional(),
  previousTargetField: z.string().max(130).optional(),
  previousValue: z.string().max(200).optional(),
  note: z.string().max(300).optional(),
});

export const BusinessRuleSchema = z.object({
  id: Id,
  status: RuleStatusSchema,
  expression: z.string().max(2000),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
  manualAuthorship: z.boolean().default(false),
  details: RuleDetailsSchema.optional(),
  history: z.array(RuleHistoryEntrySchema).max(100).optional(),
});

/**
 * Phase 06: what a role may do in a generated application. A preset gives the default; `custom` lists the actions per
 * entity. This is a local simulation of who is acting, not authentication: nothing here secures data.
 */
export const RoleAccessSchema = z.object({
  preset: z.enum(["administrator", "manager", "staff", "reviewer", "viewer", "custom"]),
  entities: z.record(z.string(), z.array(z.enum(["read", "create", "update", "delete"])).max(4)).optional(),
  reports: z.boolean().optional(),
});

export const RoleSchema = z.object({ id: Id, name: z.string().min(1).max(64), access: RoleAccessSchema.optional() });

export const TransitionActionSchema = z.object({
  name: z.string(),
  params: z.record(z.string(), z.unknown()),
});

/**
 * Phase 05 (WeaveFlow): the kind of a workflow node. Optional, so a workflow written before Phase 05 is a plain state
 * machine whose states wait for events. Automatic kinds move on by themselves with the reserved event `auto`.
 */
export const WorkflowNodeKindSchema = z.enum([
  "start",
  "trigger",
  "validation",
  "branch",
  "approval",
  "assign",
  "create-record",
  "update-record",
  "notify",
  "wait",
  "return",
  "rejection",
  "completion",
  "end",
]);

/** Phase 05: where a node or transition came from. "structure" marks a node the generator added as workflow scaffolding. */
export const FlowProvenanceSchema = z.object({
  origin: z.enum(["rule", "procedure", "structure", "manual"]),
  ruleIds: z.array(Id).max(50).optional(),
  sourceReferences: z.array(SourceReferenceSchema).max(20).optional(),
  note: z.string().max(300).optional(),
});

export const TransitionSchema = z.object({
  id: Id,
  event: z.string().min(1).max(64),
  from: Id,
  to: Id,
  guard: z.string().max(2000).optional(),
  priority: z.number().int().default(0),
  actions: z.array(TransitionActionSchema).default([]),
  label: z.string().min(1).max(100).optional(),
  /** Phase 05: approved business rules this transition depends on. Their expressions are evaluated with the guard. */
  ruleIds: z.array(Id).max(20).optional(),
  /** Phase 05: "holds" (default) is enabled when every listed rule holds; "fails" when at least one does not. */
  ruleMode: z.enum(["holds", "fails"]).optional(),
  provenance: FlowProvenanceSchema.optional(),
});

export const WorkflowStateSchema = z.object({
  id: Id,
  label: z.string().min(1).max(100),
  isInitial: z.boolean().default(false),
  isFinal: z.boolean().default(false),
  /** Phase 05 additions, all optional so older documents serialize unchanged. */
  kind: WorkflowNodeKindSchema.optional(),
  /** The role that acts at a waiting node, is assigned at an assign node, or is told at a notify node. */
  role: z.string().min(1).max(64).optional(),
  /** Approved_Actions run when the node is entered. They become part of every transition that enters the node. */
  entryActions: z.array(TransitionActionSchema).max(20).optional(),
  /** The bound of an intentional loop: the node may be entered at most this many times per instance. */
  maxVisits: z.number().int().min(1).max(100).optional(),
  message: z.string().min(1).max(300).optional(),
  provenance: FlowProvenanceSchema.optional(),
});

export const WorkflowSchema = z.object({
  id: Id,
  name: z.string().min(1).max(64),
  states: z.array(WorkflowStateSchema),
  transitions: z.array(TransitionSchema),
  /** Phase 05: the entity whose record the workflow carries (for example a purchase request). */
  entityId: Id.optional(),
});

export const FormInputSchema = z.object({
  fieldId: Id,
  order: z.number().int(),
  /** Phase 06 (all optional): the label shown instead of the field name, help text, and hiding the input. */
  label: z.string().min(1).max(100).optional(),
  help: z.string().min(1).max(200).optional(),
  hidden: z.boolean().optional(),
});

export const FormDefinitionSchema = z.object({
  id: Id,
  entityId: Id,
  inputs: z.array(FormInputSchema),
  title: z.string().min(1).max(100).optional(),
  submitLabel: z.string().min(1).max(40).optional(),
  /** Additive in Phase 04: where a form definition came from. Optional with no default, so older documents serialize unchanged. */
  sourceReferences: z.array(SourceReferenceSchema).max(20).optional(),
});

export const TableDefinitionSchema = z.object({
  id: Id,
  entityId: Id,
  columns: z.array(
    z.object({ fieldId: Id, visible: z.boolean().default(true), order: z.number().int(), label: z.string().min(1).max(100).optional() }),
  ),
  /** Phase 06 (optional): page size and default sort of the generated table. */
  pageSize: z.number().int().min(5).max(100).optional(),
  sortFieldId: Id.optional(),
  sortDirection: z.enum(["asc", "desc"]).optional(),
});

/**
 * Phase 06: configurable metrics. `recordCount` and `chart` are the Foundation kinds. Every extra property is
 * optional; which ones a kind reads is documented in `src/core/insights/widgets.ts`.
 */
export const WIDGET_KINDS = ["recordCount", "chart", "statusDistribution", "pending", "turnaround", "completion", "groupedTotal", "timeSeries", "lowStock", "dueDates", "recent"] as const;

export const DashboardWidgetSchema = z.object({
  id: Id,
  kind: z.enum(WIDGET_KINDS),
  entityId: Id,
  title: z.string().min(1).max(100).optional(),
  fieldId: Id.optional(),
  groupFieldId: Id.optional(),
  dateFieldId: Id.optional(),
  aggregate: z.enum(["count", "sum", "average"]).optional(),
  threshold: z.string().max(40).optional(),
  days: z.number().int().min(1).max(366).optional(),
  workflowId: Id.optional(),
});

export const DashboardDefinitionSchema = z.object({
  id: Id,
  entityId: Id,
  title: z.string().min(1).max(100).optional(),
  widgets: z.array(DashboardWidgetSchema),
});

/**
 * Phase 08A: a page layout built in the studio. Blocks render top to bottom in a twelve-column grid; `width` is the
 * share of a row on wide screens (every block takes the full width on a phone). A metric block holds a full dashboard
 * metric, a records block lists, creates and edits records of an entity with the entity's form and table.
 */
export const PAGE_BLOCK_KINDS = ["heading", "text", "metric", "records", "approvals", "activity"] as const;
export const BLOCK_WIDTHS = ["full", "half", "third", "twoThirds"] as const;
const BlockWidth = z.enum(BLOCK_WIDTHS).optional();
export const PageBlockSchema = z.discriminatedUnion("kind", [
  z.object({ id: Id, kind: z.literal("heading"), text: z.string().min(1).max(120), width: BlockWidth }),
  z.object({ id: Id, kind: z.literal("text"), text: z.string().min(1).max(2000), width: BlockWidth }),
  z.object({ id: Id, kind: z.literal("metric"), widget: DashboardWidgetSchema, width: BlockWidth }),
  z.object({ id: Id, kind: z.literal("records"), entityId: Id, title: z.string().min(1).max(60).optional(), layout: z.enum(["table", "cards"]).optional(), width: BlockWidth }),
  z.object({ id: Id, kind: z.literal("approvals"), width: BlockWidth }),
  z.object({ id: Id, kind: z.literal("activity"), width: BlockWidth }),
]);
export const MAX_PAGE_BLOCKS = 40;

/** Phase 06: the generated application's pages, navigation and look. Optional: without it the app is derived from the model. */
export const AppPageSchema = z.object({
  id: Id,
  title: z.string().min(1).max(60),
  /** `custom` (Phase 08A) is a page made only of layout blocks. */
  kind: z.enum(["dashboard", "records", "approvals", "activity", "reports", "custom"]),
  entityId: Id.optional(),
  formId: Id.optional(),
  tableId: Id.optional(),
  dashboardId: Id.optional(),
  layout: z.enum(["table", "cards"]).optional(),
  columns: z.number().int().min(1).max(3).optional(),
  /** False keeps the page out of the navigation (it stays reachable by link). */
  nav: z.boolean().optional(),
  /** Only these roles see the page. Absent means every role. */
  roles: z.array(z.string().min(1).max(64)).max(20).optional(),
  /** Phase 08A: a built layout. When present and not empty it replaces the page kind's built-in view. Optional with no default. */
  blocks: z.array(PageBlockSchema).max(MAX_PAGE_BLOCKS).optional(),
});

export const ACCENTS = ["forest", "indigo", "teal", "rose", "amber", "slate"] as const;

/**
 * Phase 08A: saved report layouts. A report is an ordered list of sections over the project's real records: a metric
 * (any dashboard metric, which also decides the chart), a record table with columns, filters, grouping and sorting,
 * or a block of text. Optional with no default, so a document without reports serializes unchanged.
 */
export const REPORT_FILTER_OPS = ["eq", "neq", "contains", "gte", "lte", "empty", "notEmpty"] as const;
export const ReportSectionSchema = z.discriminatedUnion("kind", [
  z.object({ id: Id, kind: z.literal("metric"), widget: DashboardWidgetSchema }),
  z.object({
    id: Id,
    kind: z.literal("table"),
    title: z.string().min(1).max(100).optional(),
    entityId: Id,
    columns: z.array(Id).min(1).max(30),
    filters: z.array(z.object({ fieldId: Id, op: z.enum(REPORT_FILTER_OPS), value: z.string().max(200).optional() })).max(10).optional(),
    groupBy: Id.optional(),
    sort: z.object({ fieldId: Id, direction: z.enum(["asc", "desc"]) }).optional(),
    limit: z.number().int().min(1).max(1000).optional(),
  }),
  z.object({ id: Id, kind: z.literal("text"), text: z.string().min(1).max(2000) }),
]);
export const ReportLayoutSchema = z.object({
  id: Id,
  name: z.string().min(1).max(80),
  sections: z.array(ReportSectionSchema).max(30),
  /** Records counted by the day they were created: the last N days, or a fixed range of local days. */
  range: z.object({ days: z.number().int().min(1).max(3660).optional(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).optional(),
});

export const AppConfigSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  tagline: z.string().min(1).max(120).optional(),
  logoText: z.string().min(1).max(3).optional(),
  accent: z.enum(ACCENTS).optional(),
  density: z.enum(["comfortable", "compact"]).optional(),
  navigation: z.enum(["sidebar", "top"]).optional(),
  pages: z.array(AppPageSchema).max(50),
});

export const ApplicationVersionSchema = z.object({
  id: Id,
  versionNumber: z.number().int().positive(),
  timestamp: z.string(),
  changeSummary: z.string().min(1).max(500),
  contentHash: Sha256Hex,
});

export const SimulationAssertionSchema = z.object({
  id: Id,
  kind: z.enum(["finalState", "fieldValue"]),
  expected: z.unknown(),
  /** Phase 05: the field a `fieldValue` assertion reads on the workflow's record. */
  field: z.string().min(1).max(64).optional(),
});

export const SimulationScenarioSchema = z.object({
  id: Id,
  workflowId: Id,
  initialRecords: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  events: z
    .array(
      z.object({
        name: z.string(),
        /** Phase 05: the simulated role that sends the event, and the record values a submission carries. */
        actorRole: z.string().min(1).max(64).optional(),
        data: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .min(1)
    .max(1000),
  assertions: z.array(SimulationAssertionSchema).max(100).default([]),
  /** Phase 05 additions. */
  name: z.string().min(1).max(100).optional(),
  now: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/**
 * Additive deviation from the design table: `sourceSpecVersion` and `targetSpecVersion`
 * are optional so that the SPEC_MIGRATED audit event can record both versions (Req 4.3).
 */
export const AuditEventSchema = z.object({
  id: Id,
  timestamp: z.string(),
  actor: z.string(),
  actionCode: z.string(),
  subjectId: z.string(),
  sourceSpecVersion: z.string().optional(),
  targetSpecVersion: z.string().optional(),
});

export const ImportedDocumentSchema = z.object({
  id: Id,
  fileName: z.string(),
  /** Phase 08A adds the Office 97-2003 formats. Additive: every older document still parses unchanged. */
  fileType: z.enum(["xlsx", "pdf", "docx", "csv", "json", "txt", "md", "xls", "doc"]),
  byteSize: z.number().int().nonnegative(),
  contentHash: Sha256Hex,
});

export const DocumentRevisionSchema = z.object({
  id: Id,
  importedDocumentId: Id,
  contentHash: Sha256Hex,
  importedAt: z.string(),
});

export const WeaveSpecDocumentSchema = z.object({
  specVersion: z.string().regex(SEMVER_REGEX),
  workspaceMeta: z.object({ id: Id, name: z.string() }),
  importedDocuments: z.array(ImportedDocumentSchema).default([]),
  documentRevisions: z.array(DocumentRevisionSchema).default([]),
  entities: z.array(EntitySchema).default([]),
  relationships: z.array(RelationshipSchema).default([]),
  businessRules: z.array(BusinessRuleSchema).default([]),
  roles: z.array(RoleSchema).default([]),
  workflows: z.array(WorkflowSchema).default([]),
  formDefinitions: z.array(FormDefinitionSchema).default([]),
  tableDefinitions: z.array(TableDefinitionSchema).default([]),
  dashboardDefinitions: z.array(DashboardDefinitionSchema).default([]),
  applicationVersions: z.array(ApplicationVersionSchema).default([]),
  simulationScenarios: z.array(SimulationScenarioSchema).default([]),
  auditEvents: z.array(AuditEventSchema).default([]),
  appConfig: AppConfigSchema.optional(),
  /** Phase 08A: saved report layouts. Optional with no default, so older documents serialize unchanged. */
  reportLayouts: z.array(ReportLayoutSchema).max(50).optional(),
});

export type SourceReference = z.infer<typeof SourceReferenceSchema>;
export type Field = z.infer<typeof FieldSchema>;
export type Entity = z.infer<typeof EntitySchema>;
export type Relationship = z.infer<typeof RelationshipSchema>;
export type BusinessRule = z.infer<typeof BusinessRuleSchema>;
export type RuleDetails = z.infer<typeof RuleDetailsSchema>;
export type RuleKind = z.infer<typeof RuleKindSchema>;
export type RuleHistoryEntry = z.infer<typeof RuleHistoryEntrySchema>;
export type FieldFormat = z.infer<typeof FieldFormatSchema>;
export type Role = z.infer<typeof RoleSchema>;
export type RoleAccess = z.infer<typeof RoleAccessSchema>;
export type AppPage = z.infer<typeof AppPageSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;
export type PageBlock = z.infer<typeof PageBlockSchema>;
export type PageBlockKind = (typeof PAGE_BLOCK_KINDS)[number];
export type BlockWidth = (typeof BLOCK_WIDTHS)[number];
export type DashboardWidget = z.infer<typeof DashboardWidgetSchema>;
export type ReportLayout = z.infer<typeof ReportLayoutSchema>;
export type ReportSection = z.infer<typeof ReportSectionSchema>;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
export type Transition = z.infer<typeof TransitionSchema>;
export type WorkflowNodeKind = z.infer<typeof WorkflowNodeKindSchema>;
export type FlowProvenance = z.infer<typeof FlowProvenanceSchema>;
export type SimulationAssertion = z.infer<typeof SimulationAssertionSchema>;
export type WorkflowState = z.infer<typeof WorkflowStateSchema>;
export type Workflow = z.infer<typeof WorkflowSchema>;
export type FormDefinition = z.infer<typeof FormDefinitionSchema>;
export type TableDefinition = z.infer<typeof TableDefinitionSchema>;
export type DashboardDefinition = z.infer<typeof DashboardDefinitionSchema>;
export type ApplicationVersion = z.infer<typeof ApplicationVersionSchema>;
export type SimulationScenario = z.infer<typeof SimulationScenarioSchema>;
export type AuditEvent = z.infer<typeof AuditEventSchema>;
export type ImportedDocument = z.infer<typeof ImportedDocumentSchema>;
export type DocumentRevision = z.infer<typeof DocumentRevisionSchema>;
export type WeaveSpecDocument = z.infer<typeof WeaveSpecDocumentSchema>;
