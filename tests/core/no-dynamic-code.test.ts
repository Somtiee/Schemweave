import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..", "..", "src", "core");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("no dynamic code execution", () => {
  it("never uses eval, new Function or Function( in src/core/expression", () => {
    for (const file of walk(path.join(root, "expression"))) {
      const text = readFileSync(file, "utf8");
      expect(text.includes("eval("), `${file} eval(`).toBe(false);
      expect(text.includes("new Function"), `${file} new Function`).toBe(false);
      expect(text.includes("Function("), `${file} Function(`).toBe(false);
    }
  });

  it("never uses eval, new Function or Function( in the rule, schema, trace, numeric, guard, workflow, flow, lab, app, insights, deploy, sync and port modules either (Phase 04 to 07)", () => {
    for (const dir of ["rules", "schema", "trace", "numeric", "guard", "workflow", "flow", "lab", "app", "insights", "deploy", "sync", "port"]) {
      for (const file of walk(path.join(root, dir))) {
        const text = readFileSync(file, "utf8");
        expect(text.includes("eval("), `${file} eval(`).toBe(false);
        expect(text.includes("new Function"), `${file} new Function`).toBe(false);
        expect(text.includes("Function("), `${file} Function(`).toBe(false);
        // A string used to build a regular expression at run time would let a document choose the pattern.
        expect(/new RegExp\(\s*(?:[a-z]\w*|\w+\.\w+)\s*[,)]/i.test(text.replace(/new RegExp\(`[^`]*`/g, "").replace(/new RegExp\(String\.raw`[^`]*`/g, "")), `${file} builds a RegExp from a variable`).toBe(false);
      }
    }
  });

  it("has no dynamic import with a non-literal argument anywhere in src/core", () => {
    const bad: string[] = [];
    for (const file of walk(root)) {
      for (const m of readFileSync(file, "utf8").matchAll(/\bimport\s*\(\s*([^)]*)\)/g)) {
        const arg = (m[1] as string).trim();
        if (!/^["'][^"']*["']$/.test(arg)) bad.push(`${path.relative(root, file)}: import(${arg})`);
      }
    }
    expect(bad).toEqual([]);
  });
});
