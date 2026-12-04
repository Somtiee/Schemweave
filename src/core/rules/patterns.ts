import { camel, titleCase, words } from "../schema/ids";
import type { RuleDetails, RuleKind } from "../weavespec/schema";

/**
 * The supported rule patterns. A pattern is a fixed regular expression over ONE sentence plus a rule that turns its
 * captures into typed rule details. There is no general language understanding here: a sentence either matches a
 * documented form or it goes to the manual review queue. Patterns are tried in the order listed, specific before
 * general, and the first match wins, so the same sentence always yields the same result.
 *
 * Safety: every expression is bounded (no nested quantifiers, no unbounded alternation) and is only run on sentences
 * of at most MAX_SENTENCE characters.
 */

export const MAX_SENTENCE = 600;

/** `numeric` means a number field named in the sentence, with no synonym lookup. `none` means a namespace key, not a schema field. */
export type FieldHint = "money" | "inventory" | "budget" | "date" | "text" | "numeric" | "none";

export interface Evidence {
  signal: string;
  matched: string;
  weight: number;
}

export interface Extracted {
  patternId: string;
  kind: RuleKind;
  mode: RuleDetails["mode"];
  action: RuleDetails["action"];
  /** The thing the rule is about, such as "purchase requests". Used to find an entity. */
  subject?: string;
  /** A field the sentence names itself, such as "quantity". */
  fieldPhrase?: string;
  fieldHint: FieldHint;
  /** The expression identifier used when no schema field matches. */
  fieldDefault: string;
  operator?: NonNullable<RuleDetails["operator"]>;
  /** Decimal text, ISO date, or `a|b|c` for a list. */
  value?: string;
  role?: string;
  actionValue?: string;
  /** Filled when the sentence matched but has a second reading that needs a person. */
  ambiguity?: string;
  evidence: Evidence[];
}

export interface PatternDef {
  id: string;
  kind: RuleKind;
  /** The recognized text form, for documentation. */
  form: string;
  /** The expression form, for documentation. */
  produces: string;
  example: string;
  /** The canonical expression the example gives when no schema is available. */
  expected: string;
  match(sentence: string): Extracted | null;
}

const ART = String.raw`(?:(?:the|an?|each|every|all)\s+)?`;
const CUR = String.raw`(?:[$€£¥]\s?)?`;
const NUM = String.raw`${CUR}(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s?(?:USD|EUR|GBP|JPY|CHF|CAD|AUD|NOK|SEK|DKK))?`;
const GT = "above|over|exceeding|exceeds|more than|greater than|higher than|in excess of";
const GE = "at least|no less than|not less than|a minimum of|minimum of";
const LT = "below|under|less than|lower than|fewer than";
const LE = "at most|no more than|not more than|up to|a maximum of|maximum of|not exceeding|not above|not over";
const CMP = `${GE}|${LE}|${GT}|${LT}`;
const ROLE = String.raw`[A-Za-z][A-Za-z-]*(?:\s[A-Za-z][A-Za-z-]*){0,2}?`;
const APPROVE = String.raw`(?:approval|sign-?off|authori[sz]ation|consent)`;
const SUBJECT = String.raw`[A-Za-z][A-Za-z' -]{1,60}?`;
const WORD = String.raw`[A-Za-z][A-Za-z-]*`;

const re = (body: string) => new RegExp(`^${body}$`, "i");

/** The comparison a phrase stands for. */
export function operatorOf(phrase: string): NonNullable<RuleDetails["operator"]> {
  const p = phrase.toLowerCase().replace(/\s+/g, " ").trim();
  if (new RegExp(`^(?:${GT})$`).test(p)) return ">";
  if (new RegExp(`^(?:${GE})$`).test(p)) return ">=";
  if (new RegExp(`^(?:${LT})$`).test(p)) return "<";
  return "<=";
}

