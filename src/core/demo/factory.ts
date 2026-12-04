import { importRecords, addImportToDraft } from "../fusion/weavespec";
import type { FusionDocument, ImportOutcome } from "../fusion/types";
import { acceptEntityProposal, acceptRelationshipProposal } from "../schema/accept";
import { inferSchema, type EntityProposal, type RelationshipProposal, type SchemaSource } from "../schema/infer";
import { stableId } from "../schema/ids";
import { addCandidates, addRoles, approveRule, createManualRule } from "../rules/review";
import { extractRules, splitSentences, type ReviewQueueItem, type RuleSource } from "../rules/extract";
import { addProposal } from "../flow/edit";
import { proposeWorkflow } from "../flow/generate";
import { starterLayouts } from "../insights/reports";
import { CURRENT_SPEC_VERSION, type BusinessRule, type RuleDetails, type WeaveSpecDocument } from "../weavespec/schema";
import { validate, type ValidationIssue } from "../weavespec/validate";

/**
 * The generic document-to-application factory. It runs the same steps a person runs in the product: import each file,
 * infer the schema, accept the proposals, extract the rules, approve them, add the manual rules a person wrote from the
 * review queue, generate the workflow of one entity and validate the result. It knows no business domain: every
 * name, threshold and sentence comes from the documents or from the options a caller passes.
 *
 * Pure: it reads no storage and no clock. The caller supplies the importer (a Web Worker in the browser, the engine in
 * tests) and the timestamp.
 */

export interface DemoSourceFile {
  fileName: string;
  bytes: Uint8Array;
}

export type ImportFn = (fileName: string, bytes: Uint8Array) => Promise<ImportOutcome>;

/** A rule a person writes from a review-queue item. It is found by a phrase of the queued statement. */
export interface ManualRuleSpec {
  /** A phrase that the statement must contain. The queue is searched first, then the statements of the documents. */
  statementContains: string;
  expression: string;
  mode: "constraint" | "trigger";
  action: RuleDetails["action"];
  requiredRole?: string;
}

export interface FactoryOptions {
  /** Name of the application (the workspace name of the new project). */
  name: string;
  /** ISO timestamp for history entries. Injected so the factory never reads the clock. */
  now: string;
  importFile: ImportFn;
  /** Accept tables found inside documents as entities, not only tables of spreadsheets and CSV files. */
  acceptDocumentTables?: boolean;
  /** `none`: candidates stay candidates for the person to review. `all`: every candidate is approved by the factory. */
  approveRules?: "none" | "all";
  /** A critical rule is approved only when this is true. The factory then records the acknowledgement. */
  acknowledgeCritical?: boolean;
  /** Rules a person writes from the review queue. Each is created and then approved like the others. */
  manualRules?: ManualRuleSpec[];
  /** Name of the entity that the generated workflow carries. Absent: no workflow is generated. */
  workflowEntity?: string;
  /** Who the history entries name. Default: the demo factory. */
  actor?: string;
  /** Add the two starting report layouts. Default: true. */
  starterReports?: boolean;
}

export interface FactoryReport {
  documents: Array<{ fileName: string; fileType: string; contentHash: string; tables: number; statements: number }>;
  entities: string[];
  entitiesNotAccepted: string[];
  relationships: number;
  rules: { candidates: number; approved: number; refused: string[]; queued: number; manual: number };
  queue: Array<{ code: string; reason: string; sourceText: string }>;
  roles: string[];
  workflow: { name: string; states: number; transitions: number } | null;
  /** Report layouts added (Phase 08A). */
  reports: number;
  notes: string[];
  issues: ValidationIssue[];
}

export type FactoryResult = { ok: true; doc: WeaveSpecDocument; report: FactoryReport } | { ok: false; report: FactoryReport; issues: ValidationIssue[] };

const ACTOR = "demo factory";

function emptyDraft(name: string): WeaveSpecDocument {
  return {
    specVersion: CURRENT_SPEC_VERSION,
    workspaceMeta: { id: stableId("ws", name), name },
    importedDocuments: [],
    documentRevisions: [],
    entities: [],
    relationships: [],
    businessRules: [],
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  };
}

