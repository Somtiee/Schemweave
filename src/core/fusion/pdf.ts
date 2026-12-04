import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { MAX_PDF_PAGES } from "./limits";
import type { FieldKind } from "./types";
import type { PdfAnnotation, PdfItem, PdfPageInput } from "./pdfModel";

/**
 * PDF adapter (PDF.js). Reads text items with positions, font sizes, image painting operators and form
 * widgets. Rendering is never performed, and no script inside the PDF is run. The caller checks the abort
 * signal between pages.
 */

export class PdfCancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "PdfCancelled";
  }
}

export interface PdfRead {
  pages: PdfPageInput[];
  pageCount: number;
  truncated: boolean;
}

const IMAGE_OPS = new Set<number>([
  (pdfjs.OPS as Record<string, number>).paintImageXObject,
  (pdfjs.OPS as Record<string, number>).paintInlineImageXObject,
  (pdfjs.OPS as Record<string, number>).paintImageMaskXObject,
].filter((n): n is number => typeof n === "number"));

function fieldKind(annot: Record<string, unknown>): FieldKind {
  if (annot.checkBox === true || annot.radioButton === true || annot.fieldType === "Btn") return "checkbox";
  if (annot.fieldType === "Ch") return "choice";
  return "text";
}

function fieldValue(annot: Record<string, unknown>, kind: FieldKind): string | null {
  const v = annot.fieldValue;
  if (kind === "checkbox") return v === true || (typeof v === "string" && v !== "" && v !== "Off") ? "checked" : null;
  if (typeof v === "string") return v === "" ? null : v;
  if (Array.isArray(v) && v.length > 0) return v.map(String).join(", ");
  return null;
}

/**
 * Reads up to MAX_PDF_PAGES pages. Errors surface with their PDF.js error name so the engine can map them
 * (PasswordException, InvalidPDFException, and so on).
 */
export async function readPdf(bytes: Uint8Array, shouldStop: () => boolean): Promise<PdfRead> {
  // pdfjs-dist 6 has no eval path, so no eval-related option is needed.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const doc = await task.promise;
    const count = doc.numPages;
    const limit = Math.min(count, MAX_PDF_PAGES);
    const pages: PdfPageInput[] = [];
    for (let n = 1; n <= limit; n++) {
      if (shouldStop()) throw new PdfCancelled();
      const page = await doc.getPage(n);
      const text = await page.getTextContent();
      const styles = (text.styles ?? {}) as Record<string, { fontFamily?: string }>;
      const items: PdfItem[] = [];
      for (const raw of text.items as Array<Record<string, unknown>>) {
        if (typeof raw.str !== "string") continue;
        const t = raw.transform as number[];
        const size = Math.abs(t[3] ?? 0) || Math.hypot(t[2] ?? 0, t[3] ?? 0);
        const family = styles[String(raw.fontName)]?.fontFamily ?? String(raw.fontName ?? "");
        items.push({
          str: raw.str,
          x: t[4] ?? 0,
          y: t[5] ?? 0,
          size: size || 10,
          bold: /bold|black|heavy|semibold/i.test(family),
          width: typeof raw.width === "number" ? raw.width : 0,
        });
      }
      const ops = await page.getOperatorList();
      const images = ops.fnArray.filter((f) => IMAGE_OPS.has(f)).length;
      const annotations: PdfAnnotation[] = [];
      const widgets = (await page.getAnnotations()) as Array<Record<string, unknown>>;
      for (const a of widgets) {
        if (a.subtype !== "Widget") continue;
        const kind = fieldKind(a);
        const name = typeof a.fieldName === "string" && a.fieldName !== "" ? a.fieldName : "(unnamed field)";
        annotations.push({ kind, name, value: fieldValue(a, kind) });
      }
      pages.push({ page: n, items, images, annotations });
      page.cleanup();
    }
    return { pages, pageCount: count, truncated: count > limit };
  } finally {
    await task.destroy();
  }
}
