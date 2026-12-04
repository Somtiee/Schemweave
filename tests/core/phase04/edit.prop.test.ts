import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { loadFixture } from "../../support/docs";
import * as E from "../../../src/core/schema/edit";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";

/** The error codes that mean an edit broke a reference or an identity. MISSING_PRIMARY_KEY is checked too. */
const INTEGRITY = new Set(["DANGLING_REFERENCE", "DUPLICATE_ID", "MISSING_PRIMARY_KEY"]);
const integrityErrors = (doc: WeaveSpecDocument) => validate(doc).issues.filter((i) => i.severity === "error" && INTEGRITY.has(i.code));

interface Step {
  op: number;
  a: number;
  b: number;
  c: number;
  name: string;
}
const step = fc.record({ op: fc.nat(11), a: fc.nat(50), b: fc.nat(50), c: fc.nat(50), name: fc.constantFrom("Alpha", "Beta", "Gamma", "Delta", "x", "Item 2", "Z9") });

function apply(doc: WeaveSpecDocument, s: Step): E.EditResult {
  const entity = doc.entities[s.a % Math.max(doc.entities.length, 1)];
  const other = doc.entities[s.b % Math.max(doc.entities.length, 1)];
  const field = entity?.fields[s.c % Math.max(entity.fields.length, 1)];
  const card = (["one-to-one", "one-to-many", "many-to-many"] as const)[s.c % 3] as E.Cardinality;
  switch (s.op) {
    case 0:
      return E.addEntity(doc, `${s.name}${s.a}`);
    case 1:
      return entity ? E.removeEntity(doc, entity.id) : { ok: true, doc, notes: [] };
    case 2:
      return entity ? E.addField(doc, entity.id, `${s.name}${s.c}`) : { ok: true, doc, notes: [] };
    case 3:
      return entity && field ? E.removeField(doc, entity.id, field.id) : { ok: true, doc, notes: [] };
    case 4:
      return entity && field ? E.renameField(doc, entity.id, field.id, `${s.name}${s.b}`) : { ok: true, doc, notes: [] };
    case 5:
      return entity && field ? E.updateField(doc, entity.id, field.id, { fieldType: (["string", "integer", "decimal", "boolean", "date", "currency"] as const)[s.b % 6] as "string" }) : { ok: true, doc, notes: [] };
    case 6:
      return entity && other ? E.addRelationship(doc, entity.id, other.id, card) : { ok: true, doc, notes: [] };
    case 7: {
      const rel = doc.relationships[s.a % Math.max(doc.relationships.length, 1)];
      return rel ? E.removeRelationship(doc, rel.id) : { ok: true, doc, notes: [] };
    }
    case 8:
      return entity && other ? E.mergeEntities(doc, [entity.id, other.id], s.b % 2 === 0 ? undefined : `${s.name}${s.b}`) : { ok: true, doc, notes: [] };
    case 9: {
      if (!entity) return { ok: true, doc, notes: [] };
      const assignment: Record<string, "a" | "b"> = {};
      entity.fields.forEach((f, i) => (assignment[f.id] = f.isPrimaryKey ? "a" : (i + s.b) % 2 === 0 ? "a" : "b"));
      return E.splitEntity(doc, entity.id, assignment, `${entity.name}`, `${s.name}${s.c}`);
    }
    case 10:
      return entity && other && field && other.fields[0] ? E.updateField(doc, entity.id, field.id, { foreignKey: { entityId: other.id, fieldId: other.fields[0].id } }) : { ok: true, doc, notes: [] };
    default:
      return entity && field ? E.updateField(doc, entity.id, field.id, { isPrimaryKey: s.b % 2 === 0 }) : { ok: true, doc, notes: [] };
  }
}

// Feature: phase-04, Property D: edits keep reference integrity
describe("schema edits keep reference integrity", () => {
  it("never leave a dangling reference, a duplicate id or an entity without a key (random edit sequences)", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), fc.array(step, { minLength: 1, maxLength: 14 }), (start, steps) => {
        let doc = start;
        expect(integrityErrors(doc)).toEqual([]);
        for (const s of steps) {
          const before = JSON.stringify(doc);
          const out = apply(doc, s);
          if (out.ok) {
            doc = out.doc;
            expect(integrityErrors(doc), `after op ${s.op}`).toEqual([]);
          } else {
            // A refused edit changes nothing.
            expect(JSON.stringify(doc)).toBe(before);
            expect(out.issues.length).toBeGreaterThan(0);
          }
        }
      }),
    );
  });

  it("does the same on the bundled sample project", () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 12 }), (steps) => {
        let doc = loadFixture();
        for (const s of steps) {
          const out = apply(doc, s);
          if (out.ok) {
            doc = out.doc;
            expect(integrityErrors(doc)).toEqual([]);
          }
        }
      }),
    );
  });

  it("never changes its input document", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), step, (doc, s) => {
        const before = structuredClone(doc);
        apply(doc, s);
        expect(doc).toEqual(before);
      }),
    );
  });
});

