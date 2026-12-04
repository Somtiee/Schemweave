import { describe, expect, it } from "vitest";
import { acceptEntityProposal, acceptRelationshipProposal, entityIdFor } from "../../../src/core/schema/accept";
import { inferSchema, type EntityProposal, type SchemaSource } from "../../../src/core/schema/infer";
import { inferType } from "../../../src/core/schema/typeInference";
import { validateFieldValue, validateRecord } from "../../../src/core/schema/validateValue";
import { stableId } from "../../../src/core/schema/ids";
import { FUSION_SCHEMA, type FusionCell, type FusionDocument, type FusionTable } from "../../../src/core/fusion/types";
import { validate } from "../../../src/core/weavespec/validate";
import { emptyDocument } from "../../../src/storage/repositories/projects";
import { expectCoverage } from "../../support/coverage";
import { draftWithRevisions, procurementDraft, procurementSources } from "./support";

/** A synthetic table source, built from plain column values, for boundary tests. */
function tableSource(name: string, columns: Array<{ name: string; values: string[] }>, revisionId = `rev-${name}`): SchemaSource {
  const rows = Math.max(...columns.map((c) => c.values.length));
  const cells = (r: number): FusionCell[] => columns.map((c, i) => ({ raw: c.values[r] ?? null, value: c.values[r] ?? null, ref: `R${r + 2}C${i + 1}` }));
  const table: FusionTable = {
    id: "t1",
    title: `${name}.csv`,
    source: { kind: "csv", row: 1, column: 1 },
    headerRow: 1,
    columns: columns.map((c) => ({ name: c.name, type: "string", missing: 0, mixed: 0, ambiguous: 0 })),
    rows: Array.from({ length: rows }, (_, r) => cells(r)),
    sourceRows: Array.from({ length: rows }, (_, r) => r + 2),
    skippedEmptyRows: 0,
    duplicateRows: [],
    truncated: false,
  };
  const document: FusionDocument = {
    schema: FUSION_SCHEMA,
    fileName: `${name}.csv`,
    fileType: "csv",
    byteSize: 1,
    contentHash: "0".repeat(64),
    structureFingerprint: "x",
    blocks: [{ kind: "table", id: "b1", table, source: table.source }],
    issues: [],
    stats: { blocks: 1, tables: 1, rows, statements: 0, fields: 0, procedures: 0 },
    truncated: false,
  };
  return { revisionId, fileName: `${name}.csv`, document };
}

const ids = (n: number, prefix = "K") => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

describe("type inference (Requirement 15.7)", () => {
  it.each([
    [["true", "No", "YES", "false"], "boolean"],
    [["1", "-2", "+3", "40"], "integer"],
    [["1.5", "-2", "3.25"], "decimal"],
    [["$5", "€1,250.50", "£3", "¥100"], "currency"],
    [["2026-01-15", "2025-12-31"], "date"],
    [["2026-01-15T09:30:00Z", "2025-12-31 23:59"], "datetime"],
    [["abc", "12"], "string"],
    [[], "string"],
    [["", "  "], "string"],
  ])("types %j as %s", (values, expected) => {
    expect(inferType(values as string[]).fieldType).toBe(expected);
  });

  it("ignores empty values when typing a column", () => {
    expect(inferType(["1", "", "3", null]).fieldType).toBe("integer");
  });

  it("takes the first type in the documented order: yes/no is boolean even though it is also text", () => {
    expect(inferType(["yes", "no"]).fieldType).toBe("boolean");
    expect(inferType(["1", "2.5"]).fieldType).toBe("decimal");
  });

  it("calls a column an enumeration only with 2 to 10 distinct values among at least 20 values", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? "open" : "closed"));
    expect(inferType(twenty)).toMatchObject({ fieldType: "enum", enumValues: ["closed", "open"] });
    expect(inferType(twenty.slice(0, 19)).fieldType).toBe("string");
    const eleven = Array.from({ length: 22 }, (_, i) => `v${i % 11}`);
    expect(inferType(eleven).fieldType).toBe("string");
    expect(inferType(Array.from({ length: 20 }, () => "same")).fieldType).toBe("string");
  });

  it("recognizes email, url and identifier formats on text columns", () => {
    expect(inferType(["a@x.example", "b@y.example"])).toMatchObject({ fieldType: "string", format: "email" });
    expect(inferType(["https://a.example/x", "http://b.example"])).toMatchObject({ fieldType: "string", format: "url" });
    expect(inferType(["SKU-001", "SKU-002", "SKU-003"], "SKU")).toMatchObject({ fieldType: "string", format: "identifier" });
    expect(inferType(["a@x.example", "not an email"]).format).toBeUndefined();
  });

  it("rejects an impossible calendar date as a date", () => {
    expect(inferType(["2026-02-30"]).fieldType).toBe("string");
  });
});

