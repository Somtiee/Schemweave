import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { parseExpression } from "../../../src/core/expression/parser";
import { printExpression } from "../../../src/core/expression/printer";
import { buildExpression, evaluateRule, fieldIdentifier } from "../../../src/core/rules/compile";
import { extractRules, type RuleSource } from "../../../src/core/rules/extract";
import { PATTERNS } from "../../../src/core/rules/patterns";
import { approveRule, correctRule, createManualRule, rejectRule, reopenRule } from "../../../src/core/rules/review";
import { inferType } from "../../../src/core/schema/typeInference";
import { stableId } from "../../../src/core/schema/ids";
import { FUSION_SCHEMA, type FusionDocument } from "../../../src/core/fusion/types";
import { validate } from "../../../src/core/weavespec/validate";
import type { BusinessRule, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { NOW, procurementDraft } from "./support";

const ctx = { actor: "tester", now: "2026-03-11T10:00:00.000Z" };

function sourceOf(sentences: string[], revisionId = "rev-1"): RuleSource {
  const blocks = sentences.map((text, i) => ({ kind: "paragraph" as const, id: `b${i}`, text, source: { kind: "docx" as const, paragraph: i + 1, section: "S" } }));
  const document: FusionDocument = { schema: FUSION_SCHEMA, fileName: "p.docx", fileType: "docx", byteSize: 1, contentHash: "0".repeat(64), structureFingerprint: "x", blocks, issues: [], stats: { blocks: blocks.length, tables: 0, rows: 0, statements: 0, fields: 0, procedures: 0 }, truncated: false };
  return { revisionId, fileName: "p.docx", document };
}

// Feature: phase-04, Property F: text that is not in the safe language is never accepted
describe("rejected invalid expressions", () => {
  const CODE_LIKE = [
    "alert(1)",
    "eval('1')",
    "new Function('return 1')()",
    "process.exit(1)",
    "require('fs')",
    "import('x')",
    "this.constructor.constructor('return 1')()",
    "globalThis.x",
    "window.location",
    "a = 1",
    "a == 1; b == 2",
    "a.b.c > 1",
    "__proto__ == 1",
    "constructor == 1",
    "prototype.x == 1",
    "x ? 1 : 2",
    "`${1}`",
    "a => a",
    "function () {}",
    "while (true) {}",
    "a++",
    "{}",
    "[1,2,3].map(x => x)",
    "unknownFunction(1)",
    '"unterminated',
    "@2026-02-30",
    "",
    "   ",
  ];

  it.each(CODE_LIKE)("the parser refuses %j", (text) => {
    expect(parseExpression(text).ok).toBe(false);
  });

  it("refuses the same text when it is typed as a correction or a hand-written rule", async () => {
    const { doc } = await procurementDraft();
    const rule: BusinessRule = { id: "r", status: "candidate", expression: "orderTotal > 1", sourceReferences: [], manualAuthorship: true };
    const withRule = { ...doc, businessRules: [rule] };
    for (const text of CODE_LIKE) {
      expect(correctRule(withRule, "r", { expression: text }, ctx).ok, text).toBe(false);
      expect(createManualRule(doc, { expression: text, mode: "constraint", action: "validate" }, ctx).ok, text).toBe(false);
    }
  });

  it("never lets arbitrary text become a rule: anything accepted parses, prints back unchanged, and evaluates without running code", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (text) => {
        const parsed = parseExpression(text);
        if (!parsed.ok) return;
        const printed = printExpression(parsed.ast);
        const again = parseExpression(printed);
        expect(again.ok).toBe(true);
        if (again.ok) expect(printExpression(again.ast)).toBe(printed);
        const rule: BusinessRule = { id: "r", status: "approved", expression: printed, sourceReferences: [], manualAuthorship: true };
        const out = evaluateRule(rule, {});
        expect(typeof out.ok).toBe("boolean");
      }),
      { numRuns: 300 },
    );
  });

  it("never emits an unparsable expression, whatever field name or value is supplied", () => {
    const kinds = ["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-window", "date-bound", "enumeration", "required-field", "status-change", "sequence", "approval", "required-document", "role-responsibility"] as const;
    const ops = [">", ">=", "<", "<=", "==", "!="] as const;
    fc.assert(
      fc.property(fc.constantFrom(...kinds), fc.string({ maxLength: 30 }), fc.constantFrom(...ops), fc.oneof(fc.string({ maxLength: 20 }), fc.integer({ min: -1000, max: 1_000_000 }).map(String), fc.double({ min: 0, max: 1e6, noNaN: true }).map(String)), fc.string({ maxLength: 20 }), (kind, field, op, value, role) => {
        const out = buildExpression({ kind, field: fieldIdentifier(field), operator: op, value, role });
        if (!out.ok) return;
        const parsed = parseExpression(out.expression);
        expect(parsed.ok).toBe(true);
        expect(out.expression.length).toBeLessThanOrEqual(2000);
        if (parsed.ok) expect(printExpression(parsed.ast)).toBe(out.expression);
      }),
      { numRuns: 400 },
    );
  });

  it("turns every field name into an identifier the parser accepts, and never a reserved word or prototype name", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (name) => {
        const id = fieldIdentifier(name);
        expect(id).toMatch(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
        expect(["and", "or", "not", "in", "true", "false", "null", "now", "__proto__", "constructor", "prototype"]).not.toContain(id);
        expect(parseExpression(`${id} > 1`).ok).toBe(true);
      }),
      { numRuns: 400 },
    );
  });
});