/** Exact decimal text of an amount such as "$500,000.00" or "10000 EUR". Null when it is not a plain amount. */
export function amountText(text: string): { value: string; currency?: string } | null {
  const symbol = /[$€£¥]/.exec(text)?.[0];
  const code = /\b(USD|EUR|GBP|JPY|CHF|CAD|AUD|NOK|SEK|DKK)\b/i.exec(text)?.[1]?.toUpperCase();
  const digits = text.replace(/[$€£¥]/g, "").replace(/\b(USD|EUR|GBP|JPY|CHF|CAD|AUD|NOK|SEK|DKK)\b/gi, "").replace(/\s/g, "");
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(digits)) return null;
  const value = digits.replace(/,/g, "");
  const currency = code ?? (symbol === "$" ? "USD" : symbol === "€" ? "EUR" : symbol === "£" ? "GBP" : symbol === "¥" ? "JPY" : undefined);
  return currency ? { value, currency } : { value };
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const STOP_ROLE = /\b(?:the|a|an|and|or|of|approval|approve|approved|manager approval)\b/i;

/** Normalizes a role phrase. Returns the title-cased role, or the reason it cannot be one role. */
export function roleName(raw: string | undefined): { role?: string; ambiguity?: string } {
  const text = clean((raw ?? "").replace(/^(?:the|an?)\s+/i, ""));
  if (text === "") return {};
  if (/\b(?:or|and)\b|\//i.test(text)) return { role: titleCase(text), ambiguity: `names more than one role ("${text}")` };
  if (STOP_ROLE.test(text) && !/^[A-Za-z-]+(?: [A-Za-z-]+)?$/.test(text)) return { ambiguity: `the role "${text}" is not a clear role name` };
  return { role: titleCase(text) };
}

const hasModal = (s: string): string | null => /\b(must|shall|require[sd]?|needs? to|need|has to|have to|is required|are required|mandatory)\b/i.exec(s)?.[1]?.toLowerCase() ?? null;

function subjectHint(subject: string): FieldHint {
  const w = subject.toLowerCase();
  if (/\b(stock|inventory|on hand|reorder|units in stock)\b/.test(w)) return "inventory";
  if (/\b(budget|spending|spend|expenses?|costs?)\b/.test(w)) return "budget";
  return "money";
}

function ev(signal: string, matched: string, weight: number): Evidence {
  return { signal, matched: matched.slice(0, 200), weight };
}

function thresholdApproval(id: string, m: RegExpExecArray, sentence: string): Extracted {
  const g = m.groups as Record<string, string | undefined>;
  const role = roleName(g.r1 ?? g.r2 ?? g.r3 ?? g.role);
  const amount = amountText(g.num as string);
  const op = operatorOf(g.cmp as string);
  const modal = hasModal(sentence);
  return {
    patternId: id,
    kind: "threshold-approval",
    mode: "trigger",
    action: "require-approval",
    subject: clean(g.subject as string),
    fieldHint: "money",
    fieldDefault: "amount",
    operator: op,
    ...(amount ? { value: amount.value } : {}),
    ...(role.role ? { role: role.role } : {}),
    ...(role.ambiguity ? { ambiguity: role.ambiguity } : {}),
    evidence: [
      ev("comparison phrase", g.cmp as string, 0),
      ev("amount", g.num as string, 0),
      ...(role.role ? [ev("approving role", role.role, 0)] : []),
      ...(modal ? [ev("requirement wording", modal, 0)] : []),
    ],
  };
}

const THRESHOLD_HEAD = `(?<subject>${SUBJECT})\\s+(?<cmp>${CMP})\\s+(?<num>${NUM}),?\\s*`;
const ROLE_APPROVAL = String.raw`(?:(?:written\s+)?${ART}(?<r1>${ROLE})\s+${APPROVE}|(?:written\s+)?${APPROVE}\s+(?:from|by|of)\s+${ART}(?<r2>${ROLE})|${ART}(?<r3>${ROLE})['’]s\s+${APPROVE})`;
const TAIL = String.raw`(?:\s+(?:before|prior to|when|for|in|at)\b.{0,80})?`;

const P01 = re(`${THRESHOLD_HEAD}(?:will\\s+|shall\\s+|must\\s+)?(?:require|requires|need|needs|must obtain|must receive|must have|need to obtain|need to have)\\s+${ROLE_APPROVAL}${TAIL}`);
const P02 = re(`${THRESHOLD_HEAD}(?:must|shall|need to|needs to|have to|has to)\\s+be\\s+(?:approved|signed off|authori[sz]ed|countersigned)\\s+by\\s+${ART}(?<role>${ROLE})${TAIL}`);
const P03 = re(`${THRESHOLD_HEAD}(?:must|shall)\\s+include\\s+${ART}(?<role>${ROLE})\\s+${APPROVE}${TAIL}`);

const DOC_NOUN = String.raw`(?:receipts?|quotes?|quotations?|invoices?|forms?|certificates?|contracts?|statements?|reports?|proofs?|documents?|copy|copies|licen[sc]es?|permits?|evidence|orders?|slips?|tickets?|signatures?|approval letters?|authori[sz]ations?|photos?|attachments?|bills?|agreements?|specifications?)`;
const DOC = String.raw`(?<doc>(?:[A-Za-z-]+\s){0,3}?${DOC_NOUN})`;

const P07 = re(`${ART}${DOC}\\s+(?:is|are)\\s+required\\s+(?:for|when|if)\\s+${THRESHOLD_HEAD.replace(/,\\s\*$/, "")}`);
const P05a = re(`(?<subject>${SUBJECT})\\s+(?:requires?|needs?)\\s+${ROLE_APPROVAL}`);
const P05b = re(`(?<subject>${SUBJECT})\\s+(?:must|shall)\\s+be\\s+(?:approved|signed off|authori[sz]ed)\\s+by\\s+${ART}(?<role>${ROLE})${TAIL}`);

const STATUS_WORD = String.raw`(?:approved|rejected|submitted|paid|shipped|received|cancelled|canceled|completed|closed|verified|delivered|signed|escalated|reviewed)`;
const P13a = re(`(?:when|once|after|if)\\s+${ART}(?<subject>[^,]{2,60}?)\\s+(?:is|are|has been|have been|gets|get)\\s+(?<trigger>${STATUS_WORD}),?\\s+(?:its|their|the)\\s+status\\s+(?:(?:changes|moves|is set|is changed)\\s+to|becomes)\\s+(?<status>${WORD}(?:\\s${WORD}){0,2})`);
const P13b = re(`(?<trigger>${STATUS_WORD})\\s+(?<subject>[A-Za-z][A-Za-z ]{1,40}?)\\s+(?:are|is)\\s+(?:moved|set|changed)\\s+to\\s+(?<status>${WORD}(?:\\s${WORD}){0,2})`);

const STEP_VERB = String.raw`(?:completed|done|finished|approved|signed|received|verified|submitted|uploaded|attached|filed|checked|reviewed|paid)`;
const P14a = re(`(?<a>[A-Za-z][A-Za-z ,'-]{2,60}?)\\s+(?:must|shall|should)\\s+be\\s+${STEP_VERB}\\s+before\\s+(?<b>[A-Za-z][A-Za-z ,'-]{2,60}?)`);
const P14b = re(`(?<b>[A-Za-z][A-Za-z ,'-]{2,60}?)\\s+(?:may|can|must)\\s+only\\s+(?:be\\s+)?(?:\\w+\\s+)?after\\s+(?<a>[A-Za-z][A-Za-z ,'-]{2,60}?)\\s+(?:is|are|has been|have been)\\s+${STEP_VERB}`);

const P09 = re(`(?<subject>${SUBJECT})\\s+(?:must|shall|should)\\s+be\\s+(?<verb>${WORD})\\s+(?:within|no later than)\\s+(?<n>\\d{1,4})\\s+(?<unit>calendar days|working days|business days|days?|weeks?|months?)\\s+(?:of|after|from|since)\\s+${ART}(?<ref>[A-Za-z][A-Za-z -]{1,40}?)`);
const P10 = re(`(?<subject>${SUBJECT})\\s+(?:must|shall)\\s+be\\s+(?<verb>${WORD})\\s+(?<rel>before|after|on or before|on or after|no later than|by)\\s+(?<date>\\d{4}-\\d{2}-\\d{2})`);

const P11 = re(`(?:${ART})(?<field>[A-Za-z][A-Za-z ]{1,40}?)\\s+(?:must|shall)\\s+be\\s+(?:one of|either)\\s+(?<list>.{3,300}?)`);
const P12a = re(`${ART}(?<field>[A-Za-z][A-Za-z ]{1,40}?)\\s+(?:is|are)\\s+(?:required|mandatory)`);
const P12b = re(`${ART}(?<field>[A-Za-z][A-Za-z ]{1,40}?)\\s+(?:must|shall)\\s+(?:not be (?:empty|blank)|be (?:filled in|provided|completed|entered|present))`);

const OF = String.raw`(?:(?:the\s+)?(?:budget|limit|cap|ceiling|amount|total|maximum|minimum)\s+of\s+)?`;
const LIMIT_TAIL = String.raw`(?:\s+(?:units?|items?|pieces?|days?|per\s+\w+|each\s+\w+|a\s+\w+))?`;
const LIMIT_PHRASES: Array<{ re: RegExp; op: NonNullable<RuleDetails["operator"]> }> = [
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|may|should|can|shall)\\s+not\\s+(?:exceed|be\\s+(?:more|greater|higher)\\s+than)\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: "<=" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:cannot|can not)\\s+exceed\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: "<=" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|may|should|can|shall)\\s+not\\s+(?:fall|go|drop)\\s+below\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: ">=" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|should|shall)\\s+(?:not be less than|be at least|be a minimum of|be no less than)\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: ">=" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|should|shall)\\s+(?:be at most|be no more than|be a maximum of)\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: "<=" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|should|shall)\\s+be\\s+(?:less than|below|under)\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: "<" },
  { re: re(`${ART}(?<field>${SUBJECT})\\s+(?:must|should|shall)\\s+be\\s+(?:greater than|more than|above|over)\\s+${OF}(?<num>${NUM})${LIMIT_TAIL}`), op: ">" },
];

