"use client";
import type { OcrPage } from "@/core/fusion/ocr";
import { toOcrPage, type TesseractPageData } from "./convert";

/**
 * Browser OCR for scanned PDF pages. PDF.js renders one page at a time to a canvas, and Tesseract recognizes it in its
 * own Web Worker. Every file comes from this application's origin (public/ocr, copied from the pinned packages), so
 * no document data and no request goes to another site. Cancelling terminates the worker and stops at once.
 */

export const OCR_ASSET_NOTE = "On first use the browser loads the OCR engine (about 4 MB) and the English model (about 3 MB) from this site. The page images and their text stay in this browser.";
export const DPI_CHOICES = [150, 200, 300] as const;
/** The largest page image rendered, in pixels on the longer side, whatever resolution is chosen. */
export const MAX_RENDER_SIDE = 4000;

export interface OcrProgress {
  page: number;
  /** 0 to 1 for the current page, as the engine reports it. */
  fraction: number;
  status: string;
}

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsPromise: Promise<PdfjsModule> | null = null;

async function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((mod) => {
      if (!mod.GlobalWorkerOptions.workerPort) mod.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url), { type: "module" });
      return mod;
    });
  }
  return pdfjsPromise;
}

/** Renders one page to a canvas at the chosen resolution, bounded so a huge page cannot exhaust memory. */
export async function renderPage(bytes: Uint8Array, page: number, dpi: number): Promise<HTMLCanvasElement> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false, disableFontFace: true, isEvalSupported: false, verbosity: pdfjs.VerbosityLevel.ERRORS } as Parameters<PdfjsModule["getDocument"]>[0]);
  try {
    const doc = await task.promise;
    const p = await doc.getPage(page);
    const base = p.getViewport({ scale: 1 });
    const wanted = dpi / 72;
    const scale = Math.min(wanted, MAX_RENDER_SIDE / Math.max(base.width, base.height));
    const viewport = p.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("the browser could not create a drawing surface");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await p.render({ canvasContext: context, viewport, canvas } as Parameters<typeof p.render>[0]).promise;
    p.cleanup();
    return canvas;
  } finally {
    await task.destroy();
  }
}

export interface OcrRun {
  promise: Promise<OcrPage[]>;
  cancel: () => void;
}

/** Recognizes the given pages one at a time. The promise rejects with "cancelled" when cancel() is called. */
export function recognizePages(bytes: Uint8Array, pages: readonly number[], dpi: number, onProgress: (p: OcrProgress) => void): OcrRun {
  let cancelled = false;
  let terminate: (() => Promise<unknown>) | null = null;
  let current = pages[0] ?? 0;
  const promise = (async () => {
    const { createWorker, OEM } = await import("tesseract.js");
    const worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr",
      langPath: "/ocr/lang",
      workerBlobURL: false,
      cacheMethod: "none",
      gzip: true,
      logger: (m: { status: string; progress: number }) => onProgress({ page: current, fraction: m.status === "recognizing text" ? m.progress : 0, status: m.status }),
    });
    terminate = () => worker.terminate();
    try {
      const out: OcrPage[] = [];
      for (const page of pages) {
        if (cancelled) throw new Error("cancelled");
        current = page;
        onProgress({ page, fraction: 0, status: "rendering the page" });
        const canvas = await renderPage(bytes, page, dpi);
        if (cancelled) throw new Error("cancelled");
        const result = await worker.recognize(canvas, {}, { blocks: true });
        out.push(toOcrPage(result.data as unknown as TesseractPageData, page, canvas.width, canvas.height));
        onProgress({ page, fraction: 1, status: "done" });
      }
      return out;
    } finally {
      await worker.terminate();
    }
  })();
  return {
    promise,
    cancel: () => {
      cancelled = true;
      void terminate?.();
    },
  };
}