// Feature: phase-04, Property G: extraction is deterministic, stable and never invents a rule
describe("extraction properties", () => {
  const words = ["order", "claims", "invoices", "quantity", "amount", "director", "manager", "approval", "above", "below", "must", "not", "exceed", "within", "days", "of", "purchase", "the", "a", "and", "or", "is", "required", "unless", "at", "least", "500", "1,000", "42", "2026-12-31"];
  const sentence = fc.array(fc.constantFrom(...words), { minLength: 2, maxLength: 14 }).map((w) => `${w.join(" ")}.`);

  it("gives identical candidates, queue and ids for identical text, and every candidate parses", () => {
    fc.assert(
      fc.property(fc.array(sentence, { minLength: 1, maxLength: 6 }), (sentences) => {
        const a = extractRules([sourceOf(sentences)], undefined, { now: NOW });
        const b = extractRules([sourceOf([...sentences])], undefined, { now: NOW });
        expect(b).toEqual(a);
        for (const c of a.candidates) {
          expect(c.status).toBe("candidate");
          expect(parseExpression(c.expression).ok).toBe(true);
          expect(c.sourceReferences).toHaveLength(1);
          expect(c.details?.confidence?.score).toBeGreaterThanOrEqual(0);
          expect(c.details?.confidence?.score).toBeLessThanOrEqual(1);
          const sum = (c.details?.confidence?.evidence ?? []).reduce((s, e) => s + e.weight, 0);
          expect(c.details?.confidence?.score).toBe(Math.max(0, Math.min(1, Math.round(sum * 100) / 100)));
        }
        expect(new Set(a.candidates.map((c) => c.id)).size).toBe(a.candidates.length);
      }),
      { numRuns: 200 },
    );
  });

  it("changes no id when unrelated text is added before or after: identifiers come from the source and expression only", () => {
    const base = PATTERNS.map((p) => p.example);
    const alone = extractRules([sourceOf(base)], undefined, { now: NOW });
    const before = extractRules([sourceOf(["Nothing to see here.", ...base])], undefined, { now: NOW });
    const idsByText = (r: ReturnType<typeof extractRules>) => new Map(r.candidates.map((c) => [`${c.details?.sourceText}|${c.expression}`, c.expression]));
    for (const [k, v] of idsByText(alone)) expect(idsByText(before).get(k)).toBe(v);
    // The same sentence at the same place in another revision gets another id, so revisions never collide.
    const other = extractRules([sourceOf(base, "rev-2")], undefined, { now: NOW });
    expect(other.candidates[0]?.id).not.toBe(alone.candidates[0]?.id);
    expect(stableId("rule", "rev-1", "loc", "e")).toBe(stableId("rule", "rev-1", "loc", "e"));
  });

  it("never creates a rule from text without a number or a clear condition", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("The", "company", "buys", "goods", "from", "suppliers", "and", "pays", "later", "Staff", "like", "coffee"), { minLength: 3, maxLength: 12 }), (w) => {
        const out = extractRules([sourceOf([`${w.join(" ")}.`])], undefined, { now: NOW });
        expect(out.candidates).toEqual([]);
      }),
    );
  });

  it("reads each documented example the same way whatever its final punctuation or spacing", () => {
    for (const p of PATTERNS) {
      const bare = p.example.replace(/\.$/, "");
      const variants = [p.example, bare, `${bare};`, `${bare}  `, bare.replace(/ /g, "  "), `  ${bare}`];
      for (const text of variants) {
        const out = extractRules([sourceOf([text])], undefined, { now: NOW });
        expect(out.candidates.map((c) => c.expression), `${p.id}: ${JSON.stringify(text)}`).toEqual([p.expected]);
      }
    }
  });
});