const P06a = re(`${ART}(?<subject>${SUBJECT})\\s+(?:must|shall|should|need to|needs to)\\s+(?:include|attach|have|provide|submit|contain|be accompanied by)\\s+${ART}${DOC}(?:\\s+(?:with|before|when|for|to|in|at|by)\\b.{0,80})?`);
const P06b = re(`(?:attach|include|provide|submit|upload)\\s+${ART}${DOC}(?:\\s+(?:with|before|when|for|to|in|at|by)\\b.{0,80})?`);
const P08a = re(`${ART}(?<role>${ROLE})\\s+(?:is responsible for|handles|reviews|verifies|approves|signs off|checks|processes|reconciles|authori[sz]es)\\s+(?<obj>[^\\d]{3,80}?)`);
const P08b = re(`(?<obj>[A-Za-z][A-Za-z ]{2,60}?)\\s+(?:is|are)\\s+(?:handled|reviewed|verified|approved|checked|processed)\\s+by\\s+${ART}(?<role>${ROLE})`);

/** The key a sentence fragment gets inside the `steps.` or `documents.` namespace. */
const ARTICLES = new Set(["the", "a", "an", "each", "every", "all", "any", "this", "that", "these", "those"]);
export function nounKey(text: string): string {
  const head = clean(text).replace(/\b(?:is|are|has|have|been|being)\b.*$/i, "");
  return camel(words(head).filter((w) => !ARTICLES.has(w)).slice(0, 4).join(" "));
}

