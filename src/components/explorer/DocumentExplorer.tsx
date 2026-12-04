"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FileText, Search } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { OcrSourceImage } from "@/components/fusion/OcrPanel";
import { useModeling } from "@/components/modeling/useModeling";
import type { FusionBlock, FusionDocument } from "@/core/fusion/types";
import { describe } from "@/core/fusion/source";
import { DocumentSearchIndex, highlightRanges, type SearchHit } from "@/core/search/docsearch";
import { resolveHighlight, type Highlight } from "@/core/trace/highlight";

const TYPES = ["xlsx", "xls", "csv", "pdf", "docx", "json", "txt", "md"];

/** Text with every query match marked. Matching is on the text as shown; nothing is interpreted as markup. */
function Marked({ text, query }: { text: string; query: string }) {
  const ranges = query.trim() ? highlightRanges(text, query) : [];
  if (ranges.length === 0) return <UntrustedText value={text} />;
  const out: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([s, e], i) => {
    if (s > at) out.push(<UntrustedText key={`t${i}`} value={text.slice(at, s)} />);
    out.push(
      <mark key={`m${i}`} className="rounded-sm bg-accent-soft px-0.5 text-fg" data-testid="query-mark">
        <UntrustedText value={text.slice(s, e)} />
      </mark>,
    );
    at = e;
  });
  if (at < text.length) out.push(<UntrustedText key="end" value={text.slice(at)} />);
  return <>{out}</>;
}

