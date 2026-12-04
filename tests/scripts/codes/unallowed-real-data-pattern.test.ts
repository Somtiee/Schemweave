import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runFixtureCheck } from "../../../scripts/check-fixtures";
import { scanContent } from "../../../scripts/lib/fixtureScan";
import { expectCoverage } from "../../support/coverage";

expectCoverage("UNALLOWED_REAL_DATA_PATTERN", "validation");

// Built from pieces so this test file itself holds no email or phone-like literal.
const email = ["jane.doe", "@", "company", ".", "example"].join("");
const phone = ["+1 (415) ", "555", "-", "0132"].join("");
const ssn = ["123", "45", "6789"].join("-");
const passport = ["AB", "1234567"].join("");

describe("UNALLOWED_REAL_DATA_PATTERN", () => {
  it("matches each category", () => {
    expect(scanContent(`contact ${email}`)).toEqual([{ line: 1, category: "email" }]);
    expect(scanContent(`call ${phone}`).map((m) => m.category)).toEqual(["phone"]);
    expect(scanContent(`ssn ${ssn}`).map((m) => m.category)).toEqual(["nationalId"]);
    expect(scanContent(`id ${passport}`).map((m) => m.category)).toEqual(["nationalId"]);
  });

  it("reports the line number", () => {
    expect(scanContent(`ok\nok\n${email}`)).toEqual([{ line: 3, category: "email" }]);
  });

  it("skips an allow-listed value", () => {
    expect(scanContent(`contact ${email}`, [email])).toEqual([]);
    expect(scanContent(`contact ${email} and ${email.replace("jane", "john")}`, [email])).toHaveLength(1);
  });

  it("does not flag ordinary synthetic content, ISO dates or short numbers", () => {
    expect(scanContent('{"name": "Northwind Synthetic Supply Co.", "sku": "SKU-0001", "date": "2026-01-15", "qty": 12345}')).toEqual([]);
  });

  it("never reveals the matched text in the script outcome and exits 1", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-fixtures-"));
    try {
      writeFileSync(path.join(dir, "synthetic-allowlist.json"), "[]");
      writeFileSync(path.join(dir, "bad.json"), `{"contact": "${email}"}\n`);
      const outcome = runFixtureCheck(dir);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.issues).toHaveLength(1);
      expect(outcome.issues[0]).toMatchObject({ code: "UNALLOWED_REAL_DATA_PATTERN", severity: "error" });
      expect(outcome.issues[0]!.path).toMatch(/bad\.json:1$/);
      expect(JSON.stringify(outcome)).not.toContain("jane.doe");
      expect(JSON.stringify(outcome)).not.toContain(email);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 0 for the real fixtures", () => {
    expect(runFixtureCheck()).toEqual({ exitCode: 0, issues: [] });
  });
});
