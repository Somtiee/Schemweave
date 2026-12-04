import { describe, expect, it } from "vitest";
import { exportProject } from "../../src/core/port/export";
import { importPackage } from "../../src/core/port/import";
import { parseExpression } from "../../src/core/expression/parser";
import { evaluate } from "../../src/core/expression/evaluator";
import { printExpression } from "../../src/core/expression/printer";
import { lex } from "../../src/core/expression/lexer";
import { runAnalyzers } from "../../src/core/guard/analyzers";
import { migrate } from "../../src/core/weavespec/migrate";
import { loadWeaveSpecValue, parseWeaveSpec } from "../../src/core/weavespec/parse";
import { validate } from "../../src/core/weavespec/validate";
import { run, step } from "../../src/core/workflow/interpreter";
import { applyAction } from "../../src/core/workflow/actions";
import { NOW } from "../support/workflow";
import { loadFixture } from "../support/docs";

const garbage: unknown[] = [undefined, null, 0, NaN, "", "{", "[]", {}, { specVersion: 1 }, { specVersion: "1.0.0" }, [], () => 1, Symbol("x"), { entities: "no" }];

describe("public core functions return tagged results instead of throwing", () => {
  it("parseExpression, lex and evaluate on odd input", () => {
    for (const g of garbage) {
      expect(() => parseExpression(g as string)).not.toThrow();
      if (typeof g === "string") expect(() => lex(g)).not.toThrow();
    }
    expect(() => evaluate({ kind: "field", name: "x" }, {})).not.toThrow();
    expect(() => evaluate({ kind: "call", name: "abs", args: [] }, {})).not.toThrow();
    expect(() => evaluate({ kind: "field", name: "x", qualifier: "q" }, { q: null as never })).not.toThrow();
    expect(() => printExpression({ kind: "number", value: 1 })).not.toThrow();
  });

  it("parseWeaveSpec, loadWeaveSpecValue, migrate return issues for garbage", () => {
    for (const g of garbage) {
      if (typeof g === "string") {
        const r = parseWeaveSpec(g);
        expect(r.document === null || r.issues !== undefined).toBe(true);
      }
      const l = loadWeaveSpecValue(g);
      expect(l.document).toBeNull();
      expect(l.issues.length).toBeGreaterThan(0);
      const m = migrate(g, { now: "2026-01-01T00:00:00.000Z" });
      expect(m.ok === true || m.issues.length > 0).toBe(true);
    }
  });

  it("validate, analyzers and the interpreter do not throw on a valid document and bad events", () => {
    const doc = loadFixture();
    expect(() => validate(doc)).not.toThrow();
    expect(() => runAnalyzers(doc)).not.toThrow();
    const wf = doc.workflows[0]!;
    for (const name of ["", "x", "submit", "approve", "reject"]) {
      expect(() => step(wf, "st-draft", {}, { name }, NOW)).not.toThrow();
    }
    expect(() => step(wf, "no-such-state", {}, { name: "submit" }, NOW)).not.toThrow();
    expect(() => run(wf, "st-draft", {}, [{ name: "submit" }, { name: "approve" }], NOW)).not.toThrow();
    for (const params of garbage) {
      expect(() => {
        try {
          applyAction({}, "setField", params, NOW);
        } catch (e) {
          if (!(e instanceof Error) || e.name !== "ActionError") throw e;
        }
      }).not.toThrow();
    }
  });

  it("exportProject and importPackage return tagged results for bad input", async () => {
    for (const g of garbage) {
      const r = await exportProject(g as never);
      expect(r.ok).toBe(false);
    }
    const bad = [new Uint8Array(), new TextEncoder().encode("not json"), new TextEncoder().encode("[]"), new TextEncoder().encode('{"packageFormat":"x"}'), new Uint8Array([0xff, 0xfe, 0x00])];
    for (const bytes of bad) {
      const r = await importPackage(bytes);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues.length).toBeGreaterThan(0);
    }
  });
});
