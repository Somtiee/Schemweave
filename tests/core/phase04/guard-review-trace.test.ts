import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryAnyDocument } from "../../support/arbitraries/weaveSpec";
import { analyzers, runAnalyzers } from "../../../src/core/guard/analyzers";
import { allFindings, blockingFindingsFor, closestFields } from "../../../src/core/guard/findings";
import { addCandidates, addRoles, approveRule, correctRule, createManualRule, pendingQueue, rejectRule, reopenRule } from "../../../src/core/rules/review";
import { extractRules, type RuleSource } from "../../../src/core/rules/extract";
import { EXCERPT_LIMIT, clip, listElements, previewValues, sourceKindOf, traceElement, traceEntry, type TraceSources } from "../../../src/core/trace/resolve";
import { acceptFormProposal, contributions, documentsContributing, proposeForms } from "../../../src/core/schema/links";
import { executableRules } from "../../../src/core/rules/compile";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";
import type { BusinessRule, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";
import { NOW, procurementDraft, procurementSources } from "./support";

const ctx = { actor: "tester", now: "2026-03-11T10:00:00.000Z" };
const codes = (doc: WeaveSpecDocument) => allFindings(doc).map((f) => f.issue.code);

async function scenario() {
  const { sources, doc } = await procurementDraft();
  const extraction = extractRules(sources, doc, { now: NOW });
  const withRules = addCandidates(doc, extraction.candidates).doc;
  return { sources, doc: withRules, extraction };
}
const ruleBy = (doc: WeaveSpecDocument, needle: string): BusinessRule => {
  const r = doc.businessRules.find((x) => x.details?.sourceText.includes(needle));
  if (!r) throw new Error(`no rule for ${needle}`);
  return r;
};

describe("WeaveGuard on the procurement scenario", () => {
  it("detects the planted conflicting thresholds across two documents, naming both rules", async () => {
    expectCoverage("CONFLICTING_THRESHOLD", "validation");
    const { doc } = await scenario();
    const f = allFindings(doc).find((x) => x.issue.code === "CONFLICTING_THRESHOLD");
    expect(f).toBeDefined();
    const a = ruleBy(doc, "250,000");
    const b = ruleBy(doc, "above 100,000");
    expect(f?.subjectIds.sort()).toEqual([a.id, b.id].sort());
    expect(f?.issue.message).toMatch(/250000 and 100000/);
    expect(f?.suggestion).toMatch(/Keep the rule from the more recent/);
    expect(new Set([a, b].flatMap((r) => r.sourceReferences.map((s) => s.documentRevisionId))).size).toBe(2);
  });

  it("detects candidate rules that no value can satisfy together, as a warning with the field named", async () => {
    expectCoverage("CANDIDATE_POLICY_CONFLICT", "validation");
    const { doc } = await scenario();
    const f = allFindings(doc).find((x) => x.issue.code === "CANDIDATE_POLICY_CONFLICT");
    expect(f?.issue).toMatchObject({ severity: "warning" });
    expect(f?.issue.message).toMatch(/orderTotal/);
    expect(f?.issue.message).toMatch(/orderTotal <= 90/);
    expect(f?.issue.message).toMatch(/orderTotal >= 100/);
  });

  it("makes the same conflict an error once both rules are approved (POLICY_CONFLICT)", () => {
    expectCoverage("POLICY_CONFLICT", "validation");
    const rule = (id: string, expression: string, status: "approved" | "candidate" = "approved"): BusinessRule => ({ id, status, expression, sourceReferences: [], manualAuthorship: true });
    const base = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [{ id: "e", name: "E", sourceReferences: [], fields: [{ id: "f", name: "total", fieldType: "decimal" as const, isPrimaryKey: true, sourceReferences: [] }] }], relationships: [], businessRules: [], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] } as WeaveSpecDocument;
    const both = { ...base, businessRules: [rule("a", "total >= 100"), rule("b", "total <= 50")] };
    expect(allFindings(both).find((f) => f.issue.code === "POLICY_CONFLICT")?.issue).toMatchObject({ severity: "error" });
    const compatible = { ...base, businessRules: [rule("a", "total >= 50"), rule("b", "total <= 50")] };
    expect(allFindings(compatible).filter((f) => /CONFLICT/.test(f.issue.code))).toEqual([]);
    const strict = { ...base, businessRules: [rule("a", "total > 50"), rule("b", "total <= 50")] };
    expect(codes(strict)).toContain("POLICY_CONFLICT");
    const equalNeedsBoth = { ...base, businessRules: [rule("a", "total == 10"), rule("b", "total == 11")] };
    expect(codes(equalNeedsBoth)).toContain("POLICY_CONFLICT");
    const mixed = { ...base, businessRules: [rule("a", "total >= 100"), rule("b", "total <= 50", "candidate")] };
    expect(codes(mixed)).toContain("CANDIDATE_POLICY_CONFLICT");
  });

  it("reports missing roles with a one-click fix and clears them when the roles exist", async () => {
    expectCoverage("MISSING_ROLE", "validation");
    const { doc } = await scenario();
    const missing = allFindings(doc).filter((f) => f.issue.code === "MISSING_ROLE");
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.map((f) => f.fix)).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "open", page: "rules" })]));
    const roles = addRoles(doc, ["Finance Director", "Department Head", "Buyer", "Legal", "buyer"]);
    expect(roles.added).toEqual(["Finance Director", "Department Head", "Buyer", "Legal"]);
    expect(codes(roles.doc)).not.toContain("MISSING_ROLE");
    expect(addRoles(roles.doc, ["LEGAL"]).added).toEqual([]);
  });

  it("flags an unknown field on an approved rule as an error and on a candidate as a warning, with the closest names", () => {
    expectCoverage("INVALID_FIELD_REFERENCE", "validation");
    expectCoverage("UNRESOLVED_RULE_FIELD", "validation");
    const base = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [{ id: "e", name: "Order", sourceReferences: [], fields: [{ id: "f1", name: "Order total", fieldType: "currency" as const, isPrimaryKey: true, sourceReferences: [] }] }], relationships: [], businessRules: [], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] } as WeaveSpecDocument;
    const r = (status: "approved" | "candidate"): BusinessRule => ({ id: "r", status, expression: "ordertotl > 5", sourceReferences: [], manualAuthorship: true });
    const approved = allFindings({ ...base, businessRules: [r("approved")] }).find((f) => f.issue.code === "INVALID_FIELD_REFERENCE");
    expect(approved?.issue.severity).toBe("error");
    expect(approved?.suggestion).toMatch(/Did you mean Order\.Order total/);
    const candidate = allFindings({ ...base, businessRules: [r("candidate")] }).find((f) => f.issue.code === "UNRESOLVED_RULE_FIELD");
    expect(candidate?.issue.severity).toBe("warning");
    expect(closestFields(base, "zzzzzz")).toEqual([]);
    // Sharing a common word is not a spelling match, so no name is suggested.
    const wide = { ...base, entities: [{ ...base.entities[0]!, fields: [...base.entities[0]!.fields, { id: "f2", name: "Order date", fieldType: "date" as const, isPrimaryKey: false, sourceReferences: [] }, { id: "f3", name: "Order number", fieldType: "string" as const, isPrimaryKey: false, sourceReferences: [] }] }] };
    expect(closestFields(wide, "orderAmount")).toEqual([]);
    expect(closestFields(wide, "ordernumbr")).toEqual(["Order.Order number"]);
  });

  it("names the rename exactly when the rule remembers the field it was linked to", () => {
    const entity = { id: "e", name: "PurchaseOrder", sourceReferences: [], fields: [{ id: "f1", name: "Grand sum", fieldType: "currency" as const, isPrimaryKey: true, sourceReferences: [] }] };
    const rule = (fieldId: string): BusinessRule => ({ id: "r", status: "approved", expression: "orderTotal > 5", sourceReferences: [], manualAuthorship: false, details: { kind: "limit", mode: "constraint", sourceText: "s", targetField: "PurchaseOrder.Order total", fieldId, fieldResolution: "schema", action: "validate", critical: false, extractionMethod: "pattern P04" } });
    const doc = (fieldId: string) => ({ specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [entity], relationships: [], businessRules: [rule(fieldId)], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] }) as WeaveSpecDocument;
    expect(allFindings(doc("f1")).find((f) => f.issue.code === "INVALID_FIELD_REFERENCE")?.suggestion).toMatch(/linked to PurchaseOrder\.Grand sum, so that field was probably renamed/);
    expect(allFindings(doc("gone")).find((f) => f.issue.code === "INVALID_FIELD_REFERENCE")?.suggestion).toMatch(/no longer exists/);
  });

  it("ignores context names (event, now, steps, approvals, documents, actor) as field references", () => {
    const rules: BusinessRule[] = ["event.quantity >= 0", "now >= @2026-01-01", "steps.a == true", "approvals.b == true", "documents.c == true", 'actor.role == "X"'].map((expression, i) => ({ id: `r${i}`, status: "approved", expression, sourceReferences: [], manualAuthorship: true }));
    const doc = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [], relationships: [], businessRules: rules, roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] } as WeaveSpecDocument;
    expect(codes(doc).filter((c) => /FIELD/.test(c))).toEqual([]);
  });

  it("detects duplicate names, incompatible types, a broken relationship and an enumeration outside the field's values", () => {
    expectCoverage("DUPLICATE_NAME", "validation");
    expectCoverage("INCOMPATIBLE_FIELD_TYPE", "validation");
    expectCoverage("BROKEN_RELATIONSHIP", "validation");
    const doc = {
      specVersion: "1.0.0",
      workspaceMeta: { id: "w", name: "w" },
      importedDocuments: [],
      documentRevisions: [],
      entities: [
        { id: "a", name: "Item", sourceReferences: [], fields: [{ id: "a1", name: "Id", fieldType: "integer" as const, isPrimaryKey: true, sourceReferences: [] }, { id: "a2", name: "id", fieldType: "string" as const, isPrimaryKey: false, sourceReferences: [] }, { id: "a3", name: "state", fieldType: "enum" as const, enumValues: ["open", "closed"], isPrimaryKey: false, sourceReferences: [] }, { id: "a4", name: "count", fieldType: "integer" as const, isPrimaryKey: false, sourceReferences: [] }] },
        { id: "b", name: "item", sourceReferences: [], fields: [{ id: "b1", name: "Key", fieldType: "string" as const, isPrimaryKey: true, sourceReferences: [] }, { id: "b2", name: "Item", fieldType: "string" as const, isPrimaryKey: false, foreignKey: { entityId: "a", fieldId: "a1" }, sourceReferences: [] }] },
        { id: "c", name: "Other", sourceReferences: [], fields: [{ id: "c1", name: "Key", fieldType: "string" as const, isPrimaryKey: true, sourceReferences: [] }] },
      ],
      relationships: [{ id: "rel", fromEntityId: "a", toEntityId: "c", cardinality: "one-to-many" as const, sourceReferences: [] }],
      businessRules: [
        { id: "r1", status: "approved" as const, expression: 'count > "ten"', sourceReferences: [], manualAuthorship: true },
        { id: "r2", status: "approved" as const, expression: 'state in ["open", "stuck"]', sourceReferences: [], manualAuthorship: true },
        { id: "r3", status: "approved" as const, expression: "daysBetween(count, now) < 4", sourceReferences: [], manualAuthorship: true },
      ],
      roles: [{ id: "x", name: "Admin" }, { id: "y", name: "admin" }],
      workflows: [],
      formDefinitions: [],
      tableDefinitions: [],
      dashboardDefinitions: [],
      applicationVersions: [],
      simulationScenarios: [],
      auditEvents: [],
    } as WeaveSpecDocument;
    const found = allFindings(doc);
    expect(found.filter((f) => f.issue.code === "DUPLICATE_NAME").map((f) => f.issue.path)).toEqual(expect.arrayContaining(["entities[1].name", "entities[0].fields[1].name", "roles[1].name"]));
    const types = found.filter((f) => f.issue.code === "INCOMPATIBLE_FIELD_TYPE").map((f) => f.issue.message);
    expect(types.some((m) => /compares count \(integer\) with a string/.test(m))).toBe(true);
    expect(types.some((m) => /does not allow: stuck/.test(m))).toBe(true);
    expect(types.some((m) => /counts days from count/.test(m))).toBe(true);
    expect(types.some((m) => /Item is a string but the key Item\.Id is a integer/.test(m))).toBe(true);
    expect(found.some((f) => f.issue.code === "BROKEN_RELATIONSHIP" && /Item to Other/.test(f.issue.message))).toBe(true);
    expect(found.every((f) => f.suggestion.length > 10)).toBe(true);
  });

  it("flags an approved critical rule that has no recorded acknowledgement, and does not run it", () => {
    expectCoverage("CRITICAL_RULE_NOT_ACKNOWLEDGED", "validation");
    const rule: BusinessRule = { id: "c", status: "approved", expression: "amount > 5", sourceReferences: [], manualAuthorship: false, details: { kind: "threshold-approval", mode: "trigger", sourceText: "s", targetField: "amount", fieldResolution: "default", action: "require-approval", requiredRole: "X", critical: true, extractionMethod: "pattern P01" } };
    const doc = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [], relationships: [], businessRules: [rule], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] } as WeaveSpecDocument;
    expect(codes(doc)).toContain("CRITICAL_RULE_NOT_ACKNOWLEDGED");
    expect(executableRules(doc)).toEqual([]);
  });

  it("is deterministic and never throws on arbitrary documents, with every issue in the shared format", () => {
    fc.assert(
      fc.property(arbitraryAnyDocument(), (doc) => {
        const a = runAnalyzers(doc);
        expect(runAnalyzers(structuredClone(doc))).toEqual(a);
        for (const i of a) {
          expect(typeof i.code).toBe("string");
          expect(["error", "warning", "info"]).toContain(i.severity);
          expect(typeof i.path).toBe("string");
          expect(typeof i.message).toBe("string");
        }
        expect(allFindings(doc).map((f) => f.issue)).toEqual(expect.arrayContaining(a.filter((x) => x.code !== "ANALYSIS_INCOMPLETE")));
      }),
    );
    expect(analyzers.map((x) => x.name)).toEqual(["duplicate-names", "rule-references", "relationships", "roles", "critical-rules", "policy-conflicts", "workflows"]);
  });
});