describe("naming rules (Requirement 15.9)", () => {
  const doc = loadFixture();
  const item = doc.entities.find((e) => e.name === "Item")!;
  const supplier = doc.entities.find((e) => e.name === "Supplier")!;

  it("rejects an empty name, a name over 64 characters and a duplicate, and keeps the old name", () => {
    expectCoverage("DUPLICATE_NAME", "validation");
    const empty = E.renameEntity(doc, item.id, "   ");
    expect(empty).toMatchObject({ ok: false, issues: [{ message: "The name is empty." }] });
    const long = E.renameEntity(doc, item.id, "x".repeat(65));
    expect(long).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining("longer than 64") }] });
    const dup = E.renameEntity(doc, item.id, "supplier");
    expect(dup).toMatchObject({ ok: false, issues: [{ code: "DUPLICATE_NAME" }] });
    const ok = E.renameEntity(doc, item.id, "x".repeat(64));
    expect(ok.ok).toBe(true);
    expect(doc.entities.find((e) => e.id === item.id)?.name).toBe("Item");
  });

  it("applies the same three rules to fields, per entity", () => {
    const f = item.fields[1]!;
    expect(E.renameField(doc, item.id, f.id, "")).toMatchObject({ ok: false });
    expect(E.renameField(doc, item.id, f.id, "SKU")).toMatchObject({ ok: false, issues: [{ code: "DUPLICATE_NAME" }] });
    // The same name is fine in another entity.
    expect(E.renameField(doc, supplier.id, supplier.fields[1]!.id, "sku").ok).toBe(true);
  });
});

describe("modifying fields", () => {
  const doc = loadFixture();
  const item = doc.entities.find((e) => e.name === "Item")!;
  const qty = item.fields.find((f) => f.name === "quantityOnHand")!;

  it("retypes to any field type and keeps the default valid", () => {
    for (const t of ["string", "integer", "decimal", "boolean", "date", "datetime", "currency"] as const) {
      expect(E.updateField(doc, item.id, qty.id, { fieldType: t }).ok).toBe(true);
    }
    const bad = E.updateField(doc, item.id, qty.id, { defaultValue: "lots" });
    expect(bad).toMatchObject({ ok: false, issues: [{ code: "INCOMPATIBLE_FIELD_TYPE" }] });
    const good = E.updateField(doc, item.id, qty.id, { defaultValue: "0", required: true, validation: { min: "0", max: "100000" } });
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.doc.entities.find((e) => e.id === item.id)?.fields.find((f) => f.id === qty.id)).toMatchObject({ defaultValue: "0", required: true, validation: { min: "0", max: "100000" } });
  });

  it("refuses an inverted range, a non-number limit, and an enumeration without values", () => {
    expect(E.updateField(doc, item.id, qty.id, { validation: { min: "10", max: "5" } })).toMatchObject({ ok: false });
    expect(E.updateField(doc, item.id, qty.id, { validation: { min: "ten" } })).toMatchObject({ ok: false });
    expect(E.updateField(doc, item.id, qty.id, { fieldType: "enum" })).toMatchObject({ ok: false });
    expect(E.updateField(doc, item.id, qty.id, { fieldType: "enum", enumValues: ["a", "b"] }).ok).toBe(true);
  });

  it("will not remove the only primary key or drop the last key flag", () => {
    const sku = item.fields.find((f) => f.name === "sku")!;
    expect(E.removeField(doc, item.id, sku.id)).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY" }] });
    expect(E.updateField(doc, item.id, sku.id, { isPrimaryKey: false })).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY" }] });
  });

  it("removes an entity together with what points at it, and says what else went", () => {
    const supplier = doc.entities.find((e) => e.name === "Supplier")!;
    const out = E.removeEntity(doc, supplier.id);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.doc.relationships).toHaveLength(0);
    expect(out.doc.entities.find((e) => e.name === "Item")?.fields.find((f) => f.name === "supplierId")?.foreignKey).toBeUndefined();
    expect(out.notes.join(" ")).toMatch(/relationship/);
    expect(validate(out.doc).valid).toBe(true);
  });
});

