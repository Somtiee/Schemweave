import { locate } from "../fusion/source";
import type { FusionBlock, FusionDocument, FusionTable } from "../fusion/types";
import { CODES } from "../registry/codes";
import { camel, singular, stableId, titleCase, words } from "../schema/ids";
import type { BusinessRule, Entity, Field, RuleDetails, WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { buildExpression, fieldIdentifier, type BuildInput } from "./compile";
import { explainRule } from "./compile";
import {
  CONDITION_NUMBER,
  EXCEPTION_WORDS,
  HEDGES,
  MAX_SENTENCE,
  NEGATED_APPROVAL,
  RULE_LIKE,
  SEVERAL_ROLES,
  amountText,
  matchSentence,
  stepKey,
  operatorOf,
  roleName,
  type Evidence,
  type Extracted,
} from "./patterns";

/**
 * Candidate rule extraction. Reads the text blocks and tables that WeaveFusion extracted and returns candidate rules
 * with their evidence, plus a manual review queue for everything that is unsupported or ambiguous. Pure and
 * deterministic: same documents, same schema, same clock value in, same output out. It never changes a draft.
 * It does not claim to understand language: a sentence either matches a documented pattern or is queued.
 */

export interface RuleSource {
  revisionId: string;
  fileName: string;
  document: FusionDocument;
}

export interface ReviewQueueItem {
  key: string;
  revisionId: string;
  fileName: string;
  location: string;
  sourceText: string;
  code: "UNSUPPORTED_STATEMENT" | "AMBIGUOUS_STATEMENT";
  reason: string;
  /** What was understood before the statement was set aside, to help whoever writes the rule by hand. */
  hints: { patternId?: string; operator?: string; value?: string; role?: string; fieldCandidates?: string[] };
}

export interface RoleProposal {
  key: string;
  name: string;
  /** Rule ids that name this role. */
  ruleIds: string[];
  sources: Array<{ revisionId: string; location: string }>;
}

export interface ExtractionResult {
  candidates: BusinessRule[];
  queue: ReviewQueueItem[];
  roles: RoleProposal[];
  issues: ValidationIssue[];
}

export interface ExtractOptions {
  /** Timestamp for the history entry. Injected so extraction never reads the clock. */
  now: string;
  /** Rules already in the draft. A match with the same source and expression is not created again (Requirement 16.7). */
  existing?: BusinessRule[];
}

export const CRITICAL_ACTIONS: ReadonlySet<RuleDetails["action"]> = new Set(["require-approval", "reject", "set-status"]);
export const isCritical = (action: RuleDetails["action"]): boolean => CRITICAL_ACTIONS.has(action);

// ---------- sentences ----------

/** Splits text into sentences at ". ", "! " or "? " followed by a capital letter or digit. Decimal points are not split. */
export function splitSentences(text: string): string[] {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat === "") return [];
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i] as string;
    if ((c === "." || c === "!" || c === "?") && flat[i + 1] === " " && /[A-Z0-9"“(]/.test(flat[i + 2] ?? "")) {
      // Abbreviations such as "e.g." or "No." are not boundaries.
      const before = flat.slice(Math.max(0, i - 4), i + 1);
      if (/\b(?:e\.g|i\.e|No|Mr|Ms|Dr|vs|etc)\.$/i.test(before)) continue;
      out.push(flat.slice(start, i + 1).trim());
      start = i + 2;
    }
  }
  const rest = flat.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

const stripEnd = (s: string) => s.replace(/[.;:]+$/, "").trim();

// ---------- field resolution ----------

const SYNONYMS: Record<"money" | "inventory" | "budget", string[]> = {
  money: ["amount", "total", "value", "price", "cost", "sum", "budget", "payment"],
  inventory: ["quantity", "qty", "stock", "units", "onhand", "count", "level"],
  budget: ["budget", "spend", "spending", "expense", "cost", "total", "amount"],
};

const NUMERIC_TYPES = new Set(["integer", "decimal", "currency"]);

