import { stableId } from "../schema/ids";
import { extractRules, type RuleSource } from "../rules/extract";
import { addCandidates } from "../rules/review";
import type { BusinessRule, WeaveSpecDocument } from "../weavespec/schema";
import { unitsOf } from "./docdiff";
import { similarity, wordDiff, type Segment } from "./textdiff";

/**
 * Business-rule changes caused by a revised file, as WeaveSync reads them. The statements a rule came from are compared with
 * the statements of the new revision. A statement that is still there leaves its rule alone, even when a person
 * corrected the rule since: re-reading the text must never overwrite a human decision. A statement that changed gives a
 * proposed change. Nothing here touches the model: `applyRuleChange` returns a new document for the person to approve.
 */

export type RuleChangeKind = "unchanged" | "changed" | "added" | "removed" | "sourceChanged";

export interface RuleChange {
  id: string;
  kind: RuleChangeKind;
  oldRule?: BusinessRule;
  /** The candidate the new revision produces (changed and added). */
  newRule?: BusinessRule;
  oldText: string;
  newText: string;
  oldLocation?: string;
  newLocation?: string;
  segments?: Segment[];
  /** What the change does, in words: "amount > 500000 becomes amount > 1000000". */
  summary: string;
  expressionFrom?: string;
  expressionTo?: string;
  critical: boolean;
  /** `needs-confirmation` when the pairing of the old and the new statement is a guess. */
  confidence: "high" | "needs-confirmation";
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/[.;:!?]+$/, "").toLowerCase();

const isManual = (r: BusinessRule): boolean => r.manualAuthorship || !(r.details?.extractionMethod ?? "").startsWith("pattern");

function keyOf(r: BusinessRule): string {
  const d = r.details;
  return d ? `${d.kind}|${d.targetField}|${(d.requiredRole ?? "").toLowerCase()}|${d.action}` : r.id;
}

function describeChange(oldRule: BusinessRule, next: BusinessRule): string {
  const from = oldRule.details;
  const to = next.details;
  if (from && to && from.kind === to.kind && from.targetField === to.targetField) {
    const parts: string[] = [];
    if (from.value !== to.value) parts.push(`the limit ${from.value ?? "(none)"} becomes ${to.value ?? "(none)"}`);
    if (from.operator !== to.operator) parts.push(`the comparison ${from.operator ?? "(none)"} becomes ${to.operator ?? "(none)"}`);
    if ((from.requiredRole ?? "") !== (to.requiredRole ?? "")) parts.push(`the role ${from.requiredRole ?? "(none)"} becomes ${to.requiredRole ?? "(none)"}`);
    if (parts.length > 0) return `${from.targetField}: ${parts.join(", ")}`;
  }
  return `"${oldRule.expression}" becomes "${next.expression}"`;
}

export interface RuleChangeInput {
  base: WeaveSpecDocument;
  oldRevisionId: string;
  newSource: RuleSource;
  /** Injected so extraction never reads the clock. */
  now: string;
}

export interface RuleChangeSet {
  changes: RuleChange[];
  /** Statements of the new revision that look like rules but no pattern reads them. They need a person. */
  queueCount: number;
}

