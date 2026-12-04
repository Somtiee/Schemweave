import { describe, expect, it } from "vitest";
import { buildExpression, contextForRecord, evaluateApprovedRules, evaluateRule, executableRules, explainExpression, explainRule } from "../../../src/core/rules/compile";
import { extractRules, scoreConfidence, splitSentences, type RuleSource } from "../../../src/core/rules/extract";
import { PATTERNS, matchSentence } from "../../../src/core/rules/patterns";
import { parseExpression } from "../../../src/core/expression/parser";
import { printExpression } from "../../../src/core/expression/printer";
import { validate } from "../../../src/core/weavespec/validate";
import type { BusinessRule, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import type { FusionDocument } from "../../../src/core/fusion/types";
import { FUSION_SCHEMA } from "../../../src/core/fusion/types";
import { expectCoverage } from "../../support/coverage";
import { NOW, importFixture, procurementDraft, procurementSources, FUSION } from "./support";

/** A document whose paragraphs are the given sentences. Each sentence gets its own paragraph and location. */
function textSource(sentences: string[], name = "policy.docx"): RuleSource {
  const blocks = sentences.map((text, i) => ({ kind: "paragraph" as const, id: `b${i}`, text, source: { kind: "docx" as const, paragraph: i + 1, section: "S" } }));
  const document: FusionDocument = { schema: FUSION_SCHEMA, fileName: name, fileType: "docx", byteSize: 1, contentHash: "0".repeat(64), structureFingerprint: "x", blocks, issues: [], stats: { blocks: blocks.length, tables: 0, rows: 0, statements: 0, fields: 0, procedures: 0 }, truncated: false };
  return { revisionId: `rev-${name}`, fileName: name, document };
}
const extract = (sentences: string[], schema?: WeaveSpecDocument) => extractRules([textSource(sentences)], schema, { now: NOW });

describe("the rule pattern catalog", () => {
  it.each(PATTERNS.map((p) => [p.id, p] as const))("pattern %s: its documented example gives its documented expression", (_id, p) => {
    const out = extract([p.example]);
    expect(out.issues).toEqual([]);
    expect(out.candidates.map((c) => c.expression)).toEqual([p.expected]);
    expect(out.candidates[0]?.details?.extractionMethod).toBe(`pattern ${p.id}`);
  });

  it("covers every kind of statement the brief lists", () => {
    const kinds = new Set(PATTERNS.map((p) => p.kind));
    for (const k of ["threshold-approval", "approval", "required-document", "role-responsibility", "date-window", "date-bound", "enumeration", "required-field", "status-change", "sequence", "limit"]) {
      expect(kinds.has(k as never), k).toBe(true);
    }
    expect(matchSentence("Stock must not fall below 10 units.")?.kind).toBe("inventory-limit");
    expect(matchSentence("Department spending must not exceed 50,000.")?.kind).toBe("budget-limit");
  });

  it("is deterministic: the same text gives the same candidates and ids", () => {
    const s = PATTERNS.map((p) => p.example);
    expect(extract(s)).toEqual(extract([...s]));
  });
});

describe("the flagship statement", () => {
  const out = extract(["Purchase requests above 500,000 require director approval."]);
  const rule = out.candidates[0] as BusinessRule;

  it("becomes a typed candidate rule with every field the brief names", () => {
    expect(out.candidates).toHaveLength(1);
    expect(rule.status).toBe("candidate");
    expect(rule.id).toMatch(/^rule-[0-9a-f]{16}$/);
    expect(rule.expression).toBe("amount > 500000");
    expect(rule.sourceReferences).toEqual([{ documentRevisionId: "rev-policy.docx", location: 'docx:paragraph 1 in section "S"' }]);
    expect(rule.details).toMatchObject({
      kind: "threshold-approval",
      mode: "trigger",
      sourceText: "Purchase requests above 500,000 require director approval.",
      targetField: "amount",
      fieldResolution: "default",
      operator: ">",
      value: "500000",
      action: "require-approval",
      requiredRole: "Director",
      critical: true,
      extractionMethod: "pattern P01",
    });
    expect(rule.history?.[0]).toMatchObject({ change: "extracted", actor: "extraction", at: NOW });
  });

  it("explains its confidence with the evidence that was actually found, and the weights add up", () => {
    const c = rule.details?.confidence;
    expect(c?.evidence.map((e) => e.signal)).toEqual(expect.arrayContaining(["pattern", "comparison phrase", "amount", "approving role", "requirement wording", "target field"]));
    const sum = Math.round((c?.evidence ?? []).reduce((s, e) => s + e.weight, 0) * 100) / 100;
    expect(c?.score).toBe(Math.max(0, Math.min(1, sum)));
    expect(c?.evidence.find((e) => e.signal === "amount")?.matched).toBe("500,000");
    expect(c?.evidence.find((e) => e.signal === "approving role")?.matched).toBe("Director");
    expect(c?.evidence.find((e) => e.signal === "target field")?.weight).toBeLessThan(0);
  });

  it("scores higher when the target field is found in the schema than when it is defaulted", async () => {
    const { doc } = await procurementDraft();
    const withSchema = extract(["Purchase orders above 500,000 require director approval."], doc).candidates[0] as BusinessRule;
    expect(withSchema.details).toMatchObject({ fieldResolution: "schema", targetField: "PurchaseOrder.Order total" });
    expect(withSchema.details?.entityId).toBe(doc.entities.find((e) => e.name === "PurchaseOrder")?.id);
    expect((withSchema.details?.confidence?.score ?? 0)).toBeGreaterThan(rule.details?.confidence?.score ?? 1);
    expect(withSchema.expression).toBe("orderTotal > 500000");
  });

  it("produces an expression the safe parser accepts and the printer prints back unchanged", () => {
    const parsed = parseExpression(rule.expression);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(printExpression(parsed.ast)).toBe(rule.expression);
  });

  it("explains the rule in one sentence that names the field, comparison and value", () => {
    expect(explainRule(rule)).toBe("When amount is greater than 500000, require approval by Director.");
    expect(explainExpression((parseExpression('status in ["open", "closed"]') as { ok: true; ast: never }).ast)).toBe('Status is one of ["open", "closed"].');
  });

  it("is a valid draft: the candidate passes the model validator", () => {
    const doc = { ...require_empty(), businessRules: out.candidates };
    expect(validate(doc).issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});

function require_empty(): WeaveSpecDocument {
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "ws", name: "t" },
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

describe("wording variants of the supported patterns", () => {
  it.each([
    ["Purchase requests over $500,000 require director approval.", "amount > 500000"],
    ["Orders exceeding 1,250.50 EUR need finance approval.", "amount > 1250.5"],
    ["Invoices at least 100 must be approved by a controller.", "amount >= 100"],
    ["Expenses up to 750 require manager sign-off.", "amount <= 750"],
    ["Bookings below 20 will require the supervisor's approval.", "amount < 20"],
    ["Tickets under 5 must be authorised by the duty officer", "amount < 5"],
  ])("%s gives %s", (sentence, expression) => {
    expect(extract([sentence]).candidates.map((c) => c.expression)).toEqual([expression]);
  });

  it.each([
    ["Quantity must be at least 1.", "quantity >= 1"],
    ["Stock must not fall below 10 units.", "stock >= 10"],
    ["Department spending must not exceed the budget of 50,000.", "departmentSpending <= 50000"],
    ["Discount cannot exceed 15.", "discount <= 15"],
    ["Weight must be less than 80.5.", "weight < 80.5"],
  ])("limit: %s gives %s", (sentence, expression) => {
    expect(extract([sentence]).candidates.map((c) => c.expression)).toEqual([expression]);
  });

  it("converts weeks to days and refuses months and working days instead of guessing", () => {
    expect(extract(["Refunds must be requested within 2 weeks of delivery."]).candidates.map((c) => c.expression)).toEqual(["daysBetween(deliveryDate, now) <= 14"]);
    const months = extract(["Refunds must be requested within 3 months of delivery."]);
    expect(months.candidates).toEqual([]);
    expect(months.queue[0]?.reason).toMatch(/months have different lengths/);
    expect(extract(["Refunds must be requested within 5 working days of delivery."]).queue[0]?.reason).toMatch(/working days/);
  });
});

describe("the manual review queue (unsupported and ambiguous statements)", () => {
  it.each([
    ["Orders above 10000 require approval unless the supplier is preapproved.", "AMBIGUOUS_STATEMENT", /unless/],
    ["Travel claims above 500 or below 100 need manager approval.", "AMBIGUOUS_STATEMENT", /more than one number/],
    ["Purchase orders above 5000 must be approved by a manager or a director.", "AMBIGUOUS_STATEMENT", /more than one role/],
    ["Orders above 5000 do not require approval.", "AMBIGUOUS_STATEMENT", /not\s+require/],
    ["Everything must be done properly and on time.", "UNSUPPORTED_STATEMENT", /none of the supported/],
    ["Staff must not approve their own purchase orders.", "UNSUPPORTED_STATEMENT", /none of the supported/],
    ["Contracts require approval for sick leave longer than 3 days.", "AMBIGUOUS_STATEMENT", /numeric condition/],
  ])("queues %j as %s", (sentence, code, reason) => {
    expectCoverage("AMBIGUOUS_STATEMENT", "validation");
    expectCoverage("UNSUPPORTED_STATEMENT", "validation");
    const out = extract([sentence]);
    expect(out.candidates).toEqual([]);
    expect(out.queue).toHaveLength(1);
    expect(out.queue[0]).toMatchObject({ code, sourceText: sentence });
    expect(out.queue[0]?.reason).toMatch(reason);
    expect(out.queue[0]?.location).toBe('docx:paragraph 1 in section "S"');
  });

  it("does not queue ordinary descriptive text", () => {
    const out = extract(["This section describes how the company buys goods.", "Thanks to everyone who helped.", "Section 4 covers the office."]);
    expect(out.queue).toEqual([]);
    expect(out.candidates).toEqual([]);
  });

  it("keeps what it did understand as hints for whoever writes the rule", () => {
    const q = extract(["Orders above 10000 require director approval unless the supplier is preapproved."]).queue[0];
    expect(q?.hints).toMatchObject({ patternId: "P01", operator: ">", value: "10000", role: "Director" });
  });

  it("reports a matched pattern whose value cannot be exact, and carries on with the other sentences", () => {
    expectCoverage("RULE_EXTRACTION_FAILED", "validation");
    const out = extract(["Orders above 1234567890123456789 require director approval.", "Orders above 100 require director approval."]);
    expect(out.issues).toEqual([expect.objectContaining({ code: "RULE_EXTRACTION_FAILED", severity: "warning" })]);
    expect(out.candidates.map((c) => c.expression)).toEqual(["amount > 100"]);
  });

  it("queues a statement whose target field is equally close to two schema fields", async () => {
    const { doc } = await procurementDraft();
    const twin = structuredClone(doc);
    const po = twin.entities.find((e) => e.name === "PurchaseOrder")!;
    po.fields.push({ id: "fld-dup", name: "Total amount", fieldType: "currency", isPrimaryKey: false, sourceReferences: [] });
    po.fields.push({ id: "fld-dup2", name: "Total value", fieldType: "currency", isPrimaryKey: false, sourceReferences: [] });
    const out = extract(["Orders above 9000 require director approval."], twin);
    expect(out.queue.some((q) => /equally well/.test(q.reason))).toBe(true);
  });
});

describe("deduplication (Requirement 16.7)", () => {
  it("does not create a candidate for a source and expression that already exists, in any status", () => {
    const first = extract(["Orders above 100 require director approval."]);
    for (const status of ["candidate", "approved", "rejected"] as const) {
      const existing = first.candidates.map((c) => ({ ...c, status }));
      const again = extractRules([textSource(["Orders above 100 require director approval."])], undefined, { now: NOW, existing });
      expect(again.candidates, status).toEqual([]);
    }
  });

  it("recognises the same match even when the id changed, by source and expression", () => {
    const first = extract(["Orders above 100 require director approval."]);
    const renamed = first.candidates.map((c) => ({ ...c, id: "someone-renamed-it" }));
    expect(extractRules([textSource(["Orders above 100 require director approval."])], undefined, { now: NOW, existing: renamed }).candidates).toEqual([]);
  });
});

describe("splitting sentences", () => {
  it("splits at sentence ends but not at decimals or abbreviations", () => {
    expect(splitSentences("Amounts above 1.5 need approval. See e.g. the annex. No. 4 applies! Really? Yes.")).toEqual(["Amounts above 1.5 need approval.", "See e.g. the annex.", "No. 4 applies!", "Really?", "Yes."]);
  });
});

describe("confidence scoring", () => {
  it("is the clamped sum of the listed weights", () => {
    const { score, evidence } = scoreConfidence("PX", [{ signal: "amount", matched: "5", weight: 0 }, { signal: "target field", matched: "x", weight: -0.05 }]);
    expect(evidence[0]).toMatchObject({ signal: "pattern", weight: 0.35 });
    expect(score).toBe(0.4);
    expect(scoreConfidence("PX", Array.from({ length: 12 }, () => ({ signal: "role", matched: "r", weight: 0.5 }))).score).toBe(1);
  });
});

describe("building expressions", () => {
  it.each([
    [{ kind: "threshold-approval", field: "amount", operator: ">", value: "500000" }, "amount > 500000"],
    [{ kind: "limit", field: "amount", operator: "<=", value: "0.1" }, "amount <= 0.1"],
    [{ kind: "limit", field: "balance", operator: ">=", value: "-25.5" }, "balance >= -25.5"],
    [{ kind: "approval", field: "x", role: "Line manager" }, "approvals.lineManager == true"],
    [{ kind: "enumeration", field: "status", value: "open|closed" }, 'status in ["open", "closed"]'],
    [{ kind: "date-bound", field: "dueDate", operator: "<=", value: "2026-12-31" }, "dueDate <= @2026-12-31"],
    [{ kind: "required-field", field: "name", fieldType: "integer" }, "name != null"],
    [{ kind: "required-field", field: "name", fieldType: "string" }, 'name != null and name != ""'],
  ] as const)("%j gives %s", (input, expected) => {
    const out = buildExpression({ ...input } as never);
    expect(out).toMatchObject({ ok: true, expression: expected });
  });

  it.each([
    [{ kind: "limit", field: "a", operator: ">", value: "abc" }, /exact number/],
    [{ kind: "limit", field: "a", operator: ">", value: "1234567890123456789" }, /exact number/],
    [{ kind: "limit", field: "a", value: "5" }, /operator/],
    [{ kind: "date-bound", field: "d", operator: "<", value: "2026-02-30" }, /valid calendar date|YYYY-MM-DD/],
    [{ kind: "enumeration", field: "s", value: "only" }, /at least two/],
    [{ kind: "date-window", field: "d", operator: "<=", value: "2.5" }, /whole number/],
  ] as const)("refuses %j", (input, message) => {
    const out = buildExpression({ ...input } as never);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toMatch(message);
  });

  it("never emits an expression that fails to parse, whatever the field text", () => {
    for (const field of ["amount", "Order total", "a-b", "123", "and", "now", "__proto__", "constructor", "ünïcode", ""]) {
      const out = buildExpression({ kind: "limit", field: field || "x", operator: ">", value: "1" });
      if (out.ok) expect(parseExpression(out.expression).ok).toBe(true);
    }
  });
});

describe("evaluating approved rules exactly", () => {
  const rule = (expression: string, extra: Partial<BusinessRule> = {}): BusinessRule => ({ id: "r", status: "approved", expression, sourceReferences: [], manualAuthorship: true, ...extra });

  it("runs only approved rules, and only acknowledged critical ones (Requirement 16.5)", () => {
    const critical = { kind: "threshold-approval", mode: "trigger", sourceText: "x", targetField: "amount", fieldResolution: "default", action: "require-approval", critical: true, extractionMethod: "p" } as const;
    const doc: WeaveSpecDocument = {
      ...require_empty(),
      businessRules: [
        rule("a > 1", { id: "ok" }),
        rule("a > 1", { id: "cand", status: "candidate" }),
        rule("a > 1", { id: "rej", status: "rejected" }),
        rule("a > 1", { id: "crit-unack", details: critical }),
        rule("a > 1", { id: "crit-ack", details: { ...critical, approval: { actor: "u", at: NOW, criticalAcknowledged: true } } }),
      ],
    };
    expect(executableRules(doc).map((r) => r.id)).toEqual(["ok", "crit-ack"]);
  });

  it("applies a threshold to a record at the boundary, in exact decimals", async () => {
    const { doc } = await procurementDraft();
    const entity = doc.entities.find((e) => e.name === "PurchaseOrder")!;
    const trigger = rule("orderTotal > 500000", { details: { kind: "threshold-approval", mode: "trigger", sourceText: "s", targetField: "x", fieldResolution: "schema", action: "require-approval", requiredRole: "Director", critical: false, extractionMethod: "p" } });
    const at = (total: string) => evaluateRule(trigger, contextForRecord(entity, { "Order total": total }));
    expect(at("500000.00")).toMatchObject({ ok: true, triggered: false, action: "require-approval", requiredRole: "Director" });
    expect(at("500000.01")).toMatchObject({ ok: true, triggered: true });
    expect(at("499999.99")).toMatchObject({ ok: true, triggered: false });
    const constraint = rule("orderTotal <= 90");
    expect(evaluateRule(constraint, contextForRecord(entity, { "Order total": 90 }))).toMatchObject({ ok: true, violated: false });
    expect(evaluateRule(constraint, contextForRecord(entity, { "Order total": "90.01" }))).toMatchObject({ ok: true, violated: true });
  });

  it("reports a rule it cannot evaluate instead of skipping it", async () => {
    const { doc } = await procurementDraft();
    const entity = doc.entities.find((e) => e.name === "PurchaseOrder")!;
    const withRules = { ...doc, businessRules: [rule("orderTotal > 5", { id: "needs-number" }), rule("((", { id: "broken" })] };
    const out = evaluateApprovedRules(withRules, entity, { "Order total": "not a number" });
    expect(out).toEqual([expect.objectContaining({ ok: false, ruleId: "needs-number", code: "TYPE_MISMATCH" }), expect.objectContaining({ ok: false, ruleId: "broken", code: "INVALID_EXPRESSION" })]);
  });
});

describe("previously unseen documents", () => {
  it("extracts rules from the independently authored procurement documents with no fixture-specific code", async () => {
    const sources = await procurementSources();
    const { doc } = await procurementDraft();
    const out = extractRules(sources, doc, { now: NOW });
    const byText = (needle: string) => out.candidates.find((c) => c.details?.sourceText.includes(needle));
    expect(byText("250,000")).toMatchObject({ expression: "orderTotal > 250000", details: { requiredRole: "Finance Director", fieldResolution: "schema" } });
    expect(byText("50,000 must be approved")).toMatchObject({ expression: "orderTotal > 50000", details: { requiredRole: "Department Head" } });
    expect(byText("signed quote")?.expression).toBe("documents.signedQuote == true");
    expect(byText("45 days")?.expression).toBe("daysBetween(deliveryDate, now) <= 45");
    expect(byText("above 100,000")).toMatchObject({ expression: "orderTotal > 100000" });
    expect(byText("Contracts require legal")?.expression).toBe("approvals.legal == true");
    // Table rows from the PDF become threshold rules with row-level provenance.
    const rows = out.candidates.filter((c) => c.details?.extractionMethod === "pattern P16");
    expect(rows.map((r) => [r.details?.requiredRole, r.expression])).toEqual([
      ["Buyer", "orderTotal <= 5000"],
      ["Department Head", "orderTotal <= 50000"],
      ["Finance Director", "orderTotal <= 250000"],
    ]);
    expect(rows[0]?.sourceReferences[0]?.location).toMatch(/ row 1$/);
    // A procedure gives ordering rules.
    expect(out.candidates.filter((c) => c.details?.extractionMethod === "pattern P15").length).toBe(2);
    // Statements that no pattern covers wait in the queue.
    expect(out.queue.map((q) => q.sourceText)).toEqual(expect.arrayContaining(["Staff must not approve their own purchase orders.", "Suppliers must be reviewed every 12 months unless the contract says otherwise."]));
    // Every candidate is a candidate, parses, and cites a real revision.
    const revisions = new Set(sources.map((s) => s.revisionId));
    for (const c of out.candidates) {
      expect(c.status).toBe("candidate");
      expect(parseExpression(c.expression).ok).toBe(true);
      expect(revisions.has(c.sourceReferences[0]?.documentRevisionId ?? "")).toBe(true);
    }
    expect(out.roles.map((r) => r.name)).toEqual(["Buyer", "Department Head", "Finance Director", "Legal"]);
  });

  it("works the same on the Phase 03 documents, which it was not tuned against either", async () => {
    const policy = await importFixture(FUSION, "expense-policy.docx");
    const pdf = await importFixture(FUSION, "purchasing-policy.pdf");
    const out = extractRules([{ revisionId: "r1", fileName: "expense-policy.docx", document: policy }, { revisionId: "r2", fileName: "purchasing-policy.pdf", document: pdf }], undefined, { now: NOW });
    expect(out.candidates.map((c) => c.expression)).toEqual(expect.arrayContaining(["amount > 500", "amount > 10000"]));
    expect(out.candidates.find((c) => c.expression === "amount > 10000")?.details?.requiredRole).toBe("Director");
    // The expense table has a Category column, so its rows cannot be one threshold rule and are queued.
    expect(out.queue.some((q) => /depends on "Category"/.test(q.reason))).toBe(true);
  });

  it("extracts nothing from documents that contain no rule-like text", async () => {
    const md = await importFixture(FUSION, "config.json");
    expect(extractRules([{ revisionId: "r", fileName: "config.json", document: md }], undefined, { now: NOW })).toMatchObject({ candidates: [], queue: [] });
  });
});
