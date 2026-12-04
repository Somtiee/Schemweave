import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanContent } from "../../scripts/lib/fixtureScan";

/**
 * The project fixture scan reads only `fixtures/`. The WeaveFusion fixtures live under `tests/fixtures/`, and some are
 * zipped, so their text cannot be read directly. This test scans what can be read with the same scanner: every text
 * fixture, and the generator scripts that contain every string that goes into the binary ones.
 */
const root = path.resolve(__dirname, "..", "..");
const textExtensions = new Set([".csv", ".json", ".txt", ".md"]);

function filesIn(dir: string): string[] {
  return readdirSync(dir).map((n) => path.join(dir, n));
}

describe("synthetic data in the document fixtures", () => {
  const phase04Allow = JSON.parse(readFileSync(path.join(root, "tests", "fixtures", "allowlists", "phase04-synthetic-allowlist.json"), "utf8")) as string[];

  it("has no email, phone or national-id shape in any readable fixture, except the documented invented addresses", () => {
    for (const dir of ["fusion", "phase04"]) {
      for (const file of filesIn(path.join(root, "tests", "fixtures", dir))) {
        if (!textExtensions.has(path.extname(file))) continue;
        const matches = scanContent(readFileSync(file, "utf8"), dir === "phase04" ? phase04Allow : []);
        expect(matches, path.relative(root, file)).toEqual([]);
      }
    }
  });

  it("has no such shape in the generator scripts, which contain every string of the binary fixtures", () => {
    const allow = [...phase04Allow];
    // PDF page geometry (MediaBox [0 0 612 792], rectangles, matrices) is runs of numbers that look like phone numbers.
    // Only lines made of PDF syntax are exempt; every other line is scanned.
    const isPdfSyntax = (line: string) => /<<|>>|\bMediaBox\b|\/Rect\b|\bcm\b|\bTf\b|\bTd\b/.test(line);
    for (const script of ["build-fusion-fixtures.ts", "build-phase04-fixtures.ts"]) {
      const text = readFileSync(path.join(root, "scripts", script), "utf8")
        .split(/\r?\n/)
        .map((line) => (isPdfSyntax(line) ? "" : line))
        .join("\n");
      expect(scanContent(text, allow), script).toEqual([]);
    }
  });

  it("allows only addresses on the reserved .example domain", () => {
    for (const address of phase04Allow) expect(address).toMatch(/@[a-z0-9-]+\.example$/);
  });

  it("the scanner would catch a real-looking address, so the allow-list is what lets the invented ones through", () => {
    expect(scanContent("write to jane.doe@company.com today", phase04Allow).map((m) => m.category)).toEqual(["email"]);
    expect(scanContent("orders@alder-tooling.example", [])).toHaveLength(1);
    expect(scanContent("orders@alder-tooling.example", phase04Allow)).toEqual([]);
  });
});
