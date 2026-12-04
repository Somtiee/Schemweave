import { describe, expect, it } from "vitest";
import { canonicalJson, serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

describe("canonical serialization", () => {
  it("sorts keys at every depth", () => {
    const text = canonicalJson({ b: 1, a: { d: 1, c: { z: 1, y: 2 } } });
    expect(text).toBe('{\n  "a": {\n    "c": {\n      "y": 2,\n      "z": 1\n    },\n    "d": 1\n  },\n  "b": 1\n}\n');
  });

  it("preserves array order", () => {
    expect(JSON.parse(canonicalJson({ list: [3, 1, 2, { b: 1, a: 2 }] }))).toEqual({ list: [3, 1, 2, { a: 2, b: 1 }] });
    expect(canonicalJson([3, 1, 2])).toBe("[\n  3,\n  1,\n  2\n]\n");
  });

  it("omits undefined values", () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{\n  "b": 1\n}\n');
  });

  it("uses two-space indentation, LF endings, one trailing newline and no BOM", () => {
    const text = serializeWeaveSpec({ specVersion: "1.0.0" } as unknown as WeaveSpecDocument);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text.includes("\r")).toBe(false);
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text).toContain('\n  "specVersion"');
  });

  it("sorts by UTF-16 code unit order", () => {
    const keys = Object.keys(JSON.parse(canonicalJson({ b: 1, B: 1, a: 1, "\u00e9": 1, "\u{1F600}": 1 })));
    expect(keys).toEqual(["B", "a", "b", "\u00e9", "\u{1F600}"]);
  });

  it("keeps a __proto__ data key as an ordinary key", () => {
    const value = JSON.parse('{"__proto__": {"x": 1}, "a": 1}');
    expect(canonicalJson(value)).toContain('"__proto__"');
  });
});
