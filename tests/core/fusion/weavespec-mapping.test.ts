import { describe, expect, it } from "vitest";
import { doc, tablesOf } from "./support";
import { columnLetters, tableToEntity } from "../../../src/core/fusion/weavespec";
import type { FusionTable } from "../../../src/core/fusion/types";

async function table(name: string): Promise<FusionTable> {
  const t = tablesOf(await doc(name))[0];
  if (!t) throw new Error(`${name} has no table`);
  return t;
}

const base = { entityId: "ent-1", entityName: "Customer", documentRevisionId: "rev-1" };
let n = 0;
const newId = () => `f-${++n}`;

describe("mapping a table to a WeaveSpec entity", () => {
  it("refuses a mapping with no columns chosen", async () => {
    const r = tableToEntity(await table("customers.csv"), { ...base, newId, choices: [] });
    expect(r).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY" }] });
  });

  it("refuses a mapping with no primary key column", async () => {
    const r = tableToEntity(await table("customers.csv"), {
      ...base,
      newId,
      choices: [{ column: 1, fieldName: "City", primaryKey: false }],
    });
    expect(r).toMatchObject({ ok: false, issues: [{ code: "MISSING_PRIMARY_KEY", severity: "error" }] });
  });

  it("maps column types to field types and records the key", async () => {
    const r = tableToEntity(await table("customers.csv"), {
      ...base,
      newId,
      choices: [
        { column: 0, fieldName: "Customer", primaryKey: true },
        { column: 4, fieldName: "Active", primaryKey: false },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entity.fields.map((f) => [f.name, f.fieldType, f.isPrimaryKey])).toEqual([
      ["Customer", "string", true],
      ["Active", "boolean", false],
    ]);
  });

  it("warns about repeated and missing primary key values, and does not drop rows", async () => {
    const r = tableToEntity(await table("customers.csv"), {
      ...base,
      newId,
      choices: [{ column: 0, fieldName: "Customer", primaryKey: true }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "DUPLICATE_KEY", severity: "warning", count: 1 }),
        expect.objectContaining({ code: "MISSING_VALUE", count: 1 }),
      ]),
    );
  });

  it("uses the column name when the chosen name is blank", async () => {
    const r = tableToEntity(await table("customers.csv"), {
      ...base,
      newId,
      choices: [{ column: 1, fieldName: "   ", primaryKey: false }, { column: 0, fieldName: "", primaryKey: true }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entity.fields.map((f) => f.name)).toEqual(["City", "Customer"]);
  });

  it("ignores a choice that points at a column the table does not have", async () => {
    const r = tableToEntity(await table("customers.csv"), {
      ...base,
      newId,
      choices: [{ column: 99, fieldName: "Ghost", primaryKey: true }],
    });
    expect(r).toMatchObject({ ok: false });
  });
});

describe("column letters", () => {
  it.each([
    [0, "A"],
    [25, "Z"],
    [26, "AA"],
    [701, "ZZ"],
    [702, "AAA"],
  ])("gives column %i the letters %s", (index, letters) => {
    expect(columnLetters(index)).toBe(letters);
  });
});
