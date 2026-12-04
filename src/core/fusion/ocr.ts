import { classifyLines, type SourceLine } from "./lines";
import type { FusionBlock, FusionDocument, FusionIssue } from "./types";

/**
 * Turns OCR output into the normalized document model. Pure: the OCR engine runs elsewhere (a Tesseract worker in
 * the browser), and this module only receives what it recognized: lines with their text, box and confidence.
 *
 * Nothing is invented. A line keeps the engine's box and confidence; a person may correct its text, and the line is
 * then marked as corrected. Lines below the minimum confidence are kept out unless the person accepts them, and every
 * page records its mean confidence, so a weak scan is visible as one.
 */

export interface OcrLine {
  text: string;
  /** The engine's confidence for the line, 0-100. */
  confidence: number;
  /** x0, y0, x1, y1 in pixels of the rendered page image. */
  bbox: [number, number, number, number];
  words: number;
}

export interface OcrPage {
  page: number;
  imageWidth: number;
  imageHeight: number;
  lines: OcrLine[];
}

export interface OcrDecision {
  /** Replaces the recognized text of a line, by page and index. */
  corrections?: Record<string, string>;
  /** Lines the person chose to drop, by page and index. */
  dropped?: string[];
  /** Lines below the threshold that the person chose to keep, by page and index. */
  kept?: string[];
}

export const OCR_MIN_CONFIDENCE = 60;
export const OCR_ENGINE = "Tesseract (tesseract.js 7, LSTM)";

export const lineKey = (page: number, index: number) => `${page}:${index}`;

export interface OcrMerge {
  document: FusionDocument;
  /** Pages that produced at least one kept line. */
  readPages: number[];
  /** Lines held back for low confidence, for review. */
  lowConfidence: Array<{ page: number; index: number; text: string; confidence: number }>;
}

/**
 * Adds the recognized pages to a stored extraction. Blocks of other pages, and any earlier OCR of the same page, are
 * replaced only for the pages given, so recognizing again replaces rather than duplicates.
 */
export function mergeOcr(doc: FusionDocument, pages: readonly OcrPage[], decision: OcrDecision = {}, makeId: () => string, language = "eng"): OcrMerge {
  const corrections = decision.corrections ?? {};
  const dropped = new Set(decision.dropped ?? []);
  const kept = new Set(decision.kept ?? []);
  const touched = new Set(pages.map((p) => p.page));
  const isOcrOf = (b: FusionBlock) => b.source.kind === "pdf" && touched.has(b.source.page) && b.source.ocr !== undefined;
  const blocks: FusionBlock[] = doc.blocks.filter((b) => !isOcrOf(b));
  const lowConfidence: OcrMerge["lowConfidence"] = [];
  const summary: NonNullable<FusionDocument["ocr"]>["pages"] = [];
  const readPages: number[] = [];

  for (const p of [...pages].sort((a, b) => a.page - b.page)) {
    const lines: SourceLine[] = [];
    let confidenceSum = 0;
    let words = 0;
    let corrected = 0;
    p.lines.forEach((l, i) => {
      const key = lineKey(p.page, i);
      const original = l.text.replace(/\s+/g, " ").trim();
      if (original === "" || dropped.has(key)) return;
      if (l.confidence < OCR_MIN_CONFIDENCE && !kept.has(key) && corrections[key] === undefined) {
        lowConfidence.push({ page: p.page, index: i, text: original, confidence: Math.round(l.confidence) });
        return;
      }
      const fix = corrections[key]?.replace(/\s+/g, " ").trim();
      const text = fix !== undefined && fix !== "" ? fix : original;
      const isCorrected = fix !== undefined && fix !== "" && fix !== original;
      if (isCorrected) corrected++;
      confidenceSum += l.confidence * Math.max(1, l.words);
      words += Math.max(1, l.words);
      lines.push({ text, source: { kind: "pdf", page: p.page, excerpt: text.slice(0, 80), ocr: { bbox: l.bbox, imageWidth: p.imageWidth, imageHeight: p.imageHeight, confidence: Math.round(l.confidence), ...(isCorrected ? { corrected: true } : {}) } } });
    });
    if (lines.length === 0) {
      summary.push({ page: p.page, meanConfidence: 0, words: 0, corrected: 0 });
      continue;
    }
    readPages.push(p.page);
    summary.push({ page: p.page, meanConfidence: Math.round(confidenceSum / Math.max(1, words)), words, corrected });
    // Insert the page's blocks where the page belongs, after the blocks of earlier pages.
    const at = blocks.findIndex((b) => b.source.kind === "pdf" && b.source.page > p.page);
    const made = classifyLines(lines, makeId);
    blocks.splice(at < 0 ? blocks.length : at, 0, ...made);
  }

  const issues: FusionIssue[] = doc.issues.filter((i) => i.code !== "SCANNED_PDF" && i.code !== "OCR_APPLIED" && i.code !== "OCR_LOW_CONFIDENCE");
  const remaining = (doc.scannedPages ?? []).filter((n) => !readPages.includes(n));
  if (remaining.length > 0) issues.push({ code: "SCANNED_PDF", severity: "warning", path: doc.fileName, message: `page${remaining.length === 1 ? "" : "s"} ${remaining.join(", ")} still ${remaining.length === 1 ? "has" : "have"} no text; run text recognition on ${remaining.length === 1 ? "it" : "them"}`, count: remaining.length });
  const allSummary = [...(doc.ocr?.pages ?? []).filter((s) => !touched.has(s.page)), ...summary].sort((a, b) => a.page - b.page);
  for (const s of summary) {
    if (s.words === 0) issues.push({ code: "OCR_LOW_CONFIDENCE", severity: "warning", path: `${doc.fileName} page ${s.page}`, message: "no text was recognized with enough confidence on this page; the scan may be blurred, rotated or handwritten" });
    else issues.push({ code: "OCR_APPLIED", severity: "info", path: `${doc.fileName} page ${s.page}`, message: `text recognized by OCR with a mean confidence of ${s.meanConfidence}%${s.corrected > 0 ? `, ${s.corrected} line${s.corrected === 1 ? "" : "s"} corrected by hand` : ""}; check it against the page` });
    if (s.words > 0 && s.meanConfidence < 75) issues.push({ code: "OCR_LOW_CONFIDENCE", severity: "warning", path: `${doc.fileName} page ${s.page}`, message: `the mean confidence is ${s.meanConfidence}%, so read the text against the page before relying on it` });
  }
  if (lowConfidence.length > 0) issues.push({ code: "OCR_LOW_CONFIDENCE", severity: "warning", path: doc.fileName, message: `${lowConfidence.length} line${lowConfidence.length === 1 ? " was" : "s were"} below ${OCR_MIN_CONFIDENCE}% confidence and left out; review them to keep or correct them`, count: lowConfidence.length });

  const statements = blocks.filter((b) => b.kind === "statement").length;
  const document: FusionDocument = {
    ...doc,
    blocks,
    issues,
    stats: { ...doc.stats, blocks: blocks.length, statements },
    ...(remaining.length > 0 ? { scannedPages: remaining } : {}),
    ocr: { engine: OCR_ENGINE, language, pages: allSummary },
  };
  if (remaining.length === 0) delete (document as { scannedPages?: number[] }).scannedPages;
  return { document, readPages, lowConfidence };
}
