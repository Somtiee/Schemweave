import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryV090Document, arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { migrate } from "../../../src/core/weavespec/migrate";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";

const NOW = "2026-03-04T05:06:07.000Z";

// Feature: schemweave-platform, Property 7: Migration is idempotent at the current version
describe("Property 7: migration is idempotent at the current version", () => {
  it("applies zero steps, appends no audit event and returns an equal document", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        const r = migrate(structuredClone(doc), { now: NOW });
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.stepsApplied).toBe(0);
          expect(r.document).toEqual(doc);
        }
        const parsed = parseWeaveSpec(serializeWeaveSpec(doc), { now: NOW }).document!;
        expect(parsed.auditEvents).toHaveLength(doc.auditEvents.length);
        expect(parsed).toEqual(doc);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 8: The 0.9.0 → 1.0.0 migration always produces a schema-valid shape
describe("Property 8: the 0.9.0 to 1.0.0 migration yields a schema-valid shape", () => {
  it("maps enabled to approved or rejected, defaults priority and passes the validator", () => {
    fc.assert(
      fc.property(arbitraryV090Document(), (legacy) => {
        const before = JSON.stringify(legacy);
        const r = parseWeaveSpec(before, { now: NOW });
        expect(JSON.stringify(legacy)).toBe(before);
        expect(r.document).not.toBeNull();
        const doc = r.document!;
        expect(doc.specVersion).toBe("1.0.0");
        const enabled = (legacy.businessRules as { id: string; enabled: boolean }[]).map((x) => [x.id, x.enabled ? "approved" : "rejected"]);
        expect(doc.businessRules.map((x) => [x.id, x.status])).toEqual(enabled);
        for (const wf of doc.workflows) for (const t of wf.transitions) expect(typeof t.priority).toBe("number");
        expect(validate(doc).issues.filter((i) => i.severity === "error")).toEqual([]);
        expect(doc.auditEvents.filter((e) => e.actionCode === "SPEC_MIGRATED")).toHaveLength(1);
      }),
    );
  });
});
