import { describe, expect, it } from "vitest";
import { codes, doc, run, tablesOf } from "./support";
import { expectCoverage } from "../../support/coverage";
import { locate } from "../../../src/core/fusion/source";

describe("XLSX: inventory-stock.xlsx (three sheets, one hidden)", () => {
  it("reads every sheet, including the hidden one, as its own table", async () => {
    const d = await doc("inventory-stock.xlsx");
    expect(d.fileType).toBe("xlsx");
    expect(d.stats.sheets).toBe(3);
    const titles = tablesOf(d).map((t) => t.title);
    expect(titles).toEqual(expect.arrayContaining(["Items", "Summary", "Archive (hidden)"]));
  });

  it("detects the header row, types columns and keeps unlike values as text", async () => {
    const items = tablesOf(await doc("inventory-stock.xlsx")).find((t) => t.title === "Items");
    expect(items).toBeDefined();
    if (!items) return;
    expect(items.headerRow).toBe(3);
    const type = Object.fromEntries(items.columns.map((c) => [c.name, c.type]));
    expect(type).toMatchObject({
      SKU: "string",
      "Item name": "string",
      Quantity: "integer",
      "Unit cost": "decimal",
      Price: "currency",
      Bin: "string",
      "Last checked": "date",
      "Recount date": "string",
      Active: "boolean",
      Notes: "string",
    });
  });

  it("drops the empty row, keeps the duplicate row and reports both", async () => {
    const items = tablesOf(await doc("inventory-stock.xlsx")).find((t) => t.title === "Items");
    expect(items?.rows).toHaveLength(4);
    expect(items?.sourceRows).toEqual([4, 5, 7, 8]);
    expect(items?.skippedEmptyRows).toBe(1);
    expect(items?.duplicateRows).toEqual([[4, 8]]);
    expect(codes(await doc("inventory-stock.xlsx"))).toEqual(expect.arrayContaining(["DUPLICATE_ROW", "MISSING_VALUE"]));
  });

  it("does not assign one currency to a column that mixes USD and EUR", async () => {
    const items = tablesOf(await doc("inventory-stock.xlsx")).find((t) => t.title === "Items");
    const price = items?.columns.find((c) => c.name === "Price");
    expect(price?.type).toBe("currency");
    expect(price?.currency).toBeUndefined();
  });

  it("flags the ambiguous recount dates and the mixed bin column, and keeps their text", async () => {
    const d = await doc("inventory-stock.xlsx");
    const items = tablesOf(d).find((t) => t.title === "Items");
    const recount = items?.columns.find((c) => c.name === "Recount date");
    expect(recount).toMatchObject({ type: "string", ambiguous: 2 });
    const bin = items?.columns.find((c) => c.name === "Bin");
    expect(bin?.mixed).toBeGreaterThan(0);
    expect(items?.rows[0]?.[recount ? items.columns.indexOf(recount) : 0]?.raw).toBe("03/04/2026");
    expect(codes(d)).toEqual(expect.arrayContaining(["AMBIGUOUS_DATE", "MIXED_TYPES"]));
  });

  it("uses the cached result of a formula and never evaluates an uncached dynamic one", async () => {
    const d = await doc("inventory-stock.xlsx");
    const summary = tablesOf(d).find((t) => t.title === "Summary");
    const formulas = (summary?.rows ?? []).flat().filter((c) => c.formula === true);
    const cachedValues = formulas.filter((c) => c.cached === true).map((c) => c.value);
    // The Summary column mixes numbers with text, so it is a text column and its values stay as text.
    expect(cachedValues.map(Number).sort((a, b) => a - b)).toEqual([64, 76.8]);
    const uncached = formulas.filter((c) => c.cached === false);
    expect(uncached).toHaveLength(1);
    expect(uncached[0]?.value).toBeNull();
    expect(codes(d)).toEqual(expect.arrayContaining(["FORMULA_CACHED_RESULT_USED", "UNSUPPORTED_FORMULA"]));
  });

  it("gives every cell an A1 reference, and a table range that locate() can serialize", async () => {
    const items = tablesOf(await doc("inventory-stock.xlsx")).find((t) => t.title === "Items");
    expect(items?.rows[0]?.[0]?.ref).toBe("A4");
    expect(items?.source).toMatchObject({ kind: "sheet", sheet: "Items" });
    expect(locate(items!.source)).toMatch(/^sheet:Items!A3:J\d+$/);
  });
});

describe("XLSX: other workbooks", () => {
  it("names repeated headers and numbers them", async () => {
    const d = await doc("duplicate-headers.xlsx");
    const table = tablesOf(d)[0];
    expect(table?.columns.map((c) => c.name)).toEqual(["Name", "Name (2)", "Qty"]);
    expect(table?.columns[2]?.type).toBe("integer");
    expect(codes(d)).toContain("DUPLICATE_HEADER");
  });

  it("reports a workbook with no cells as an empty document, once", async () => {
    const r = await run("empty.xlsx");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(tablesOf(r.document)).toHaveLength(0);
    expect(codes(r.document).filter((c) => c === "EMPTY_DOCUMENT")).toHaveLength(1);
    expect(codes(r.document)).not.toContain("HEADER_NOT_DETECTED");
  });

  it("refuses a truncated workbook as corrupted", async () => {
    expectCoverage("CORRUPTED_DOCUMENT", "validation");
    const r = await run("truncated.xlsx");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(["CORRUPTED_DOCUMENT"]);
  });
});