/** The source references passed in the address, for moving between several sources of one element. */
function parseRefs(raw: string | null): Array<{ r: string; l: string }> {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? list.filter((x): x is { r: string; l: string } => !!x && typeof (x as { r?: unknown }).r === "string" && typeof (x as { l?: unknown }).l === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function explorerHref(revisionId: string, location: string, refs?: Array<{ revisionId: string; location: string }>): string {
  const p = new URLSearchParams({ rev: revisionId, loc: location });
  if (refs && refs.length > 1) p.set("refs", JSON.stringify(refs.map((x) => ({ r: x.revisionId, l: x.location }))));
  return `/explorer?${p.toString()}`;
}

function BlockView({ block, index, highlight, query, revisionId }: { block: FusionBlock; index: number; highlight: Highlight; query: string; revisionId?: string }) {
  const on = highlight.kind !== "missing" && highlight.block === index;
  const exact = on && highlight.kind === "exact";
  const whole = exact && !highlight.cells && highlight.step === undefined && highlight.row === undefined && highlight.column === undefined;
  const frame = on ? (exact ? "ring-2 ring-primary" : "ring-2 ring-dashed ring-warning") : "";
  const label = on ? (
    <p className="mb-1 text-xs font-semibold" data-testid="source-label" data-kind={highlight.kind}>
      {exact ? "Source location" : "Approximate: matched by its quoted text, the exact location is not in this revision"}
    </p>
  ) : null;
  const common = { "data-block": index, "data-highlighted": on ? highlight.kind : undefined, id: `block-${index}` } as const;
  if (block.kind === "table") {
    const t = block.table;
    const cells = exact ? highlight.cells : undefined;
    const isSheetLike = t.source.kind === "sheet" || t.source.kind === "csv";
    const rowNo = (k: number) => (isSheetLike ? (t.sourceRows[k] ?? k + 1) : k + 1);
    const lit = (k: number, c: number) => {
      if (!exact) return false;
      if (highlight.row !== undefined) return rowNo(k) === highlight.row;
      if (highlight.column !== undefined) return c === highlight.column - 1;
      if (!cells) return false;
      const r = rowNo(k);
      return c >= cells.columns[0] && c <= cells.columns[1] && (cells.rows === null || (r >= cells.rows[0] && r <= cells.rows[1]));
    };
    return (
      <div {...common} className={`rounded-md p-1 ${whole ? frame : on && !exact ? frame : ""}`} data-testid="explorer-block">
        {label}
        <p className="text-xs text-muted"><UntrustedText value={`${t.title} (${describe(t.source)})`} /></p>
        <div className="max-w-full overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>{t.columns.map((c, i) => <th key={i} className="border border-border px-2 py-1 text-left font-semibold"><Marked text={c.name} query={query} /></th>)}</tr>
            </thead>
            <tbody>
              {t.rows.slice(0, 500).map((row, k) => (
                <tr key={k}>
                  {t.columns.map((_, c) => (
                    <td key={c} className={`border border-border px-2 py-1 ${lit(k, c) ? "bg-primary-soft font-semibold outline outline-2 outline-primary" : ""}`} data-testid={lit(k, c) ? "highlighted-cell" : undefined} title={row[c]?.ref}>
                      <Marked text={row[c]?.raw ?? ""} query={query} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {t.rows.length > 500 ? <p className="text-xs text-muted">Showing the first 500 of {t.rows.length} rows.</p> : null}
        </div>
      </div>
    );
  }
  if (block.kind === "procedure") {
    return (
      <div {...common} className={`rounded-md p-2 ${whole || (on && !exact) ? frame : ""}`} data-testid="explorer-block">
        {label}
        <ol className="list-inside list-decimal space-y-0.5 text-sm">
          {block.steps.map((s, i) => (
            <li key={i} className={exact && highlight.step === i + 1 ? "rounded-sm bg-primary-soft font-semibold outline outline-2 outline-primary" : ""} data-testid={exact && highlight.step === i + 1 ? "highlighted-step" : undefined}>
              <Marked text={s.text} query={query} />
            </li>
          ))}
        </ol>
      </div>
    );
  }
  const text = block.kind === "field" ? `${block.label}: ${block.value ?? ""}` : block.text;
  const style = block.kind === "heading" ? "font-semibold" : block.kind === "statement" ? "border-l-2 border-accent pl-2" : "";
  const ocr = block.source.kind === "pdf" ? block.source.ocr : undefined;
  return (
    <div {...common} className={`rounded-md p-2 text-sm ${style} ${on ? frame : ""}`} data-testid="explorer-block">
      {label}
      <p className="whitespace-pre-wrap break-words"><Marked text={text} query={query} /></p>
      <p className="text-[11px] text-muted">
        <UntrustedText value={describe(block.source)} />
        {ocr ? <span data-testid="ocr-label"> · recognized by OCR, confidence {ocr.confidence}%{ocr.corrected ? ", corrected by hand" : ""}</span> : null}
      </p>
      {on && ocr && revisionId && block.source.kind === "pdf" ? <OcrSourceImage revisionId={revisionId} page={block.source.page} bbox={ocr.bbox} imageWidth={ocr.imageWidth} /> : null}
    </div>
  );
}

function pageOf(b: FusionBlock): number | null {
  return b.source.kind === "pdf" ? b.source.page : null;
}

function DocumentView({ document, fileName, location, query, revisionId }: { document: FusionDocument; fileName: string; location: string; query: string; revisionId: string }) {
  const highlight = useMemo(() => (location ? resolveHighlight(document, location) : ({ kind: "missing" } as const)), [document, location]);
  const pages = useMemo(() => [...new Set(document.blocks.map(pageOf).filter((p): p is number => p !== null))].sort((a, b) => a - b), [document]);
  const startPage = highlight.kind !== "missing" ? pageOf(document.blocks[highlight.block] as FusionBlock) : null;
  // The view is keyed by revision and location, so a new source remounts it on the page that holds the highlight.
  const [page, setPage] = useState<number | null>(startPage ?? pages[0] ?? null);
  useEffect(() => {
    if (highlight.kind === "missing") return;
    const el = globalThis.document?.getElementById(`block-${highlight.block}`);
    el?.scrollIntoView({ block: "center" });
  }, [highlight, page]);
  const shown = document.blocks.map((b, i) => ({ b, i })).filter(({ b }) => pages.length === 0 || pageOf(b) === page);
  return (
    <div className="space-y-3" data-testid="explorer-document" data-file={fileName}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold"><FileText className="h-4 w-4" aria-hidden="true" /><UntrustedText value={fileName} /></h2>
        {pages.length > 0 && page !== null ? (
          <div className="flex items-center gap-1" role="group" aria-label="PDF pages">
            <Button size="sm" variant="secondary" onClick={() => setPage(pages[Math.max(0, pages.indexOf(page) - 1)] ?? page)} disabled={pages.indexOf(page) <= 0} aria-label="Previous page"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
            <span className="text-sm tabular-nums" data-testid="pdf-page">Page {page} of {pages[pages.length - 1]}</span>
            <Button size="sm" variant="secondary" onClick={() => setPage(pages[Math.min(pages.length - 1, pages.indexOf(page) + 1)] ?? page)} disabled={pages.indexOf(page) >= pages.length - 1} aria-label="Next page"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        ) : null}
      </div>
      {location ? (
        <p className="text-xs" data-testid="highlight-status" data-kind={highlight.kind}>
          {highlight.kind === "exact" ? "The highlighted part is the exact source location." : highlight.kind === "excerpt" ? "This revision does not contain the exact location. The highlight is an approximate match on the quoted text." : "This location is not in this revision of the document."}
          <span className="ml-1 font-mono text-muted"><UntrustedText value={location} /></span>
        </p>
      ) : null}
      <div className="space-y-2">
        {shown.map(({ b, i }) => <BlockView key={i} block={b} index={i} highlight={highlight} query={query} revisionId={revisionId} />)}
      </div>
    </div>
  );
}

export function DocumentExplorer() {
  const m = useModeling();
  const router = useRouter();
  const params = useSearchParams();
  const rev = params.get("rev") ?? "";
  const loc = params.get("loc") ?? "";
  const refs = useMemo(() => parseRefs(params.get("refs")), [params]);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [type, setType] = useState("");
  const [docFilter, setDocFilter] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  // One index per explorer, synced to the project's stored revisions: new revisions are indexed, removed ones dropped.
  const index = useMemo(() => new DocumentSearchIndex(), []);
  const latest = useMemo(() => m.sources.filter((s) => s.latest && s.document), [m.sources]);
  const synced = useMemo(() => {
    const out = index.sync(latest.map((s) => ({ revisionId: s.revisionId, importedDocumentId: s.importedDocumentId, fileName: s.fileName, fileType: s.fileType, document: s.document as FusionDocument })));
    return { ...out, units: index.unitCount };
  }, [index, latest]);
  const result = useMemo(() => {
    void synced;
    return index.search(query, { ...(type ? { fileTypes: [type] } : {}), ...(docFilter ? { importedDocumentIds: [docFilter] } : {}) });
  }, [index, query, type, docFilter, synced]);

  const open = (hit: SearchHit) => {
    const p = new URLSearchParams({ rev: hit.unit.revisionId, loc: hit.unit.location, q: query });
    router.push(`/explorer?${p.toString()}`);
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (result.hits.length === 0) return;
    if (e.key === "ArrowDown") setActive((a) => Math.min(result.hits.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter" && result.hits[active]) open(result.hits[active] as SearchHit);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (m.loading) return <LoadingState />;
  if (m.sources.length === 0) return <EmptyState title="No document yet">Import documents in the document library, or build a demo, then search and browse them here.</EmptyState>;

  const opened = m.sources.find((s) => s.revisionId === rev);
  const at = refs.findIndex((x) => x.r === rev && x.l === loc);
  const goRef = (k: number) => {
    const x = refs[k];
    if (!x) return;
    const p = new URLSearchParams({ rev: x.r, loc: x.l, refs: params.get("refs") ?? "" });
    router.push(`/explorer?${p.toString()}`);
  };
  const types = [...new Set(latest.map((s) => s.fileType))].filter((t) => TYPES.includes(t)).sort();

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section aria-labelledby="search-h" className="space-y-3" data-testid="doc-search">
        <h2 id="search-h" className="text-base font-semibold">Search all documents</h2>
        <label className="relative block">
          <span className="sr-only">Search text in every document of this project</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input
            className="pl-9"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={onKey}
            placeholder={'Words, or "a phrase"'}
            role="combobox"
            aria-expanded={result.hits.length > 0}
            aria-controls="search-results"
            aria-activedescendant={result.hits.length > 0 ? `hit-${active}` : undefined}
            data-testid="search-input"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Select value={type} onChange={(e) => { setType(e.target.value); setActive(0); }} aria-label="File type" data-testid="search-type">
            <option value="">All file types</option>
            {types.map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}
          </Select>
          <Select value={docFilter} onChange={(e) => { setDocFilter(e.target.value); setActive(0); }} aria-label="Document" data-testid="search-doc">
            <option value="">All documents</option>
            {latest.map((s) => <option key={s.importedDocumentId} value={s.importedDocumentId}>{s.fileName}</option>)}
          </Select>
        </div>
        <p className="text-xs text-muted" data-testid="search-index-status">
          {latest.length} document{latest.length === 1 ? "" : "s"} indexed in this browser ({synced.units.toLocaleString("en-US")} passages and cells).
        </p>
        {query.trim() !== "" ? (
          <p role="status" className="text-sm" data-testid="search-count">
            {result.total === 0 ? "No match." : `${result.total} match${result.total === 1 ? "" : "es"} in ${result.perDocument.length} document${result.perDocument.length === 1 ? "" : "s"}${result.truncated ? `, showing the first ${result.hits.length}` : ""}.`}
          </p>
        ) : null}
        {result.perDocument.length > 1 ? (
          <ul className="flex flex-wrap gap-1" aria-label="Matches per document">
            {result.perDocument.map((d) => <li key={d.importedDocumentId}><Badge><UntrustedText value={`${d.fileName}: ${d.count}`} /></Badge></li>)}
          </ul>
        ) : null}
        <ul id="search-results" ref={list} role="listbox" aria-label="Search results" className="max-h-[60vh] space-y-1 overflow-y-auto" data-testid="search-results">
          {result.hits.map((h, i) => (
            <li
              key={`${h.unit.revisionId}|${h.unit.location}|${i}`}
              id={`hit-${i}`}
              role="option"
              aria-selected={i === active}
              data-index={i}
              data-testid="search-hit"
              onClick={() => open(h)}
              className={`cursor-pointer rounded-md border px-3 py-2 text-sm ${i === active ? "border-primary bg-primary-soft" : "border-border hover:bg-surface-2"}`}
            >
              <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                <span className="font-medium text-fg"><UntrustedText value={h.unit.fileName} /></span>
                <span><UntrustedText value={h.unit.where} /></span>
                <Badge>{h.unit.kind}</Badge>
              </p>
              <p className="break-words" data-testid="search-snippet">
                <UntrustedText value={h.snippet.before} />
                <mark className="rounded-sm bg-accent-soft px-0.5 text-fg"><UntrustedText value={h.snippet.match} /></mark>
                <UntrustedText value={h.snippet.after} />
              </p>
            </li>
          ))}
        </ul>
        {query.trim() === "" ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase text-muted">Documents</p>
            <ul className="space-y-1">
              {latest.map((s) => (
                <li key={s.revisionId}>
                  <Link href={`/explorer?rev=${encodeURIComponent(s.revisionId)}`} className="block rounded-md border border-border px-3 py-2 text-sm hover:bg-surface-2" data-testid="explorer-doc-link">
                    <UntrustedText value={s.fileName} /> <span className="text-xs text-muted">{s.fileType.toUpperCase()}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-label="Document" className="min-w-0">
        {refs.length > 1 && at >= 0 ? (
          <div className="mb-3 flex items-center gap-2" data-testid="ref-nav">
            <Button size="sm" variant="secondary" onClick={() => goRef(at - 1)} disabled={at <= 0}>Previous source</Button>
            <span className="text-sm">Source {at + 1} of {refs.length}</span>
            <Button size="sm" variant="secondary" onClick={() => goRef(at + 1)} disabled={at >= refs.length - 1}>Next source</Button>
          </div>
        ) : null}
        {opened?.document ? (
          <DocumentView key={`${rev}|${loc}`} document={opened.document} fileName={opened.fileName} location={loc} query={query} revisionId={rev} />
        ) : rev ? (
          <p className="text-sm text-muted" data-testid="explorer-unavailable">This revision is not stored in this project, so it cannot be shown.</p>
        ) : (
          <p className="text-sm text-muted">Choose a document or a search result to open it here.</p>
        )}
      </section>
    </div>
  );
}
