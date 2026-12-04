import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { importFile } from "../../../src/core/fusion/engine";
import type { FusionDocument } from "../../../src/core/fusion/types";
import { DocumentSearchIndex, parseQuery, unitsOf, type IndexedRevision } from "../../../src/core/search/docsearch";
import { resolveHighlight } from "../../../src/core/trace/highlight";
import { excerptFor } from "../../../src/core/trace/resolve";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const read = async (rel: string): Promise<FusionDocument> => {
  const out = await importFile(path.basename(rel), new Uint8Array(readFileSync(path.join(ROOT, rel))));
  if (!out.ok) throw new Error(`${rel}: ${JSON.stringify(out.issues)}`);
  return out.document;
};
const rev = (id: string, doc: FusionDocument, fileName: string, docId = `doc-${id}`): IndexedRevision => ({ revisionId: id, importedDocumentId: docId, fileName, fileType: doc.fileType, document: doc });

const FILES = {
  xlsx: "public/demo/procurement/Suppliers.xlsx",
  csv: "public/demo/procurement/DepartmentBudgets.csv",
  pdf: "public/demo/procurement/ProcurementPolicy-v1.pdf",
  docx: "public/demo/procurement/PurchaseRequestForm.docx",
  unseen: "tests/fixtures/phase08/unseen/LoanPolicy.pdf",
};
const docs: Record<string, FusionDocument> = {};
beforeAll(async () => {
  for (const [k, f] of Object.entries(FILES)) docs[k] = await read(f);
}, 120_000);

const json: FusionDocument = { schema: "schemweave.fusion/1", fileName: "config.json", fileType: "json", byteSize: 10, contentHash: "0".repeat(64), blocks: [{ kind: "paragraph", id: "j1", text: "approval threshold for Facilities", source: { kind: "json", path: "$.policy.note" } }], tables: [], issues: [], stats: { blocks: 1, tables: 0, rows: 0, statements: 0 } } as unknown as FusionDocument;
const text: FusionDocument = { ...json, fileName: "notes.txt", fileType: "txt", blocks: [{ kind: "paragraph", id: "t1", text: "Line one\nThe Director signs off on the BUDGET.", source: { kind: "lines", start: 3, end: 4 } }] } as unknown as FusionDocument;

function index(): DocumentSearchIndex {
  const i = new DocumentSearchIndex();
  i.sync([rev("r-x", docs.xlsx!, "Suppliers.xlsx"), rev("r-c", docs.csv!, "DepartmentBudgets.csv"), rev("r-p", docs.pdf!, "ProcurementPolicy-v1.pdf"), rev("r-d", docs.docx!, "PurchaseRequestForm.docx"), rev("r-j", json, "config.json"), rev("r-t", text, "notes.txt")]);
  return i;
}

describe("global document search", () => {
  it("finds spreadsheet cells, CSV values, PDF text, Word paragraphs, JSON and text, case-insensitively", () => {
    const i = index();
    const where = (q: string) => i.search(q).hits.map((h) => `${h.unit.fileType}:${h.unit.where}`);
    expect(where("birch fasteners")).toEqual(["xlsx:Suppliers B3"]);
    expect(where("LOGISTICS")).toEqual(expect.arrayContaining(["csv:row 6, column 2"]));
    expect(where("director approval")).toEqual(["pdf:page 1"]);
    expect(where("supplier quote")).toEqual(expect.arrayContaining([expect.stringMatching(/^docx:paragraph/)]));
    expect(where("facilities threshold")).toEqual(["json:$.policy.note"]);
    expect(where("budget director")).toEqual(["txt:lines 3-4"]);
  });

  it("does phrase search: the words must be adjacent and in order", () => {
    const i = index();
    expect(i.search('"director approval"').total).toBe(1);
    expect(i.search('"approval director"').total).toBe(0);
    expect(i.search("approval director").total).toBe(1);
    expect(parseQuery('Amount "remaining budget" ').phrases).toEqual(["remaining budget"]);
  });

  it("filters by file type and by document, and counts matches per document", () => {
    const i = index();
    const all = i.search("cc-100");
    expect(all.perDocument.map((d) => d.fileName).sort()).toEqual(["DepartmentBudgets.csv", "PurchaseRequestForm.docx"]);
    expect(i.search("cc-100", { fileTypes: ["csv"] }).hits.every((h) => h.unit.fileType === "csv")).toBe(true);
    expect(i.search("cc-100", { importedDocumentIds: ["doc-r-d"] }).hits.every((h) => h.unit.fileName === "PurchaseRequestForm.docx")).toBe(true);
    expect(all.total).toBe(all.perDocument.reduce((s, d) => s + d.count, 0));
  });

  it("returns a snippet with the match and a range for each match", () => {
    const hit = index().search("remaining budget").hits.find((h) => h.unit.fileType === "pdf");
    expect(hit?.snippet.match.toLowerCase()).toMatch(/remaining|budget/);
    expect(hit?.ranges.length).toBeGreaterThanOrEqual(2);
    for (const [s, e] of hit?.ranges ?? []) expect(hit?.unit.text.slice(s, e).toLowerCase()).toMatch(/^(remaining|budget)$/);
  });

  it("is not a file-name filter: a word that appears only in a file name finds nothing", () => {
    expect(index().search("DepartmentBudgets").total).toBe(0);
  });

  it("updates incrementally: a new revision is added, a deleted one disappears, and a revision replaced by its next drops out", async () => {
    const base = [rev("r-x", docs.xlsx!, "Suppliers.xlsx"), rev("r-c", docs.csv!, "DepartmentBudgets.csv"), rev("r-p", docs.pdf!, "ProcurementPolicy-v1.pdf"), rev("r-d", docs.docx!, "PurchaseRequestForm.docx"), rev("r-j", json, "config.json"), rev("r-t", text, "notes.txt")];
    const i = new DocumentSearchIndex();
    expect(i.sync(base)).toEqual({ added: 6, removed: 0 });
    expect(i.search("librarian").total).toBe(0);
    // Syncing the same revisions again re-indexes nothing; only the new one is added.
    expect(i.sync([...base, rev("r-u", docs.unseen!, "LoanPolicy.pdf")])).toEqual({ added: 1, removed: 0 });
    expect(i.search("librarian").total).toBeGreaterThan(0);
    expect(i.sync([rev("r-u", docs.unseen!, "LoanPolicy.pdf")])).toEqual({ added: 0, removed: 6 });
    expect(i.search("birch").total).toBe(0);
    const v2 = await read("public/demo/procurement/ProcurementPolicy-v2.pdf");
    i.sync([rev("r-v2", v2, "ProcurementPolicy-v2.pdf", "doc-r-p")]);
    expect(i.search('"above 1,000,000"').total).toBe(1);
    expect(i.search('"above 500,000"').total).toBe(0);
  });

  it("holds only what it was given: two projects' indexes never see each other's content", () => {
    const a = new DocumentSearchIndex();
    const b = new DocumentSearchIndex();
    a.sync([rev("r-x", docs.xlsx!, "Suppliers.xlsx")]);
    b.sync([rev("r-u", docs.unseen!, "LoanPolicy.pdf")]);
    expect(a.search("librarian").total).toBe(0);
    expect(b.search("birch").total).toBe(0);
  });
});