/** The key of a procedure step: its words up to the first preposition, so "Attach the supplier quote to the form" gives attachSupplierQuote. */
export function stepKey(text: string): string {
  return nounKey(clean(text).split(/\s(?:in|on|at|to|for|with|from|by|into|within)\s/i)[0] ?? "");
}

export const PATTERNS: readonly PatternDef[] = [
  {
    id: "P07",
    kind: "required-document",
    form: "<document> is required for <subject> above|below|at least|at most <amount>",
    produces: "`<field> <op> <n>`; mode trigger; action require-document",
    example: "A signed quote is required for orders above 10000.",
    expected: "amount > 10000",
    match(s) {
      const m = P07.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const amount = amountText(g.num as string);
      return {
        patternId: "P07",
        kind: "required-document",
        mode: "trigger",
        action: "require-document",
        subject: clean(g.subject as string),
        fieldHint: "money",
        fieldDefault: "amount",
        operator: operatorOf(g.cmp as string),
        ...(amount ? { value: amount.value } : {}),
        actionValue: titleCase(clean(g.doc as string)),
        evidence: [ev("document named", g.doc as string, 0), ev("comparison phrase", g.cmp as string, 0), ev("amount", g.num as string, 0), ev("requirement wording", "is required", 0)],
      };
    },
  },
  {
    id: "P01",
    kind: "threshold-approval",
    form: "<subject> above|over|at least|below|at most|up to <amount> require(s) <role> approval (or approval by/from <role>)",
    produces: "`<field> <op> <n>`; mode trigger; action require-approval by the role",
    example: "Purchase requests above 500,000 require director approval.",
    expected: "amount > 500000",
    match(s) {
      const m = P01.exec(s);
      return m ? thresholdApproval("P01", m, s) : null;
    },
  },
  {
    id: "P02",
    kind: "threshold-approval",
    form: "<subject> above|over|at least|below|at most|up to <amount> must be approved by <role>",
    produces: "`<field> <op> <n>`; mode trigger; action require-approval by the role",
    example: "Purchase orders above 10000 must be approved by a director.",
    expected: "amount > 10000",
    match(s) {
      const m = P02.exec(s);
      return m ? thresholdApproval("P02", m, s) : null;
    },
  },
  {
    id: "P03",
    kind: "threshold-approval",
    form: "<subject> above|over|at least|below|at most|up to <amount> must include a <role> approval",
    produces: "`<field> <op> <n>`; mode trigger; action require-approval by the role",
    example: "Claims above 500 must include a manager approval before payment.",
    expected: "amount > 500",
    match(s) {
      const m = P03.exec(s);
      return m ? thresholdApproval("P03", m, s) : null;
    },
  },
  {
    id: "P05",
    kind: "approval",
    form: "<subject> requires <role> approval | <subject> must be approved by <role>",
    produces: "`approvals.<role> == true`; mode constraint; action require-approval",
    example: "Contracts require legal approval.",
    expected: "approvals.legal == true",
    match(s) {
      const m = P05a.exec(s) ?? P05b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string | undefined>;
      const role = roleName(g.r1 ?? g.r2 ?? g.r3 ?? g.role);
      if (!role.role) return null;
      return {
        patternId: "P05",
        kind: "approval",
        mode: "constraint",
        action: "require-approval",
        subject: clean(g.subject as string),
        fieldHint: "none",
        fieldDefault: nounKey(role.role),
        role: role.role,
        ...(role.ambiguity ? { ambiguity: role.ambiguity } : {}),
        evidence: [ev("approving role", role.role, 0), ev("requirement wording", hasModal(s) ?? "requires", 0)],
      };
    },
  },
  {
    id: "P13",
    kind: "status-change",
    form: "When <subject> is <approved|rejected|...>, its status becomes <Status> | <Approved|Rejected|...> <subject> are moved to <Status>",
    produces: '`status == "<trigger>"`; mode trigger; action set-status',
    example: "When a request is approved, its status becomes Approved.",
    expected: 'status == "approved"',
    match(s) {
      const m = P13a.exec(s) ?? P13b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      return {
        patternId: "P13",
        kind: "status-change",
        mode: "trigger",
        action: "set-status",
        subject: clean(g.subject as string),
        fieldHint: "text",
        fieldDefault: "status",
        operator: "==",
        value: (g.trigger as string).toLowerCase(),
        actionValue: titleCase(clean(g.status as string)),
        evidence: [ev("trigger state", g.trigger as string, 0), ev("new status", g.status as string, 0)],
      };
    },
  },
  {
    id: "P14",
    kind: "sequence",
    form: "<step A> must be <completed|approved|uploaded|...> before <step B> | <step B> may only happen after <step A> is <done>",
    produces: "`steps.<step A> == true`; mode constraint; action complete-first",
    example: "Receipts must be uploaded before claims are submitted.",
    expected: "steps.receipts == true",
    match(s) {
      const m = P14a.exec(s) ?? P14b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const key = nounKey(g.a as string);
      if (key === "") return null;
      return {
        patternId: "P14",
        kind: "sequence",
        mode: "constraint",
        action: "complete-first",
        fieldHint: "none",
        fieldDefault: key,
        actionValue: clean(g.b as string).slice(0, 100),
        evidence: [ev("earlier step", g.a as string, 0), ev("later step", g.b as string, 0), ev("ordering word", /before|after/i.exec(s)?.[0] ?? "before", 0)],
      };
    },
  },
  {
    id: "P09",
    kind: "date-window",
    form: "<subject> must be <verb> within <n> days|weeks of|after|from <date name>",
    produces: "`daysBetween(<dateName>Date, now) <= <n days>`; mode constraint; action validate",
    example: "Claims must be submitted within 30 days of purchase.",
    expected: "daysBetween(purchaseDate, now) <= 30",
    match(s) {
      const m = P09.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const unit = (g.unit as string).toLowerCase();
      const n = Number(g.n);
      const refName = clean((g.ref as string).replace(/\s+date$/i, ""));
      const base: Extracted = {
        patternId: "P09",
        kind: "date-window",
        mode: "constraint",
        action: "validate",
        subject: clean(g.subject as string),
        fieldPhrase: `${refName} date`,
        fieldHint: "date",
        fieldDefault: `${camel(refName)}Date`,
        operator: "<=",
        evidence: [ev("time limit", `${g.n} ${g.unit}`, 0), ev("start date named", g.ref as string, 0), ev("requirement wording", hasModal(s) ?? "must", 0)],
      };
      if (/month/.test(unit)) return { ...base, ambiguity: "months have different lengths, so a day count cannot be derived exactly" };
      if (/working|business/.test(unit)) return { ...base, ambiguity: "working days depend on a calendar that the document does not define" };
      return { ...base, value: String(/week/.test(unit) ? n * 7 : n) };
    },
  },
  {
    id: "P10",
    kind: "date-bound",
    form: "<subject> must be <verb> before|after|by|no later than|on or before|on or after YYYY-MM-DD",
    produces: "`<verb>Date <op> @YYYY-MM-DD`; mode constraint; action validate",
    example: "Orders must be placed before 2026-12-31.",
    expected: "placedDate < @2026-12-31",
    match(s) {
      const m = P10.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const rel = (g.rel as string).toLowerCase();
      const op = rel === "before" ? "<" : rel === "after" ? ">" : rel === "on or after" ? ">=" : "<=";
      return {
        patternId: "P10",
        kind: "date-bound",
        mode: "constraint",
        action: "validate",
        subject: clean(g.subject as string),
        fieldPhrase: `${g.verb} date`,
        fieldHint: "date",
        fieldDefault: `${camel(g.verb as string)}Date`,
        operator: op,
        value: g.date as string,
        evidence: [ev("date", g.date as string, 0), ev("relation", g.rel as string, 0), ev("requirement wording", hasModal(s) ?? "must", 0)],
      };
    },
  },
  {
    id: "P11",
    kind: "enumeration",
    form: "<field> must be one of A, B, C",
    produces: '`<field> in ["A", "B", "C"]`; mode constraint; action validate',
    example: "Status must be one of open, closed.",
    expected: 'status in ["open", "closed"]',
    match(s) {
      const m = P11.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const items = (g.list as string)
        .split(/\s*(?:,|;|\bor\b|\|)\s*/i)
        .map((v) => v.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim())
        .filter((v) => v !== "" && !/^(?:and|or)$/i.test(v));
      const unique = [...new Set(items)];
      if (unique.length < 2) return null;
      return {
        patternId: "P11",
        kind: "enumeration",
        mode: "constraint",
        action: "validate",
        fieldPhrase: clean(g.field as string),
        fieldHint: "text",
        fieldDefault: camel(g.field as string),
        operator: "in",
        value: unique.slice(0, 20).join("|"),
        ...(unique.length > 20 ? { ambiguity: "more than 20 allowed values" } : {}),
        evidence: [ev("allowed values", unique.slice(0, 5).join(", "), 0), ev("requirement wording", "must be one of", 0)],
      };
    },
  },
  {
    id: "P04",
    kind: "limit",
    form: "<field> must not exceed <n> | must be at least|at most|less than|greater than <n> | must not fall below <n>",
    produces: "`<field> <op> <n>`; mode constraint; action validate (kind inventory-limit for stock, budget-limit for spending)",
    example: "Amount must not exceed 5000.",
    expected: "amount <= 5000",
    match(s) {
      for (const phrase of LIMIT_PHRASES) {
        const m = phrase.re.exec(s);
        if (!m) continue;
        const g = m.groups as Record<string, string>;
        const amount = amountText(g.num as string);
        const field = clean(g.field as string);
        const hint = subjectHint(field);
        return {
          patternId: "P04",
          kind: hint === "inventory" ? "inventory-limit" : hint === "budget" ? "budget-limit" : "limit",
          mode: "constraint",
          action: "validate",
          fieldPhrase: field,
          fieldHint: hint === "money" ? "numeric" : hint,
          fieldDefault: camel(field),
          operator: phrase.op,
          ...(amount ? { value: amount.value } : {}),
          evidence: [ev("limit wording", /must|may|should|can|cannot|shall/i.exec(s)?.[0] ?? "must", 0), ev("amount", g.num as string, 0)],
        };
      }
      return null;
    },
  },
  {
    id: "P12",
    kind: "required-field",
    form: "<field> is required | <field> must not be empty",
    produces: '`<field> != null and <field> != ""`; mode constraint; action validate',
    example: "Employee name is required.",
    expected: 'employeeName != null and employeeName != ""',
    match(s) {
      const m = P12a.exec(s) ?? P12b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      return {
        patternId: "P12",
        kind: "required-field",
        mode: "constraint",
        action: "validate",
        fieldPhrase: clean(g.field as string),
        fieldHint: "text",
        fieldDefault: camel(g.field as string),
        operator: "required",
        evidence: [ev("requirement wording", hasModal(s) ?? "required", 0)],
      };
    },
  },
  {
    id: "P06",
    kind: "required-document",
    form: "<subject> must include|attach|provide <document> | Attach|Include|Submit <document>",
    produces: "`documents.<document> == true`; mode constraint; action require-document",
    example: "Each expense claim must include a receipt.",
    expected: "documents.receipt == true",
    match(s) {
      const m = P06a.exec(s) ?? P06b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const doc = clean(g.doc as string);
      const key = nounKey(doc);
      if (key === "") return null;
      const modal = hasModal(s);
      return {
        patternId: "P06",
        kind: "required-document",
        mode: "constraint",
        action: "require-document",
        ...(g.subject ? { subject: clean(g.subject) } : {}),
        fieldHint: "none",
        fieldDefault: key,
        actionValue: titleCase(doc),
        evidence: [ev("document named", doc, 0), ev(modal ? "requirement wording" : "imperative step", modal ?? s.split(" ")[0] ?? "", 0)],
      };
    },
  },
  {
    id: "P08",
    kind: "role-responsibility",
    form: "The <role> approves|verifies|reviews|handles|checks|processes <object> | <object> is reviewed|approved|... by <role>",
    produces: '`actor.role == "<Role>"`; mode constraint; action perform',
    example: "The finance clerk verifies invoices.",
    expected: 'actor.role == "Finance Clerk"',
    match(s) {
      const m = P08a.exec(s) ?? P08b.exec(s);
      if (!m) return null;
      const g = m.groups as Record<string, string>;
      const role = roleName(g.role);
      if (!role.role) return null;
      return {
        patternId: "P08",
        kind: "role-responsibility",
        mode: "constraint",
        action: "perform",
        fieldHint: "none",
        fieldDefault: "role",
        role: role.role,
        ...(role.ambiguity ? { ambiguity: role.ambiguity } : {}),
        actionValue: clean(g.obj as string).slice(0, 100),
        evidence: [ev("role", role.role, 0), ev("responsibility verb", /is responsible for|handles|reviews|verifies|approves|signs off|checks|processes|reconciles|authori[sz]es|handled|reviewed|verified|approved|checked|processed/i.exec(s)?.[0] ?? "", 0)],
      };
    },
  },
];