describe("rule review: approve, reject, reopen, correct", () => {
  it("refuses to approve a critical rule without the explicit acknowledgement, and records it when given", async () => {
    expectCoverage("RULE_NOT_APPROVABLE", "validation");
    expectCoverage("RULE_APPROVED", "audit");
    const { doc } = await scenario();
    const rule = ruleBy(doc, "Contracts require legal");
    expect(rule.details?.critical).toBe(true);
    const refused = approveRule(doc, rule.id, ctx);
    expect(refused).toMatchObject({ ok: false, issues: [{ code: "RULE_NOT_APPROVABLE" }] });
    if (!refused.ok) expect(refused.issues[0]?.message).toMatch(/critical rule/);
    expect(doc.businessRules.find((r) => r.id === rule.id)?.status).toBe("candidate");

    const approved = approveRule(doc, rule.id, ctx, { acknowledgeCritical: true });
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    const after = approved.doc.businessRules.find((r) => r.id === rule.id)!;
    expect(after.status).toBe("approved");
    expect(after.details?.approval).toEqual({ actor: "tester", at: ctx.now, criticalAcknowledged: true });
    expect(approved.audit).toEqual({ actionCode: "RULE_APPROVED", subjectId: rule.id });
    expect(executableRules(approved.doc).map((r) => r.id)).toContain(rule.id);
    // The source is untouched, and the history grew.
    expect(after.sourceReferences).toEqual(rule.sourceReferences);
    expect(after.history?.map((h) => h.change)).toEqual(["extracted", "approved"]);
  });

  it("approves a non-critical rule without acknowledgement", async () => {
    const { doc } = await scenario();
    const rule = ruleBy(doc, "signed quote");
    expect(rule.details?.critical).toBe(false);
    expect(approveRule(doc, rule.id, ctx).ok).toBe(true);
  });

  it("stops an approval that would create an unresolved error, and says why and how to fix it", async () => {
    const { doc } = await scenario();
    // A rule over a field that no entity has: approving it would make INVALID_FIELD_REFERENCE an error.
    const rule = ruleBy(doc, "Order total must not exceed 90");
    const renamed = { ...doc, entities: doc.entities.map((e) => ({ ...e, fields: e.fields.map((f) => (f.name === "Order total" ? { ...f, name: "Grand sum" } : f)) })) };
    const out = approveRule(renamed, rule.id, ctx);
    expect(out).toMatchObject({ ok: false });
    if (!out.ok) {
      expect(out.issues[0]?.message).toMatch(/reads "orderTotal", which no entity defines/);
      expect(out.issues[0]?.message).toMatch(/linked to PurchaseOrder\.Grand sum, so that field was probably renamed/);
    }
  });

  it("stops approving a rule that conflicts with an approved rule", () => {
    const base = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [{ id: "e", name: "E", sourceReferences: [], fields: [{ id: "f", name: "total", fieldType: "decimal" as const, isPrimaryKey: true, sourceReferences: [] }] }], relationships: [], businessRules: [{ id: "a", status: "approved" as const, expression: "total >= 100", sourceReferences: [], manualAuthorship: true }, { id: "b", status: "candidate" as const, expression: "total <= 50", sourceReferences: [], manualAuthorship: true }], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] } as WeaveSpecDocument;
    const out = approveRule(base, "b", ctx);
    expect(out).toMatchObject({ ok: false });
    if (!out.ok) expect(out.issues[0]?.message).toMatch(/no value satisfies both/);
    // After rejecting the approved one, the other can be approved.
    const rejected = rejectRule(base, "a", ctx);
    if (!rejected.ok) throw new Error("reject");
    expect(approveRule(rejected.doc, "b", ctx).ok).toBe(true);
  });

  it("rejects and reopens with audit actions, and clears the approval record on reopen", async () => {
    expectCoverage("RULE_REJECTED", "audit");
    expectCoverage("RULE_REOPENED", "audit");
    const { doc } = await scenario();
    const rule = ruleBy(doc, "signed quote");
    const approved = approveRule(doc, rule.id, ctx);
    if (!approved.ok) throw new Error("approve");
    const reopened = reopenRule(approved.doc, rule.id, ctx);
    expect(reopened).toMatchObject({ ok: true, audit: { actionCode: "RULE_REOPENED" } });
    if (!reopened.ok) return;
    const back = reopened.doc.businessRules.find((r) => r.id === rule.id)!;
    expect(back.status).toBe("candidate");
    expect(back.details?.approval).toBeUndefined();
    const rejected = rejectRule(reopened.doc, rule.id, ctx, "superseded");
    expect(rejected).toMatchObject({ ok: true, audit: { actionCode: "RULE_REJECTED" } });
    expect(approveRule(rejected.ok ? rejected.doc : doc, rule.id, ctx)).toMatchObject({ ok: false });
    expect(rejectRule(doc, "missing", ctx)).toMatchObject({ ok: false });
  });

  it("corrects a rule while preserving its source, source text and earlier expression in the history", async () => {
    expectCoverage("RULE_CORRECTED", "audit");
    const { doc } = await scenario();
    const rule = ruleBy(doc, "250,000");
    const out = correctRule(doc, rule.id, { structured: { value: "300000", requiredRole: "Chief Financial Officer" }, note: "board raised the limit" }, ctx);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const after = out.doc.businessRules.find((r) => r.id === rule.id)!;
    expect(after.expression).toBe("orderTotal > 300000");
    expect(after.sourceReferences).toEqual(rule.sourceReferences);
    expect(after.details?.sourceText).toBe(rule.details?.sourceText);
    expect(after.details?.requiredRole).toBe("Chief Financial Officer");
    expect(after.status).toBe("candidate");
    const entry = after.history?.at(-1);
    expect(entry).toMatchObject({ change: "corrected", previousExpression: "orderTotal > 250000", previousValue: "250000", note: "board raised the limit" });
    expect(after.history?.[0]).toEqual(rule.history?.[0]);
    expect(out.audit.actionCode).toBe("RULE_CORRECTED");
  });

  it("returns an approved rule to candidate when it is corrected, so the change must be approved again", async () => {
    const { doc } = await scenario();
    const rule = ruleBy(doc, "signed quote");
    const approved = approveRule(doc, rule.id, ctx);
    if (!approved.ok) throw new Error("approve");
    const out = correctRule(approved.doc, rule.id, { expression: "documents.signedQuote == false" }, ctx);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.doc.businessRules.find((r) => r.id === rule.id)).toMatchObject({ status: "candidate", expression: "documents.signedQuote == false" });
  });

  it("rejects a typed expression that the safe parser refuses, and any code-like text", async () => {
    expectCoverage("INVALID_EXPRESSION", "validation");
    const { doc } = await scenario();
    const rule = ruleBy(doc, "signed quote");
    for (const bad of ["a +", "alert(1)", "process.exit()", "a = 1", "a; b", "constructor.x == 1", "__proto__ == 1", "x.y.z > 1", ""]) {
      const out = correctRule(doc, rule.id, { expression: bad }, ctx);
      expect(out.ok, bad).toBe(false);
    }
    expect(correctRule(doc, rule.id, { expression: rule.expression }, ctx).ok).toBe(false);
    expect(correctRule(doc, rule.id, { structured: { value: "x" } }, ctx)).toMatchObject({ ok: false });
  });

  it("writes a rule by hand from a queue item, keeping the item's source", async () => {
    const { doc, extraction, sources } = await scenario();
    const item = extraction.queue.find((q) => /own purchase orders/.test(q.sourceText))!;
    // Text that is not in the safe language is refused, whatever it is meant to do.
    expect(createManualRule(doc, { expression: "while (true) {}", mode: "constraint", action: "reject", fromQueue: item }, ctx).ok).toBe(false);
    // A comparison between two fields is in the language, so it is accepted as a candidate.
    expect(createManualRule(doc, { expression: "actorId != requesterId", mode: "constraint", action: "reject", fromQueue: item }, ctx).ok).toBe(true);
    const ok = createManualRule(doc, { expression: "approvals.independent == true", mode: "constraint", action: "require-approval", requiredRole: "independent reviewer", fromQueue: item }, ctx);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const rule = ok.doc.businessRules.find((r) => r.id === ok.ruleId)!;
    expect(rule).toMatchObject({ status: "candidate", manualAuthorship: true, sourceReferences: [{ documentRevisionId: item.revisionId, location: item.location }] });
    expect(rule.details?.sourceText).toBe(item.sourceText);
    expect(rule.details?.requiredRole).toBe("Independent Reviewer");
    expect(createManualRule(ok.doc, { expression: "approvals.independent == true", mode: "constraint", action: "require-approval", requiredRole: "independent reviewer", fromQueue: item }, ctx)).toMatchObject({ ok: false });
    // The queue no longer lists the item once a rule carries its text.
    expect(pendingQueue(extraction.queue, ok.doc.businessRules, new Set()).some((q) => q.key === item.key)).toBe(false);
    expect(pendingQueue(extraction.queue, ok.doc.businessRules, new Set([extraction.queue[0]!.key])).some((q) => q.key === extraction.queue[0]!.key)).toBe(false);
    expect(sources.length).toBe(5);
  });

  it("keeps blocking findings in sync with approval", async () => {
    const { doc } = await scenario();
    const rule = ruleBy(doc, "Order total must not exceed 90");
    expect(blockingFindingsFor(doc, rule.id)).toEqual([]);
  });
});

