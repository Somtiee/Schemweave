import { describe, expect, it } from "vitest";
import { analyzers, runAnalyzers } from "../../../src/core/guard/analyzers";
import { allFindings } from "../../../src/core/guard/findings";
import type { BusinessRule, WeaveSpecDocument } from "../../../src/core/weavespec/schema";

/** Requirement 24.7, read from requirements.md: an undecidable construct gives ANALYSIS_INCOMPLETE (warning) naming the
 * undecided subject, the remaining analyzers still run, and the Draft_Configuration is left unchanged. */

const rule = (id: string, expression: string, status: BusinessRule["status"] = "approved"): BusinessRule => ({ id, status, expression, sourceReferences: [], manualAuthorship: true });

function doc(rules: BusinessRule[]): WeaveSpecDocument {
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "w", name: "w" },
    importedDocuments: [],
    documentRevisions: [],
    entities: [
      {
        id: "e",
        name: "Request",
        sourceReferences: [],
        fields: [
          { id: "f1", name: "amount", fieldType: "decimal", isPrimaryKey: true, sourceReferences: [] },
          { id: "f2", name: "limit", fieldType: "decimal", isPrimaryKey: false, sourceReferences: [] },
          { id: "f3", name: "code", fieldType: "string", isPrimaryKey: false, sourceReferences: [] },
        ],
      },
    ],
    relationships: [],
    businessRules: rules,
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
const codes = (d: WeaveSpecDocument) => runAnalyzers(d).map((i) => i.code);

describe("Requirement 24.7: ANALYSIS_INCOMPLETE", () => {
  it("reports a warning naming both rules when one compares two fields and the other bounds the same field", () => {
    const d = doc([rule("r-cap", "amount <= limit"), rule("r-min", "amount >= 100")]);
    const issue = runAnalyzers(d).find((i) => i.code === "ANALYSIS_INCOMPLETE");
    expect(issue).toMatchObject({ severity: "warning", path: "businessRules[0]" });
    expect(issue?.message).toContain('"r-cap"');
    expect(issue?.message).toContain('"r-min"');
    expect(issue?.message).toContain("amount");
    // The undecided subject is the rule with the construct, and it is named with its expression.
    expect(issue?.message).toContain("rule \"r-cap\" (amount <= limit)");
  });

  it("treats or, not and functions as undecidable, but never reports it for rules on different fields", () => {
    for (const expr of ["amount > 10 or amount < 5", "not (amount > 10)", "round(amount, 0) > 10"]) {
      expect(codes(doc([rule("a", expr), rule("b", "amount <= 50")])), expr).toContain("ANALYSIS_INCOMPLETE");
    }
    expect(codes(doc([rule("a", "amount <= limit"), rule("b", 'code == "X"')]))).not.toContain("ANALYSIS_INCOMPLETE");
  });

  it("decides a conjunction instead of giving up: a conflict on one field of an and-rule is found", () => {
    const conflict = doc([rule("a", "amount >= 100 and limit > 0"), rule("b", "amount <= 50")]);
    expect(codes(conflict)).toContain("POLICY_CONFLICT");
    expect(codes(conflict)).not.toContain("ANALYSIS_INCOMPLETE");
    const fine = doc([rule("a", "amount >= 100 and amount <= 200"), rule("b", "amount <= 150")]);
    expect(codes(fine).filter((c) => /CONFLICT|INCOMPLETE/.test(c))).toEqual([]);
  });

  it("still runs every other analyzer and still finds the conflicts it can decide", () => {
    const d = doc([rule("u", "amount <= limit"), rule("x", "amount >= 100"), rule("y", "amount <= 50")]);
    const out = codes(d);
    expect(out).toContain("ANALYSIS_INCOMPLETE");
    expect(out).toContain("POLICY_CONFLICT");
    // Every registered analyzer ran: the run is exactly the concatenation of each one's output.
    expect(runAnalyzers(d)).toEqual(analyzers.flatMap((a) => a.analyze(d)));
    // A different analyzer still reports its own finding in the same run (two entities with one name).
    const dup = { ...d, entities: [...d.entities, { ...d.entities[0]!, id: "e2" }] };
    expect(codes(dup)).toEqual(expect.arrayContaining(["ANALYSIS_INCOMPLETE", "POLICY_CONFLICT", "DUPLICATE_NAME"]));
  });

  it("leaves the document unchanged and gives the same issues in the same order every time", () => {
    const d = doc([rule("u", "amount <= limit"), rule("x", "amount >= 100")]);
    const before = JSON.stringify(d);
    const first = JSON.stringify(runAnalyzers(d));
    expect(JSON.stringify(runAnalyzers(d))).toBe(first);
    expect(JSON.stringify(allFindings(d).map((f) => f.issue))).toBe(JSON.stringify(allFindings(d).map((f) => f.issue)));
    expect(JSON.stringify(d)).toBe(before);
  });

  it("ignores rejected rules and trigger rules, which constrain nothing", () => {
    expect(codes(doc([rule("u", "amount <= limit", "rejected"), rule("x", "amount >= 100")]))).not.toContain("ANALYSIS_INCOMPLETE");
    const trigger: BusinessRule = { ...rule("t", "amount > 10 or amount < 1"), details: { kind: "manual", mode: "trigger", action: "require-approval", entityId: "e", sourceText: "", critical: false } as unknown as NonNullable<BusinessRule["details"]> };
    expect(codes(doc([trigger, rule("x", "amount >= 100")]))).not.toContain("ANALYSIS_INCOMPLETE");
  });
});
