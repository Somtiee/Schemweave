import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const coreDir = path.resolve(__dirname, "..", "..", "src", "core");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

const FORBIDDEN_GLOBALS = ["window", "document", "navigator", "localStorage", "indexedDB"];
const FORBIDDEN_IMPORTS = ["react", "react-dom", "next", "next/"];

describe("src/core boundary", () => {
  const files = walk(coreDir);

  it("scans real files", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("references none of the browser-only globals", () => {
    const hits: string[] = [];
    for (const file of files) {
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          const code = line.replace(/\/\/.*$/, "").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/`(?:[^`\\]|\\.)*`/g, "``");
          for (const g of FORBIDDEN_GLOBALS) {
            // A reference to the global: not a property access (`x.window`), not an object key (`window:`).
            const use = new RegExp(`(^|[^\\w.$])${g}\\s*(\\.|\\[|\\()|typeof\\s+${g}\\b`);
            if (use.test(code)) hits.push(`${path.relative(coreDir, file)}:${i + 1} ${g}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it("imports none of react, react-dom or next", () => {
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g)) {
        const spec = m[1] as string;
        if (spec === "react" || spec === "react-dom" || spec === "next" || spec.startsWith("next/") || spec.startsWith("react/") || spec.startsWith("react-dom/")) {
          hits.push(`${path.relative(coreDir, file)} imports ${spec}`);
        }
      }
    }
    expect(hits).toEqual([]);
    expect(FORBIDDEN_IMPORTS.length).toBe(4);
  });
});
