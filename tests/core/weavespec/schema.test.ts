import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { WeaveSpecDocumentSchema, EntitySchema, FieldSchema, BusinessRuleSchema, RelationshipSchema } from "../../../src/core/weavespec/schema";

const fixture = JSON.parse(readFileSync(path.resolve(__dirname, "../../../fixtures/inventory-sample.json"), "utf8"));

describe("WeaveSpec schema", () => {
  it("parses the synthetic fixture", () => {
    expect(WeaveSpecDocumentSchema.safeParse(fixture).success).toBe(true);
  });

  it.each(["1.0", "01.0.0", "1.0.0-beta", "1.0.0.0", "", "v1.0.0"])("rejects specVersion %s", (v) => {
    expect(WeaveSpecDocumentSchema.safeParse({ ...fixture, specVersion: v }).success).toBe(false);
  });

  it.each([1, null, undefined, {}, ["1.0.0"]])("rejects non-string specVersion %s", (v) => {
    expect(WeaveSpecDocumentSchema.safeParse({ ...fixture, specVersion: v }).success).toBe(false);
  });

  it("accepts ids of length 1 and 128 and rejects 0 and 129", () => {
    const entity = (id: string) => ({ id, name: "E", fields: [] });
    expect(EntitySchema.safeParse(entity("a")).success).toBe(true);
    expect(EntitySchema.safeParse(entity("a".repeat(128))).success).toBe(true);
    expect(EntitySchema.safeParse(entity("")).success).toBe(false);
    expect(EntitySchema.safeParse(entity("a".repeat(129))).success).toBe(false);
  });

  it("accepts each of the nine field types and rejects others", () => {
    for (const t of ["string", "integer", "decimal", "boolean", "date", "datetime", "enum", "reference", "currency"]) {
      expect(FieldSchema.safeParse({ id: "f", name: "n", fieldType: t }).success, t).toBe(true);
    }
    expect(FieldSchema.safeParse({ id: "f", name: "n", fieldType: "blob" }).success).toBe(false);
    expect(FieldSchema.safeParse({ id: "f", name: "n" }).success).toBe(false);
  });

  it("accepts only the three business rule statuses", () => {
    for (const s of ["candidate", "approved", "rejected"]) {
      expect(BusinessRuleSchema.safeParse({ id: "r", status: s, expression: "true" }).success, s).toBe(true);
    }
    expect(BusinessRuleSchema.safeParse({ id: "r", status: "enabled", expression: "true" }).success).toBe(false);
  });

  it("limits sourceReferences to 20 on entities, fields, relationships and rules", () => {
    const refs = (n: number) => Array.from({ length: n }, (_, i) => ({ documentRevisionId: `rev-${i}`, location: "A1" }));
    const cases: Array<[string, (n: number) => unknown, { safeParse: (v: unknown) => { success: boolean } }]> = [
      ["entity", (n) => ({ id: "e", name: "E", fields: [], sourceReferences: refs(n) }), EntitySchema],
      ["field", (n) => ({ id: "f", name: "F", fieldType: "string", sourceReferences: refs(n) }), FieldSchema],
      ["relationship", (n) => ({ id: "r", fromEntityId: "a", toEntityId: "b", cardinality: "one-to-one", sourceReferences: refs(n) }), RelationshipSchema],
      ["rule", (n) => ({ id: "r", status: "candidate", expression: "true", sourceReferences: refs(n) }), BusinessRuleSchema],
    ];
    for (const [label, make, schema] of cases) {
      expect(schema.safeParse(make(20)).success, `${label} 20`).toBe(true);
      expect(schema.safeParse(make(21)).success, `${label} 21`).toBe(false);
    }
  });
});
