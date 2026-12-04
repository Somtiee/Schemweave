import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { analyzers, runAnalyzers } from "../../../src/core/guard/analyzers";
import type { Analyzer } from "../../../src/core/guard/types";
import type { ValidationIssue } from "../../../src/core/weavespec/validate";

const entityCount: Analyzer = {
  name: "entity-count",
  analyze: (doc) =>
    doc.entities.length > 2
      ? [{ code: "TEST_CODE", severity: "warning", path: "entities", message: `${doc.entities.length} entities` }]
      : [],
};
const workflowNames: Analyzer = {
  name: "workflow-names",
  analyze: (doc) => doc.workflows.map((w, i): ValidationIssue => ({ code: "TEST_WF", severity: "info", path: `workflows[${i}]`, message: w.name })),
};

// Feature: schemweave-platform, Property 29: WeaveGuard analyzers honor their shared contract
describe("Property 29: analyzer contract", () => {
  it("is deterministic, ordered and returns [] when nothing is found", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        for (const analyzer of [entityCount, workflowNames]) {
          const a = analyzer.analyze(doc);
          expect(analyzer.analyze(structuredClone(doc))).toEqual(a);
          if (a.length === 0) expect(a).toEqual([]);
        }
        const all = runAnalyzers(doc, [entityCount, workflowNames]);
        expect(all).toEqual([...entityCount.analyze(doc), ...workflowNames.analyze(doc)]);
      }),
    );
  });
});

describe("analyzer registry", () => {
  it("runs the registered analyzers in order, deterministically, and returns their output untouched", () => {
    // Phase 04 registers the schema and rule analyzers, so the registry is no longer empty.
    expect(analyzers.length).toBeGreaterThan(0);
    expect(new Set(analyzers.map((a) => a.name)).size).toBe(analyzers.length);
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        const first = runAnalyzers(doc);
        expect(runAnalyzers(structuredClone(doc))).toEqual(first);
        expect(first).toEqual(analyzers.flatMap((a) => a.analyze(doc)));
        for (const issue of first) {
          expect(["error", "warning", "info"]).toContain(issue.severity);
          expect(issue.code).toMatch(/^[A-Z_]+$/);
        }
      }),
    );
    const doc = fc.sample(arbitraryValidDocument(), 1)[0]!;
    const first: Analyzer = { name: "first", analyze: () => [{ code: "A", severity: "error", path: "z", message: "m" }] };
    const second: Analyzer = { name: "second", analyze: () => [{ code: "B", severity: "info", path: "a", message: "n" }] };
    expect(runAnalyzers(doc, [first, second]).map((i) => i.code)).toEqual(["A", "B"]);
    expect(runAnalyzers(doc, [second, first]).map((i) => i.code)).toEqual(["B", "A"]);
  });
});