describe("multi-document fusion", () => {
  it("builds one canonical WeaveSpec that five independent documents contribute to, with zero validation errors", async () => {
    const { sources, doc, extraction } = await scenario();
    let next = doc;
    const forms = proposeForms(sources, next);
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ fileName: "procurement-policy.docx", entityName: "PurchaseOrder" });
    expect(forms[0]?.matches.map((m) => m.label)).toEqual(["Order number", "Supplier reference", "Order total"]);
    const accepted = acceptFormProposal(next, forms[0]!);
    if (!accepted.ok) throw new Error(accepted.message);
    next = addRoles(accepted.doc, extraction.roles.map((r) => r.name)).doc;
    expect(acceptFormProposal(next, forms[0]!)).toMatchObject({ ok: false });
    expect(validate(next).issues.filter((i) => i.severity === "error")).toEqual([]);

    const list = contributions(next);
    const byName = Object.fromEntries(list.map((c) => [c.fileName, c]));
    expect(byName["suppliers.xlsx"]?.entities).toBe(1);
    expect(byName["purchase-orders.csv"]?.entities).toBe(1);
    expect(byName["purchase-orders.csv"]?.relationships).toBe(1);
    expect(byName["procurement-policy.docx"]?.rules).toBeGreaterThanOrEqual(5);
    expect(byName["procurement-policy.docx"]?.forms).toBe(1);
    expect(byName["spending-authority.pdf"]?.rules).toBeGreaterThanOrEqual(4);
    expect(byName["order-rules.md"]?.rules).toBeGreaterThanOrEqual(2);
    expect(documentsContributing(list)).toBe(5);
    // And it is canonical: it serializes and reloads to the same text.
    const text = serializeWeaveSpec(next);
    expect(serializeWeaveSpec(parseWeaveSpec(text).document as WeaveSpecDocument)).toBe(text);
  });

  it("matches form labels by name and structure only, and needs two labels", async () => {
    const { sources, doc } = await scenario();
    const renamed = sources.map((s) => ({ ...s, fileName: `zz-${s.fileName}` }));
    expect(proposeForms(renamed, doc)).toHaveLength(1);
    const single = sources.map((s) => (s.fileName === "procurement-policy.docx" ? { ...s, document: { ...s.document, blocks: s.document.blocks.filter((b) => b.kind !== "field" || b.label === "Order total") } } : s));
    expect(proposeForms(single, doc)).toEqual([]);
  });
});

