import { describe, expect, it } from "vitest";
import { codes, doc, run, tablesOf } from "./support";
import { expectCoverage } from "../../support/coverage";
import { locate } from "../../../src/core/fusion/source";
import { decodeEntities, readHtml } from "../../../src/core/fusion/docx";
import type { FusionBlock } from "../../../src/core/fusion/types";

const byKind = <K extends FusionBlock["kind"]>(blocks: FusionBlock[], kind: K) =>
  blocks.filter((b): b is Extract<FusionBlock, { kind: K }> => b.kind === kind);

describe("PDF: purchasing-policy.pdf (text layer)", () => {
  it("reads blocks in page order with the expected kinds", async () => {
    const d = await doc("purchasing-policy.pdf");
    expect(d.fileType).toBe("pdf");
    expect(d.blocks.map((b) => b.kind)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "table",
      "heading",
      "procedure",
      "statement",
      "field",
      "field",
    ]);
  });

  it("sizes headings from font size and keeps the page reference", async () => {
    const d = await doc("purchasing-policy.pdf");
    const headings = byKind(d.blocks, "heading");
    expect(headings[0]).toMatchObject({ level: 1, text: "Purchasing Policy (synthetic)" });
    expect(headings[1]?.level).toBe(2);
    expect(locate(headings[0]!.source)).toBe('pdf:p1 "Purchasing Policy (synthetic)"');
    expect(d.stats.pages).toBe(1);
  });

  it("reads the threshold table with its header", async () => {
    const table = tablesOf(await doc("purchasing-policy.pdf"))[0];
    expect(table?.columns.map((c) => c.name)).toEqual(["Amount", "Approver", "Deadline"]);
    expect(table?.rows).toHaveLength(2);
    expect(table?.rows[1]?.[0]?.raw).toBe("Up to 10000");
  });

  it("reads numbered steps and the rule sentence", async () => {
    const d = await doc("purchasing-policy.pdf");
    const [procedure] = byKind(d.blocks, "procedure");
    expect(procedure?.steps.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(procedure?.steps[0]?.text).toContain("Create the purchase request");
    const [statement] = byKind(d.blocks, "statement");
    expect(statement?.text).toBe("Purchase orders above 10000 must be approved by a director.");
    expect(statement?.reasons.length).toBeGreaterThan(0);
  });

  it("separates a blank form line from a widget value that is actually in the file", async () => {
    const fields = byKind((await doc("purchasing-policy.pdf")).blocks, "field");
    expect(fields.find((f) => f.label === "Requester name")).toMatchObject({ fieldKind: "blank", value: null });
    expect(fields.find((f) => f.label === "Department")).toMatchObject({ value: "Procurement" });
  });

  it("reports a scanned PDF as scanned, extracts nothing, and does not invent text", async () => {
    const r = await run("scanned-page.pdf");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.document.blocks).toHaveLength(0);
    expect(codes(r.document)).toContain("SCANNED_PDF");
    expect(codes(r.document)).not.toContain("EMPTY_DOCUMENT");
  });

  it("refuses a corrupted PDF with a code, never a raw library message", async () => {
    expectCoverage("CORRUPTED_DOCUMENT", "validation");
    const r = await run("corrupted.pdf");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.code)).toEqual(["CORRUPTED_DOCUMENT"]);
      expect(JSON.stringify(r.issues)).not.toMatch(/pdf\.js|Invalid PDF|stack/i);
    }
  });

  it("refuses a truncated PDF as corrupted", async () => {
    const r = await run("truncated.pdf");
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(["CORRUPTED_DOCUMENT"]);
  });
});

describe("DOCX: expense-policy.docx", () => {
  it("reads headings, procedure, statement, table, and field in paragraph order", async () => {
    const d = await doc("expense-policy.docx");
    expect(d.fileType).toBe("docx");
    expect(d.blocks.map((b) => b.kind)).toEqual([
      "heading",
      "paragraph",
      "heading",
      "procedure",
      "statement",
      "heading",
      "table",
      "field",
      "paragraph",
    ]);
  });

  it("keeps paragraph and section references", async () => {
    const d = await doc("expense-policy.docx");
    const procedure = byKind(d.blocks, "procedure")[0];
    expect(procedure?.source).toMatchObject({ kind: "docx", paragraph: 4, section: "Submitting a claim" });
    expect(locate(procedure!.source)).toBe('docx:paragraph 4 in section "Submitting a claim"');
    const statement = byKind(d.blocks, "statement")[0];
    expect(statement?.source).toMatchObject({ kind: "docx", paragraph: 7 });
  });

  it("reads the approval table with its section and decoded entities", async () => {
    const d = await doc("expense-policy.docx");
    const table = tablesOf(d)[0];
    expect(table?.source).toMatchObject({ kind: "docx", paragraph: 8, section: "Approval limits" });
    expect(table?.columns.map((c) => c.name)).toEqual(["Category", "Limit", "Approver"]);
    expect(table?.rows).toHaveLength(2);
    expect(table?.rows[0]?.[0]?.raw).toBe("Travel & meals");
    expect(table?.columns[1]?.type).toBe("integer");
  });

  it("refuses a truncated DOCX as corrupted", async () => {
    const r = await run("truncated.docx");
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(["CORRUPTED_DOCUMENT"]);
  });
});

describe("DOCX HTML reader (text only)", () => {
  it("decodes each entity exactly once", () => {
    expect(decodeEntities("Tom &amp; Jerry")).toBe("Tom & Jerry");
    expect(decodeEntities("&amp;lt;")).toBe("&lt;");
    expect(decodeEntities("&#x41;&#66;")).toBe("AB");
  });

  it("returns script and markup as text lines and never as elements", () => {
    const html = "<h1>Title</h1><p>Use <strong>care</strong> &lt;now&gt;</p><script>alert(1)</script><img src=\"x\"/>";
    const read = readHtml(html);
    const texts = read.segments.map((s) => (s.kind === "line" ? s.line.text : ""));
    expect(texts).toContain("Title");
    expect(texts).toContain("Use care <now>");
    expect(read.images).toBe(1);
    expect(JSON.stringify(read.segments)).not.toMatch(/<script|<img/);
  });

  it("numbers the items of an ordered list as procedure lines", () => {
    const read = readHtml("<ol><li>First</li><li>Second</li></ol>");
    const texts = read.segments.map((s) => (s.kind === "line" ? s.line.text : ""));
    expect(texts).toEqual(["1. First", "2. Second"]);
  });
});