export interface FieldResolution {
  identifier: string;
  display: string;
  entityId?: string;
  fieldId?: string;
  fieldType?: Field["fieldType"];
  how: "schema" | "default";
  /** Evidence line for the confidence list. */
  evidence: Evidence;
  /** More than one equally good field: needs a person. */
  ambiguous?: string[];
}

interface Candidate {
  entity: Entity;
  field: Field;
  score: number;
  how: string;
}

function tokens(text: string): string[] {
  return words(text).map(singular);
}

function overlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(b);
  return a.filter((x) => set.has(x)).length / a.length;
}

/** Finds the schema field a sentence is about. Deterministic: ties are broken by entity then field name. */
export function resolveField(x: Extracted, doc: WeaveSpecDocument | undefined): FieldResolution {
  const fallback = (): FieldResolution => ({
    identifier: fieldIdentifier(x.fieldDefault),
    display: fieldIdentifier(x.fieldDefault),
    how: "default",
    evidence: { signal: "target field", matched: `no matching schema field; defaulted to "${fieldIdentifier(x.fieldDefault)}"`, weight: -0.05 },
  });
  if (!doc || doc.entities.length === 0 || x.fieldHint === "none") return fallback();

  const subjectTokens = x.subject ? tokens(x.subject) : [];
  const phraseTokens = x.fieldPhrase ? tokens(x.fieldPhrase) : [];
  const synonyms = x.fieldHint === "money" || x.fieldHint === "inventory" || x.fieldHint === "budget" ? SYNONYMS[x.fieldHint] : [];
  const candidates: Candidate[] = [];

  for (const entity of doc.entities) {
    const entityScore = subjectTokens.length > 0 ? overlap(tokens(entity.name), subjectTokens) : 0;
    for (const field of entity.fields) {
      const typeOk = x.fieldHint === "date" ? field.fieldType === "date" || field.fieldType === "datetime" : x.fieldHint === "text" ? true : NUMERIC_TYPES.has(field.fieldType);
      if (!typeOk) continue;
      const nameTokens = tokens(field.name);
      let nameScore = 0;
      let how = "";
      if (phraseTokens.length > 0) {
        // Words that only name the entity ("order" in "order status" for the entity Purchase Order) say nothing about the field.
        const entityWords = tokens(entity.name);
        const core = phraseTokens.filter((t) => !entityWords.includes(t));
        const phrase = core.length > 0 ? core : phraseTokens;
        const flat = nameTokens.join(" ");
        if (flat === phraseTokens.join(" ") || flat === phrase.join(" ")) {
          nameScore = 1;
          how = "the field name matches the words in the sentence";
        } else {
          const shorter = phrase.length <= nameTokens.length ? phrase : nameTokens;
          const longer = shorter === phrase ? nameTokens : phrase;
          if (shorter.length > 0 && shorter.every((t) => longer.includes(t))) {
            nameScore = 0.7;
            how = "all the words of the shorter name appear in the longer one";
          }
        }
      }
      if (nameScore === 0 && synonyms.length > 0) {
        const flat = nameTokens.join("");
        if (synonyms.some((s) => nameTokens.includes(s) || flat === s || flat.endsWith(s))) {
          nameScore = 0.6;
          how = `the field name is a common name for a ${x.fieldHint === "inventory" ? "stock quantity" : x.fieldHint === "budget" ? "spending amount" : "monetary amount"}`;
        }
      }
      if (nameScore === 0) continue;
      if (x.fieldHint === "money" && field.fieldType === "currency") nameScore = Math.min(1, nameScore + 0.2);
      const score = Math.round((nameScore * 0.7 + entityScore * 0.3) * 1000) / 1000;
      if (score < 0.45) continue;
      candidates.push({ entity, field, score, how: entityScore > 0 ? `${how}; the entity ${entity.name} matches "${x.subject}"` : how });
    }
  }
  if (candidates.length === 0) return fallback();
  candidates.sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name) || a.field.name.localeCompare(b.field.name));
  const best = candidates[0] as Candidate;
  const tied = candidates.filter((c) => Math.abs(c.score - best.score) < 0.001);
  const result: FieldResolution = {
    identifier: fieldIdentifier(best.field.name),
    display: `${best.entity.name}.${best.field.name}`,
    entityId: best.entity.id,
    fieldId: best.field.id,
    fieldType: best.field.fieldType,
    how: "schema",
    evidence: { signal: "target field", matched: `${best.entity.name}.${best.field.name}: ${best.how}`, weight: best.score >= 0.8 ? 0.25 : 0.15 },
  };
  if (tied.length > 1) result.ambiguous = tied.map((c) => `${c.entity.name}.${c.field.name}`);
  return result;
}

