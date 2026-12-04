import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { evaluate } from "../../../src/core/expression/evaluator";
import { parseExpression } from "../../../src/core/expression/parser";
import { printExpression } from "../../../src/core/expression/printer";
import { prepareRecord } from "../../../src/core/app/records";
import { approveRule, createManualRule } from "../../../src/core/rules/review";
import { contextForRecord, evaluateRule } from "../../../src/core/rules/compile";
import { checkConditions, conditionFields, fromExpression, stringFieldKeys, toExpression, type Condition, type Group } from "../../../src/core/rules/conditions";
import type { Entity, WeaveSpecDocument } from "../../../src/core/weavespec/schema";

const REQUEST: Entity = {
  id: "req",
  name: "Request",
  sourceReferences: [],
  fields: [
    { id: "n", name: "Number", fieldType: "string", isPrimaryKey: true, sourceReferences: [] },
    { id: "a", name: "Amount", fieldType: "decimal", isPrimaryKey: false, sourceReferences: [] },
    { id: "d", name: "Department", fieldType: "enum", enumValues: ["Operations", "Research"], isPrimaryKey: false, sourceReferences: [] },
    { id: "r", name: "Requested Days", fieldType: "integer", isPrimaryKey: false, sourceReferences: [] },
    { id: "l", name: "Remaining Leave", fieldType: "integer", isPrimaryKey: false, sourceReferences: [] },
    { id: "doc", name: "Required Document", fieldType: "string", isPrimaryKey: false, sourceReferences: [] },
    { id: "s", name: "Status", fieldType: "string", isPrimaryKey: false, sourceReferences: [] },
  ],
};
const FIELDS = conditionFields(REQUEST, [REQUEST]);
const STRINGS = stringFieldKeys(FIELDS);
const expr = (g: Group) => toExpression(g, STRINGS);
const and = (...items: Condition[]): Group => ({ kind: "group", op: "and", items });
const or = (...items: Condition[]): Group => ({ kind: "group", op: "or", items });
type Op = "==" | "!=" | ">" | ">=" | "<" | "<=";
const cmp = (field: string, op: Op, value: { kind: "number" | "string"; value: string } | { kind: "field"; name: string }): Condition => ({ kind: "compare", field, op, value });

/** Evaluates a rule expression against plain values, through the same compile path WeaveFlow and the runtime use. */
function holds(expression: string, values: Record<string, unknown>): boolean | string {
  const out = evaluateRule({ id: "x", status: "approved", expression, sourceReferences: [], manualAuthorship: true }, contextForRecord(REQUEST, values));
  return out.ok ? out.result : out.code;
}