describe("entity proposals (Requirement 15.1, 15.2, 15.8)", () => {
  it("proposes one entity per table and one field per column, with sources, without touching a draft", () => {
    const src = tableSource("customers", [
      { name: "Customer id", values: ids(6, "C") },
      { name: "Name", values: ["A", "B", "C", "D", "E", "F"] },
    ]);
    const out = inferSchema([src]);
    expect(out.entities).toHaveLength(1);
    const e = out.entities[0] as EntityProposal;
    expect(e).toMatchObject({ name: "Customer", status: "candidate", origin: "data", rowCount: 6 });
    expect(e.fields.map((f) => f.name)).toEqual(["Customer id", "Name"]);
    expect(e.sourceLocation).toBe("csv:R1C1");
    expect(e.fields[0]?.sourceLocation).toBe("csv:R2C1:R7C1");
  });

  it("proposes as primary key the first column whose values are all present and distinct", () => {
    const src = tableSource("t", [
      { name: "Region", values: ["N", "N", "S", "S"] },
      { name: "Code", values: ["a", "b", "c", "d"] },
      { name: "Other", values: ["1", "2", "3", "4"] },
    ]);
    const e = inferSchema([src]).entities[0] as EntityProposal;
    expect(e.fields.find((f) => f.isPrimaryKey)?.name).toBe("Code");
  });

  it("refuses to propose a key when none qualifies, reports MISSING_PRIMARY_KEY, and refuses to accept", () => {
    expectCoverage("MISSING_PRIMARY_KEY", "validation");
    const src = tableSource("t", [
      { name: "A", values: ["x", "x", "y"] },
      { name: "B", values: ["1", "1", "2"] },
      { name: "C", values: ["p", "", "q"] },
    ]);
    const e = inferSchema([src]).entities[0] as EntityProposal;
    expect(e.primaryKeyFieldKey).toBeNull();
    expect(e.issues).toEqual([expect.objectContaining({ code: "MISSING_PRIMARY_KEY", severity: "error" })]);
    const refused = acceptEntityProposal(emptyDocument("p"), e);
    expect(refused).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY" }] });
    // Designating a key makes it acceptable.
    const ok = acceptEntityProposal(emptyDocument("p"), e, { primaryKeyFieldKeys: [e.fields[0]?.key as string] });
    expect(ok.ok).toBe(true);
  });

  it("does not propose a column with an empty value as the key", () => {
    const src = tableSource("t", [
      { name: "A", values: ["1", "2", ""] },
      { name: "B", values: ["x", "y", "z"] },
    ]);
    const e = inferSchema([src]).entities[0] as EntityProposal;
    expect(e.fields.find((f) => f.isPrimaryKey)?.name).toBe("B");
  });

  it("proposes required and unique only with at least 5 rows, and never unique for money or dates", () => {
    const five = tableSource("t", [
      { name: "Code", values: ids(5) },
      { name: "Price", values: ["$1", "$2", "$3", "$4", "$5"] },
      { name: "Since", values: ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"] },
      { name: "Note", values: ["a", "b", "c", "d", "e"] },
    ]);
    const f = Object.fromEntries((inferSchema([five]).entities[0] as EntityProposal).fields.map((x) => [x.name, x]));
    expect(f.Note).toMatchObject({ required: true, unique: true });
    expect(f.Price).toMatchObject({ required: true, unique: false, fieldType: "currency" });
    expect(f.Since).toMatchObject({ unique: false, fieldType: "date" });
    const three = tableSource("u", [
      { name: "Code", values: ids(3) },
      { name: "Note", values: ["a", "b", "c"] },
    ]);
    const g = Object.fromEntries((inferSchema([three]).entities[0] as EntityProposal).fields.map((x) => [x.name, x]));
    expect(g.Note).toMatchObject({ required: false, unique: false });
  });

  it("suggests a default and a minimum but does not apply them unless asked", () => {
    const rows = Array.from({ length: 10 }, (_, i) => (i < 9 ? "open" : "closed"));
    const src = tableSource("t", [
      { name: "Code", values: ids(10) },
      { name: "State", values: rows },
      { name: "Quantity", values: Array.from({ length: 10 }, (_, i) => String(i)) },
    ]);
    const e = inferSchema([src]).entities[0] as EntityProposal;
    expect(e.fields.find((f) => f.name === "State")?.suggestedDefault).toBe("open");
    expect(e.fields.find((f) => f.name === "Quantity")?.suggestedMin).toBe("0");
    const plain = acceptEntityProposal(emptyDocument("p"), e);
    const applied = acceptEntityProposal(emptyDocument("p"), e, { applySuggestions: true });
    if (!plain.ok || !applied.ok) throw new Error("accept");
    expect(plain.doc.entities[0]?.fields.find((f) => f.name === "State")?.defaultValue).toBeUndefined();
    expect(applied.doc.entities[0]?.fields.find((f) => f.name === "State")?.defaultValue).toBe("open");
    expect(applied.doc.entities[0]?.fields.find((f) => f.name === "Quantity")?.validation).toEqual({ min: "0" });
  });

  it("is deterministic: the same documents give the same proposals and identifiers in any input order", async () => {
    const sources = await procurementSources();
    const a = inferSchema(sources);
    const b = inferSchema(structuredClone(sources));
    const c = inferSchema([...sources].reverse());
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    const keys = a.entities.flatMap((e) => [e.key, ...e.fields.map((f) => f.key)]);
    expect(new Set(keys).size).toBe(keys.length);
    expect(stableId("x", "a", 1)).toBe(stableId("x", "a", 1));
    expect(stableId("x", "a", 1)).not.toBe(stableId("x", "a", 2));
  });
});

describe("relationship proposals (Requirement 15.3, 15.10)", () => {
  const owners = (n: number) => ids(n, "O");
  const build = (distinct: number, matching: number, extra: Array<{ name: string; values: string[] }> = []) => {
    const keys = owners(10);
    const refs = [...keys.slice(0, matching), ...Array.from({ length: distinct - matching }, (_, i) => `X${i}`)];
    return inferSchema([
      tableSource("owners", [{ name: "Owner id", values: keys }, { name: "Label", values: keys.map((k) => `n-${k}`) }]),
      tableSource("items", [{ name: "Item id", values: ids(Math.max(distinct, 5), "I").concat(Array.from({ length: Math.max(0, 12 - distinct) }, (_, i) => `J${i}`)).slice(0, 12) }, { name: "Owner", values: [...refs, ...refs.slice(0, Math.max(0, 12 - refs.length))].slice(0, 12) }, ...extra]),
    ]);
  };

  it("proposes a one-to-many relationship at exactly 90% overlap and 5 distinct values, with evidence", () => {
    const out = build(10, 9);
    expect(out.relationships).toHaveLength(1);
    const r = out.relationships[0];
    expect(r).toMatchObject({ cardinality: "one-to-many", status: "candidate" });
    expect(r?.evidence).toMatchObject({ keyEntity: "Owner", keyField: "Owner id", referencingEntity: "Item", referencingField: "Owner", overlapPercent: 90, matchingDistinct: 9, distinctReferencing: 10, orphanCount: 1 });
    expect(r?.evidence.samples.length).toBeGreaterThan(0);
    expect(r?.evidence.samples.length).toBeLessThanOrEqual(5);
  });

  it("does not propose just below 90% (8 of 9 is 88.9%)", () => {
    expect(build(9, 8).relationships).toHaveLength(0);
  });

  it("does not propose with fewer than 5 distinct referencing values, even at 100%", () => {
    const keys = owners(10);
    const refs = ["O1", "O2", "O3", "O4", "O1", "O2", "O3", "O4", "O1", "O2"];
    const out = inferSchema([
      tableSource("owners", [{ name: "Owner id", values: keys }, { name: "Label", values: keys }]),
      tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Owner", values: refs }]),
    ]);
    expect(out.relationships).toHaveLength(0);
  });

  it("never lets the heuristics limit a relationship that a person defines by hand", async () => {
    const { addRelationship } = await import("../../../src/core/schema/edit");
    const sources = [
      tableSource("owners", [{ name: "Owner id", values: owners(10) }, { name: "Label", values: owners(10) }]),
      tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Unrelated", values: ids(10, "Z") }]),
    ];
    const proposals = inferSchema(sources);
    expect(proposals.relationships).toHaveLength(0);
    let doc = draftWithRevisions(sources);
    for (const e of proposals.entities) {
      const r = acceptEntityProposal(doc, e);
      if (!r.ok) throw new Error("accept");
      doc = r.doc;
    }
    const manual = addRelationship(doc, entityIdFor((proposals.entities[0] as EntityProposal).key), entityIdFor((proposals.entities[1] as EntityProposal).key), "one-to-many");
    expect(manual.ok).toBe(true);
    if (manual.ok) expect(validate(manual.doc).valid).toBe(true);
  });

  it("marks a relationship ambiguous when the values match two keys, and refuses it without explicit confirmation", () => {
    expectCoverage("AMBIGUOUS_RELATIONSHIP", "validation");
    const keys = owners(10);
    const sources = [
      tableSource("owners", [{ name: "Owner id", values: keys }, { name: "Label", values: keys.map((k) => `a-${k}`) }]),
      tableSource("teams", [{ name: "Team id", values: keys }, { name: "Label", values: keys.map((k) => `b-${k}`) }]),
      tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Holder", values: keys }]),
    ];
    const out = inferSchema(sources);
    const holder = out.relationships.filter((r) => r.evidence.referencingField === "Holder");
    expect(holder.length).toBe(2);
    expect(holder.every((r) => r.ambiguous)).toBe(true);
    expect(holder[0]?.ambiguityReasons.join(" ")).toMatch(/also match/);

    let doc = draftWithRevisions(sources);
    for (const e of out.entities) {
      const r = acceptEntityProposal(doc, e);
      if (!r.ok) throw new Error("accept");
      doc = r.doc;
    }
    const rel = holder[0]!;
    const from = out.entities.find((e) => e.key === rel.fromEntityKey)!;
    const to = out.entities.find((e) => e.key === rel.toEntityKey)!;
    expect(acceptRelationshipProposal(doc, rel, { from, to })).toMatchObject({ ok: false, issues: [{ code: "AMBIGUOUS_RELATIONSHIP" }] });
    expect(acceptRelationshipProposal(doc, rel, { from, to }, { confirmAmbiguous: true }).ok).toBe(true);
  });

  it("flags small whole-number overlaps with no name link as ambiguous", () => {
    const keys = Array.from({ length: 10 }, (_, i) => String(i + 1));
    const out = inferSchema([
      tableSource("owners", [{ name: "Owner id", values: keys }, { name: "Label", values: keys.map((k) => `n${k}`) }]),
      tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Quantity", values: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] }]),
    ]);
    expect(out.relationships[0]?.ambiguous).toBe(true);
    expect(out.relationships[0]?.ambiguityReasons.join(" ")).toMatch(/chance/);
  });

  it("does not mark a clean, named relationship ambiguous", () => {
    expect(build(10, 10).relationships[0]?.ambiguous).toBe(false);
  });

  it("proposes without ambiguity only for fields of the same type, and flags a looser same-kind match as ambiguous (Requirement 15.3)", () => {
    // A key that is an integer, and a referencing column that is a decimal: the same kind of value, not the same type.
    const keys = Array.from({ length: 10 }, (_, i) => String(1000 + i));
    const owners = tableSource("owners", [{ name: "Owner id", values: keys }, { name: "Label", values: keys.map((k) => `n${k}`) }]);
    const sameType = tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Owner id ref", values: keys }]);
    const same = inferSchema([owners, sameType]).relationships;
    expect(same).toHaveLength(1);
    expect(same[0]?.ambiguityReasons.join(" ")).not.toMatch(/types differ/);
    const differing = tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Owner id ref", values: keys.map((k, i) => (i === 0 ? `${k}.5` : k)) }]);
    const loose = inferSchema([owners, differing]).relationships;
    // 9 of 10 values still match, but the types differ (decimal against integer), so it is offered only as ambiguous.
    expect(loose.length).toBe(1);
    expect(loose[0]?.ambiguous).toBe(true);
    expect(loose[0]?.ambiguityReasons.join(" ")).toMatch(/types differ \(decimal and integer\)/);
    // Different kinds of value (a date against an integer key) are never compared at all.
    const dates = tableSource("items", [{ name: "Item id", values: ids(10, "I") }, { name: "Owner id ref", values: keys.map((_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`) }]);
    expect(inferSchema([owners, dates]).relationships).toEqual([]);
  });
});

describe("accepting proposals on the Phase 04 documents", () => {
  it("accepts every data table of the procurement scenario into one valid draft with provenance", async () => {
    const { doc } = await procurementDraft();
    expect(validate(doc)).toMatchObject({ valid: true });
    expect(doc.entities.map((e) => e.name).sort()).toEqual(["PurchaseOrder", "Supplier"]);
    for (const e of doc.entities) {
      expect(e.sourceReferences.length).toBe(1);
      expect(e.fields.every((f) => f.sourceReferences.length === 1)).toBe(true);
      expect(e.fields.filter((f) => f.isPrimaryKey)).toHaveLength(1);
    }
    expect(doc.relationships).toHaveLength(1);
    const fk = doc.entities.find((e) => e.name === "PurchaseOrder")?.fields.find((f) => f.name === "Supplier reference");
    expect(fk).toMatchObject({ fieldType: "reference", foreignKey: { entityId: doc.entities.find((e) => e.name === "Supplier")?.id } });
  });

  it("types the unseen columns correctly and recognises the formats", async () => {
    const { doc } = await procurementDraft();
    const po = doc.entities.find((e) => e.name === "PurchaseOrder");
    const t = Object.fromEntries((po?.fields ?? []).map((f) => [f.name, f]));
    expect(t["Order total"]?.fieldType).toBe("currency");
    expect(t["Order date"]?.fieldType).toBe("date");
    expect(t.Approved?.fieldType).toBe("boolean");
    expect(t["Order number"]).toMatchObject({ isPrimaryKey: true, format: "identifier" });
    const sup = Object.fromEntries((doc.entities.find((e) => e.name === "Supplier")?.fields ?? []).map((f) => [f.name, f]));
    expect(sup["Contact email"]?.format).toBe("email");
    expect(sup.Rating?.fieldType).toBe("integer");
  });

  it("refuses to accept the same proposal twice", async () => {
    const { proposals, doc } = await procurementDraft();
    const again = acceptEntityProposal(doc, proposals.entities.find((e) => e.origin === "data") as EntityProposal);
    expect(again).toMatchObject({ ok: false, issues: [{ code: "DUPLICATE_ID" }] });
    expect(entityIdFor("k")).toBe(entityIdFor("k"));
  });

  it("does not change the draft when proposals are only inferred", async () => {
    const sources = await procurementSources();
    const draft = draftWithRevisions(sources);
    const before = structuredClone(draft);
    inferSchema(sources, draft);
    expect(draft).toEqual(before);
  });
});

describe("field validation", () => {
  const field = (patch: Record<string, unknown>) => ({ id: "f", name: "F", fieldType: "string" as const, isPrimaryKey: false, sourceReferences: [], ...patch });

  it("checks required, type, enumeration, format, range and length", () => {
    expect(validateFieldValue(field({ required: true }), "")).toMatch(/required/);
    expect(validateFieldValue(field({}), "")).toBeNull();
    expect(validateFieldValue(field({ fieldType: "integer" }), "2.5")).toMatch(/whole number/);
    expect(validateFieldValue(field({ fieldType: "integer" }), "1,250")).toBeNull();
    expect(validateFieldValue(field({ fieldType: "enum", enumValues: ["a", "b"] }), "c")).toMatch(/one of a, b/);
    expect(validateFieldValue(field({ format: "email" }), "not-an-email")).toMatch(/email/);
    expect(validateFieldValue(field({ format: "email" }), "a@b.example")).toBeNull();
    expect(validateFieldValue(field({ format: "url" }), "ftp://x")).toMatch(/web address/);
    expect(validateFieldValue(field({ fieldType: "date" }), "2026-02-30")).toMatch(/date/);
    expect(validateFieldValue(field({ validation: { maxLength: 3 } }), "abcd")).toMatch(/at most 3/);
  });

  it("compares numeric limits exactly, at the boundary", () => {
    const f = field({ fieldType: "currency", validation: { min: "0.10", max: "500000" } });
    expect(validateFieldValue(f, "$0.10")).toBeNull();
    expect(validateFieldValue(f, "0.09")).toMatch(/at least 0.10/);
    expect(validateFieldValue(f, "500000")).toBeNull();
    expect(validateFieldValue(f, "500000.01")).toMatch(/at most 500000/);
  });

  it("uses a default for an empty value and reports issues in field order", () => {
    const entity = { id: "e", name: "E", sourceReferences: [], fields: [field({ id: "a", name: "A", required: true, defaultValue: "x" }), field({ id: "b", name: "B", required: true })] };
    expect(validateRecord(entity, {})).toEqual([{ fieldId: "b", field: "B", message: "B is required" }]);
  });
});