export function proposeRuleChanges(input: RuleChangeInput): RuleChangeSet {
  const { base, oldRevisionId, newSource, now } = input;
  const oldRules = base.businessRules.filter((r) => r.status !== "rejected" && r.details !== undefined && r.sourceReferences.some((s) => s.documentRevisionId === oldRevisionId));
  const extraction = extractRules([newSource], base, { now });
  const units = unitsOf(newSource.document);
  const unitByText = new Map<string, string>();
  for (const u of units) if (!unitByText.has(norm(u.text))) unitByText.set(norm(u.text), u.location);
  const candidates = extraction.candidates;
  const candidateByText = new Map<string, BusinessRule>();
  for (const c of candidates) if (c.details && !candidateByText.has(norm(c.details.sourceText))) candidateByText.set(norm(c.details.sourceText), c);

  const changes: RuleChange[] = [];
  const claimed = new Set<string>();
  const remaining: BusinessRule[] = [];

  // A. The statement is still in the revision: the rule stays, only its source reference moves.
  for (const rule of oldRules) {
    const text = norm(rule.details?.sourceText ?? "");
    const location = unitByText.get(text) ?? candidateByText.get(text)?.sourceReferences[0]?.location;
    if (text !== "" && location !== undefined) {
      const match = candidateByText.get(text);
      if (match) claimed.add(match.id);
      changes.push({ id: stableId("rc", rule.id, "same"), kind: "unchanged", oldRule: rule, oldText: rule.details?.sourceText ?? "", newText: rule.details?.sourceText ?? "", oldLocation: rule.sourceReferences.find((s) => s.documentRevisionId === oldRevisionId)?.location ?? "", newLocation: location, summary: "The statement is unchanged. The rule keeps its status; its source reference moves to the new revision.", critical: rule.details?.critical === true, confidence: "high" });
    } else remaining.push(rule);
  }

  // B. The statement changed or went: pair it with a statement that is new in this revision.
  const free = candidates.filter((c) => !claimed.has(c.id) && !oldRules.some((r) => norm(r.details?.sourceText ?? "") === norm(c.details?.sourceText ?? "")));
  const taken = new Set<string>();
  const pairs: Array<{ old: BusinessRule; next: BusinessRule; score: number; confident: boolean }> = [];
  const textScore = (a: BusinessRule, b: BusinessRule) => similarity(a.details?.sourceText ?? "", b.details?.sourceText ?? "");
  const automatic = remaining.filter((r) => !isManual(r));
  const pending = new Set(automatic.map((r) => r.id));
  const pair = (oldRule: BusinessRule, next: BusinessRule, confident: boolean) => {
    taken.add(next.id);
    pending.delete(oldRule.id);
    pairs.push({ old: oldRule, next, score: textScore(oldRule, next), confident });
  };
  // Same kind, field, role and action: the same policy with another value.
  for (const o of automatic) {
    const sameKey = free.filter((c) => !taken.has(c.id) && keyOf(c) === keyOf(o));
    if (sameKey.length === 0) continue;
    const others = automatic.filter((x) => pending.has(x.id) && x.id !== o.id && keyOf(x) === keyOf(o));
    const best = [...sameKey].sort((a, b) => textScore(o, b) - textScore(o, a) || (a.id < b.id ? -1 : 1))[0] as BusinessRule;
    pair(o, best, sameKey.length === 1 && others.length === 0 ? true : textScore(o, best) >= 0.5);
  }
  // Anything else that still reads much like an old statement.
  const loose = [...pending].flatMap((id) => {
    const o = automatic.find((x) => x.id === id) as BusinessRule;
    return free.filter((c) => !taken.has(c.id)).map((c) => ({ o, c, s: textScore(o, c) }));
  }).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s || (a.o.id < b.o.id ? -1 : 1) || (a.c.id < b.c.id ? -1 : 1));
  for (const x of loose) if (pending.has(x.o.id) && !taken.has(x.c.id)) pair(x.o, x.c, false);

  for (const p of pairs) {
    changes.push({
      id: stableId("rc", p.old.id, p.next.id),
      kind: "changed",
      oldRule: p.old,
      newRule: p.next,
      oldText: p.old.details?.sourceText ?? "",
      newText: p.next.details?.sourceText ?? "",
      oldLocation: p.old.sourceReferences.find((s) => s.documentRevisionId === oldRevisionId)?.location ?? "",
      newLocation: p.next.sourceReferences[0]?.location ?? "",
      segments: wordDiff(p.old.details?.sourceText ?? "", p.next.details?.sourceText ?? ""),
      summary: describeChange(p.old, p.next),
      expressionFrom: p.old.expression,
      expressionTo: p.next.expression,
      critical: p.old.details?.critical === true || p.next.details?.critical === true,
      confidence: p.confident ? "high" : "needs-confirmation",
    });
  }

  // C. What is left: a rule written by hand whose statement changed needs a person; a read rule whose statement went is removed.
  for (const rule of remaining) {
    if (changes.some((c) => c.oldRule?.id === rule.id)) continue;
    const text = rule.details?.sourceText ?? "";
    if (isManual(rule)) {
      const best = [...units].map((u) => ({ u, s: similarity(text, u.text) })).sort((a, b) => b.s - a.s)[0];
      const near = best && best.s >= 0.5 ? best.u : null;
      changes.push({
        id: stableId("rc", rule.id, "source"),
        kind: "sourceChanged",
        oldRule: rule,
        oldText: text,
        newText: near?.text ?? "",
        oldLocation: rule.sourceReferences.find((s) => s.documentRevisionId === oldRevisionId)?.location ?? "",
        ...(near ? { newLocation: near.location, segments: wordDiff(text, near.text) } : {}),
        summary: near ? "The statement behind a rule written by hand has changed. Read it and decide whether the rule still holds." : "The statement behind a rule written by hand is no longer in the revision.",
        critical: rule.details?.critical === true,
        confidence: "needs-confirmation",
      });
    } else {
      changes.push({
        id: stableId("rc", rule.id, "removed"),
        kind: "removed",
        oldRule: rule,
        oldText: text,
        newText: "",
        oldLocation: rule.sourceReferences.find((s) => s.documentRevisionId === oldRevisionId)?.location ?? "",
        summary: "The statement is no longer in the revision.",
        expressionFrom: rule.expression,
        critical: rule.details?.critical === true,
        confidence: "high",
      });
    }
  }
  for (const c of free) {
    if (taken.has(c.id)) continue;
    changes.push({
      id: stableId("rc", "added", c.id),
      kind: "added",
      newRule: c,
      oldText: "",
      newText: c.details?.sourceText ?? "",
      newLocation: c.sourceReferences[0]?.location ?? "",
      summary: "A new statement reads as a rule. It would be added as a candidate that still needs approval.",
      expressionTo: c.expression,
      critical: c.details?.critical === true,
      confidence: "high",
    });
  }
  const order: Record<RuleChangeKind, number> = { changed: 0, sourceChanged: 1, removed: 2, added: 3, unchanged: 4 };
  changes.sort((a, b) => order[a.kind] - order[b.kind] || (a.oldLocation ?? a.newLocation ?? "").localeCompare(b.oldLocation ?? b.newLocation ?? "") || (a.id < b.id ? -1 : 1));
  return { changes, queueCount: extraction.queue.length };
}