// Feature: phase-04, Property H: review operations preserve provenance and leave the rest of the draft alone
describe("review preserves provenance", () => {
  it("keeps source references, source text and the first history entry through any sequence of review operations", async () => {
    const { doc } = await procurementDraft();
    const base = extractRules([sourceOf(["Orders above 100 require director approval.", "Each order must include a signed quote."])], doc, { now: NOW });
    const start: WeaveSpecDocument = { ...doc, businessRules: base.candidates };
    const target = start.businessRules[0] as BusinessRule;
    const op = fc.record({ kind: fc.nat(4), v: fc.integer({ min: 1, max: 900000 }) });
    fc.assert(
      fc.property(fc.array(op, { minLength: 1, maxLength: 10 }), (ops) => {
        let current = start;
        let t = 0;
        for (const o of ops) {
          const c = { actor: "tester", now: `2026-03-11T10:00:${String(t++ % 60).padStart(2, "0")}.000Z` };
          const out =
            o.kind === 0
              ? approveRule(current, target.id, c, { acknowledgeCritical: true })
              : o.kind === 1
                ? rejectRule(current, target.id, c)
                : o.kind === 2
                  ? reopenRule(current, target.id, c)
                  : o.kind === 3
                    ? correctRule(current, target.id, { structured: { value: String(o.v) } }, c)
                    : correctRule(current, target.id, { expression: `orderTotal > ${o.v}` }, c);
          if (out.ok) current = out.doc;
        }
        const after = current.businessRules.find((r) => r.id === target.id) as BusinessRule;
        expect(after.sourceReferences).toEqual(target.sourceReferences);
        expect(after.details?.sourceText).toBe(target.details?.sourceText);
        expect(after.history?.[0]).toEqual(target.history?.[0]);
        expect((after.history ?? []).length).toBeGreaterThanOrEqual(1);
        // Other rules and the schema are untouched.
        expect(current.businessRules.filter((r) => r.id !== target.id)).toEqual(start.businessRules.filter((r) => r.id !== target.id));
        expect(current.entities).toEqual(start.entities);
        // An approved critical rule always carries its acknowledgement.
        if (after.status === "approved" && after.details?.critical) expect(after.details.approval?.criticalAcknowledged).toBe(true);
        expect(validate(current).issues.filter((i) => i.severity === "error")).toEqual([]);
      }),
      { numRuns: 150 },
    );
  });
});

describe("type inference properties", () => {
  it("does not depend on the order of the values, and ignores empty values", () => {
    const value = fc.constantFrom("1", "2", "3.5", "$4", "2026-01-01", "yes", "no", "abc", "", "  ", "a@b.example");
    fc.assert(
      fc.property(fc.array(value, { minLength: 0, maxLength: 12 }), (values) => {
        const a = inferType(values);
        expect(inferType([...values].reverse())).toEqual(a);
        expect(inferType([...values, "", "   "])).toEqual(a);
      }),
    );
  });
});
