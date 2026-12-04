"use client";
import { useEffect, useRef, useState } from "react";
import { ScanText } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { lineKey, mergeOcr, OCR_MIN_CONFIDENCE, type OcrPage } from "@/core/fusion/ocr";
import type { FusionDocument } from "@/core/fusion/types";
import { DPI_CHOICES, OCR_ASSET_NOTE, recognizePages, renderPage, type OcrProgress, type OcrRun } from "@/lib/ocr/client";
import { getOriginalBytes, replaceExtraction } from "@/storage/repositories/documents";

let idSeq = 0;
const makeId = () => `ocr-${Date.now().toString(36)}-${++idSeq}`;

/** The page image with the engine's line boxes drawn on it. Low-confidence lines are drawn dashed. */
function PageWithBoxes({ bytes, page, dpi, lines, focus }: { bytes: Uint8Array; page: OcrPage; dpi: number; lines: OcrPage["lines"]; focus: number | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void renderPage(bytes, page.page, dpi).then(
      (canvas) => {
        if (!live || !host.current) return;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          lines.forEach((l, i) => {
            ctx.lineWidth = i === focus ? 5 : 2;
            ctx.setLineDash(l.confidence < OCR_MIN_CONFIDENCE ? [8, 6] : []);
            ctx.strokeStyle = i === focus ? "#4f46e5" : l.confidence < OCR_MIN_CONFIDENCE ? "#b45309" : "#059669";
            ctx.strokeRect(l.bbox[0], l.bbox[1], l.bbox[2] - l.bbox[0], l.bbox[3] - l.bbox[1]);
          });
        }
        canvas.className = "h-auto w-full";
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `Page ${page.page} with ${lines.length} recognized lines outlined`);
        host.current.replaceChildren(canvas);
      },
      () => live && setError("The page image could not be drawn."),
    );
    return () => {
      live = false;
    };
  }, [bytes, page.page, dpi, lines, focus]);
  return error ? <p className="text-sm text-danger">{error}</p> : <div ref={host} className="max-h-[70vh] overflow-auto rounded-md border border-border bg-white" data-testid="ocr-page-image" />;
}

