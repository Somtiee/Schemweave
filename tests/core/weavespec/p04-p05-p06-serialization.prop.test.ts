import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";

function shuffleKeys(value: unknown, seed: number): unknown {
  if (Array.isArray(value)) return value.map((v) => shuffleKeys(v, seed));
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const score = (k: string) => {
      let h = seed | 0;
      for (let i = 0; i < k.length; i++) h = (Math.imul(h, 31) + k.charCodeAt(i)) | 0;
      return h;
    };
    entries.sort((a, b) => score(a[0]) - score(b[0]));
    return Object.fromEntries(entries.map(([k, v]) => [k, shuffleKeys(v, seed)]));
  }
  return value;
}

const indent = fc.oneof(fc.constant(0), fc.constant(1), fc.constant(2), fc.constant(4), fc.constant("\t"));

// Feature: schemweave-platform, Property 4: Serialization round-trip
describe("Property 4: serialization round-trip", () => {
  it("parse(serialize(parse(t))) deep-equals parse(t)", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), indent, (doc, ind) => {
        const t = JSON.stringify(doc, null, ind);
        const first = parseWeaveSpec(t).document;
        expect(first).not.toBeNull();
        const second = parseWeaveSpec(serializeWeaveSpec(first!)).document;
        expect(second).toEqual(first);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 5: Serialization idempotence
describe("Property 5: serialization idempotence", () => {
  it("serialize(parse(serialize(d))) is byte-identical to serialize(d)", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        const s1 = serializeWeaveSpec(doc);
        const s2 = serializeWeaveSpec(parseWeaveSpec(s1).document!);
        expect(s2).toBe(s1);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 6: Canonical form is independent of source whitespace and key order
describe("Property 6: canonical form ignores whitespace and key order", () => {
  it("serializes two differently formatted texts of the same document identically", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), indent, indent, fc.integer(), (doc, i1, i2, seed) => {
        const a = JSON.stringify(doc, null, i1);
        const b = JSON.stringify(shuffleKeys(doc, seed), null, i2);
        const pa = parseWeaveSpec(a).document;
        const pb = parseWeaveSpec(b).document;
        expect(pa).not.toBeNull();
        expect(pb).not.toBeNull();
        expect(serializeWeaveSpec(pb!)).toBe(serializeWeaveSpec(pa!));
      }),
    );
  });
});