// ---------- confidence ----------

const WEIGHTS: Record<string, number> = {
  "comparison phrase": 0.1,
  amount: 0.1,
  "approving role": 0.1,
  "requirement wording": 0.05,
  "limit wording": 0.05,
  "document named": 0.1,
  "allowed values": 0.1,
  "time limit": 0.1,
  "start date named": 0.1,
  date: 0.1,
  relation: 0.05,
  "trigger state": 0.1,
  "new status": 0.1,
  "earlier step": 0.1,
  "later step": 0.05,
  "ordering word": 0.05,
  role: 0.1,
  "responsibility verb": 0.05,
  "imperative step": 0.05,
  "table header": 0.1,
  "table row": 0.1,
};
export const PATTERN_WEIGHT = 0.35;

export function scoreConfidence(patternId: string, evidence: Evidence[]): { score: number; evidence: Evidence[] } {
  const all: Evidence[] = [{ signal: "pattern", matched: `matched rule pattern ${patternId}`, weight: PATTERN_WEIGHT }, ...evidence.map((e) => ({ ...e, weight: e.weight !== 0 ? e.weight : (WEIGHTS[e.signal] ?? 0.05) }))];
  const total = all.reduce((sum, e) => sum + e.weight, 0);
  return { score: Math.max(0, Math.min(1, Math.round(total * 100) / 100)), evidence: all.slice(0, 20) };
}

export const confidenceLabel = (score: number): "high" | "medium" | "low" => (score >= 0.8 ? "high" : score >= 0.55 ? "medium" : "low");

// ---------- building candidates ----------

const SEVERAL_AMOUNTS = new RegExp(String.raw`(?:[$€£¥]\s?)?\d[\d,]*(?:\.\d+)?`, "g");

function distinctNumbers(sentence: string): number {
  const found = new Set<string>();
  for (const m of sentence.matchAll(SEVERAL_AMOUNTS)) found.add(m[0].replace(/[$€£¥,\s]/g, ""));
  return found.size;
}

interface Located {
  revisionId: string;
  fileName: string;
  location: string;
  sentence: string;
  /** The block kind the text came from. */
  from: FusionBlock["kind"] | "table-row";
}