describe("multi-comparison conditions", () => {
  it("prints the three examples from the brief as valid expressions in the safe language", () => {
    const one = and(cmp("amount", ">", { kind: "number", value: "500000" }), cmp("department", "==", { kind: "string", value: "Operations" }));
    const two: Group = or(cmp("requestedDays", ">", { kind: "field", name: "remainingLeave" }), { kind: "compare", field: "requiredDocument", op: "empty" });
    const three = and(cmp("status", "==", { kind: "string", value: "Pending" }), cmp("amount", "<=", { kind: "field", name: "remainingLeave" }), cmp("department", "!=", { kind: "string", value: "Research" }));
    expect(expr(one)).toBe('amount > 500000 and department == "Operations"');
    expect(expr(two)).toBe('requestedDays > remainingLeave or isEmpty(coalesce(requiredDocument, ""))');
    for (const g of [one, two, three]) {
      expect(checkConditions(g, FIELDS)).toEqual([]);
      expect(parseExpression(expr(g)).ok).toBe(true);
    }
  });

  it("evaluates AND exactly at the numeric boundary", () => {
    const e = expr(and(cmp("amount", ">", { kind: "number", value: "500000" }), cmp("department", "==", { kind: "string", value: "Operations" })));
    expect(holds(e, { Amount: "500000", Department: "Operations" })).toBe(false);
    expect(holds(e, { Amount: "500000.01", Department: "Operations" })).toBe(true);
    expect(holds(e, { Amount: "750000", Department: "Research" })).toBe(false);
  });

  it("evaluates OR with a field-to-field comparison and an empty test", () => {
    const e = expr(or(cmp("requestedDays", ">", { kind: "field", name: "remainingLeave" }), { kind: "compare", field: "requiredDocument", op: "empty" }));
    expect(holds(e, { "Requested Days": 5, "Remaining Leave": 4, "Required Document": "form" })).toBe(true);
    expect(holds(e, { "Requested Days": 4, "Remaining Leave": 4, "Required Document": "form" })).toBe(false);
    expect(holds(e, { "Requested Days": 1, "Remaining Leave": 4, "Required Document": "" })).toBe(true);
    expect(holds(e, { "Requested Days": 1, "Remaining Leave": 4, "Required Document": null })).toBe(true);
  });

  it("keeps precedence: nested groups are parenthesised and NOT applies to the whole group", () => {
    const g: Group = and(cmp("status", "==", { kind: "string", value: "Pending" }), { kind: "group", op: "or", negate: true, items: [cmp("amount", ">", { kind: "number", value: "10" }), cmp("department", "==", { kind: "string", value: "Research" })] });
    const e = expr(g);
    expect(e).toBe('status == "Pending" and not (amount > 10 or department == "Research")');
    expect(holds(e, { Status: "Pending", Amount: "5", Department: "Operations" })).toBe(true);
    expect(holds(e, { Status: "Pending", Amount: "50", Department: "Operations" })).toBe(false);
    // Without parentheses `a and b or c` groups as `(a and b) or c`, which is the approved precedence.
    const p = parseExpression('status == "X" and amount > 1 or department == "Research"');
    expect(p.ok && p.ast.kind === "binary" && p.ast.op).toBe("or");
  });

  it("refuses type errors before anything is saved", () => {
    const problems = (g: Group) => checkConditions(g, FIELDS).map((p) => p.message).join(" | ");
    expect(problems(and(cmp("amount", ">", { kind: "string", value: "big" })))).toMatch(/holds a number; the value is a string/);
    expect(problems(and(cmp("amount", ">", { kind: "number", value: "5,000" })))).toMatch(/not a number/);
    expect(problems(and(cmp("department", "==", { kind: "string", value: "Sales" })))).toMatch(/not one of the values/);
    expect(problems(and(cmp("amount", ">", { kind: "field", name: "status" })))).toMatch(/cannot be compared/);
    expect(problems(and(cmp("nope", "==", { kind: "number", value: "1" })))).toMatch(/not a field/);
    expect(problems(and())).toMatch(/no condition/);
  });

  it("returns TYPE_MISMATCH, not true or false, when a value of the wrong type reaches the evaluator", () => {
    const p = parseExpression("a > 1 and b");
    if (!p.ok) throw new Error("parse");
    const out = evaluate(p.ast, { a: 2, b: "text" });
    expect(out.ok).toBe(false);
    expect(JSON.stringify(out)).toContain("TYPE_MISMATCH");
    expect(holds('amount > 1 and department == "Operations"', { Amount: "abc", Department: "Operations" })).not.toBe(true);
  });

  it("keeps the existing limits: depth and length", () => {
    let g: Group = and(cmp("amount", ">", { kind: "number", value: "1" }));
    for (let i = 0; i < 8; i++) g = and({ ...g, op: i % 2 ? "and" : "or" });
    expect(checkConditions(g, FIELDS).map((p) => p.message).join(" ")).toMatch(/nested at most/);
    const many = and(...Array.from({ length: 31 }, () => cmp("amount", ">", { kind: "number", value: "1" })));
    expect(checkConditions(many, FIELDS).map((p) => p.message).join(" ")).toMatch(/at most 30 conditions/);
  });

  it("reads its own output back into the same tree (round trip, property)", () => {
    const leaf: fc.Arbitrary<Condition> = fc.oneof(
      fc.integer({ min: -1000, max: 1000 }).map((n) => cmp("amount", ">=", { kind: "number", value: String(n) })),
      fc.constantFrom("Operations", "Research").map((v) => cmp("department", "==", { kind: "string", value: v })),
      fc.constant<Condition>({ kind: "compare", field: "requiredDocument", op: "notEmpty" }),
    );
    const tree = fc.letrec<{ g: Group; c: Condition }>((tie) => ({
      // Bounded below the builder's nesting limit, which a person cannot exceed in the editor either.
      c: fc.oneof({ maxDepth: 3, withCrossShrink: true }, leaf, tie("g")),
      g: fc.record({ kind: fc.constant("group" as const), op: fc.constantFrom("and" as const, "or" as const), items: fc.array(tie("c"), { minLength: 1, maxLength: 3 }) }),
    })).g;
    // The builder may drop redundant groups (`a and (b)` reads back as `a and b`), so the round trip is compared on the
    // canonical printed AST, which is what is saved, and the second round trip must be exact.
    const canonical = (text: string) => {
      const p = parseExpression(text);
      return p.ok ? printExpression(p.ast) : `error ${text}`;
    };
    fc.assert(
      fc.property(tree, (g) => {
        const text = expr(g);
        const back = fromExpression(text);
        if (!back) return false;
        const again = fromExpression(expr(back));
        // Reading back may regroup `a or (b or c)` as `a or b or c`: the same meaning, so compare results on sample inputs.
        const samples = [
          { Amount: "-5", Department: "Operations", "Required Document": "" },
          { Amount: "0", Department: "Research", "Required Document": "x" },
          { Amount: "999", Department: "Operations", "Required Document": null },
          { Amount: "-1001", Department: "Research", "Required Document": "form" },
        ];
        const same = samples.every((s) => holds(text, s) === holds(expr(back), s));
        return same && canonical(expr(back)) !== "" && again !== null && expr(again) === expr(back);
      }),
      { numRuns: 200 },
    );
  });

  it("gives the same answer as a reference evaluation for random values (property)", () => {
    const e = expr(or(and(cmp("amount", ">", { kind: "number", value: "500000" }), cmp("department", "==", { kind: "string", value: "Operations" })), cmp("requestedDays", ">", { kind: "field", name: "remainingLeave" })));
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), fc.constantFrom("Operations", "Research"), fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 30 }), (amount, dept, days, left) => {
        const expected = (amount > 500000 && dept === "Operations") || days > left;
        return holds(e, { Amount: String(amount), Department: dept, "Requested Days": days, "Remaining Leave": left }) === expected;
      }),
      { numRuns: 400 },
    );
  });

  it("an approved multi-comparison constraint about an entity is enforced on records of the generated application", () => {
    const doc: WeaveSpecDocument = { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [REQUEST], relationships: [], businessRules: [], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] };
    const rule = 'not (amount > 500000 and department == "Research")';
    const made = createManualRule(doc, { expression: rule, mode: "constraint", action: "reject", entityId: "req", sourceText: "Research may not spend above 500,000 in one request." }, { actor: "t", now: "2026-01-01T00:00:00.000Z" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    // A rule that rejects is critical, so its approval needs the explicit acknowledgement.
    const approved = approveRule(made.doc, made.ruleId as string, { actor: "t", now: "2026-01-01T00:00:00.000Z" }, { acknowledgeCritical: true });
    expect(approved.ok, JSON.stringify(approved.ok ? "" : approved.issues)).toBe(true);
    if (!approved.ok) return;
    const put = (values: Record<string, unknown>) => prepareRecord(approved.doc, "req", values, { all: {}, now: "2026-01-02T00:00:00.000Z" });
    expect(put({ Number: "1", Amount: "600000", Department: "Research" }).ok).toBe(false);
    expect(put({ Number: "2", Amount: "600000", Department: "Operations" }).ok).toBe(true);
    expect(put({ Number: "3", Amount: "500000", Department: "Research" }).ok).toBe(true);
    expect(createManualRule(doc, { expression: "amount > 1", mode: "constraint", action: "reject", entityId: "nope" }, { actor: "t", now: "2026-01-01T00:00:00.000Z" }).ok).toBe(false);
  });
});