/** One recognized line drawn on its page, for the explorer's highlight. The box is the engine's, scaled to the render. */
export function OcrSourceImage({ revisionId, page, bbox, imageWidth }: { revisionId: string; page: number; bbox: [number, number, number, number]; imageWidth: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"idle" | "loading" | "shown" | "unavailable">("idle");
  const show = async () => {
    setState("loading");
    const original = await getOriginalBytes(revisionId);
    if (!original.ok || !original.value) return setState("unavailable");
    try {
      const canvas = await renderPage(original.value, page, 150);
      const k = canvas.width / imageWidth;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#4f46e5";
        ctx.strokeRect(bbox[0] * k, bbox[1] * k, (bbox[2] - bbox[0]) * k, (bbox[3] - bbox[1]) * k);
      }
      canvas.className = "h-auto w-full";
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Page ${page} with the recognized line outlined`);
      host.current?.replaceChildren(canvas);
      setState("shown");
    } catch {
      setState("unavailable");
    }
  };
  return (
    <div className="space-y-1" data-testid="ocr-source-image">
      {state === "idle" ? <Button size="sm" variant="secondary" onClick={() => void show()} data-testid="ocr-show-page">Show it on the scanned page</Button> : null}
      {state === "loading" ? <p className="text-xs text-muted">Drawing the page…</p> : null}
      {state === "unavailable" ? <p className="text-xs text-muted">The original file is not stored in this browser, so the page cannot be drawn.</p> : null}
      <div ref={host} className="max-h-[60vh] overflow-auto rounded-md border border-border bg-white" />
    </div>
  );
}

/**
 * Text recognition for the scanned pages of one stored PDF revision. Recognition runs only when the person starts
 * it, and nothing is stored until they apply the reviewed text.
 */
export function OcrPanel({ projectId, revisionId, document, onApplied }: { projectId: string; revisionId: string; document: FusionDocument; onApplied: (message: string) => void }) {
  const pages = document.scannedPages ?? [];
  const [dpi, setDpi] = useState<number>(200);
  const [run, setRun] = useState<OcrRun | null>(null);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [result, setResult] = useState<OcrPage[] | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [dropped, setDropped] = useState<string[]>([]);
  const [kept, setKept] = useState<string[]>([]);
  const [focus, setFocus] = useState<{ page: number; index: number } | null>(null);
  const [message, setMessage] = useState("");

  if (pages.length === 0 && !result) return null;

  const start = async () => {
    setMessage("");
    setResult(null);
    const original = await getOriginalBytes(revisionId);
    if (!original.ok || !original.value) return setMessage("The original file of this revision is not stored, so its pages cannot be rendered.");
    setBytes(original.value);
    const r = recognizePages(original.value, pages, dpi, setProgress);
    setRun(r);
    try {
      setResult(await r.promise);
    } catch (e) {
      setMessage(e instanceof Error && e.message === "cancelled" ? "Recognition was cancelled. Nothing was stored." : `Recognition failed: ${e instanceof Error ? e.message.slice(0, 160) : "unknown error"}. Nothing was stored.`);
    } finally {
      setRun(null);
      setProgress(null);
    }
  };

  const apply = async () => {
    if (!result) return;
    const merged = mergeOcr(document, result, { corrections: edits, dropped, kept }, makeId);
    const out = await replaceExtraction(projectId, revisionId, merged.document, { actor: "user", actionCode: "OCR_APPLIED" });
    if (!out.ok) return setMessage(out.message);
    setResult(null);
    onApplied(`Stored the recognized text of page${merged.readPages.length === 1 ? "" : "s"} ${merged.readPages.join(", ") || "(none)"}. Schema inference and rule extraction now read it.${merged.lowConfidence.length > 0 ? ` ${merged.lowConfidence.length} low-confidence line${merged.lowConfidence.length === 1 ? " was" : "s were"} left out.` : ""}`);
  };

  return (
    <section className="space-y-3 rounded-lg border border-border-strong bg-surface-2 p-4" aria-labelledby="ocr-h" data-testid="ocr-panel">
      <h3 id="ocr-h" className="flex items-center gap-2 text-base font-semibold"><ScanText className="h-4 w-4" aria-hidden="true" />Text recognition (OCR)</h3>
      <p className="text-sm">Page{pages.length === 1 ? "" : "s"} {pages.join(", ")} {pages.length === 1 ? "has" : "have"} no text layer. Recognition reads the printed text from the page image{pages.length === 1 ? "" : "s"} with Tesseract, in English. Handwriting is not recognized reliably.</p>
      <p className="text-xs text-muted" data-testid="ocr-asset-note">{OCR_ASSET_NOTE}</p>
      {!result ? (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Resolution" hint={`Higher is slower and better for small print; pages are capped at 4,000 pixels.`}>
            <Select value={dpi} onChange={(e) => setDpi(Number(e.target.value))} disabled={run !== null} data-testid="ocr-dpi">
              {DPI_CHOICES.map((d) => <option key={d} value={d}>{d} dpi</option>)}
            </Select>
          </Field>
          {run ? (
            <Button variant="secondary" onClick={() => run.cancel()} data-testid="ocr-cancel">Cancel</Button>
          ) : (
            <Button onClick={() => void start()} data-testid="ocr-start">Recognize text</Button>
          )}
        </div>
      ) : null}
      {progress ? (
        <div role="status" className="space-y-1 text-sm" data-testid="ocr-progress">
          <p>Page {progress.page} of {pages[pages.length - 1]}: {progress.status}</p>
          <progress className="h-2 w-full" max={1} value={progress.fraction} aria-label={`Recognition progress for page ${progress.page}`} />
        </div>
      ) : null}
      {message ? <p role="status" className="text-sm" data-testid="ocr-message"><UntrustedText value={message} /></p> : null}
      {result && bytes ? (
        <div className="space-y-4" data-testid="ocr-review">
          <p className="text-sm">Check each line against the page. Correct the text where it is wrong. Lines below {OCR_MIN_CONFIDENCE}% confidence are left out unless you keep or correct them. The confidence is the engine&apos;s own figure.</p>
          {result.map((p) => {
            const mean = p.lines.length === 0 ? 0 : Math.round(p.lines.reduce((s, l) => s + l.confidence, 0) / p.lines.length);
            return (
              <div key={p.page} className="grid gap-3 lg:grid-cols-2" data-testid="ocr-page" data-page={p.page}>
                <PageWithBoxes bytes={bytes} page={p} dpi={dpi} lines={p.lines} focus={focus?.page === p.page ? focus.index : null} />
                <div className="space-y-2">
                  <p className="text-sm font-medium">Page {p.page}: {p.lines.length} line{p.lines.length === 1 ? "" : "s"}, mean confidence <span data-testid="ocr-mean">{mean}</span>%</p>
                  {p.lines.length === 0 ? <p className="text-sm text-muted" data-testid="ocr-nothing">No text was recognized on this page. The scan may be blurred, rotated, too small or handwritten.</p> : null}
                  <ol className="max-h-[60vh] space-y-2 overflow-y-auto">
                    {p.lines.map((l, i) => {
                      const key = lineKey(p.page, i);
                      const low = l.confidence < OCR_MIN_CONFIDENCE;
                      return (
                        <li key={key} className="space-y-1" data-testid="ocr-line" data-low={low ? "yes" : "no"}>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Badge tone={low ? "warning" : "success"}>{Math.round(l.confidence)}%</Badge>
                            {low ? (
                              <label className="flex items-center gap-1"><input type="checkbox" className="h-6 w-6" checked={kept.includes(key)} onChange={(e) => setKept((k) => (e.target.checked ? [...k, key] : k.filter((x) => x !== key)))} />Keep this line</label>
                            ) : (
                              <label className="flex items-center gap-1"><input type="checkbox" className="h-6 w-6" checked={dropped.includes(key)} onChange={(e) => setDropped((d) => (e.target.checked ? [...d, key] : d.filter((x) => x !== key)))} />Leave out</label>
                            )}
                          </div>
                          <Input value={edits[key] ?? l.text} onFocus={() => setFocus({ page: p.page, index: i })} onChange={(e) => setEdits((x) => ({ ...x, [key]: e.target.value }))} aria-label={`Recognized text of line ${i + 1} on page ${p.page}`} data-testid="ocr-line-text" />
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </div>
            );
          })}
          <div className="flex gap-2">
            <Button onClick={() => void apply()} data-testid="ocr-apply">Store the recognized text</Button>
            <Button variant="secondary" onClick={() => setResult(null)}>Discard</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