function toRule(x: Extracted, at: Located, doc: WeaveSpecDocument | undefined, now: string): { rule: BusinessRule } | { fail: string } | { queue: Omit<ReviewQueueItem, "key" | "revisionId" | "fileName" | "location" | "sourceText"> } {
  const resolution = resolveField(x, doc);
  if (resolution.ambiguous) {
    return { queue: { code: "AMBIGUOUS_STATEMENT", reason: `several schema fields fit equally well: ${resolution.ambiguous.join(", ")}`, hints: { patternId: x.patternId, ...(x.operator ? { operator: x.operator } : {}), ...(x.value ? { value: x.value } : {}), ...(x.role ? { role: x.role } : {}), fieldCandidates: resolution.ambiguous } } };
  }
  if (x.ambiguity) {
    return { queue: { code: "AMBIGUOUS_STATEMENT", reason: x.ambiguity, hints: { patternId: x.patternId, ...(x.operator ? { operator: x.operator } : {}), ...(x.value ? { value: x.value } : {}), ...(x.role ? { role: x.role } : {}) } } };
  }
  const needsValue = ["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-window", "date-bound", "enumeration"].includes(x.kind) || (x.kind === "required-document" && x.operator && x.operator !== "required");
  if (needsValue && !x.value) return { fail: "the value could not be read as an exact number" };

  const input: BuildInput = {
    kind: x.kind,
    field: x.fieldHint === "none" ? x.fieldDefault : resolution.identifier,
    ...(x.operator ? { operator: x.operator } : {}),
    ...(x.value ? { value: x.value } : {}),
    ...(x.role ? { role: x.role } : {}),
    ...(resolution.fieldType ? { fieldType: resolution.fieldType } : {}),
  };
  const built = buildExpression(input);
  if (!built.ok) return { fail: built.message };

  const namespace = x.kind === "approval" ? `approvals.${camel(x.role ?? "")}` : x.kind === "sequence" ? `steps.${x.fieldDefault}` : x.kind === "required-document" && (!x.operator || x.operator === "required") ? `documents.${x.fieldDefault}` : x.kind === "role-responsibility" ? "actor.role" : null;
  const targetField = namespace ?? resolution.display;
  const { score, evidence } = scoreConfidence(x.patternId, [...x.evidence, ...(x.fieldHint === "none" ? [] : [resolution.evidence])]);
  const sourceText = at.sentence.slice(0, 1000);
  const details: RuleDetails = {
    kind: x.kind,
    mode: x.mode,
    sourceText,
    targetField,
    fieldResolution: namespace ? "explicit" : resolution.how,
    ...(resolution.entityId && !namespace ? { entityId: resolution.entityId } : {}),
    ...(resolution.fieldId && !namespace ? { fieldId: resolution.fieldId } : {}),
    ...(x.operator ? { operator: x.operator } : {}),
    ...(x.value ? { value: x.value.slice(0, 200) } : {}),
    action: x.action,
    ...(x.actionValue ? { actionValue: x.actionValue.slice(0, 100) } : {}),
    ...(x.role ? { requiredRole: x.role.slice(0, 64) } : {}),
    critical: isCritical(x.action),
    extractionMethod: `pattern ${x.patternId}`,
    confidence: { score, evidence },
  };
  const id = stableId("rule", at.revisionId, at.location, built.expression);
  const rule: BusinessRule = {
    id,
    status: "candidate",
    expression: built.expression,
    sourceReferences: [{ documentRevisionId: at.revisionId, location: at.location }],
    manualAuthorship: false,
    details,
    history: [{ at: now, actor: "extraction", change: "extracted", note: `pattern ${x.patternId}` }],
  };
  return { rule };
}

// ---------- tables: approval matrices ----------

const LIMIT_HEADER = /\b(?:limit|amount|threshold|value|up to|from|spend|budget)\b/i;
const ROLE_HEADER = /\b(?:approver|approved by|approval|role|authori[sz]ed by|sign-?off|owner)\b/i;
const DEADLINE_HEADER = /\b(?:deadline|days|sla|time|due|turnaround|duration)\b/i;

function matrixRows(table: FusionTable): { limitCol: number; roleCol: number; extra: number[]; discriminators: number[] } | null {
  const limitCol = table.columns.findIndex((c) => LIMIT_HEADER.test(c.name));
  const roleCol = table.columns.findIndex((c) => ROLE_HEADER.test(c.name));
  if (limitCol < 0 || roleCol < 0 || limitCol === roleCol) return null;
  const extra = table.columns.map((_, i) => i).filter((i) => i !== limitCol && i !== roleCol);
  const discriminators = extra.filter((i) => !DEADLINE_HEADER.test(table.columns[i]?.name ?? "") && new Set(table.rows.map((r) => (r[i]?.raw ?? "").trim())).size > 1);
  return { limitCol, roleCol, extra, discriminators };
}

function limitCell(text: string): { op: NonNullable<RuleDetails["operator"]>; value: string } | null {
  const t = text.trim();
  const m = /^(up to|at most|no more than|maximum of|max\.?|below|under|less than|above|over|more than|greater than|at least|from|minimum of)?\s*((?:[$€£¥]\s?)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s?(?:USD|EUR|GBP))?)$/i.exec(t);
  if (!m) return null;
  const amount = amountText(m[2] as string);
  if (!amount) return null;
  const phrase = (m[1] ?? "up to").toLowerCase().replace(/\.$/, "");
  const op = phrase === "from" || phrase === "minimum of" ? ">=" : phrase === "max" ? "<=" : operatorOf(phrase === "from" ? "at least" : phrase);
  return { op, value: amount.value };
}