describe("merge and split (Requirement 15.4)", () => {
  const doc = loadFixture();
  const item = doc.entities.find((e) => e.name === "Item")!;
  const supplier = doc.entities.find((e) => e.name === "Supplier")!;

  it("merges entities into the union of fields and source references and points everything at the first", () => {
    const withRefs = structuredClone(doc);
    (withRefs.entities.find((e) => e.id === item.id)!).sourceReferences = [{ documentRevisionId: "r1", location: "csv:R1C1" }];
    (withRefs.entities.find((e) => e.id === supplier.id)!).sourceReferences = [{ documentRevisionId: "r2", location: "sheet:S!A1:B2" }];
    const out = E.mergeEntities(withRefs, [item.id, supplier.id], "Stocked item");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const merged = out.doc.entities.find((e) => e.id === item.id)!;
    expect(merged.name).toBe("Stocked item");
    expect(out.doc.entities).toHaveLength(1);
    expect(merged.sourceReferences.map((r) => r.documentRevisionId).sort()).toEqual(["r1", "r2"]);
    const names = merged.fields.map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(["sku", "quantityOnHand", "supplierId", "id"]));
    expect(names.filter((n) => n.toLowerCase() === "name")).toHaveLength(1);
    expect(merged.fields.filter((f) => f.isPrimaryKey).map((f) => f.name)).toEqual(["sku"]);
    expect(out.doc.relationships).toHaveLength(0);
    expect(validate(out.doc).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("refuses to merge fewer than two entities", () => {
    expect(E.mergeEntities(doc, [item.id])).toMatchObject({ ok: false });
  });

  it("splits one entity into two with every field on exactly one side", () => {
    const a: Record<string, "a" | "b"> = {};
    for (const f of item.fields) a[f.id] = f.name === "sku" || f.name === "name" ? "a" : "b";
    const out = E.splitEntity(doc, item.id, a, "Item", "Item stock");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const first = out.doc.entities.find((e) => e.id === item.id)!;
    const second = out.doc.entities.find((e) => e.name === "Item stock")!;
    expect(first.fields.map((f) => f.name)).toEqual(["sku", "name"]);
    expect(second.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["quantityOnHand", "supplierId", "id"]));
    expect(first.fields.length + second.fields.length - 1).toBe(item.fields.length);
    expect(out.notes.join(" ")).toMatch(/generated key/);
    // The form that listed fields now on the second entity no longer lists them.
    expect(out.doc.formDefinitions[0]?.inputs.map((i) => i.fieldId)).toEqual(item.fields.filter((f) => a[f.id] === "a").map((f) => f.id));
    expect(validate(out.doc).issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("refuses a split with an unassigned field, an empty side, or no key on the first side", () => {
    const some: Record<string, "a" | "b"> = { [item.fields[0]!.id]: "a" };
    expect(E.splitEntity(doc, item.id, some, "A", "B")).toMatchObject({ ok: false });
    const allA = Object.fromEntries(item.fields.map((f) => [f.id, "a" as const]));
    expect(E.splitEntity(doc, item.id, allA, "A", "B")).toMatchObject({ ok: false });
    const noKey = Object.fromEntries(item.fields.map((f) => [f.id, f.isPrimaryKey ? ("b" as const) : ("a" as const)]));
    expect(E.splitEntity(doc, item.id, noKey, "A", "B")).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY" }] });
  });
});

// Feature: phase-04, Property E: the extended model serializes canonically and round-trips
describe("serialization of the extended model", () => {
  const richDoc = (): WeaveSpecDocument => {
    const d = loadFixture();
    const f = d.entities[0]!.fields[0]!;
    Object.assign(f, { required: true, unique: true, format: "identifier", defaultValue: "SKU-1", validation: { maxLength: 40 } });
    const q = d.entities[0]!.fields[2]!;
    Object.assign(q, { validation: { min: "0", max: "100000.50" } });
    d.entities[1]!.fields[0]!.foreignKey = undefined;
    d.businessRules.push({
      id: "br-extra",
      status: "candidate",
      expression: "amount > 500000",
      sourceReferences: [{ documentRevisionId: "rev", location: 'pdf:p1 "Purchase orders above"' }],
      manualAuthorship: false,
      details: { kind: "threshold-approval", mode: "trigger", sourceText: "Purchase orders above 500,000 require director approval.", targetField: "amount", fieldResolution: "default", operator: ">", value: "500000", action: "require-approval", requiredRole: "Director", critical: true, extractionMethod: "pattern P01", confidence: { score: 0.65, evidence: [{ signal: "pattern", matched: "matched rule pattern P01", weight: 0.35 }] } },
      history: [{ at: "2026-03-10T09:00:00.000Z", actor: "extraction", change: "extracted", note: "pattern P01" }],
    });
    return d;
  };

  it("parses what it serialized and serializes that to identical text (documents with all the new fields)", () => {
    const text = serializeWeaveSpec(richDoc());
    const back = parseWeaveSpec(text);
    expect(back.document).not.toBeNull();
    expect(serializeWeaveSpec(back.document as WeaveSpecDocument)).toBe(text);
    expect(back.document?.businessRules.at(-1)?.details?.confidence?.score).toBe(0.65);
    expect(back.document?.entities[0]?.fields[0]).toMatchObject({ required: true, unique: true, format: "identifier", defaultValue: "SKU-1" });
  });

  it("leaves documents that use none of the new fields byte-for-byte unchanged", () => {
    const text = serializeWeaveSpec(loadFixture());
    expect(text).not.toMatch(/"details"|"history"|"required"|"unique"|"format"|"defaultValue"|"validation"/);
    expect(serializeWeaveSpec(parseWeaveSpec(text).document as WeaveSpecDocument)).toBe(text);
  });

  it("round-trips generated documents after random edits", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), fc.array(step, { minLength: 0, maxLength: 8 }), (start, steps) => {
        let doc = start;
        for (const s of steps) {
          const out = apply(doc, s);
          if (out.ok) doc = out.doc;
        }
        const text = serializeWeaveSpec(doc);
        const back = parseWeaveSpec(text);
        expect(back.document).not.toBeNull();
        expect(serializeWeaveSpec(back.document as WeaveSpecDocument)).toBe(text);
      }),
    );
  });
});
