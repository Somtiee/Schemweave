import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { importFile } from "../../../src/core/fusion/engine";
import type { FusionDocument } from "../../../src/core/fusion/types";
import { scanContent } from "../../../scripts/lib/fixtureScan";
import { DEMOS } from "../../../src/lib/demos/catalog";

const ROOT = path.resolve(__dirname, "..", "..", "..");

/** Every piece of text the importer reads from a file, one per line. The scanner reports line numbers only. */
function textOf(doc: FusionDocument): string {
  const lines: string[] = [];
  for (const b of doc.blocks) {
    if (b.kind === "heading" || b.kind === "paragraph" || b.kind === "statement") lines.push(b.text);
    else if (b.kind === "procedure") lines.push(...b.steps.map((s) => s.text));
    else if (b.kind === "field") lines.push(`${b.label} ${b.value ?? ""}`);
    else if (b.kind === "table") {
      lines.push(b.table.columns.map((c) => c.name).join(" | "));
      // The scanner reads a long digit run as a phone number. A money amount (digits, a point and two decimals, such as
      // 800000.00) is not one, so only such cells are left out. A bare integer of any length is still scanned.
      for (const row of b.table.rows) lines.push(row.map((c) => (/^\d+\.\d{2}$/.test(c.raw ?? "") ? "amount" : (c.raw ?? ""))).join(" | "));
    }
  }
  return lines.join("\n");
}

async function scanFile(file: string): Promise<{ imported: boolean; hits: number; text: string }> {
  const read = await importFile(path.basename(file), new Uint8Array(readFileSync(file)));
  if (!read.ok) return { imported: false, hits: 0, text: "" };
  const text = textOf(read.document);
  return { imported: true, hits: scanContent(text).length, text };
}

describe("the demo documents are synthetic", () => {
  const files = [
    ...DEMOS.flatMap((d) => d.files.map((f) => path.join(ROOT, "public", "demo", d.id, f.fileName))),
    ...readdirSync(path.join(ROOT, "tests", "fixtures", "phase08", "unseen")).map((n) => path.join(ROOT, "tests", "fixtures", "phase08", "unseen", n)),
  ];

  it("covers all 18 demo files and the 3 files of the sixth case", () => {
    expect(files).toHaveLength(21);
  });

  it("finds no email address, phone number or national identifier in the text of any file", async () => {
    const offenders: string[] = [];
    for (const file of files) {
      const out = await scanFile(file);
      expect(out.imported, `${path.basename(file)} must import`).toBe(true);
      expect(out.text.length, `${path.basename(file)} must have text`).toBeGreaterThan(20);
      if (out.hits > 0) offenders.push(`${path.relative(ROOT, file)}: ${out.hits}`);
    }
    expect(offenders).toEqual([]);
  }, 120_000);

  it("states in every policy, procedure and form that the example describes no real organisation", async () => {
    const missing: string[] = [];
    for (const file of files.filter((f) => /\.(pdf|docx)$/.test(f))) {
      const out = await scanFile(file);
      if (!/synthetic/i.test(out.text)) missing.push(path.basename(file));
    }
    expect(missing).toEqual([]);
  }, 120_000);
});
