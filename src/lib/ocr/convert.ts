import type { OcrLine, OcrPage } from "@/core/fusion/ocr";

/**
 * Reads the lines of a Tesseract result (tesseract.js `blocks` output) into OcrLine records. Text, box and
 * confidence are taken as the engine reported them; nothing is estimated here.
 */

interface TBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface TLine {
  text: string;
  confidence: number;
  bbox: TBox;
  words?: unknown[];
}
interface TParagraph {
  lines?: TLine[];
}
interface TBlock {
  paragraphs?: TParagraph[];
}
export interface TesseractPageData {
  blocks?: TBlock[] | null;
}

export function toOcrPage(data: TesseractPageData, page: number, imageWidth: number, imageHeight: number): OcrPage {
  const lines: OcrLine[] = [];
  for (const b of data.blocks ?? []) {
    for (const p of b.paragraphs ?? []) {
      for (const l of p.lines ?? []) {
        const text = (l.text ?? "").replace(/\s+/g, " ").trim();
        if (text === "") continue;
        lines.push({ text, confidence: Math.max(0, Math.min(100, Number(l.confidence) || 0)), bbox: [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1], words: Array.isArray(l.words) ? l.words.length : text.split(" ").length });
      }
    }
  }
  return { page, imageWidth, imageHeight, lines };
}