/** The first sentence of a document that contains the phrase. Used when a person writes a rule from a statement the extractor did not queue. */
function findStatement(sources: ReadonlyArray<{ document: FusionDocument }>, phrase: string): string | undefined {
  for (const s of sources) {
    for (const b of s.document.blocks) {
      if (b.kind !== "statement" && b.kind !== "paragraph") continue;
      const hit = splitSentences(b.text).find((x) => x.includes(phrase));
      if (hit) return hit;
    }
  }
  return undefined;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function buildApplication(files: readonly DemoSourceFile[], options: FactoryOptions): Promise<FactoryResult> {
  const actor = options.actor ?? ACTOR;
  const notes: string[] = [];
  const issues: ValidationIssue[] = [];
  const report: FactoryReport = {
    documents: [],
    entities: [],
    entitiesNotAccepted: [],
    relationships: 0,
    rules: { candidates: 0, approved: 0, refused: [], queued: 0, manual: 0 },
    queue: [],
    roles: [],
    workflow: null,
    reports: 0,
    notes,
    issues,
  };

  // 1. Import every file. A file that cannot be read stops the build with its own issues.
  const sources: Array<SchemaSource & { fileType: string }> = [];
  for (const f of files) {
    const outcome = await options.importFile(f.fileName, f.bytes);
    if (!outcome.ok) {
      issues.push(...outcome.issues.map((i) => ({ code: i.code, severity: "error" as const, path: f.fileName, message: i.message })));
      return { ok: false, report, issues };
    }
    const fusion: FusionDocument = outcome.document;
    const revisionId = stableId("rev", f.fileName, fusion.contentHash);
    sources.push({ revisionId, fileName: f.fileName, document: fusion, fileType: fusion.fileType });
    report.documents.push({
      fileName: f.fileName,
      fileType: fusion.fileType,
      contentHash: fusion.contentHash,
      tables: fusion.blocks.filter((b) => b.kind === "table").length,
      statements: fusion.blocks.filter((b) => b.kind === "statement").length,
    });
  }

  // 2. Register the documents and their revisions in the draft, so source references resolve.
  let doc = emptyDraft(options.name);
  for (const s of sources) {
    const records = importRecords(s.document, { importedDocumentId: stableId("doc", s.fileName), revisionId: s.revisionId, newDocument: true }, options.now);
    doc = addImportToDraft(doc, records, []);
  }

  // 3. Infer the schema and accept the proposals. Data tables are accepted; tables inside documents only on request.
  const proposals = inferSchema(sources.map((s) => ({ revisionId: s.revisionId, fileName: s.fileName, document: s.document })), undefined, { referencingDocumentTables: options.acceptDocumentTables === true });
  const accepted = new Map<string, EntityProposal>();
  for (const e of proposals.entities) {
    if (e.origin === "document" && options.acceptDocumentTables !== true) {
      report.entitiesNotAccepted.push(e.name);
      continue;
    }
    const r = acceptEntityProposal(doc, e, {});
    if (!r.ok) {
      report.entitiesNotAccepted.push(e.name);
      notes.push(`${e.name} was not accepted: ${r.issues.map((i) => i.message).join("; ")}`);
      continue;
    }
    doc = r.doc;
    accepted.set(e.key, e);
  }
  for (const rel of proposals.relationships as RelationshipProposal[]) {
    const from = proposals.entities.find((e) => e.key === rel.fromEntityKey);
    const to = proposals.entities.find((e) => e.key === rel.toEntityKey);
    if (!from || !to || !accepted.has(from.key) || !accepted.has(to.key)) continue;
    const r = acceptRelationshipProposal(doc, rel, { from, to }, { confirmAmbiguous: true });
    if (r.ok) {
      doc = r.doc;
      report.relationships++;
    } else notes.push(`relationship ${from.name} to ${to.name} was not accepted: ${r.issues.map((i) => i.message).join("; ")}`);
  }
  report.entities = doc.entities.map((e) => e.name);

  // 4. Extract the rules from every statement, add the candidates and the roles they name.
  const ruleSources: RuleSource[] = sources.map((s) => ({ revisionId: s.revisionId, fileName: s.fileName, document: s.document }));
  const extraction = extractRules(ruleSources, doc, { now: options.now });
  report.rules.candidates = extraction.candidates.length;
  report.rules.queued = extraction.queue.length;
  report.queue = extraction.queue.map((q: ReviewQueueItem) => ({ code: q.code, reason: q.reason, sourceText: q.sourceText }));
  for (const i of extraction.issues) notes.push(`${i.path}: ${i.message}`);
  doc = addCandidates(doc, extraction.candidates).doc;
  const roles = addRoles(doc, extraction.roles.map((r) => r.name));
  doc = roles.doc;
  report.roles = doc.roles.map((r) => r.name);

  const approve = (rule: BusinessRule): void => {
    const r = approveRule(doc, rule.id, { actor, now: options.now }, { acknowledgeCritical: options.acknowledgeCritical === true });
    if (r.ok) {
      doc = r.doc;
      report.rules.approved++;
    } else report.rules.refused.push(`${rule.expression}: ${r.issues.map((i) => i.message).join("; ")}`);
  };
  if (options.approveRules === "all") for (const rule of doc.businessRules.filter((r) => r.status === "candidate")) approve(rule);

  // 5. Manual rules: the person writes them from a statement, then they are approved like any other rule. A statement
  // from the review queue keeps its source reference; a statement the extractor did not queue is quoted as text.
  for (const spec of options.manualRules ?? []) {
    const item = extraction.queue.find((q) => q.sourceText.includes(spec.statementContains));
    const sentence = item ? undefined : findStatement(sources, spec.statementContains);
    if (!item && !sentence) {
      notes.push(`no statement contains "${spec.statementContains}"; the manual rule was not written`);
      continue;
    }
    const source = item ? { fromQueue: item } : { sourceText: sentence as string };
    const made = createManualRule(doc, { expression: spec.expression, mode: spec.mode, action: spec.action, ...(spec.requiredRole ? { requiredRole: spec.requiredRole } : {}), ...source }, { actor, now: options.now });
    if (!made.ok) {
      notes.push(`manual rule "${spec.expression}" was refused: ${made.issues.map((i) => i.message).join("; ")}`);
      continue;
    }
    doc = made.doc;
    report.rules.manual++;
    const rule = doc.businessRules.find((r) => r.id === made.ruleId);
    if (rule && options.approveRules !== undefined) approve(rule);
  }

  // 6. The workflow of one entity, generated from the approved rules and any procedure in the documents.
  if (options.workflowEntity) {
    const entity = doc.entities.find((e) => e.name === options.workflowEntity);
    if (!entity) notes.push(`no entity named ${options.workflowEntity} was accepted, so no workflow was generated`);
    else {
      const proposal = proposeWorkflow(doc, { entityId: entity.id });
      if (!proposal.ok) notes.push(`the workflow was not generated: ${proposal.message}`);
      else {
        const added = addProposal(doc, proposal.proposal);
        if (added.ok) {
          doc = added.doc;
          const w = proposal.proposal.workflow;
          report.workflow = { name: w.name, states: w.states.length, transitions: w.transitions.length };
        } else notes.push(`the workflow could not be added: ${added.issues.map((i) => i.message).join("; ")}`);
      }
    }
  }

  // 6b. Two starting report layouts that fit any model (an overview and a register), unless asked not to.
  if (options.starterReports !== false) {
    const layouts = starterLayouts(doc);
    if (layouts.length > 0) doc = { ...doc, reportLayouts: layouts };
    report.reports = layouts.length;
  }

  // 7. Validate the whole result with the same validator publication uses.
  try {
    const check = validate(doc);
    issues.push(...check.issues.filter((i) => i.severity === "error"));
    if (check.issues.length > 0) notes.push(`${check.issues.length} validation issue(s), ${issues.length} of them errors`);
  } catch (e) {
    issues.push({ code: "SCHEMA_VIOLATION", severity: "error", path: "$", message: `validation failed: ${errorText(e)}` });
  }
  if (issues.some((i) => i.severity === "error")) return { ok: false, report, issues };
  return { ok: true, doc, report };
}

