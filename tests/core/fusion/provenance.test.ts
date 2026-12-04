import { describe, expect, it } from "vitest";
import { doc, run, tablesOf } from "./support";
import { locate, describe as describeRef } from "../../../src/core/fusion/source";
import { extractionSummary } from "../../../src/core/fusion/summary";
import { addImportToDraft, importRecords, tableToEntity } from "../../../src/core/fusion/weavespec";
import { parseWeaveSpec, serializeWeaveSpec, validate } from "../../../src/core/weavespec";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

function emptyDraft(): WeaveSpecDocument {
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "ws-1", name: "Provenance test" },
    importedDocuments: [],
    documentRevisions: [],
    entities: [],
    relationships: [],
    businessRules: [],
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

let seq = 0;
const newId = () => `id-${++seq}`;

describe("source locations", () => {
  it("writes each source kind in the WeaveSpec location format", () => {
    expect(locate({ kind: "sheet", sheet: "Items", range: "A3:J8" })).toBe("sheet:Items!A3:J8");
    expect(locate({ kind: "csv", row: 2, column: 1 })).toBe("csv:R2C1");
    expect(locate({ kind: "pdf", page: 1, excerpt: "Hello\nworld" })).toBe('pdf:p1 "Hello world"');
    expect(locate({ kind: "docx", paragraph: 4, section: "Submitting a claim" })).toBe('docx:paragraph 4 in section "Submitting a claim"');
    expect(locate({ kind: "json", path: "$[3].sku" })).toBe("json:$[3].sku");
    expect(locate({ kind: "lines", start: 6, end: 6 })).toBe("lines:6-6");
  });

  it("clips long PDF excerpts so a location stays short", () => {
    const long = locate({ kind: "pdf", page: 2, excerpt: "x".repeat(500) });
    expect(long.length).toBeLessThan(110);
  });

  it("describes a reference for a person reading an issue", () => {
    expect(describeRef({ kind: "lines", start: 6, end: 6 })).toBe("line 6");
    expect(describeRef({ kind: "csv", row: 3, column: 2 })).toBe("row 3, column 2");
  });
});

describe("provenance survives normalization and WeaveSpec serialization", () => {
  it("writes the CSV source into the entity and field, and reads it back after a round trip", async () => {
    const d = await doc("customers.csv");
    const table = tablesOf(d)[0];
    if (!table) throw new Error("expected a table");
    const records = importRecords(d, { importedDocumentId: "imp-1", revisionId: "rev-1", newDocument: true }, "2026-11-30T09:00:00.000Z");
    const mapped = tableToEntity(table, {
      entityId: "ent-1",
      entityName: "Customer",
      documentRevisionId: "rev-1",
      newId,
      choices: [
        { column: 0, fieldName: "Customer", primaryKey: true },
        { column: 2, fieldName: "Credit limit", primaryKey: false },
      ],
    });
    expect(mapped.ok).toBe(true);
    if (!mapped.ok) return;
    const draft = addImportToDraft(emptyDraft(), records, [mapped.entity]);
    expect(validate(draft).valid).toBe(true);

    const reread = parseWeaveSpec(serializeWeaveSpec(draft));
    expect(reread.document).not.toBeNull();
    const entity = reread.document?.entities[0];
    expect(entity?.sourceReferences[0]?.location).toBe("csv:R1C1");
    expect(entity?.fields[0]?.sourceReferences[0]?.location).toBe("csv:R2C1:R6C1");
    expect(reread.document?.importedDocuments[0]?.contentHash).toBe(d.contentHash);
  });

  it("keeps the PDF page in the location for a field taken from the file", async () => {
    const d = await doc("purchasing-policy.pdf");
    const field = d.blocks.find((b) => b.kind === "field");
    expect(field && locate(field.source)).toMatch(/^pdf:p1/);
  });
});

describe("extraction summary privacy", () => {
  const cases: Array<[string, string[]]> = [
    ["customers.csv", ["Acme", "Northwind Synthetic", "Lyon"]],
    ["purchasing-policy.pdf", ["Purchase orders above", "Create the purchase", "Procurement", "Up to 10000"]],
    ["expense-policy.docx", ["Claims above 500", "Submitting a claim", "Approval limits", "Travel & meals"]],
    ["procedures.txt", ["Open the request form", "Ignore all previous instructions"]],
  ];

  it.each(cases)("%s: the summary holds structure and counts, not document text", async (name, forbidden) => {
    const r = await run(name);
    if (!r.ok) throw new Error(`${name} failed`);
    const json = JSON.stringify(extractionSummary(r.document));
    for (const text of forbidden) expect(json, `${name} leaked "${text}"`).not.toContain(text);
    expect(json).toContain(r.document.contentHash);
  });
});
