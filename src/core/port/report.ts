import type { WeaveSpecDocument } from "../weavespec/schema";
import type { Readiness } from "../sync/readiness";

/**
 * The data of the printable report: the configuration of a project in the order a reader needs it. It holds no
 * record and no document text beyond the statements that rules quote. The page prints it with the browser's own print
 * dialog, which can also save it as PDF; no PDF file is generated here.
 */

export interface ReportVersion {
  versionNumber: number;
  createdAt: string;
  changeSummary: string;
  contentHash: string;
}

export interface Report {
  title: string;
  generatedAt: string;
  specVersion: string;
  counts: Array<[string, number]>;
  entities: Array<{ name: string; fields: Array<{ name: string; type: string; flags: string; defaultValue: string }> }>;
  relationships: string[];
  rules: Array<{ status: string; expression: string; statement: string; critical: boolean }>;
  roles: Array<{ name: string; access: string }>;
  workflows: Array<{ name: string; steps: string[]; routes: string[] }>;
  application: string[];
  versions: ReportVersion[];
  readiness: { ready: boolean; blocking: number; warnings: number; items: string[] } | null;
  notes: string[];
}

export function buildReport(doc: WeaveSpecDocument, options: { generatedAt: string; versions?: readonly ReportVersion[]; readiness?: Readiness | null }): Report {
  const name = (id: string) => doc.entities.find((e) => e.id === id)?.name ?? id;
  const state = (w: WeaveSpecDocument["workflows"][number], id: string) => w.states.find((s) => s.id === id)?.label ?? id;
  return {
    title: doc.workspaceMeta.name,
    generatedAt: options.generatedAt,
    specVersion: doc.specVersion,
    counts: [
      ["Entities", doc.entities.length],
      ["Fields", doc.entities.reduce((n, e) => n + e.fields.length, 0)],
      ["Relationships", doc.relationships.length],
      ["Rules", doc.businessRules.length],
      ["Approved rules", doc.businessRules.filter((r) => r.status === "approved").length],
      ["Roles", doc.roles.length],
      ["Workflows", doc.workflows.length],
      ["Published versions", options.versions?.length ?? 0],
    ],
    entities: doc.entities.map((e) => ({
      name: e.name,
      fields: e.fields.map((f) => ({
        name: f.name,
        type: f.fieldType,
        flags: [f.isPrimaryKey ? "key" : "", f.required ? "required" : "", f.unique ? "unique" : "", f.foreignKey ? `points at ${name(f.foreignKey.entityId)}` : ""].filter(Boolean).join(", "),
        defaultValue: f.defaultValue ?? "",
      })),
    })),
    relationships: doc.relationships.map((r) => `${name(r.fromEntityId)} to ${name(r.toEntityId)} (${r.cardinality})`),
    rules: doc.businessRules.map((r) => ({ status: r.status, expression: r.expression, statement: r.details?.sourceText ?? "", critical: r.details?.critical === true })),
    roles: doc.roles.map((r) => ({ name: r.name, access: r.access?.preset ?? "staff" })),
    workflows: doc.workflows.map((w) => ({
      name: w.name,
      steps: w.states.map((s) => `${s.label}${s.role ? ` (${s.role})` : ""}${s.isInitial ? ", start" : ""}${s.isFinal ? ", end" : ""}`),
      routes: w.transitions.map((t) => `${state(w, t.from)} to ${state(w, t.to)} on ${t.event}${t.ruleIds && t.ruleIds.length > 0 ? ` when ${t.ruleIds.length} rule${t.ruleIds.length === 1 ? "" : "s"} apply` : ""}`),
    })),
    application: [
      `${doc.appConfig?.pages.length ?? 0} configured page${(doc.appConfig?.pages.length ?? 0) === 1 ? "" : "s"}`,
      `${doc.formDefinitions.length} form${doc.formDefinitions.length === 1 ? "" : "s"}, ${doc.tableDefinitions.length} table${doc.tableDefinitions.length === 1 ? "" : "s"}, ${doc.dashboardDefinitions.length} dashboard${doc.dashboardDefinitions.length === 1 ? "" : "s"}`,
      ...(doc.appConfig ? [`Name: ${doc.appConfig.name ?? doc.workspaceMeta.name}; accent: ${doc.appConfig.accent ?? "indigo"}; navigation: ${doc.appConfig.navigation ?? "sidebar"}`] : []),
    ],
    versions: [...(options.versions ?? [])].sort((a, b) => b.versionNumber - a.versionNumber),
    readiness: options.readiness ? { ready: options.readiness.ready, blocking: options.readiness.blocking, warnings: options.readiness.warnings, items: options.readiness.items.map((i) => `${i.severity}: ${i.message}`) } : null,
    notes: [
      "This report describes the configuration only. It contains no record and no imported document.",
      "The roles of the generated application are a local simulation, not access control.",
      "Statements quoted in the rule list come from the source documents and are part of the model.",
    ],
  };
}
