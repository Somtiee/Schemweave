import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorker, OEM, type Worker } from "tesseract.js";
import { importFile } from "../../../src/core/fusion/engine";
import { lineKey, mergeOcr, OCR_MIN_CONFIDENCE, type OcrPage } from "../../../src/core/fusion/ocr";
import { extractRules } from "../../../src/core/rules/extract";
import { resolveHighlight } from "../../../src/core/trace/highlight";
import { toOcrPage } from "../../../src/lib/ocr/convert";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const DIR = path.join(ROOT, "tests", "fixtures", "phase08a", "ocr");
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
let worker: Worker;
let seq = 0;
const makeId = () => `ocr-${++seq}`;

async function recognize(file: string, page: number): Promise<OcrPage> {
  const out = await worker.recognize(Buffer.from(read(file)), {}, { blocks: true });
  const size = (b: Uint8Array) => {
    for (let i = 2; i < b.length; ) {
      const marker = b[i + 1] as number;
      if (marker === 0xc0 || marker === 0xc2) return { h: (b[i + 5]! << 8) | b[i + 6]!, w: (b[i + 7]! << 8) | b[i + 8]! };
      i += 2 + ((b[i + 2]! << 8) | b[i + 3]!);
    }
    return { w: 0, h: 0 };
  };
  const { w, h } = size(read(file));
  return toOcrPage(out.data as never, page, w, h);
}

beforeAll(async () => {
  // The real engine, the real English model, from the pinned local packages. No network.
  worker = await createWorker("eng", OEM.LSTM_ONLY, { langPath: path.join(ROOT, "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int"), cachePath: path.join(tmpdir(), "sw-ocr-cache"), gzip: true, cacheMethod: "none" });
}, 180_000);
afterAll(async () => {
  await worker?.terminate();
});

