import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { codes, doc, run, tablesOf } from "./support";
import { parseCsv } from "../../../src/core/fusion/csv";
import { locate } from "../../../src/core/fusion/source";

describe("CSV parser", () => {
  it("handles quoted commas, doubled quotes and CRLF line endings", () => {
    const r = parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n');
    expect(r).toMatchObject({ ok: true, delimiter: "," });
    if (r.ok) expect(r.rows).toEqual([["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
  });

  it("strips a UTF-8 byte-order mark", () => {
    const r = parseCsv("\uFEFFSKU,Name\nA-1,Widget\n");
    if (!r.ok) throw new Error("expected parse");
    expect(r.rows[0]).toEqual(["SKU", "Name"]);
  });

  it("chooses the semicolon delimiter when the first line uses it", () => {
    const r = parseCsv("Order;Total\n1;2,5\n");
    if (!r.ok) throw new Error("expected parse");
    expect(r.delimiter).toBe(";");
    expect(r.rows).toEqual([["Order", "Total"], ["1", "2,5"]]);
  });

  it("refuses a quoted field that is never closed", () => {
    const r = parseCsv('a,"open\nb,c\n');
    expect(r).toMatchObject({ ok: false, issue: { code: "FILE_UNPARSABLE" } });
  });
});

describe("CSV documents", () => {
  it("reads customers.csv with quotes, mixed currency, accounting negatives and duplicates", async () => {
    const d = await doc("customers.csv");
    const table = tablesOf(d)[0];
    expect(table?.columns.map((c) => c.name)).toEqual(["Customer", "City", "Credit limit", "Since", "Active"]);
    expect(table?.rows).toHaveLength(5);
    expect(table?.rows[0]?.[0]?.raw).toBe("Acme, Inc.");
    expect(table?.columns.find((c) => c.name === "Credit limit")).toMatchObject({ type: "string", mixed: 2 });
    expect(table?.columns.find((c) => c.name === "Since")).toMatchObject({ type: "string", ambiguous: 1 });
    expect(table?.columns.find((c) => c.name === "Active")?.type).toBe("boolean");
    expect(table?.duplicateRows).toEqual([[4, 5]]);
    expect(table?.columns.find((c) => c.name === "Customer")?.missing).toBe(1);
    expect(codes(d)).toEqual(expect.arrayContaining(["MIXED_TYPES", "AMBIGUOUS_DATE", "DUPLICATE_ROW", "MISSING_VALUE"]));
  });

  it("gives CSV cells R1C1-style references and a CSV table location", async () => {
    const d = await doc("customers.csv");
    const table = tablesOf(d)[0];
    expect(table?.rows[0]?.[0]?.ref).toBe("R2C1");
    expect(table && locate(table.source)).toBe("csv:R1C1");
  });

  it("reads a semicolon-separated file with typed decimal and date columns", async () => {
    const table = tablesOf(await doc("orders-semicolon.csv"))[0];
    expect(table?.columns.map((c) => c.name)).toEqual(["Order", "Customer", "Total", "Placed"]);
    expect(table?.columns.find((c) => c.name === "Total")?.type).toBe("decimal");
    expect(table?.columns.find((c) => c.name === "Placed")?.type).toBe("date");
    expect(table?.rows).toHaveLength(3);
  });

  it("keeps a header-only file as a table with no rows", async () => {
    const table = tablesOf(await doc("bom-header-only.csv"))[0];
    expect(table?.columns.map((c) => c.name)).toEqual(["SKU", "Name", "Quantity"]);
    expect(table?.rows).toHaveLength(0);
  });

  it("reports a file of blank lines as an empty document", async () => {
    const r = await run("blank-lines.csv");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(tablesOf(r.document)).toHaveLength(0);
    expect(codes(r.document).filter((c) => c === "EMPTY_DOCUMENT")).toHaveLength(1);
  });

  it("refuses a malformed CSV file with an unclosed quote", async () => {
    const r = await run("malformed.csv");
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(["FILE_UNPARSABLE"]);
  });
});

describe("property: CSV encoding round-trips", () => {
  // Feature: WeaveFusion Phase 03. Property: encoding any grid of fields as CSV and parsing it returns the same grid.
  const alphabet = ["a", "Z", "7", " ", ",", '"', "é", "€", "."] as const;
  const field = fc.array(fc.constantFrom(...alphabet, "\n", "\r"), { maxLength: 8 }).map((chars) => chars.join(""));
  const grid = fc.array(fc.array(field, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 6 });

  const encode = (rows: string[][]) =>
    rows
      .map((row) => row.map((f) => (/[",\r\n]/.test(f) ? `"${f.replace(/"/g, '""')}"` : f)).join(","))
      .map((line) => `${line}\n`)
      .join("");

  it("returns the original grid for any generated input", () => {
    fc.assert(
      fc.property(grid, (rows) => {
        const r = parseCsv(encode(rows));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.rows).toEqual(rows);
      }),
      { numRuns: 300 },
    );
  });
});
