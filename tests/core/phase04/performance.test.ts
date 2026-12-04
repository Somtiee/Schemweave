import { describe, expect, it } from "vitest";
import { allFindings } from "../../../src/core/guard/findings";
import { removeField, renameField, updateField } from "../../../src/core/schema/edit";
import { gateDocumentForTest } from "./gate";
import { validate } from "../../../src/core/weavespec/validate";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

/** A draft at the size Requirement 15.5 names: 50 entities and 1,000 fields, with relationships and rules. */
function bigDraft(): WeaveSpecDocument {
  const entities = Array.from({ length: 50 }, (_, e) => ({
    id: `ent-${e}`,
    name: `Entity${e}`,
    sourceReferences: [{ documentRevisionId: "rev-1", location: `sheet:S${e}!A1:T21` }],
    fields: Array.from({ length: 20 }, (_, f) => ({
      id: `fld-${e}-${f}`,
      name: f === 0 ? "id" : `field${f}`,
      fieldType: (f === 0 ? "string" : ["integer", "decimal", "currency", "date", "boolean", "string"][f % 6]) as "string",
      isPrimaryKey: f === 0,
      sourceReferences: [{ documentRevisionId: "rev-1", location: `sheet:S${e}!${String.fromCharCode(65 + (f % 20))}2:${String.fromCharCode(65 + (f % 20))}21` }],
    })),
  }));
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "ws", name: "big" },
    importedDocuments: [{ id: "doc-1", fileName: "big.xlsx", fileType: "xlsx", byteSize: 1, contentHash: "0".repeat(64) }],
    documentRevisions: [{ id: "rev-1", importedDocumentId: "doc-1", contentHash: "0".repeat(64), importedAt: "2026-01-01T00:00:00.000Z" }],
    entities,
    relationships: Array.from({ length: 49 }, (_, i) => ({ id: `rel-${i}`, fromEntityId: `ent-${i}`, toEntityId: `ent-${i + 1}`, cardinality: "one-to-many" as const, sourceReferences: [] })),
    businessRules: Array.from({ length: 120 }, (_, i) => ({
      id: `rule-${i}`,
      status: (i % 3 === 0 ? "approved" : "candidate") as "approved",
      expression: `field${1 + (i % 19)} ${i % 2 === 0 ? ">" : "<="} ${i * 10}`,
      sourceReferences: [{ documentRevisionId: "rev-1", location: `docx:paragraph ${i + 1} in section "S"` }],
      manualAuthorship: true,
    })),
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  };
}

describe("revalidation speed (Requirement 15.5)", () => {
  const doc = bigDraft();

  it("has the size the requirement names", () => {
    expect(doc.entities).toHaveLength(50);
    expect(doc.entities.reduce((n, e) => n + e.fields.length, 0)).toBe(1000);
  });

  it("validates the whole draft and runs every analyzer in well under 2 seconds", () => {
    const started = performance.now();
    const result = validate(doc);
    const findings = allFindings(doc);
    const elapsed = performance.now() - started;
    expect(result.valid).toBe(true);
    expect(findings.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
  });

  it("applies an edit and revalidates the result within 2 seconds, through the same gate the store uses", () => {
    const started = performance.now();
    const renamed = renameField(doc, "ent-3", "fld-3-5", "Renamed field");
    if (!renamed.ok) throw new Error("rename");
    const retyped = updateField(renamed.doc, "ent-3", "fld-3-6", { fieldType: "string" });
    if (!retyped.ok) throw new Error("retype");
    const removed = removeField(retyped.doc, "ent-3", "fld-3-7");
    if (!removed.ok) throw new Error("remove");
    const gate = gateDocumentForTest(removed.doc);
    const elapsed = performance.now() - started;
    expect(gate).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });
});