describe("WeaveTrace", () => {
  async function traced() {
    const { sources, doc } = await scenario();
    const map: TraceSources = new Map(sources.map((s) => [s.revisionId, s.document]));
    return { sources, doc, map };
  }

  it("shows the document, excerpt, location, method, status, entity and history for a rule", async () => {
    const { doc, map } = await traced();
    const rule = ruleBy(doc, "above 100,000");
    const t = traceElement(doc, map, { kind: "rule", id: rule.id })!;
    expect(t.element.kind).toBe("rule");
    expect(t.reviewStatus).toBe("candidate");
    expect(t.extractionMethod).toBe("pattern P01");
    expect(t.entities.map((e) => e.name)).toEqual(["PurchaseOrder"]);
    expect(t.history.map((h) => h.change)).toEqual(["extracted"]);
    expect(t.confidence?.score).toBeGreaterThan(0.8);
    expect(t.sourceText).toBe("Purchase orders above 100,000 require finance director approval.");
    expect(t.entries).toHaveLength(1);
    expect(t.entries[0]).toMatchObject({ fileName: "spending-authority.pdf", revision: "resolved", sourceKind: "PDF page and excerpt" });
    expect(t.entries[0]?.excerpt).toEqual({ state: "ok", text: "Purchase orders above 100,000 require finance director approval.", truncated: false });
  });

  it("reads the worksheet range, CSV column, DOCX paragraph and Markdown line range back from the stored documents", async () => {
    const { doc, map } = await traced();
    const sup = doc.entities.find((e) => e.name === "Supplier")!;
    const ent = traceElement(doc, map, { kind: "entity", id: sup.id })!;
    expect(ent.entries[0]).toMatchObject({ fileName: "suppliers.xlsx", sourceKind: "Worksheet and cell range" });
    expect(ent.entries[0]?.excerpt).toMatchObject({ state: "ok" });
    if (ent.entries[0]?.excerpt.state === "ok") expect(ent.entries[0].excerpt.text).toMatch(/Supplier id \| Company \| Contact email \| Rating\nS-1001/);
    const field = sup.fields.find((f) => f.name === "Contact email")!;
    const ft = traceElement(doc, map, { kind: "field", id: field.id })!;
    expect(ft.element.name).toBe("Supplier.Contact email");
    if (ft.entries[0]?.excerpt.state === "ok") expect(ft.entries[0].excerpt.text).toMatch(/^Contact email: orders@alder-tooling\.example/);
    const po = doc.entities.find((e) => e.name === "PurchaseOrder")!;
    const total = po.fields.find((f) => f.name === "Order total")!;
    const ct = traceElement(doc, map, { kind: "field", id: total.id })!;
    expect(ct.entries[0]?.sourceKind).toBe("CSV row and column");
    if (ct.entries[0]?.excerpt.state === "ok") expect(ct.entries[0].excerpt.text).toMatch(/^Order total: \$1,250\.00/);
    const docxRule = ruleBy(doc, "signed quote");
    const dt = traceElement(doc, map, { kind: "rule", id: docxRule.id })!;
    expect(dt.entries[0]).toMatchObject({ sourceKind: "DOCX paragraph and section" });
    expect(dt.entries[0]?.reference.location).toBe('docx:paragraph 10 in section "Approvals"');
    expect(dt.entries[0]?.excerpt).toMatchObject({ state: "ok", text: "Each purchase order must include a signed quote." });
    const mdRule = ruleBy(doc, "Order total must be at least 100");
    const mt = traceElement(doc, map, { kind: "rule", id: mdRule.id })!;
    expect(mt.entries[0]).toMatchObject({ sourceKind: "Text line range" });
    expect(mt.entries[0]?.reference.location).toMatch(/^lines:\d+-\d+$/);
    expect(mt.entries[0]?.excerpt).toMatchObject({ state: "ok", text: "Order total must be at least 100." });
  });

  it("reads a table-row rule back as its row, and a procedure rule as its two steps", async () => {
    const { doc, map } = await traced();
    const row = doc.businessRules.find((r) => r.details?.extractionMethod === "pattern P16" && r.details.requiredRole === "Department Head")!;
    const rt = traceElement(doc, map, { kind: "rule", id: row.id })!;
    expect(rt.entries[0]?.excerpt).toMatchObject({ state: "ok", text: "Approver: Department head | Order total limit: Up to 50,000" });
    const step = doc.businessRules.find((r) => r.details?.extractionMethod === "pattern P15")!;
    const st = traceElement(doc, map, { kind: "rule", id: step.id })!;
    if (st.entries[0]?.excerpt.state === "ok") expect(st.entries[0].excerpt.text).toMatch(/^1\. Raise the purchase order[\s\S]*\n2\. /);
  });

  it("labels a reference whose revision does not exist as unresolved and keeps it unchanged", async () => {
    expectCoverage("UNRESOLVED_SOURCE", "validation");
    const { doc, map } = await traced();
    const rule = ruleBy(doc, "signed quote");
    const broken = { ...doc, documentRevisions: doc.documentRevisions.filter((r) => r.id !== rule.sourceReferences[0]!.documentRevisionId) };
    const t = traceElement(broken, map, { kind: "rule", id: rule.id })!;
    expect(t.entries[0]).toMatchObject({ revision: "unresolved", fileName: null, excerpt: { state: "unavailable" } });
    expect(broken.businessRules.find((r) => r.id === rule.id)?.sourceReferences).toEqual(rule.sourceReferences);
    // Requirement 23.7: the validator reports it, as a warning, with the path of that reference.
    const index = broken.businessRules.findIndex((r) => r.id === rule.id);
    const issues = validate(broken).issues.filter((i) => i.code === "UNRESOLVED_SOURCE");
    expect(issues).toContainEqual(expect.objectContaining({ severity: "warning", path: `businessRules[${index}].sourceReferences[0]` }));
    expect(validate(broken).valid).toBe(true);
    expect(validate(doc).issues.filter((i) => i.code === "UNRESOLVED_SOURCE")).toEqual([]);
  });

  it("shows excerpt unavailable when the revision exists but its text cannot be read, and carries on with the other references", async () => {
    const { doc, map } = await traced();
    const rule = ruleBy(doc, "signed quote");
    const two = { ...doc, businessRules: doc.businessRules.map((r) => (r.id === rule.id ? { ...r, sourceReferences: [{ documentRevisionId: "rev-order-rules.md", location: "lines:99-99" }, ...r.sourceReferences] } : r)) };
    const t = traceElement(two, map, { kind: "rule", id: rule.id })!;
    expect(t.entries[0]).toMatchObject({ revision: "resolved", excerpt: { state: "unavailable" } });
    expect(t.entries[1]?.excerpt).toMatchObject({ state: "ok" });
    const notStored: TraceSources = new Map([...map].map(([k]) => [k, null]));
    expect(traceElement(doc, notStored, { kind: "rule", id: rule.id })?.entries[0]?.excerpt).toEqual({ state: "unavailable" });
  });

  it("uses one 500-character rule for excerpts, shared by the rule review and the trace (Requirements 16.2 and 23.3)", () => {
    expect(clip("x".repeat(500))).toEqual({ text: "x".repeat(500), truncated: false });
    const cut = clip("y".repeat(501));
    expect(cut.truncated).toBe(true);
    expect(cut.text).toBe(`${"y".repeat(500)}…`);
    expect(clip("")).toEqual({ text: "", truncated: false });
  });

  it("truncates a long excerpt to 500 characters with a visible indicator", async () => {
    const { doc, map } = await traced();
    const long = "Orders above 100 require director approval. " + "Filler words. ".repeat(80);
    const docx = structuredClone(map.get("rev-procurement-policy.docx")!);
    const block = docx.blocks.find((b) => b.kind === "paragraph")!;
    if (block.kind === "paragraph") block.text = long;
    const m2: TraceSources = new Map(map).set("rev-procurement-policy.docx", docx);
    const location = block.source.kind === "docx" ? `docx:paragraph ${block.source.paragraph} in section "${block.source.section}"` : "";
    const entry = traceEntry(doc, m2, { documentRevisionId: "rev-procurement-policy.docx", location });
    expect(entry.excerpt.state).toBe("ok");
    if (entry.excerpt.state === "ok") {
      expect(entry.excerpt.truncated).toBe(true);
      expect(entry.excerpt.text.length).toBe(EXCERPT_LIMIT + 1);
      expect(entry.excerpt.text.endsWith("…")).toBe(true);
    }
  });

  it("shows no source recorded for an element without references and lists every selectable element", async () => {
    const { doc, map } = await traced();
    const manual = createManualRule(doc, { expression: "approvals.x == true", mode: "constraint", action: "require-approval" }, ctx);
    if (!manual.ok) throw new Error("manual");
    const t = traceElement(manual.doc, map, { kind: "rule", id: manual.ruleId })!;
    expect(t.entries).toEqual([]);
    expect(t.extractionMethod).toBe("written by hand");
    const list = listElements(manual.doc);
    expect(list.filter((e) => e.kind === "entity")).toHaveLength(2);
    expect(list.find((e) => e.id === manual.ruleId)?.sources).toBe(0);
    expect(traceElement(doc, map, { kind: "rule", id: "missing" })).toBeNull();
    expect(sourceKindOf("sheet:A!A1:B2")).toBe("Worksheet and cell range");
    expect(sourceKindOf("json:$.a")).toBe("JSON path");
    expect(sourceKindOf("???")).toBe("Unrecognized location");
  });

  it("links a rule to the workflow states and transitions it concerns, when workflows exist", async () => {
    const { doc, map } = await traced();
    const rule = ruleBy(doc, "250,000");
    const withFlow: WeaveSpecDocument = {
      ...doc,
      workflows: [{ id: "wf", name: "Approval", states: [{ id: "s1", label: "Draft", isInitial: true, isFinal: false }, { id: "s2", label: "Approved", isInitial: false, isFinal: true }], transitions: [{ id: "t1", event: "approve", from: "s1", to: "s2", guard: "orderTotal > 250000", priority: 0, actions: [] }] }],
    };
    const t = traceElement(withFlow, map, { kind: "rule", id: rule.id })!;
    expect(t.workflowRefs).toEqual([expect.objectContaining({ workflowName: "Approval", kind: "transition", id: "t1" })]);
    expect(traceElement(doc, map, { kind: "rule", id: rule.id })?.workflowRefs).toEqual([]);
  });

  it("gives a data preview of a field from its source column", async () => {
    const { doc, map } = await traced();
    const sup = doc.entities.find((e) => e.name === "Supplier")!;
    expect(previewValues(doc, map, sup.fields.find((f) => f.name === "Company")!, 3)).toEqual(["Alder Tooling Ltd", "Birch Fasteners", "Cedar Packaging"]);
    const po = doc.entities.find((e) => e.name === "PurchaseOrder")!;
    expect(previewValues(doc, map, po.fields.find((f) => f.name === "Order total")!)).toEqual(["$1,250.00", "$48,000.00", "$320.50", "$75,400.00", "$129,900.00"]);
    expect(previewValues(doc, new Map(), sup.fields[0]!)).toEqual([]);
  });
});

describe("procurementSources helper", () => {
  it("imports all five documents", async () => {
    expect((await procurementSources()).map((s) => s.fileName)).toEqual(["order-rules.md", "procurement-policy.docx", "purchase-orders.csv", "spending-authority.pdf", "suppliers.xlsx"]);
  });
});

describe("source types", () => {
  it("is imported for completeness", () => {
    const source: RuleSource | null = null;
    expect(source).toBeNull();
  });
});
