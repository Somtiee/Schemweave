import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../../src/core/weavespec/serialize";
import { expectCoverage } from "../../../support/coverage";
import { fixtureText } from "../../../support/docs";

expectCoverage("SPEC_MIGRATED", "audit");

const NOW = "2026-02-03T04:05:06.000Z";

describe("SPEC_MIGRATED", () => {
  it("appends exactly one event recording both versions and does not mutate the input", () => {
    const input = JSON.parse(fixtureText("weavespec-0.9.0-sample.json"));
    const before = JSON.stringify(input);
    const r = parseWeaveSpec(before, { now: NOW });
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.document?.specVersion).toBe("1.0.0");
    const events = r.document!.auditEvents.filter((e) => e.actionCode === "SPEC_MIGRATED");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      timestamp: NOW,
      actor: "system",
      subjectId: "ws-legacy",
      sourceSpecVersion: "0.9.0",
      targetSpecVersion: "1.0.0",
    });
    expect(JSON.stringify(input)).toBe(before);
  });

  it("maps enabled to status and adds default priorities", () => {
    const r = parseWeaveSpec(fixtureText("weavespec-0.9.0-sample.json"), { now: NOW });
    expect(r.document!.businessRules.map((x) => [x.id, x.status])).toEqual([
      ["br-enabled", "approved"],
      ["br-disabled", "rejected"],
    ]);
    expect(r.document!.workflows[0]!.transitions.map((t) => t.priority)).toEqual([0, 2]);
  });

  it("applies zero steps on the migrated result", () => {
    const first = parseWeaveSpec(fixtureText("weavespec-0.9.0-sample.json"), { now: NOW });
    const second = parseWeaveSpec(serializeWeaveSpec(first.document!), { now: "2030-01-01T00:00:00.000Z" });
    expect(second.document!.auditEvents.filter((e) => e.actionCode === "SPEC_MIGRATED")).toHaveLength(1);
    expect(serializeWeaveSpec(second.document!)).toBe(serializeWeaveSpec(first.document!));
  });
});