// ---------- applying ----------

export interface RuleDecision {
  accept: boolean;
  /** Required to keep a critical rule approved after its meaning changed. Without it the rule returns to candidate. */
  acknowledgeCritical?: boolean;
}

export interface ApplyContext {
  actor: string;
  now: string;
  oldRevisionId: string;
  newRevisionId: string;
  newFileName: string;
}

export interface ApplyOutcome {
  doc: WeaveSpecDocument;
  applied: boolean;
  /** What happened, for the audit event and the screen. */
  note: string;
}

const replaceRule = (doc: WeaveSpecDocument, rule: BusinessRule): WeaveSpecDocument => ({ ...doc, businessRules: doc.businessRules.map((r) => (r.id === rule.id ? rule : r)) });

function moveReference(rule: BusinessRule, ctx: ApplyContext, location: string | undefined): BusinessRule["sourceReferences"] {
  const kept = rule.sourceReferences.filter((s) => s.documentRevisionId !== ctx.oldRevisionId);
  const moved = rule.sourceReferences.find((s) => s.documentRevisionId === ctx.oldRevisionId);
  return location !== undefined ? [...kept, { documentRevisionId: ctx.newRevisionId, location }] : moved ? [...kept, moved] : kept;
}

/** Moves the source reference of a rule whose statement is unchanged. Status and approval stay as they were. */
export function rebaseRule(doc: WeaveSpecDocument, change: RuleChange, ctx: ApplyContext): ApplyOutcome {
  const rule = change.oldRule ? doc.businessRules.find((r) => r.id === change.oldRule?.id) : undefined;
  if (!rule || change.newLocation === undefined) return { doc, applied: false, note: "nothing to move" };
  return { doc: replaceRule(doc, { ...rule, sourceReferences: moveReference(rule, ctx, change.newLocation) }), applied: true, note: `source reference moved to ${ctx.newFileName}` };
}

