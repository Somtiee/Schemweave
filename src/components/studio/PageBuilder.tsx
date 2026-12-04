"use client";
import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, LayoutTemplate, Monitor, Redo2, Smartphone, Tablet, Trash2, Undo2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { BLOCK_LABEL, WIDTH_LABEL, blockProblems, duplicateBlock, insertBlock, moveBlock, newBlock, pushHistory, redo, removeBlock, saveLayout, seedBlocks, startHistory, takenIds, undo, updateBlock, type LayoutHistory } from "@/core/app/layout";
import { completeConfig, flowWorkflows } from "@/core/app/resolve";
import type { FlowEditResult } from "@/core/flow/edit";
import { BLOCK_WIDTHS, PAGE_BLOCK_KINDS, WIDGET_KINDS, type BlockWidth, type DashboardWidget, type PageBlock, type PageBlockKind, type WeaveSpecDocument } from "@/core/weavespec/schema";
import { cn } from "@/lib/utils";

type Run = (change: (doc: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<string[] | null>;
type Device = "desktop" | "tablet" | "mobile";

const DRAG_TYPE = "application/x-schemweave-block";
/** Column spans on the canvas for each preview size, matching the running application's breakpoints. */
const SPAN: Record<Device, Record<BlockWidth, string>> = {
  desktop: { full: "col-span-12", twoThirds: "col-span-8", half: "col-span-6", third: "col-span-4" },
  tablet: { full: "col-span-12", twoThirds: "col-span-12", half: "col-span-6", third: "col-span-6" },
  mobile: { full: "col-span-12", twoThirds: "col-span-12", half: "col-span-12", third: "col-span-12" },
};
const CANVAS_WIDTH: Record<Device, string> = { desktop: "w-full", tablet: "w-[768px] max-w-full", mobile: "w-[390px] max-w-full" };
const FRAME_WIDTH: Record<Device, string> = { desktop: "w-full", tablet: "w-[770px] max-w-full", mobile: "w-[392px] max-w-full" };

function summary(doc: WeaveSpecDocument, b: PageBlock): string {
  const entityName = (id: string) => doc.entities.find((e) => e.id === id)?.name ?? "(no entity)";
  switch (b.kind) {
    case "heading":
    case "text":
      return b.text;
    case "metric":
      return `${b.widget.title ?? b.widget.kind} · ${entityName(b.widget.entityId)}`;
    case "records":
      return `${b.title ?? entityName(b.entityId)} · ${b.layout === "cards" ? "cards" : "table"}`;
    case "approvals":
      return "Requests waiting for the acting role";
    case "activity":
      return "Recent changes and decisions";
  }
}

function MetricEditor({ doc, widget, onChange }: { doc: WeaveSpecDocument; widget: DashboardWidget; onChange: (w: DashboardWidget) => void }) {
  const entity = doc.entities.find((e) => e.id === widget.entityId);
  const fields = entity?.fields ?? [];
  const set = (patch: Partial<DashboardWidget>) => {
    const next: DashboardWidget = { ...widget, ...patch };
    for (const k of Object.keys(next) as Array<keyof DashboardWidget>) if (next[k] === undefined || next[k] === "") delete next[k];
    onChange(next);
  };
  const fieldSelect = (label: string, key: "fieldId" | "groupFieldId" | "dateFieldId", testId: string) => (
    <Field label={label}>
      <Select value={widget[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || undefined })} data-testid={testId}>
        <option value="">None</option>
        {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </Select>
    </Field>
  );
  return (
    <div className="space-y-3">
      <Field label="Metric">
        <Select value={widget.kind} onChange={(e) => set({ kind: e.target.value as DashboardWidget["kind"] })} data-testid="block-metric-kind">
          {WIDGET_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
        </Select>
      </Field>
      <Field label="Entity">
        <Select value={widget.entityId} onChange={(e) => set({ entityId: e.target.value, fieldId: undefined, groupFieldId: undefined, dateFieldId: undefined })} data-testid="block-metric-entity">
          {doc.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
      </Field>
      <Field label="Title">
        <Input value={widget.title ?? ""} maxLength={100} onChange={(e) => set({ title: e.target.value || undefined })} data-testid="block-metric-title" />
      </Field>
      {fieldSelect("Field", "fieldId", "block-metric-field")}
      {fieldSelect("Group by", "groupFieldId", "block-metric-group")}
      {fieldSelect("Date field", "dateFieldId", "block-metric-date")}
      <Field label="Aggregate">
        <Select value={widget.aggregate ?? ""} onChange={(e) => set({ aggregate: (e.target.value || undefined) as DashboardWidget["aggregate"] })}>
          <option value="">Default</option>
          <option value="count">Count</option>
          <option value="sum">Sum</option>
          <option value="average">Average</option>
        </Select>
      </Field>
      <Field label="Alert level (for an alert metric)">
        <Input value={widget.threshold ?? ""} maxLength={40} onChange={(e) => set({ threshold: e.target.value || undefined })} />
      </Field>
      <Field label="Workflow (for workflow metrics)">
        <Select value={widget.workflowId ?? ""} onChange={(e) => set({ workflowId: e.target.value || undefined })}>
          <option value="">None</option>
          {flowWorkflows(doc).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      </Field>
    </div>
  );
}

function Inspector({ doc, block, problem, onChange }: { doc: WeaveSpecDocument; block: PageBlock; problem: string | undefined; onChange: (b: PageBlock) => void }) {
  return (
    <div className="space-y-3" data-testid="block-inspector" data-kind={block.kind}>
      <h4 className="text-sm font-semibold">{BLOCK_LABEL[block.kind]}</h4>
      <Field label="Width on wide screens" hint="Every block takes the full width on a phone.">
        <Select value={block.width ?? "full"} onChange={(e) => onChange({ ...block, width: e.target.value as BlockWidth })} data-testid="block-width">
          {BLOCK_WIDTHS.map((w) => <option key={w} value={w}>{WIDTH_LABEL[w]}</option>)}
        </Select>
      </Field>
      {block.kind === "heading" ? (
        <Field label="Heading text">
          <Input value={block.text} maxLength={120} onChange={(e) => onChange({ ...block, text: e.target.value })} data-testid="block-text" />
        </Field>
      ) : null}
      {block.kind === "text" ? (
        <Field label="Text">
          <textarea className="block min-h-28 w-full rounded-md border border-border-strong bg-surface p-2 text-sm" value={block.text} maxLength={2000} onChange={(e) => onChange({ ...block, text: e.target.value })} data-testid="block-text" />
        </Field>
      ) : null}
      {block.kind === "records" ? (
        <>
          <Field label="Entity">
            <Select value={block.entityId} onChange={(e) => onChange({ ...block, entityId: e.target.value })} data-testid="block-entity">
              {doc.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </Field>
          <Field label="Title (optional)">
            <Input value={block.title ?? ""} maxLength={60} onChange={(e) => { const { value } = e.target; const { title: _old, ...rest } = block; void _old; onChange(value ? { ...rest, title: value } : rest); }} data-testid="block-records-title" />
          </Field>
          <Field label="Show records as">
            <Select value={block.layout ?? "table"} onChange={(e) => onChange({ ...block, layout: e.target.value as "table" | "cards" })} data-testid="block-records-layout">
              <option value="table">Table</option>
              <option value="cards">Cards</option>
            </Select>
          </Field>
        </>
      ) : null}
      {block.kind === "metric" ? <MetricEditor doc={doc} widget={block.widget} onChange={(widget) => onChange({ ...block, widget })} /> : null}
      {problem ? <p role="alert" className="text-sm text-danger" data-testid="block-problem">{problem}</p> : null}
    </div>
  );
}

function LayoutEditor({ doc, pageId, pageTitle, saved, run, onSaved }: { doc: WeaveSpecDocument; pageId: string; pageTitle: string; saved: PageBlock[] | null; run: Run; onSaved: () => void }) {
  const [history, setHistory] = useState<LayoutHistory>(() => startHistory(saved ?? []));
  const [started, setStarted] = useState(saved !== null);
  const [selected, setSelected] = useState<string | null>(saved?.[0]?.id ?? null);
  const [device, setDevice] = useState<Device>("desktop");
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const drag = useRef<{ kind: PageBlockKind } | { id: string } | null>(null);
  const counter = useRef(0);
  const blocks = history.present;
  const problems = useMemo(() => blockProblems(doc, blocks), [doc, blocks]);
  const dirty = JSON.stringify(blocks) !== JSON.stringify(saved ?? []);
  const current = blocks.find((b) => b.id === selected) ?? null;

  const change = (next: PageBlock[], message?: string) => {
    setHistory((h) => pushHistory(h, next));
    setErrors([]);
    if (message) setAnnounce(message);
  };
  const add = (kind: PageBlockKind, at: number) => {
    const b = newBlock(doc, kind, takenIds(doc, blocks), `${pageId}:${blocks.length}:${counter.current++}`);
    change(insertBlock(blocks, b, at), `Added a ${BLOCK_LABEL[kind].toLowerCase()} block at position ${Math.min(at, blocks.length) + 1}.`);
    setSelected(b.id);
  };
  const move = (id: string, to: number) => {
    const next = moveBlock(blocks, id, to);
    const pos = next.findIndex((b) => b.id === id) + 1;
    change(next, `Moved the block to position ${pos} of ${next.length}.`);
  };

  const onKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    if (e.key.toLowerCase() === "z" && !e.shiftKey) {
      e.preventDefault();
      setHistory(undo);
    } else if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) {
      e.preventDefault();
      setHistory(redo);
    }
  };

  const onDragOverAt = (e: DragEvent, index: number) => {
    if (!drag.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropAt(index);
  };
  const onDrop = (e: DragEvent, index: number) => {
    e.preventDefault();
    const d = drag.current;
    drag.current = null;
    setDropAt(null);
    if (!d) return;
    if ("kind" in d) add(d.kind, index);
    else {
      const from = blocks.findIndex((b) => b.id === d.id);
      move(d.id, from >= 0 && from < index ? index - 1 : index);
    }
  };
  const indexFromPointer = (e: DragEvent<HTMLElement>, i: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2 ? i + 1 : i;
  };

  const save = async () => {
    const out = await run((d) => saveLayout(d, pageId, blocks), blocks.length === 0 ? `Removed the layout of ${pageTitle}.` : `Saved the layout of ${pageTitle} with ${blocks.length} block${blocks.length === 1 ? "" : "s"}.`);
    if (out) setErrors(out);
    else onSaved();
  };

  if (!started) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface-2 p-4" data-testid="layout-start">
        <p className="text-sm">This page shows its built-in view. Build a layout to choose what it shows and in which order.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { const seeded = seedBlocks(doc, pageId); setHistory(startHistory([])); change(seeded); setSelected(seeded[0]?.id ?? null); setStarted(true); }} data-testid="layout-seed">
            Start from what the page shows now
          </Button>
          <Button variant="secondary" onClick={() => setStarted(true)} data-testid="layout-empty">Start with an empty page</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" onKeyDown={onKeys} data-testid="layout-editor" data-dirty={dirty ? "yes" : "no"}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setHistory(undo)} disabled={history.past.length === 0} data-testid="layout-undo" aria-keyshortcuts="Control+Z"><Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo</Button>
        <Button size="sm" variant="secondary" onClick={() => setHistory(redo)} disabled={history.future.length === 0} data-testid="layout-redo" aria-keyshortcuts="Control+Y"><Redo2 className="h-3.5 w-3.5" aria-hidden="true" /> Redo</Button>
        <div role="radiogroup" aria-label="Canvas size" className="ml-auto flex gap-1">
          {([["desktop", Monitor, "Desktop"], ["tablet", Tablet, "Tablet (768 px)"], ["mobile", Smartphone, "Phone (390 px)"]] as const).map(([d, Icon, label]) => (
            <button key={d} type="button" role="radio" aria-checked={device === d} onClick={() => setDevice(d)} className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs", device === d ? "border-primary bg-primary-soft font-semibold text-primary" : "border-border-strong bg-surface")} data-testid={`layout-device-${d}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[12rem_minmax(0,1fr)_18rem]">
        <section aria-labelledby="palette-h" className="space-y-2">
          <h4 id="palette-h" className="text-sm font-semibold">Blocks</h4>
          <p className="text-xs text-muted">Drag a block onto the page, or press it to add it at the end.</p>
          <ul className="flex flex-wrap gap-2 lg:flex-col" data-testid="block-palette">
            {PAGE_BLOCK_KINDS.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => { drag.current = { kind: k }; e.dataTransfer.setData(DRAG_TYPE, k); e.dataTransfer.effectAllowed = "copyMove"; }}
                  onDragEnd={() => { drag.current = null; setDropAt(null); }}
                  onClick={() => add(k, blocks.length)}
                  className="flex min-h-9 w-full cursor-grab items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-left text-xs font-medium hover:bg-surface-2"
                  data-testid="palette-block"
                  data-kind={k}
                >
                  <GripVertical className="h-3.5 w-3.5 text-muted" aria-hidden="true" /> {BLOCK_LABEL[k]}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="canvas-h" className="min-w-0 space-y-2">
          <h4 id="canvas-h" className="text-sm font-semibold">Page: <UntrustedText value={pageTitle} /> <Badge>{blocks.length} block{blocks.length === 1 ? "" : "s"}</Badge></h4>
          <div className="overflow-x-auto rounded-lg border border-dashed border-border-strong bg-surface-2 p-3">
            <ol className={cn("mx-auto grid grid-cols-12 gap-3", CANVAS_WIDTH[device])} aria-label={`Blocks of ${pageTitle} in order`} data-testid="layout-canvas" data-device={device}>
              {blocks.map((b, i) => {
                const problem = problems.get(b.id);
                return (
                  <li
                    key={b.id}
                    className={cn("relative min-w-0", SPAN[device][b.width ?? "full"])}
                    draggable
                    onDragStart={(e) => { drag.current = { id: b.id }; e.dataTransfer.setData(DRAG_TYPE, b.id); e.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => { drag.current = null; setDropAt(null); }}
                    onDragOver={(e) => onDragOverAt(e, indexFromPointer(e, i))}
                    onDrop={(e) => onDrop(e, indexFromPointer(e, i))}
                    data-testid="canvas-block"
                    data-kind={b.kind}
                    data-id={b.id}
                    data-width={b.width ?? "full"}
                  >
                    {dropAt === i ? <span className="absolute -top-2 left-0 right-0 h-1 rounded bg-primary" aria-hidden="true" /> : null}
                    <div className={cn("space-y-1 rounded-md border bg-surface p-2", selected === b.id ? "border-primary ring-2 ring-primary" : problem ? "border-danger" : "border-border")}>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="flex min-h-8 min-w-8 cursor-grab items-center justify-center rounded text-muted hover:bg-surface-2"
                          aria-label={`Move ${BLOCK_LABEL[b.kind]} block, position ${i + 1} of ${blocks.length}. Use the arrow keys up and down.`}
                          onKeyDown={(e) => {
                            if (e.key === "ArrowUp" && i > 0) { e.preventDefault(); move(b.id, i - 1); }
                            if (e.key === "ArrowDown" && i < blocks.length - 1) { e.preventDefault(); move(b.id, i + 1); }
                          }}
                          data-testid="block-handle"
                        >
                          <GripVertical className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button type="button" className="min-h-8 min-w-0 flex-1 truncate rounded px-1 text-left text-xs font-semibold" onClick={() => setSelected(b.id)} aria-pressed={selected === b.id} data-testid="block-select">
                          {BLOCK_LABEL[b.kind]}
                        </button>
                      </div>
                      <p className="truncate text-xs text-muted"><UntrustedText value={summary(doc, b)} /></p>
                      {problem ? <p className="text-xs text-danger">{problem}</p> : null}
                      <div className="flex flex-wrap gap-0.5">
                        <Button size="sm" variant="ghost" className="px-2" onClick={() => i > 0 && move(b.id, i - 1)} disabled={i === 0} aria-label="Move the block up" data-testid="block-up"><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                        <Button size="sm" variant="ghost" className="px-2" onClick={() => i < blocks.length - 1 && move(b.id, i + 1)} disabled={i === blocks.length - 1} aria-label="Move the block down" data-testid="block-down"><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                        <Button size="sm" variant="ghost" className="px-2" onClick={() => change(duplicateBlock(blocks, b.id, takenIds(doc, blocks)), "Duplicated the block.")} aria-label="Duplicate the block" data-testid="block-duplicate"><Copy className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                        <Button size="sm" variant="ghost" className="px-2" onClick={() => { change(removeBlock(blocks, b.id), "Deleted the block."); if (selected === b.id) setSelected(null); }} aria-label="Delete the block" data-testid="block-delete"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                      </div>
                    </div>
                  </li>
                );
              })}
              <li
                className={cn("col-span-12 rounded-md border-2 border-dashed p-4 text-center text-xs text-muted", dropAt === blocks.length ? "border-primary bg-primary-soft" : "border-border")}
                onDragOver={(e) => onDragOverAt(e, blocks.length)}
                onDragLeave={() => setDropAt(null)}
                onDrop={(e) => onDrop(e, blocks.length)}
                data-testid="canvas-end"
              >
                {blocks.length === 0 ? "Drop a block here to start the page." : "Drop here to place a block at the end."}
              </li>
            </ol>
          </div>
          <p role="status" aria-live="polite" className="min-h-5 text-xs text-muted" data-testid="layout-announce">{announce}</p>
        </section>

        <section aria-labelledby="insp-h" className="space-y-2">
          <h4 id="insp-h" className="text-sm font-semibold">Settings</h4>
          {current ? <Inspector key={current.id} doc={doc} block={current} problem={problems.get(current.id)} onChange={(b) => change(updateBlock(blocks, current.id, b))} /> : <p className="text-sm text-muted">Select a block to change it.</p>}
        </section>
      </div>

      {errors.length > 0 ? <ul role="alert" className="text-sm text-danger" data-testid="layout-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void save()} disabled={!dirty || problems.size > 0} data-testid="layout-save">Save the layout to the draft</Button>
        <Button variant="secondary" onClick={() => { setHistory(startHistory(saved ?? [])); setErrors([]); setStarted(saved !== null); }} disabled={!dirty} data-testid="layout-discard">Discard changes</Button>
        {saved !== null ? <Button variant="danger" onClick={() => change([], "Removed every block. Save to use the built-in view again.")} data-testid="layout-clear">Remove the layout</Button> : null}
        <span className="text-xs text-muted">{dirty ? "Unsaved changes. The running application changes only after you save and publish." : "Saved in the draft. Publish to change the running application."}</span>
      </div>

      <section aria-labelledby="real-h" className="space-y-2">
        <h4 id="real-h" className="text-sm font-semibold">The saved draft in the real application</h4>
        <div className="overflow-x-auto rounded-lg border border-border bg-surface-2 p-2">
          <iframe title={`Draft application, ${device}`} src={`/runtime?source=draft&preview=1&page=${encodeURIComponent(pageId)}`} className={cn("mx-auto block h-[560px] rounded-md border border-border bg-bg", FRAME_WIDTH[device])} data-testid="layout-frame" />
        </div>
      </section>
    </div>
  );
}

/** The page builder tab: choose a page, then arrange its blocks. */
export function PageBuilder({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const full = completeConfig(doc);
  const pages = full.appConfig?.pages ?? [];
  const [pageId, setPageId] = useState(pages[0]?.id ?? "");
  const [tick, setTick] = useState(0);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  if (!page) return <p className="text-sm text-muted">Add a page first.</p>;
  const saved = page.blocks && page.blocks.length > 0 ? page.blocks : null;
  return (
    <div className="space-y-4" data-testid="page-builder">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Page to build">
          <Select value={page.id} onChange={(e) => setPageId(e.target.value)} data-testid="layout-page">
            {pages.map((p) => <option key={p.id} value={p.id}>{p.title}{p.blocks?.length ? " (custom layout)" : ""}</option>)}
          </Select>
        </Field>
        <Badge tone={saved ? "success" : "neutral"} data-testid="layout-state"><LayoutTemplate className="h-3 w-3" aria-hidden="true" /> {saved ? `Custom layout, ${saved.length} block${saved.length === 1 ? "" : "s"}` : page.kind === "custom" ? "Empty custom page" : "Built-in view"}</Badge>
      </div>
      <LayoutEditor key={`${page.id}:${tick}:${JSON.stringify(saved)}`} doc={full} pageId={page.id} pageTitle={page.title} saved={saved} run={run} onSaved={() => setTick((t) => t + 1)} />
    </div>
  );
}
