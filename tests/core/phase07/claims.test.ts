import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..", "..", "..");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(full)) out.push(full);
  }
  return out;
}

describe("what the product says it can export", () => {
  it("never offers or advertises an export of source code, which does not exist", () => {
    const claim = /(export|download|generate|produce)s?\s+(the\s+|your\s+|its\s+)?(application\s+)?source[- ]code|source[- ]code\s+(export|download|generation)|code\s+export/i;
    const hits: string[] = [];
    for (const file of [...walk(path.join(root, "src")), path.join(root, "README.md")]) {
      const text = readFileSync(file, "utf8");
      if (claim.test(text)) hits.push(path.relative(root, file));
    }
    expect(hits).toEqual([]);
  });

  it("says that a bundle is data and that PDF files are made by the browser, not by the product", () => {
    const port = readFileSync(path.join(root, "src", "components", "port", "PortWorkbench.tsx"), "utf8");
    expect(port).toContain("A bundle is data, not a program");
    expect(port).toContain("SCHEMWEAVE does not create PDF files itself");
    expect(port).not.toMatch(/generate[sd]? (a )?PDF/i);
  });

  it("states on the history page that a rollback does not reverse completed work", () => {
    const panel = readFileSync(path.join(root, "src", "components", "sync", "VersionsPanel.tsx"), "utf8");
    expect(panel).toContain("<strong>not</strong>");
    expect(panel).toContain("reverse anything that was decided or completed");
  });
});