// ---------- why a sentence was set aside ----------

type QueueBody = Omit<ReviewQueueItem, "key" | "revisionId" | "fileName" | "location" | "sourceText">;

/**
 * Gives the most specific reason a rule-like sentence matched no pattern. When it has an exception clause, the part
 * before it is matched on its own, so the queue shows what was understood. Fixed wording only: no text is guessed.
 */
function whyUnmatched(sentence: string): QueueBody {
  const exception = EXCEPTION_WORDS.exec(sentence) ?? NEGATED_APPROVAL.exec(sentence);
  if (exception) {
    const head = sentence.slice(0, exception.index).trim().replace(/[,;]+$/, "");
    const partial = head.length >= 8 ? matchSentence(head) : null;
    const hints: QueueBody["hints"] = partial ? { patternId: partial.patternId, ...(partial.operator ? { operator: partial.operator } : {}), ...(partial.value ? { value: partial.value } : {}), ...(partial.role ? { role: partial.role } : {}) } : {};
    return { code: "AMBIGUOUS_STATEMENT", reason: `the statement contains "${exception[0]}", which a pattern cannot read`, hints };
  }
  if (distinctNumbers(sentence) > 1) return { code: "AMBIGUOUS_STATEMENT", reason: "the statement contains more than one number, so it is unclear which one is the threshold", hints: {} };
  if (SEVERAL_ROLES.test(sentence)) return { code: "AMBIGUOUS_STATEMENT", reason: "the statement names more than one role", hints: {} };
  if (CONDITION_NUMBER.test(sentence)) return { code: "AMBIGUOUS_STATEMENT", reason: "the statement has a numeric condition that no supported pattern captures", hints: {} };
  return { code: "UNSUPPORTED_STATEMENT", reason: "the statement matches none of the supported rule patterns", hints: {} };
}

// ---------- the main entry ----------

function blockText(b: FusionBlock): string[] {
  switch (b.kind) {
    case "paragraph":
    case "statement":
      return splitSentences(b.text);
    case "procedure":
      return b.steps.map((s) => stripEnd(s.text));
    default:
      return [];
  }
}

