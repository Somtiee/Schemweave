import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const testsDir = path.resolve(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".prop.test.ts")) out.push(full);
  }
  return out;
}

describe("property-based test infrastructure", () => {
  const files = walk(testsDir);
  const text = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

  it("configures fast-check for at least 100 runs", () => {
    const config = readFileSync(path.join(testsDir, "support", "fc-config.ts"), "utf8");
    const runs = Number(/numRuns:\s*(\d+)/.exec(config)?.[1]);
    expect(runs).toBeGreaterThanOrEqual(100);
  });

  it("has a property test file for each of Properties 1 to 34, each importing fc-config", () => {
    for (let n = 1; n <= 34; n++) {
      const owners = files.filter((f) => new RegExp(`// Feature: schemweave-platform, Property ${n}:`).test(text.get(f) as string));
      expect(owners.length, `Property ${n}`).toBeGreaterThanOrEqual(1);
    }
    for (const [file, body] of text) expect(body.includes("fc-config"), file).toBe(true);
  });

  it("never lowers the run count of a property below 100", () => {
    for (const [file, body] of text) {
      for (const m of body.matchAll(/numRuns:\s*(\d+)/g)) expect(Number(m[1]), file).toBeGreaterThanOrEqual(100);
    }
  });
});
