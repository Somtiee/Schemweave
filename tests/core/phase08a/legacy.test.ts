import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { importFile } from "../../../src/core/fusion/engine";
import { locate } from "../../../src/core/fusion/source";
import type { FusionBlock } from "../../../src/core/fusion/types";
import { extractRules } from "../../../src/core/rules/extract";
import { inferSchema } from "../../../src/core/schema/infer";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const DIR = path.join(ROOT, "tests", "fixtures", "phase08a", "legacy");
const bytes = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const tables = (blocks: FusionBlock[]) => blocks.filter((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table").map((b) => b.table);

describe("legacy Office formats", () => {
  it("uses genuine Office 97-2003 compound files saved by Excel and Word, not renamed ZIP files", () => {
    for (const f of ["Inventory97.xls", "Requests97.doc"]) {
      const b = bytes(f);
      expect(CFB.every((x, i) => b[i] === x), f).toBe(true);
      expect(b[0] === 0x50 && b[1] === 0x4b, f).toBe(false);
    }
  });

  it("reads an .xls workbook: every sheet, typed columns, real dates, and cached formula results", async () => {
    const out = await importFile("Inventory97.xls", bytes("Inventory97.xls"));
    expect(out.ok, JSON.stringify(out.ok ? "" : out.issues)).toBe(true);
    if (!out.ok) return;
    expect(out.document.fileType).toBe("xls");
    const stock = tables(out.document.blocks).find((t) => t.source.kind === "sheet" && t.source.sheet === "Stock")!;
    expect(stock.columns.map((c) => c.name)).toEqual(["Item Code", "Item Name", "Quantity", "Unit Cost", "Last Counted", "Stock Value"]);
    expect(stock.columns.map((c) => c.type)).toEqual(["string", "string", "integer", "decimal", "date", "decimal"]);
    expect(stock.rows).toHaveLength(5);
    expect(stock.rows[0]?.[0]?.raw).toBe("ITM-101");
    expect(String(stock.rows[0]?.[4]?.value)).toBe("2026-03-02");
    // =C2*D2 is not evaluated: the value is the one Excel stored, and the formula is kept as text.
    expect(stock.rows[0]?.[5]).toMatchObject({ value: 1560, formula: true });
    expect(locate(stock.source)).toMatch(/^sheet:Stock!A1:F6$/);
    const inferred = inferSchema([{ revisionId: "r", fileName: "Inventory97.xls", document: out.document }]);
    expect(inferred.entities.map((e) => e.name)).toContain("Stock");
  });

  it("reads a .doc: paragraphs with their numbers, a table, and rules from its sentences", async () => {
    const out = await importFile("Requests97.doc", bytes("Requests97.doc"));
    expect(out.ok, JSON.stringify(out.ok ? "" : out.issues)).toBe(true);
    if (!out.ok) return;
    expect(out.document.fileType).toBe("doc");
    const text = out.document.blocks.filter((b) => b.kind !== "table").map((b) => ("text" in b ? b.text : ""));
    expect(text.join(" | ")).toContain("Synthetic example for verification");
    expect(text.join(" | ")).toContain("Each request must include a supplier quote");
    const t = tables(out.document.blocks)[0]!;
    expect(t.columns.map((c) => c.name)).toEqual(["Request Number", "Item Code", "Amount"]);
    expect(t.rows.map((r) => r[0]?.raw)).toEqual(["RQ-1", "RQ-2", "RQ-3"]);
    expect(t.source.kind).toBe("doc");
    expect(locate(t.source)).toMatch(/^doc:paragraph \d+ in section/);
    const rules = extractRules([{ revisionId: "r", fileName: "Requests97.doc", document: out.document }], undefined, { now: "2026-01-01T00:00:00.000Z" });
    expect(rules.candidates.some((c) => c.expression.includes("2000"))).toBe(true);
    expect(out.document.issues.some((i) => i.severity === "info" && /Word 97-2003/.test(i.message))).toBe(true);
  });

  it("refuses an XLSX renamed to .xls, a DOCX renamed to .doc, and a compound file named .xlsx", async () => {
    const xlsx = new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", "procurement", "Suppliers.xlsx")));
    const docx = new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", "procurement", "PurchaseRequestForm.docx")));
    for (const [name, b] of [["renamed.xls", xlsx], ["renamed.doc", docx]] as const) {
      const out = await importFile(name, b);
      expect(out.ok, name).toBe(false);
      if (!out.ok) expect(out.issues[0]?.code).toBe("CONTENT_TYPE_MISMATCH");
    }
    const wrong = await importFile("Inventory97.xlsx", bytes("Inventory97.xls"));
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.issues[0]?.code).toBe("UNSUPPORTED_FILE_TYPE");
    // A workbook given the .doc name has no Word stream and is refused by the reader, not parsed as text.
    const swapped = await importFile("Inventory97.doc", bytes("Inventory97.xls"));
    expect(swapped.ok).toBe(false);
    if (!swapped.ok) expect(swapped.issues[0]?.code).toBe("CONTENT_TYPE_MISMATCH");
  });

  it("refuses a damaged compound file without throwing", async () => {
    const cut = bytes("Requests97.doc").slice(0, 1500);
    const out = await importFile("cut.doc", cut);
    expect(out.ok).toBe(false);
    const junk = new Uint8Array([...CFB, ...new Array(600).fill(7)]);
    expect((await importFile("junk.xls", junk)).ok).toBe(false);
  });
});