describe("source highlighting", () => {
  it("highlights the exact cell of a search result, and the cell's text is the result's text", () => {
    const hit = index().search("birch fasteners").hits[0]!;
    const h = resolveHighlight(docs.xlsx!, hit.unit.location);
    expect(h).toMatchObject({ kind: "exact", cells: { columns: [1, 1], rows: [3, 3] } });
  });

  it("highlights a whole column for a field's source, the table for a table's source, and the row for a document table", () => {
    const columnLoc = "sheet:Suppliers!B2:B5";
    expect(resolveHighlight(docs.xlsx!, columnLoc)).toMatchObject({ kind: "exact", cells: { columns: [1, 1], rows: [2, 5] } });
    expect(excerptFor(docs.xlsx!, columnLoc)).toContain("Birch Fasteners");
    expect(resolveHighlight(docs.csv!, "csv:R2C3:R7C3")).toMatchObject({ kind: "exact", cells: { columns: [2, 2], rows: [2, 7] } });
    const docTable = unitsOf(rev("r-d", docs.docx!, "f.docx")).find((u) => u.kind === "cell" && u.text === "PR-9003")!;
    expect(resolveHighlight(docs.docx!, docTable.location)).toMatchObject({ kind: "exact", row: 3 });
  });

  it("highlights a PDF statement on its page and a Word paragraph exactly", () => {
    const pdfUnit = unitsOf(rev("r-p", docs.pdf!, "p.pdf")).find((u) => /director approval/i.test(u.text))!;
    const h = resolveHighlight(docs.pdf!, pdfUnit.location);
    expect(h.kind).toBe("exact");
    if (h.kind === "exact") expect(docs.pdf!.blocks[h.block]?.source).toMatchObject({ kind: "pdf", page: 1 });
    const para = unitsOf(rev("r-d", docs.docx!, "f.docx")).find((u) => u.kind === "paragraph" || u.kind === "step")!;
    expect(resolveHighlight(docs.docx!, para.location).kind).toBe("exact");
    expect(resolveHighlight(json, "json:$.policy.note")).toEqual({ kind: "exact", block: 0 });
    expect(resolveHighlight(text, "lines:3-4")).toEqual({ kind: "exact", block: 0 });
  });

  it("labels a match found only by quoted text as an excerpt, never as the exact location", async () => {
    const v2 = await read("public/demo/procurement/ProcurementPolicy-v2.pdf");
    // A v1 location whose page and quote are not exactly in v2: the shared sentence is found, labelled as an excerpt.
    const v1Loc = unitsOf(rev("r-p", docs.pdf!, "p.pdf")).find((u) => /supervisor approval/i.test(u.text))!.location.replace(/^pdf:p1/, "pdf:p9");
    expect(resolveHighlight(v2, v1Loc).kind).toBe("excerpt");
    expect(resolveHighlight(v2, 'pdf:p9 "nothing like this sentence appears anywhere"')).toEqual({ kind: "missing" });
    expect(resolveHighlight(docs.xlsx!, "sheet:Nowhere!A1:A1")).toEqual({ kind: "missing" });
  });
});
