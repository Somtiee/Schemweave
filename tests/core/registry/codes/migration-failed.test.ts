import { describe, expect, it } from "vitest";
import { migrate, MIGRATE_0_9_0_TO_1_0_0, type MigrationStep } from "../../../../src/core/weavespec/migrate";
import { expectCoverage } from "../../../support/coverage";
import { fixtureText } from "../../../support/docs";

expectCoverage("MIGRATION_FAILED", "validation");

const NOW = "2026-01-01T00:00:00.000Z";
const legacy = () => JSON.parse(fixtureText("weavespec-0.9.0-sample.json"));

describe("MIGRATION_FAILED", () => {
  it("wraps a throwing step and names the failing step's source version", () => {
    const steps: MigrationStep[] = [
      { from: "0.9.0", to: "1.0.0", migrate: () => { throw new Error("boom"); } },
    ];
    const input = legacy();
    const before = JSON.stringify(input);
    const r = migrate(input, { now: NOW, steps });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues).toHaveLength(1);
      expect(r.issues[0]).toMatchObject({ code: "MIGRATION_FAILED", severity: "error" });
      expect(r.issues[0]!.message).toContain("0.9.0");
    }
    expect(JSON.stringify(input)).toBe(before);
  });

  it("fails when a step produces an invalid document, with no audit event and the input unchanged", () => {
    const steps: MigrationStep[] = [
      {
        from: "0.9.0",
        to: "1.0.0",
        migrate: (doc) => {
          const out = MIGRATE_0_9_0_TO_1_0_0.migrate(doc) as { entities: { fields: { isPrimaryKey: boolean }[] }[] };
          out.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
          return out;
        },
      },
    ];
    const input = legacy();
    const before = JSON.stringify(input);
    const r = migrate(input, { now: NOW, steps });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatchObject({ code: "MIGRATION_FAILED" });
    expect(JSON.stringify(input)).toBe(before);
    expect(input.auditEvents).toBeUndefined();
  });

  it("fails when a step does not reach its declared target version", () => {
    const steps: MigrationStep[] = [{ from: "0.9.0", to: "1.0.0", migrate: (d) => d }];
    const r = migrate(legacy(), { now: NOW, steps });
    expect(r.ok).toBe(false);
  });
});
