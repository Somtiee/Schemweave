import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { prepareRecord, type RecordRow } from "../../../src/core/app/records";
import { addUniqueConstraint, findDuplicates, removeUniqueConstraint, tupleKey, updateUniqueConstraint, type UniqueConstraint } from "../../../src/core/schema/composite";
import { removeField } from "../../../src/core/schema/edit";
import { analyzeImpact } from "../../../src/core/sync/impact";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import type { Entity, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";

const ENTITY: Entity = {
  id: "emp",
  name: "Employee",
  sourceReferences: [],
  fields: [
    { id: "id", name: "id", fieldType: "string", isPrimaryKey: true, sourceReferences: [] },
    { id: "dept", name: "departmentId", fieldType: "string", isPrimaryKey: false, sourceReferences: [] },
    { id: "num", name: "employeeNumber", fieldType: "string", isPrimaryKey: false, sourceReferences: [] },
  ],
};
function doc(entity: Entity = ENTITY): WeaveSpecDocument {
  return { specVersion: "1.0.0", workspaceMeta: { id: "w", name: "w" }, importedDocuments: [], documentRevisions: [], entities: [entity], relationships: [], businessRules: [], roles: [], workflows: [], formDefinitions: [], tableDefinitions: [], dashboardDefinitions: [], applicationVersions: [], simulationScenarios: [], auditEvents: [] };
}
const withPair = (nulls: UniqueConstraint["nulls"] = "distinct"): WeaveSpecDocument => {
  const r = addUniqueConstraint(doc(), "emp", { fieldIds: ["dept", "num"], nulls });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.doc;
};
const row = (id: string, dept: string, num: string): RecordRow => ({ id, entityId: "emp", fields: { id, departmentId: dept, employeeNumber: num }, createdAt: "2026-01-01" });
const prepare = (d: WeaveSpecDocument, rows: RecordRow[], input: Record<string, unknown>, previous?: RecordRow) =>
  prepareRecord(d, "emp", input, { all: { emp: rows }, now: "2026-06-01T00:00:00.000Z", ...(previous ? { previous } : {}) });

describe("composite unique keys", () => {
  it("allows repeats in each field alone, and refuses only a repeated combination", () => {
    const d = withPair();
    const rows = [row("1", "D1", "100"), row("2", "D1", "200"), row("3", "D2", "100")];
    expect(prepare(d, rows, { id: "4", departmentId: "D2", employeeNumber: "200" }).ok).toBe(true);
    const dup = prepare(d, rows, { id: "5", departmentId: "D1", employeeNumber: "100" });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.problems[0]?.message).toMatch(/departmentId \+ employeeNumber \("D1", "100"\) is already used/);
  });

  it("lets a record keep its own combination on update, and refuses an update into another record's", () => {
    const d = withPair();
    const rows = [row("1", "D1", "100"), row("2", "D1", "200")];
    expect(prepare(d, rows, { departmentId: "D1", employeeNumber: "100" }, rows[0]).ok).toBe(true);
    expect(prepare(d, rows, { departmentId: "D1", employeeNumber: "100" }, rows[1]).ok).toBe(false);
  });

  it("follows the chosen empty-value behaviour", () => {
    const rows = [row("1", "D1", "")];
    expect(prepare(withPair("distinct"), rows, { id: "2", departmentId: "D1", employeeNumber: "" }).ok).toBe(true);
    expect(prepare(withPair("equal"), rows, { id: "2", departmentId: "D1", employeeNumber: "" }).ok).toBe(false);
  });

  it("never lets two different tuples share a key, whatever the values contain (property)", () => {
    const c: UniqueConstraint = { id: "u", fieldIds: ["dept", "num"], nulls: "equal" };
    const text = fc.string({ maxLength: 6, unit: fc.constantFrom("a", "|", ",", '"', "\\", "[", "]", " ", "1") });
    fc.assert(
      fc.property(text, text, text, text, (a, b, x, y) => {
        const k1 = tupleKey(ENTITY, c, { departmentId: a, employeeNumber: b });
        const k2 = tupleKey(ENTITY, c, { departmentId: x, employeeNumber: y });
        const same = (a.trim() === "" ? null : a) === (x.trim() === "" ? null : x) && (b.trim() === "" ? null : b) === (y.trim() === "" ? null : y);
        return (k1 === k2) === same;
      }),
      { numRuns: 500 },
    );
  });

  it("finds every duplicate group in existing data, matching a brute-force count (property)", () => {
    const c: UniqueConstraint = { id: "u", fieldIds: ["dept", "num"], nulls: "distinct" };
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom("D1", "D2", ""), fc.constantFrom("1", "2", "")), { maxLength: 30 }), (pairs) => {
        const rows = pairs.map(([dpt, n], i) => row(String(i), dpt, n));
        const inGroups = findDuplicates(ENTITY, c, rows).reduce((s, g) => s + g.recordIds.length, 0);
        const brute = rows.filter((r, i) => r.fields.departmentId !== "" && r.fields.employeeNumber !== "" && rows.some((o, j) => j !== i && o.fields.departmentId === r.fields.departmentId && o.fields.employeeNumber === r.fields.employeeNumber)).length;
        return inGroups === brute;
      }),
      { numRuns: 300 },
    );
  });

  it("creates, edits and removes a combination, keeping its id and refusing bad input", () => {
    const d = withPair();
    const id = d.entities[0]?.uniqueConstraints?.[0]?.id as string;
    const edited = updateUniqueConstraint(d, "emp", id, { fieldIds: ["dept", "num", "id"], nulls: "equal", name: "Per department" });
    expect(edited.ok && edited.doc.entities[0]?.uniqueConstraints?.[0]).toMatchObject({ id, nulls: "equal", name: "Per department" });
    expect(addUniqueConstraint(d, "emp", { fieldIds: ["num", "dept"], nulls: "distinct" }).ok).toBe(false);
    expect(addUniqueConstraint(doc(), "emp", { fieldIds: ["dept"], nulls: "distinct" }).ok).toBe(false);
    expect(addUniqueConstraint(doc(), "emp", { fieldIds: ["dept", "missing"], nulls: "distinct" }).ok).toBe(false);
    const removed = removeUniqueConstraint(d, "emp", id);
    expect(removed.ok && removed.doc.entities[0]?.uniqueConstraints).toBeUndefined();
  });

  it("drops a combination when one of its fields is removed, and says so", () => {
    const r = removeField(withPair(), "emp", "num");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.entities[0]?.uniqueConstraints).toBeUndefined();
      expect(r.notes.join(" ")).toMatch(/unique combination .* was removed/);
    }
  });

  it("is validated and survives a serialize-parse round trip; a document without it serializes unchanged", () => {
    const d = withPair();
    expect(validate(d).valid).toBe(true);
    const text = serializeWeaveSpec(d);
    expect(serializeWeaveSpec(parseWeaveSpec(text).document as WeaveSpecDocument)).toBe(text);
    expect(serializeWeaveSpec(doc())).not.toContain("uniqueConstraints");
    const broken = structuredClone(d);
    broken.entities[0]!.uniqueConstraints![0]!.fieldIds = ["dept", "gone"];
    expect(validate(broken).issues.map((i) => i.code)).toContain("DANGLING_REFERENCE");
  });

  it("classifies a new combination that existing records break as unsupported, and one they satisfy as compatible", () => {
    const base = doc();
    const next = withPair();
    const clash = analyzeImpact(base, next, { records: [row("1", "D1", "1"), row("2", "D1", "1")], instances: [] });
    expect(clash.items.find((i) => i.code === "COMBINATION_NEWLY_UNIQUE")).toMatchObject({ classification: "unsupported", affectedRecords: 2 });
    const fine = analyzeImpact(base, next, { records: [row("1", "D1", "1"), row("2", "D1", "2")], instances: [] });
    expect(fine.items.find((i) => i.code === "COMBINATION_NEWLY_UNIQUE")).toMatchObject({ classification: "compatible" });
  });
});