describe("scanned PDFs", () => {
  it("finds the pages that need recognition: all of a scanned file, only page 2 of a mixed one", async () => {
    const scanned = await importFile("ScannedPolicy.pdf", read("ScannedPolicy.pdf"));
    expect(scanned.ok && scanned.document.scannedPages).toEqual([1]);
    expect(scanned.ok && scanned.document.blocks.length).toBe(0);
    const mixed = await importFile("MixedPolicy.pdf", read("MixedPolicy.pdf"));
    expect(mixed.ok && mixed.document.scannedPages).toEqual([2]);
    expect(mixed.ok && mixed.document.blocks.some((b) => b.source.kind === "pdf" && b.source.page === 1)).toBe(true);
    expect(mixed.ok && mixed.document.issues.find((i) => i.code === "SCANNED_PDF")?.message).toMatch(/page 2 has no text layer/);
  });

  it("recognizes the rasterized text of the synthetic scan accurately, with the engine's own boxes and confidence", async () => {
    const page = await recognize("ScannedPolicy.jpg", 1);
    const text = page.lines.map((l) => l.text).join("\n");
    for (const line of ["Travel Expense Policy (synthetic)", "All travel claims require manager approval.", "Travel claims above 2,000 require finance approval.", "The claim amount must be greater than 0.", "Each travel claim must include a receipt."]) expect(text).toContain(line);
    for (const l of page.lines) {
      expect(l.confidence).toBeGreaterThan(OCR_MIN_CONFIDENCE);
      expect(l.bbox[2]).toBeGreaterThan(l.bbox[0]);
      expect(l.bbox[3]).toBeGreaterThan(l.bbox[1]);
      expect(l.bbox[2]).toBeLessThanOrEqual(page.imageWidth);
    }
  }, 120_000);

  it("feeds recognized text into the normal pipeline: blocks with OCR provenance, then rules from its sentences", async () => {
    const imported = await importFile("ScannedPolicy.pdf", read("ScannedPolicy.pdf"));
    if (!imported.ok) throw new Error("import");
    const page = await recognize("ScannedPolicy.jpg", 1);
    const merged = mergeOcr(imported.document, [page], {}, makeId);
    const doc = merged.document;
    expect(doc.scannedPages).toBeUndefined();
    expect(doc.ocr?.pages[0]).toMatchObject({ page: 1 });
    expect(doc.ocr!.pages[0]!.meanConfidence).toBeGreaterThan(80);
    expect(doc.issues.some((i) => i.code === "OCR_APPLIED")).toBe(true);
    expect(doc.issues.some((i) => i.code === "SCANNED_PDF")).toBe(false);
    const statement = doc.blocks.find((b) => b.kind === "statement" && /finance approval/.test(b.text));
    expect(statement?.source).toMatchObject({ kind: "pdf", page: 1, ocr: { imageWidth: 1240, imageHeight: 1754 } });
    const rules = extractRules([{ revisionId: "r", fileName: "ScannedPolicy.pdf", document: doc }], undefined, { now: "2026-01-01T00:00:00.000Z" });
    expect(rules.candidates.map((c) => c.expression)).toEqual(expect.arrayContaining([expect.stringContaining("2000")]));
    // The highlight finds the OCR line exactly, and the source carries the real box to draw on the page image.
    const h = resolveHighlight(doc, `pdf:p1 "${(statement as { text: string }).text.slice(0, 80)}"`);
    expect(h.kind).toBe("exact");
  }, 120_000);

  it("keeps a person's correction, marks it, and running OCR again replaces the page instead of duplicating it", async () => {
    const imported = await importFile("ScannedPolicy.pdf", read("ScannedPolicy.pdf"));
    if (!imported.ok) throw new Error("import");
    const page = await recognize("ScannedPolicy.jpg", 1);
    const i = page.lines.findIndex((l) => /receipt/.test(l.text));
    const corrected = mergeOcr(imported.document, [page], { corrections: { [lineKey(1, i)]: "Each travel claim must include an itemised receipt." } }, makeId);
    const block = corrected.document.blocks.find((b) => "text" in b && /itemised receipt/.test(b.text));
    expect(block?.source).toMatchObject({ ocr: { corrected: true } });
    expect(corrected.document.ocr!.pages[0]!.corrected).toBe(1);
    const again = mergeOcr(corrected.document, [page], {}, makeId);
    expect(again.document.blocks.length).toBe(mergeOcr(imported.document, [page], {}, makeId).document.blocks.length);
  }, 120_000);

  it("reads only the scanned page of a mixed PDF and keeps its text page as it was", async () => {
    const imported = await importFile("MixedPolicy.pdf", read("MixedPolicy.pdf"));
    if (!imported.ok) throw new Error("import");
    const before = imported.document.blocks.filter((b) => b.source.kind === "pdf" && b.source.page === 1);
    const merged = mergeOcr(imported.document, [await recognize("MixedPage2.jpg", 2)], {}, makeId).document;
    expect(merged.blocks.filter((b) => b.source.kind === "pdf" && b.source.page === 1)).toEqual(before);
    expect(merged.blocks.some((b) => "text" in b && /director approval/.test(b.text) && b.source.kind === "pdf" && b.source.page === 2)).toBe(true);
    expect(merged.scannedPages).toBeUndefined();
  }, 120_000);

  it("handles a blurred, small scan gracefully: weak lines are held back and the page is flagged, nothing is invented", async () => {
    const imported = await importFile("BlurredScan.pdf", read("BlurredScan.pdf"));
    if (!imported.ok) throw new Error("import");
    const page = await recognize("BlurredScan.jpg", 1);
    const merged = mergeOcr(imported.document, [page], {}, makeId);
    const kept = merged.document.blocks.filter((b) => b.source.kind === "pdf" && b.source.ocr);
    // Whatever was kept met the confidence bar; whatever did not is listed for review, with its real confidence.
    for (const b of kept) expect((b.source as { ocr: { confidence: number } }).ocr.confidence).toBeGreaterThanOrEqual(OCR_MIN_CONFIDENCE);
    for (const l of merged.lowConfidence) expect(l.confidence).toBeLessThan(OCR_MIN_CONFIDENCE);
    expect(merged.document.issues.some((i) => i.code === "OCR_LOW_CONFIDENCE")).toBe(true);
    const rules = extractRules([{ revisionId: "r", fileName: "BlurredScan.pdf", document: merged.document }], undefined, { now: "2026-01-01T00:00:00.000Z" });
    expect(rules.candidates.filter((c) => c.expression.includes("2000")).length).toBeLessThanOrEqual(1);
  }, 120_000);
});