export function extractRules(sources: RuleSource[], schema: WeaveSpecDocument | undefined, options: ExtractOptions): ExtractionResult {
  const existing = options.existing ?? [];
  const seenKeys = new Set<string>();
  for (const r of existing) {
    seenKeys.add(r.id);
    for (const s of r.sourceReferences) seenKeys.add(`${s.documentRevisionId}|${s.location}|${r.expression}`);
  }
  const candidates: BusinessRule[] = [];
  const queue: ReviewQueueItem[] = [];
  const issues: ValidationIssue[] = [];
  const queued = new Set<string>();

  const enqueue = (at: Located, q: Omit<ReviewQueueItem, "key" | "revisionId" | "fileName" | "location" | "sourceText">) => {
    const key = stableId("rq", at.revisionId, at.location, at.sentence);
    if (queued.has(key)) return;
    queued.add(key);
    queue.push({ key, revisionId: at.revisionId, fileName: at.fileName, location: at.location, sourceText: at.sentence.slice(0, 1000), ...q });
  };

  const add = (rule: BusinessRule) => {
    const loc = rule.sourceReferences[0];
    const dupKey = loc ? `${loc.documentRevisionId}|${loc.location}|${rule.expression}` : rule.id;
    if (seenKeys.has(rule.id) || seenKeys.has(dupKey)) return;
    seenKeys.add(rule.id);
    seenKeys.add(dupKey);
    candidates.push(rule);
  };

  const ordered = [...sources].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.revisionId.localeCompare(b.revisionId));
  for (const source of ordered) {
    for (const block of source.document.blocks) {
      const location = locate(block.source);
      const base = { revisionId: source.revisionId, fileName: source.fileName, location };

      if (block.kind === "table") {
        const matrix = matrixRows(block.table);
        if (!matrix) continue;
        const table = block.table;
        table.rows.forEach((row, index) => {
          const cell = limitCell(row[matrix.limitCol]?.raw ?? "");
          const roleText = (row[matrix.roleCol]?.raw ?? "").trim();
          const at: Located = { ...base, location: `${locate(table.source)} row ${index + 1}`, sentence: table.columns.map((c, i) => `${c.name}: ${(row[i]?.raw ?? "").trim()}`).join(" | "), from: "table-row" };
          if (!cell || roleText === "") return;
          const role = roleName(roleText);
          if (!role.role || role.ambiguity) {
            enqueue(at, { code: "AMBIGUOUS_STATEMENT", reason: role.ambiguity ?? "the approver cell is not a single role", hints: { patternId: "P16", operator: cell.op, value: cell.value } });
            return;
          }
          if (matrix.discriminators.length > 0) {
            const names = matrix.discriminators.map((i) => table.columns[i]?.name ?? "").join(", ");
            enqueue(at, { code: "AMBIGUOUS_STATEMENT", reason: `the row also depends on "${names}", which a single threshold rule cannot express`, hints: { patternId: "P16", operator: cell.op, value: cell.value, role: role.role } });
            return;
          }
          const ignored = matrix.extra.map((i) => table.columns[i]?.name ?? "").filter(Boolean);
          const x: Extracted = {
            patternId: "P16",
            kind: "threshold-approval",
            mode: "trigger",
            action: "require-approval",
            subject: table.title,
            fieldHint: "money",
            fieldDefault: "amount",
            operator: cell.op,
            value: cell.value,
            role: role.role,
            evidence: [
              { signal: "table header", matched: `"${table.columns[matrix.limitCol]?.name}" is a limit column and "${table.columns[matrix.roleCol]?.name}" an approver column`, weight: 0 },
              { signal: "table row", matched: `row ${index + 1}: ${(row[matrix.limitCol]?.raw ?? "").trim()} approved by ${role.role}`, weight: 0 },
              ...(ignored.length > 0 ? [{ signal: "ignored columns", matched: ignored.join(", "), weight: -0.05 }] : []),
            ],
          };
          const out = toRule(x, at, schema, options.now);
          if ("rule" in out) add(out.rule);
          else if ("queue" in out) enqueue(at, out.queue);
          else issues.push({ code: CODES.RULE_EXTRACTION_FAILED, severity: "warning", path: at.location, message: out.fail });
        });
        continue;
      }

      const texts = blockText(block);
      if (block.kind === "procedure" && block.steps.length >= 2) {
        // Consecutive numbered steps are an order: each step needs the one before it done first.
        const steps = block.steps.slice(0, 20);
        for (let i = 1; i < steps.length; i++) {
          const prev = steps[i - 1] as { number: number; text: string };
          const cur = steps[i] as { number: number; text: string };
          const key = stepKey(prev.text);
          if (key === "") continue;
          const at: Located = { ...base, location: `${location} step ${cur.number}`, sentence: `${prev.number}. ${stripEnd(prev.text)}  then  ${cur.number}. ${stripEnd(cur.text)}`, from: "procedure" };
          const x: Extracted = {
            patternId: "P15",
            kind: "sequence",
            mode: "constraint",
            action: "complete-first",
            fieldHint: "none",
            fieldDefault: key,
            actionValue: stripEnd(cur.text).slice(0, 100),
            evidence: [
              { signal: "earlier step", matched: `step ${prev.number}: ${stripEnd(prev.text)}`, weight: 0 },
              { signal: "later step", matched: `step ${cur.number}: ${stripEnd(cur.text)}`, weight: 0 },
              { signal: "ordering word", matched: "consecutive numbered steps", weight: 0 },
            ],
          };
          const out = toRule(x, at, schema, options.now);
          if ("rule" in out) add(out.rule);
          else if ("queue" in out) enqueue(at, out.queue);
          else issues.push({ code: CODES.RULE_EXTRACTION_FAILED, severity: "warning", path: at.location, message: out.fail });
        }
      }

      for (const sentence0 of texts) {
        const sentence = stripEnd(sentence0);
        if (sentence.length < 8 || sentence.length > MAX_SENTENCE) {
          if (sentence.length > MAX_SENTENCE && RULE_LIKE.test(sentence)) {
            enqueue({ ...base, sentence, from: block.kind }, { code: "UNSUPPORTED_STATEMENT", reason: `the sentence is longer than ${MAX_SENTENCE} characters`, hints: {} });
          }
          continue;
        }
        const at: Located = { ...base, sentence: sentence0, from: block.kind };
        const queueWorthy =
          block.kind === "statement" ||
          /\b(?:must|shall|required?|requires?|needs?|prohibited|may not|cannot|not allowed|mandatory|approves?|reviews?|verifies|is responsible)\b/i.test(sentence);

        const hit = matchSentence(sentence);
        if (!hit) {
          if (queueWorthy && RULE_LIKE.test(sentence)) enqueue(at, whyUnmatched(sentence));
          continue;
        }
        const exception = EXCEPTION_WORDS.exec(sentence)?.[0] ?? NEGATED_APPROVAL.exec(sentence)?.[0] ?? HEDGES.exec(sentence)?.[0];
        if (exception) {
          enqueue(at, { code: "AMBIGUOUS_STATEMENT", reason: `the statement contains "${exception}", which can change its meaning`, hints: { patternId: hit.patternId, ...(hit.operator ? { operator: hit.operator } : {}), ...(hit.value ? { value: hit.value } : {}), ...(hit.role ? { role: hit.role } : {}) } });
          continue;
        }
        if (!hit.value && CONDITION_NUMBER.test(sentence)) {
          enqueue(at, { code: "AMBIGUOUS_STATEMENT", reason: "the statement has a numeric condition that this pattern does not capture, so the rule would be broader than the sentence", hints: { patternId: hit.patternId, ...(hit.role ? { role: hit.role } : {}) } });
          continue;
        }
        if (["threshold-approval", "limit", "inventory-limit", "budget-limit"].includes(hit.kind) && distinctNumbers(sentence) > 1) {
          enqueue(at, { code: "AMBIGUOUS_STATEMENT", reason: "the statement contains more than one number, so it is unclear which one is the threshold", hints: { patternId: hit.patternId, ...(hit.operator ? { operator: hit.operator } : {}), ...(hit.role ? { role: hit.role } : {}) } });
          continue;
        }
        const out = toRule(hit, at, schema, options.now);
        if ("rule" in out) add(out.rule);
        else if ("queue" in out) enqueue(at, out.queue);
        else issues.push({ code: CODES.RULE_EXTRACTION_FAILED, severity: "warning", path: `${source.fileName} ${location}`, message: out.fail });
      }
    }
  }

  candidates.sort((a, b) => (a.sourceReferences[0]?.location ?? "").localeCompare(b.sourceReferences[0]?.location ?? "") || (a.id < b.id ? -1 : 1));
  return { candidates, queue, roles: proposeRoles(candidates, schema), issues };
}

// ---------- roles ----------

export function proposeRoles(rules: BusinessRule[], schema: WeaveSpecDocument | undefined): RoleProposal[] {
  const known = new Set((schema?.roles ?? []).map((r) => r.name.toLowerCase()));
  const byName = new Map<string, RoleProposal>();
  for (const r of rules) {
    const name = r.details?.requiredRole;
    if (!name) continue;
    const lower = name.toLowerCase();
    if (known.has(lower)) continue;
    const entry = byName.get(lower) ?? { key: stableId("role", lower), name: titleCase(name), ruleIds: [], sources: [] };
    entry.ruleIds.push(r.id);
    for (const s of r.sourceReferences) entry.sources.push({ revisionId: s.documentRevisionId, location: s.location });
    byName.set(lower, entry);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Description lines for a candidate: used by the review page. */
export function describeCandidate(rule: BusinessRule): { sentence: string; confidence: number | null } {
  return { sentence: explainRule(rule), confidence: rule.details?.confidence?.score ?? null };
}
