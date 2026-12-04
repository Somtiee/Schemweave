import type { FusionDocument } from "../fusion/types";
import { CODES } from "../registry/codes";
import type { ValidationIssue } from "../weavespec/validate";
import type { WeaveSpecDocument } from "../weavespec/schema";
import { diffDocuments, type DocumentDiff } from "./docdiff";
import { analyzeImpact, type ImpactData, type ImpactReport, type Resolution } from "./impact";
import { applyRuleChange, proposeRuleChanges, type ApplyContext, type RuleChange, type RuleDecision } from "./ruleChanges";
import { applySchemaChange, applySchemaRebase, proposeSchemaChanges, type SchemaChange, type SchemaRebase } from "./schemaChanges";

/**
 * A proposal is everything a revised document would change in the model, worked out and not applied. The person
 * reads it, decides item by item, and only then is a new document built. The model is never changed by reading a file.
 */

export interface RevisionSide {
  revisionId: string;
  fileName: string;
  document: FusionDocument;
}

export interface RevisionProposal {
  importedDocumentId: string;
  fileName: string;
  oldRevisionId: string;
  newRevisionId: string;
  diff: DocumentDiff;
  rules: RuleChange[];
  /** Statements of the revision that look like rules but match no pattern: they need the review queue. */
  queueCount: number;
  schema: SchemaChange[];
  rebase: SchemaRebase[];
  keptCustomisations: string[];
  /** True when the revision differs from the adopted one in nothing that reaches the model. */
  noModelChange: boolean;
}

export function buildProposal(input: { base: WeaveSpecDocument; importedDocumentId: string; oldSide: RevisionSide; newSide: RevisionSide; now: string }): RevisionProposal {
  const { base, oldSide, newSide, now } = input;
  const diff = diffDocuments(oldSide.document, newSide.document);
  const ruleSet = proposeRuleChanges({ base, oldRevisionId: oldSide.revisionId, newSource: { revisionId: newSide.revisionId, fileName: newSide.fileName, document: newSide.document }, now });
  const schemaSet = proposeSchemaChanges({ base, oldSource: oldSide, newSource: newSide });
  const decidable = ruleSet.changes.filter((c) => c.kind !== "unchanged").length + schemaSet.changes.filter((c) => !c.informational).length;
  return {
    importedDocumentId: input.importedDocumentId,
    fileName: newSide.fileName,
    oldRevisionId: oldSide.revisionId,
    newRevisionId: newSide.revisionId,
    diff,
    rules: ruleSet.changes,
    queueCount: ruleSet.queueCount,
    schema: schemaSet.changes,
    rebase: schemaSet.rebase,
    keptCustomisations: schemaSet.keptCustomisations,
    noModelChange: decidable === 0,
  };
}

export type ProposalResult = { ok: true; proposal: RevisionProposal } | { ok: false; issue: ValidationIssue };

/**
 * The same as `buildProposal`, but a revision that cannot be compared (an unreadable stored extraction, a failure while
 * reading it) gives a REVISION_DIFF_FAILED issue that names the reason, and no proposal. The revision stays stored and
 * the model is not touched.
 */
export function tryBuildProposal(input: Parameters<typeof buildProposal>[0]): ProposalResult {
  try {
    return { ok: true, proposal: buildProposal(input) };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 160) : "unknown reason";
    return { ok: false, issue: { code: CODES.REVISION_DIFF_FAILED, severity: "error", path: input.newSide.fileName, message: `the difference between the two revisions could not be computed: ${reason}` } };
  }
}

export interface Decisions {
  rules: Readonly<Record<string, RuleDecision>>;
  /** Schema change ids the person accepts. */
  schema: Readonly<Record<string, boolean>>;
}

export interface AppliedItem {
  kind: "rule" | "schema";
  id: string;
  /** The rule or field the audit event names. */
  subjectId: string;
  accepted: boolean;
  note: string;
  summary: string;
}

export interface ProposedDocument {
  doc: WeaveSpecDocument;
  items: AppliedItem[];
}

/** The document that results from the decisions. Items the person did not accept are not applied. */
export function buildProposedDocument(base: WeaveSpecDocument, proposal: RevisionProposal, decisions: Decisions, ctx: { actor: string; now: string }): ProposedDocument {
  const apply: ApplyContext = { actor: ctx.actor, now: ctx.now, oldRevisionId: proposal.oldRevisionId, newRevisionId: proposal.newRevisionId, newFileName: proposal.fileName };
  let doc = base;
  const items: AppliedItem[] = [];
  // References of unchanged statements and surviving columns move on with the revision, whatever else is decided.
  doc = applySchemaRebase(doc, proposal.rebase, { oldRevisionId: proposal.oldRevisionId, newRevisionId: proposal.newRevisionId });
  for (const c of proposal.rules.filter((x) => x.kind === "unchanged")) doc = applyRuleChange(doc, c, { accept: true }, apply).doc;
  const order = { addEntity: 0, addField: 1, retypeField: 2, enumValues: 3, removeField: 4, entityOrphaned: 5 } as const;
  for (const c of [...proposal.schema].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (c.informational) continue;
    const accepted = decisions.schema[c.id] === true;
    if (!accepted) {
      items.push({ kind: "schema", id: c.id, subjectId: c.fieldId ?? c.entityId, accepted: false, note: "kept out of the model", summary: c.summary });
      continue;
    }
    const out = applySchemaChange(doc, c, { newRevisionId: proposal.newRevisionId });
    doc = out.doc;
    items.push({ kind: "schema", id: c.id, subjectId: c.fieldId ?? c.entityId, accepted: out.applied, note: out.note, summary: c.summary });
  }
  for (const c of proposal.rules) {
    if (c.kind === "unchanged") continue;
    const decision = decisions.rules[c.id] ?? { accept: false };
    const out = applyRuleChange(doc, c, decision, apply);
    doc = out.doc;
    items.push({ kind: "rule", id: c.id, subjectId: c.oldRule?.id ?? c.newRule?.id ?? c.id, accepted: decision.accept && out.applied, note: out.note, summary: c.summary });
  }
  return { doc, items };
}

export interface Evaluation {
  proposed: ProposedDocument;
  impact: ImpactReport;
}

/** The proposed document and what it would do to the data that exists, in one call. */
export function evaluateProposal(base: WeaveSpecDocument, proposal: RevisionProposal, decisions: Decisions, resolutions: Readonly<Record<string, Resolution>>, data: ImpactData, ctx: { actor: string; now: string }): Evaluation {
  const proposed = buildProposedDocument(base, proposal, decisions, ctx);
  return { proposed, impact: analyzeImpact(base, proposed.doc, data, resolutions) };
}