export function applyRuleChange(doc: WeaveSpecDocument, change: RuleChange, decision: RuleDecision, ctx: ApplyContext): ApplyOutcome {
  if (change.kind === "unchanged") return rebaseRule(doc, change, ctx);
  if (!decision.accept) return { doc, applied: false, note: "kept out of the model" };
  const history = (rule: BusinessRule, entry: NonNullable<BusinessRule["history"]>[number]): BusinessRule["history"] => [...(rule.history ?? []), entry].slice(-100);

  if (change.kind === "added" && change.newRule) {
    if (doc.businessRules.some((r) => r.id === change.newRule?.id)) return { doc, applied: false, note: "already in the model" };
    return { doc: addCandidates(doc, [change.newRule]).doc, applied: true, note: "added as a candidate" };
  }
  const current = change.oldRule ? doc.businessRules.find((r) => r.id === change.oldRule?.id) : undefined;
  if (!current) return { doc, applied: false, note: "the rule no longer exists" };

  if (change.kind === "removed") {
    const { approval, ...details } = current.details ?? ({} as NonNullable<BusinessRule["details"]>);
    void approval;
    const next: BusinessRule = { ...current, status: "rejected", ...(current.details ? { details: details as NonNullable<BusinessRule["details"]> } : {}), history: history(current, { at: ctx.now, actor: ctx.actor, change: "rejected", note: `no longer stated in ${ctx.newFileName}`.slice(0, 300) }) };
    return { doc: replaceRule(doc, next), applied: true, note: "rule rejected because its statement is gone" };
  }

  if (change.kind === "sourceChanged") {
    if (change.newLocation === undefined) return { doc, applied: false, note: "no statement in the revision to confirm against" };
    const details = current.details ? { ...current.details, sourceText: change.newText.slice(0, 1000) } : undefined;
    const next: BusinessRule = { ...current, sourceReferences: moveReference(current, ctx, change.newLocation), ...(details ? { details } : {}), history: history(current, { at: ctx.now, actor: ctx.actor, change: "corrected", note: `reviewed against the revised statement in ${ctx.newFileName}`.slice(0, 300) }) };
    return { doc: replaceRule(doc, next), applied: true, note: "confirmed against the revised statement" };
  }

  // changed
  const fresh = change.newRule;
  if (!fresh?.details) return { doc, applied: false, note: "no revised rule to apply" };
  const critical = fresh.details.critical === true || current.details?.critical === true;
  const keepApproved = current.status === "approved" && (!critical || decision.acknowledgeCritical === true);
  const { approval, ...freshDetails } = fresh.details;
  void approval;
  const details: NonNullable<BusinessRule["details"]> = { ...freshDetails, critical, ...(keepApproved ? { approval: { actor: ctx.actor, at: ctx.now, criticalAcknowledged: critical && decision.acknowledgeCritical === true } } : {}) };
  let next: BusinessRule = {
    ...current,
    status: keepApproved ? "approved" : "candidate",
    expression: fresh.expression,
    details,
    sourceReferences: moveReference(current, ctx, fresh.sourceReferences[0]?.location),
    history: history(current, { at: ctx.now, actor: ctx.actor, change: "corrected", previousExpression: current.expression, ...(current.details?.targetField ? { previousTargetField: current.details.targetField } : {}), ...(current.details?.value !== undefined ? { previousValue: current.details.value } : {}), note: `revised in ${ctx.newFileName}`.slice(0, 300) }),
  };
  if (keepApproved) next = { ...next, history: history(next, { at: ctx.now, actor: ctx.actor, change: "approved", note: critical ? "critical rule acknowledged with the revision" : "approved with the revision" }) };
  return { doc: replaceRule(doc, next), applied: true, note: keepApproved ? "rule updated and kept approved" : current.status === "approved" ? "rule updated and returned to candidate: the critical change was not acknowledged" : "rule updated" };
}