export const PATTERN_IDS = PATTERNS.map((p) => p.id);

/** Tries the patterns in order. Returns the first match. */
export function matchSentence(text: string): Extracted | null {
  const sentence = text.replace(/[.;:!?]+\s*$/, "").trim();
  if (sentence.length > MAX_SENTENCE || sentence.length < 8) return null;
  for (const p of PATTERNS) {
    const hit = p.match(sentence);
    if (hit) return hit;
  }
  return null;
}

/** Two roles joined by "or" near an approval word: the sentence has more than one reading. */
export const SEVERAL_ROLES = /\b(?:by|from)\s+(?:an?\s+|the\s+)?[A-Za-z-]+(?:\s[A-Za-z-]+)?\s+(?:or|and\/or)\s+(?:an?\s+|the\s+)?[A-Za-z-]+|\b[A-Za-z-]+\s+(?:or|and\/or)\s+(?:an?\s+|the\s+)?[A-Za-z-]+\s+(?:approval|sign-?off)\b/i;

/** Words that make a sentence look like a rule even when no pattern matches. Used to fill the review queue, nothing else. */
export const RULE_LIKE = /\b(must|shall|required|requires?|mandatory|approval|approved|approve|limit|exceed|exceeds|at least|at most|no more than|no less than|above|below|up to|within \d|not allowed|prohibited|may not|cannot|only after|responsible|deadline|before|status)\b/i;

/**
 * A comparison followed by a number. When a pattern that captures no number (an approval, a required document, a
 * role) meets this in its sentence, the sentence has a condition the pattern would silently drop, so it is queued.
 */
export const CONDITION_NUMBER = new RegExp(`\\b(?:${CMP}|longer than|shorter than|more than|greater than)\\s+${NUM}`, "i");

/** Wording that gives a second reading. A sentence with any of these is never turned into a candidate automatically. */
export const EXCEPTION_WORDS = /\b(unless|except|excluding|other than|apart from|however|but|although|otherwise|provided that|subject to|depending on|in some cases|at the discretion)\b/i;
export const NEGATED_APPROVAL = /\b(?:do|does|did|will|would)\s+not\s+require|\bno\s+(?:approval|sign-?off)\b|\bwithout\s+(?:approval|sign-?off)\b/i;
export const HEDGES = /\b(?:ideally|generally|usually|normally|typically|preferably|where possible|if possible|as a rule|in principle)\b/i;
