import { describe, expect, it } from "vitest";
import { inferColumnType, normalizeValue } from "../../../src/core/fusion/values";

describe("value normalization", () => {
  it.each([
    ["", { type: null, value: null }],
    ["   ", { type: null, value: null }],
    ["42", { type: "integer", value: 42 }],
    ["-3", { type: "integer", value: -3 }],
    ["1,250", { type: "integer", value: 1250 }],
    ["12.50", { type: "decimal", value: 12.5 }],
    ["true", { type: "boolean", value: true }],
    ["Yes", { type: "boolean", value: true }],
    ["no", { type: "boolean", value: false }],
    ["2024-01-15", { type: "date", value: "2024-01-15" }],
    ["2024/01/15", { type: "date", value: "2024-01-15" }],
    ["13/04/2024", { type: "date", value: "2024-04-13" }],
    ["04/13/2024", { type: "date", value: "2024-04-13" }],
    ["SKU-001", { type: "string", value: "SKU-001" }],
    ["Acme, Inc.", { type: "string", value: "Acme, Inc." }],
  ])("normalizes %j", (raw, expected) => {
    expect(normalizeValue(raw)).toMatchObject(expected);
  });

  it.each([
    ["$5,000.00", "USD", 5000],
    ["€12000", "EUR", 12000],
    ["£3.5", "GBP", 3.5],
    ["USD 12.5", "USD", 12.5],
    ["12.5 GBP", "GBP", 12.5],
  ])("reads currency %s as %s %d", (raw, currency, amount) => {
    expect(normalizeValue(raw)).toMatchObject({ type: "currency", value: amount, currency });
  });

  it("does not treat any three capital letters as a currency (SKU and REF stay text)", () => {
    expect(normalizeValue("SKU 12")).toMatchObject({ type: "string" });
    expect(normalizeValue("XYZ 12")).toMatchObject({ type: "string", value: "XYZ 12" });
  });

  it("reads accounting negatives in parentheses as negative numbers", () => {
    expect(normalizeValue("(250.00)")).toMatchObject({ type: "decimal", value: -250 });
    expect(normalizeValue("(250)")).toMatchObject({ type: "integer", value: -250 });
  });

  it("never reads an ambiguous date as a single date", () => {
    expect(normalizeValue("03/04/2024")).toMatchObject({ type: "string", value: "03/04/2024", ambiguous: true });
  });

  it("keeps an impossible calendar date as text, not as a missing value", () => {
    expect(normalizeValue("2024-02-30")).toMatchObject({ type: "string", value: "2024-02-30" });
    expect(normalizeValue("31/02/2024")).toMatchObject({ type: "string" });
  });

  it("passes typed input from spreadsheets through", () => {
    expect(normalizeValue(7)).toMatchObject({ type: "integer", value: 7 });
    expect(normalizeValue(2.5)).toMatchObject({ type: "decimal", value: 2.5 });
    expect(normalizeValue(Number.NaN)).toMatchObject({ type: null, value: null });
    expect(normalizeValue(false)).toMatchObject({ type: "boolean", value: false });
  });
});

describe("column type inference", () => {
  it("returns the shared type when every present value agrees", () => {
    expect(inferColumnType(["integer", null, "integer"])).toEqual({ type: "integer", mixed: 0 });
  });

  it("treats integers and decimals together as decimal", () => {
    expect(inferColumnType(["integer", "decimal"])).toEqual({ type: "decimal", mixed: 0 });
  });

  it("falls back to text and counts the odd values when types are mixed", () => {
    expect(inferColumnType(["currency", "decimal", "decimal", "currency"])).toEqual({ type: "string", mixed: 2 });
    expect(inferColumnType(["date", "string"])).toEqual({ type: "string", mixed: 1 });
  });

  it("gives text for a column with no present values", () => {
    expect(inferColumnType([null, null])).toEqual({ type: "string", mixed: 0 });
  });
});
