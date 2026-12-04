import { parseExpression } from "../expression/parser";
import { printExpression } from "../expression/printer";
import { allFindings } from "../guard/findings";
import { CODES } from "../registry/codes";
import { stableId, titleCase } from "../schema/ids";
import type { BusinessRule, RuleDetails, RuleHistoryEntry, WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { buildExpression, fieldIdentifier, type BuildInput } from "./compile";
import { isCritical, type ReviewQueueItem } from "./extract";

/**
 * Rule review. Each operation takes a document and returns a new document plus the audit action to record, or the
 * reasons it refused. Nothing here saves anything and nothing reads the clock: the caller supplies `now`, and stores
 * the new draft and the audit event in one transaction (Requirements 16.3 and 16.4).
 */

export interface ReviewContext {
  actor: string;
  now: string;
}

export type ReviewResult =
  | { ok: true; doc: WeaveSpecDocument; ruleId: string; audit: { actionCode: "RULE_APPROVED" | "RULE_REJECTED" | "RULE_CORRECTED" | "RULE_REOPENED" | null; subjectId: string } }
  | { ok: false; issues: ValidationIssue[] };

const refuse = (code: string, message: string, path = "$"): ReviewResult => ({ ok: false, issues: [{ code, severity: "error", path, message }] });
const MAX_HISTORY = 100;
/** Kinds whose expression contains a value that a structured correction may change. */
const VALUE_KINDS: ReadonlySet<RuleDetails["kind"]> = new Set(["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-window", "date-bound", "enumeration", "status-change"]);

function indexOf(doc: WeaveSpecDocument, ruleId: string): number {
  return doc.businessRules.findIndex((r) => r.id === ruleId);
}

function withHistory(rule: BusinessRule, entry: RuleHistoryEntry): BusinessRule["history"] {
  const history = [...(rule.history ?? []), entry];
  // The oldest entries are kept when the limit is reached: the first entry is where the rule came from.
  return history.length > MAX_HISTORY ? [history[0] as RuleHistoryEntry, ...history.slice(history.length - MAX_HISTORY + 1)] : history;
}

function replace(doc: WeaveSpecDocument, index: number, rule: BusinessRule): WeaveSpecDocument {
  return { ...doc, businessRules: doc.businessRules.map((r, i) => (i === index ? rule : r)) };
}

export function approveRule(doc: WeaveSpecDocument, ruleId: string, ctx: ReviewContext, options: { acknowledgeCritical?: boolean } = {}): ReviewResult {
  const i = indexOf(doc, ruleId);
  if (i < 0) return refuse(CODES.DANGLING_REFERENCE, `the rule "${ruleId}" does not exist`);
  const rule = doc.businessRules[i] as BusinessRule;
  if (rule.status === "approved") return refuse(CODES.RULE_NOT_APPROVABLE, "the rule is already approved");
  if (rule.status === "rejected") return refuse(CODES.RULE_NOT_APPROVABLE, "a rejected rule must be reopened before it can be approved");
  const parsed = parseExpression(rule.expression);
  if (!parsed.ok) return refuse(CODES.RULE_NOT_APPROVABLE, `the expression does not parse (${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column})`, `businessRules[${i}].expression`);

  const critical = rule.details?.critical === true;
  if (critical && options.acknowledgeCritical !== true) {
    return refuse(CODES.RULE_NOT_APPROVABLE, "this is a critical rule. It changes who must approve or what status a record gets. Confirm that you have read it and want it enforced.", `businessRules[${i}]`);
  }
  const approved: BusinessRule = {
    ...rule,
    status: "approved",
    ...(rule.details ? { details: { ...rule.details, approval: { actor: ctx.actor, at: ctx.now, criticalAcknowledged: critical && options.acknowledgeCritical === true } } } : {}),
    history: withHistory(rule, { at: ctx.now, actor: ctx.actor, change: "approved", ...(critical ? { note: "critical rule acknowledged" } : {}) }),
  };
  const next = replace(doc, i, approved);
  // Approving must not create an error that did not exist: an unknown field, a type clash or a policy conflict stops it.
  const before = new Set(allFindings(doc).filter((f) => f.issue.severity === "error").map((f) => `${f.issue.code}|${f.issue.message}`));
  const blocking = allFindings(next).filter((f) => f.issue.severity === "error" && f.subjectIds.includes(ruleId) && !before.has(`${f.issue.code}|${f.issue.message}`));
  if (blocking.length > 0) {
    return { ok: false, issues: blocking.map((f) => ({ code: CODES.RULE_NOT_APPROVABLE, severity: "error" as const, path: f.issue.path, message: `${f.issue.message}. ${f.suggestion}` })) };
  }
  return { ok: true, doc: next, ruleId, audit: { actionCode: "RULE_APPROVED", subjectId: ruleId } };
}

export function rejectRule(doc: WeaveSpecDocument, ruleId: string, ctx: ReviewContext, note?: string): ReviewResult {
  const i = indexOf(doc, ruleId);
  if (i < 0) return refuse(CODES.DANGLING_REFERENCE, `the rule "${ruleId}" does not exist`);
  const rule = doc.businessRules[i] as BusinessRule;
  if (rule.status === "rejected") return refuse(CODES.RULE_NOT_APPROVABLE, "the rule is already rejected");
  const rejected: BusinessRule = {
    ...rule,
    status: "rejected",
    history: withHistory(rule, { at: ctx.now, actor: ctx.actor, change: "rejected", ...(note ? { note: note.slice(0, 300) } : {}) }),
  };
  if (rejected.details?.approval) {
    const { approval, ...rest } = rejected.details;
    void approval;
    rejected.details = rest as RuleDetails;
  }
  return { ok: true, doc: replace(doc, i, rejected), ruleId, audit: { actionCode: "RULE_REJECTED", subjectId: ruleId } };
}

/** Returns an approved or rejected rule to candidate. The approval record is cleared, so it must be approved again. */
export function reopenRule(doc: WeaveSpecDocument, ruleId: string, ctx: ReviewContext): ReviewResult {
  const i = indexOf(doc, ruleId);
  if (i < 0) return refuse(CODES.DANGLING_REFERENCE, `the rule "${ruleId}" does not exist`);
  const rule = doc.businessRules[i] as BusinessRule;
  if (rule.status === "candidate") return refuse(CODES.RULE_NOT_APPROVABLE, "the rule is already a candidate");
  const reopened: BusinessRule = { ...rule, status: "candidate", history: withHistory(rule, { at: ctx.now, actor: ctx.actor, change: "reopened" }) };
  if (reopened.details?.approval) {
    const { approval, ...rest } = reopened.details;
    void approval;
    reopened.details = rest as RuleDetails;
  }
  return { ok: true, doc: replace(doc, i, reopened), ruleId, audit: { actionCode: "RULE_REOPENED", subjectId: ruleId } };
}

export interface RuleCorrection {
  /** A new expression typed by a person. Parsed by the safe parser; never run as code. */
  expression?: string;
  /** Or a structured change: the expression is rebuilt from it. */
  structured?: Partial<Pick<BuildInput, "field" | "operator" | "value" | "role" | "fieldType">> & { targetField?: string; entityId?: string; fieldId?: string; requiredRole?: string };
  note?: string;
}

/**
 * Corrects a rule. The source references, the original source text and the earlier expression are all kept: the
 * history gets an entry holding what the rule said before. A corrected rule returns to candidate status.
 */
export function correctRule(doc: WeaveSpecDocument, ruleId: string, correction: RuleCorrection, ctx: ReviewContext): ReviewResult {
  const i = indexOf(doc, ruleId);
  if (i < 0) return refuse(CODES.DANGLING_REFERENCE, `the rule "${ruleId}" does not exist`);
  const rule = doc.businessRules[i] as BusinessRule;
  let expression = rule.expression;
  let details = rule.details;

  if (correction.structured) {
    if (!details) return refuse(CODES.RULE_NOT_APPROVABLE, "a hand-written rule has no structure to correct; edit its expression instead");
    const s = correction.structured;
    const usesValue = VALUE_KINDS.has(details.kind) || (details.kind === "required-document" && details.operator !== undefined && details.operator !== "required");
    if (s.value !== undefined && !usesValue) return refuse(CODES.RULE_NOT_APPROVABLE, `a ${details.kind} rule has no value to change`);
    const input: BuildInput = {
      kind: details.kind,
      // The identifier is rebuilt from the field's name, so "Order total" becomes orderTotal, never a text that cannot parse.
      field: fieldIdentifier(s.field ?? details.targetField.split(".").pop() ?? details.targetField),
      ...(s.operator ?? details.operator ? { operator: (s.operator ?? details.operator) as BuildInput["operator"] } : {}),
      ...(s.value ?? details.value ? { value: (s.value ?? details.value) as string } : {}),
      ...(s.role ?? details.requiredRole ? { role: (s.role ?? details.requiredRole) as string } : {}),
      ...(s.fieldType ? { fieldType: s.fieldType } : {}),
    };
    const built = buildExpression(input);
    if (!built.ok) return refuse(CODES.INVALID_EXPRESSION, built.message, `businessRules[${i}].expression`);
    expression = built.expression;
    details = {
      ...details,
      ...(s.targetField ? { targetField: s.targetField.slice(0, 130), fieldResolution: "explicit" as const } : {}),
      ...(s.entityId !== undefined ? { entityId: s.entityId } : {}),
      ...(s.fieldId !== undefined ? { fieldId: s.fieldId } : {}),
      ...(s.operator ? { operator: s.operator } : {}),
      ...(s.value !== undefined ? { value: s.value.slice(0, 200) } : {}),
      ...(s.requiredRole !== undefined || s.role !== undefined ? { requiredRole: (s.requiredRole ?? s.role ?? "").slice(0, 64) } : {}),
    };
    if (details.requiredRole === "") delete details.requiredRole;
  } else if (correction.expression !== undefined) {
    const parsed = parseExpression(correction.expression);
    if (!parsed.ok) return refuse(CODES.INVALID_EXPRESSION, `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`, `businessRules[${i}].expression`);
    expression = printExpression(parsed.ast);
  } else {
    return refuse(CODES.RULE_NOT_APPROVABLE, "nothing to correct");
  }
  if (expression === rule.expression && details === rule.details) return refuse(CODES.RULE_NOT_APPROVABLE, "the correction does not change the rule");

  if (details?.approval) {
    const { approval, ...rest } = details;
    void approval;
    details = rest as RuleDetails;
  }
  const corrected: BusinessRule = {
    ...rule,
    status: "candidate",
    expression,
    ...(details ? { details } : {}),
    history: withHistory(rule, {
      at: ctx.now,
      actor: ctx.actor,
      change: "corrected",
      previousExpression: rule.expression,
      ...(rule.details?.targetField ? { previousTargetField: rule.details.targetField } : {}),
      ...(rule.details?.value !== undefined ? { previousValue: rule.details.value } : {}),
      ...(correction.note ? { note: correction.note.slice(0, 300) } : {}),
    }),
  };
  return { ok: true, doc: replace(doc, i, corrected), ruleId, audit: { actionCode: "RULE_CORRECTED", subjectId: ruleId } };
}

export interface ManualRuleInput {
  expression: string;
  mode: RuleDetails["mode"];
  action: RuleDetails["action"];
  requiredRole?: string;
  sourceText?: string;
  /** The queue item this rule resolves, when there is one. Its source becomes the rule's source. */
  fromQueue?: Pick<ReviewQueueItem, "revisionId" | "location" | "sourceText">;
  /**
   * The entity the rule is about (Phase 08A). With it, an approved constraint rule is checked on every record that a
   * generated application creates or changes; without it the rule runs only where a workflow names it.
   */
  entityId?: string;
}

/** Writes a rule by hand. When it resolves a queue item it keeps that item's source, so provenance is not lost. */
export function createManualRule(doc: WeaveSpecDocument, input: ManualRuleInput, ctx: ReviewContext): ReviewResult {
  const parsed = parseExpression(input.expression);
  if (!parsed.ok) return refuse(CODES.INVALID_EXPRESSION, `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`);
  const expression = printExpression(parsed.ast);
  const q = input.fromQueue;
  if (input.entityId && !doc.entities.some((e) => e.id === input.entityId)) return refuse(CODES.DANGLING_REFERENCE, "the entity this rule is about does not exist");
  const id = stableId("rule", q?.revisionId ?? "manual", q?.location ?? ctx.now, expression);
  if (doc.businessRules.some((r) => r.id === id)) return refuse(CODES.DUPLICATE_ID, "this rule already exists");
  const sourceText = (input.sourceText ?? q?.sourceText ?? "").slice(0, 1000);
  const rule: BusinessRule = {
    id,
    status: "candidate",
    expression,
    sourceReferences: q ? [{ documentRevisionId: q.revisionId, location: q.location }] : [],
    manualAuthorship: true,
    details: {
      kind: "manual",
      mode: input.mode,
      sourceText,
      targetField: "(see expression)",
      fieldResolution: "explicit",
      action: input.action,
      ...(input.requiredRole ? { requiredRole: titleCase(input.requiredRole).slice(0, 64) } : {}),
      critical: isCritical(input.action),
      extractionMethod: "written by hand",
      ...(input.entityId ? { entityId: input.entityId } : {}),
    },
    history: [{ at: ctx.now, actor: ctx.actor, change: "extracted", note: q ? "written by hand from the review queue" : "written by hand" }],
  };
  return { ok: true, doc: { ...doc, businessRules: [...doc.businessRules, rule] }, ruleId: id, audit: { actionCode: null, subjectId: id } };
}

/** Adds candidate rules that are not already present (same id, or same source and expression). Roles are not added. */
export function addCandidates(doc: WeaveSpecDocument, candidates: BusinessRule[]): { doc: WeaveSpecDocument; added: number } {
  const have = new Set<string>();
  for (const r of doc.businessRules) {
    have.add(r.id);
    for (const s of r.sourceReferences) have.add(`${s.documentRevisionId}|${s.location}|${r.expression}`);
  }
  const fresh = candidates.filter((c) => {
    const key = c.sourceReferences[0] ? `${c.sourceReferences[0].documentRevisionId}|${c.sourceReferences[0].location}|${c.expression}` : c.id;
    if (have.has(c.id) || have.has(key)) return false;
    have.add(c.id);
    have.add(key);
    return true;
  });
  return { doc: { ...doc, businessRules: [...doc.businessRules, ...fresh] }, added: fresh.length };
}

/** Adds roles by name, skipping names that already exist (compared without regard to letter case). Ids are stable. */
export function addRoles(doc: WeaveSpecDocument, names: string[]): { doc: WeaveSpecDocument; added: string[] } {
  const known = new Set(doc.roles.map((r) => r.name.toLowerCase()));
  const roles = [...doc.roles];
  const added: string[] = [];
  for (const raw of names) {
    const name = titleCase(raw).slice(0, 64);
    if (name === "" || known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    roles.push({ id: stableId("role", name.toLowerCase()), name });
    added.push(name);
  }
  return { doc: { ...doc, roles }, added };
}

/** Queue items that no rule covers yet and that nobody dismissed. */
export function pendingQueue(queue: ReviewQueueItem[], rules: BusinessRule[], dismissed: ReadonlySet<string>): ReviewQueueItem[] {
  return queue.filter((item) => {
    if (dismissed.has(item.key)) return false;
    return !rules.some((r) => r.details?.sourceText === item.sourceText.slice(0, 1000) && r.sourceReferences.some((s) => s.documentRevisionId === item.revisionId));
  });
}
