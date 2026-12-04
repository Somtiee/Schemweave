import type { FlowEditResult } from "../flow/edit";
import { widgetProblem } from "../insights/widgets";
import { stableId } from "../schema/ids";
import { MAX_PAGE_BLOCKS, PageBlockSchema, type AppConfig, type AppPage, type BlockWidth, type PageBlock, type PageBlockKind, type WeaveSpecDocument } from "../weavespec/schema";
import { allIds, completeConfig, flowWorkflows } from "./resolve";

/**
 * Phase 08A: the studio page builder. A page layout is an ordered list of blocks stored on the page itself
 * (`AppPage.blocks`), so it is part of the WeaveSpec draft, is validated with it, and reaches the running application
 * only when the draft is published. Everything here is pure: the builder edits a working copy of the list with these
 * functions and saves it with `saveLayout`, which refuses an invalid layout.
 */

export const BLOCK_LABEL: Record<PageBlockKind, string> = {
  heading: "Heading",
  text: "Text",
  metric: "Metric",
  records: "Records of an entity",
  approvals: "Approval queue",
  activity: "Activity history",
};
export const WIDTH_LABEL: Record<BlockWidth, string> = { full: "Full width", twoThirds: "Two thirds", half: "Half", third: "One third" };

const refuse = (message: string): FlowEditResult => ({ ok: false, issues: [{ code: "SCHEMA_VIOLATION", message }] });

/** The ids a new block may not take: every id of the document and of the working copy. */
export function takenIds(doc: WeaveSpecDocument, blocks: readonly PageBlock[]): Set<string> {
  const ids = allIds(completeConfig(doc));
  for (const b of blocks) {
    ids.add(b.id);
    if (b.kind === "metric") ids.add(b.widget.id);
  }
  return ids;
}

function fresh(taken: Set<string>, prefix: string, seed: string): string {
  let n = 0;
  let id = stableId(prefix, seed);
  while (taken.has(id)) id = stableId(prefix, seed, ++n);
  taken.add(id);
  return id;
}

/** A new block of a kind with sensible defaults from the model. `seed` keeps ids reproducible for the same edit. */
export function newBlock(doc: WeaveSpecDocument, kind: PageBlockKind, taken: Set<string>, seed: string): PageBlock {
  const id = fresh(taken, "blk", `${kind}:${seed}`);
  const entity = doc.entities[0];
  switch (kind) {
    case "heading":
      return { id, kind, text: "New section" };
    case "text":
      return { id, kind, text: "Describe what people do on this page." };
    case "metric":
      return { id, kind, width: "third", widget: { id: fresh(taken, "wgt", id), kind: "recordCount", entityId: entity?.id ?? "", title: entity ? `${entity.name} records` : "Records" } };
    case "records":
      return { id, kind, entityId: entity?.id ?? "", layout: "table" };
    case "approvals":
    case "activity":
      return { id, kind };
  }
}

/** Inserts at an index (clamped), for a palette drop. */
export function insertBlock(blocks: readonly PageBlock[], block: PageBlock, index: number): PageBlock[] {
  const out = [...blocks];
  out.splice(Math.max(0, Math.min(index, out.length)), 0, block);
  return out;
}

/** Moves one block to an index of the list without it. Unknown ids and out-of-range moves return the list unchanged. */
export function moveBlock(blocks: readonly PageBlock[], id: string, to: number): PageBlock[] {
  const from = blocks.findIndex((b) => b.id === id);
  if (from < 0) return [...blocks];
  const out = [...blocks];
  const [moved] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, moved as PageBlock);
  return out;
}

export function removeBlock(blocks: readonly PageBlock[], id: string): PageBlock[] {
  return blocks.filter((b) => b.id !== id);
}

/** A copy placed right after the original, with new ids (a metric's widget gets one too). */
export function duplicateBlock(blocks: readonly PageBlock[], id: string, taken: Set<string>): PageBlock[] {
  const i = blocks.findIndex((b) => b.id === id);
  const original = blocks[i];
  if (!original) return [...blocks];
  const copy = structuredClone(original);
  copy.id = fresh(taken, "blk", `copy:${original.id}`);
  if (copy.kind === "metric") copy.widget.id = fresh(taken, "wgt", copy.id);
  return insertBlock(blocks, copy, i + 1);
}

/** Replaces one block, keeping its id and kind. */
export function updateBlock(blocks: readonly PageBlock[], id: string, next: PageBlock): PageBlock[] {
  return blocks.map((b) => (b.id === id && next.kind === b.kind ? { ...next, id } : b));
}

/** What is wrong with a layout, by block id. An empty map means it can be saved. */
export function blockProblems(doc: WeaveSpecDocument, blocks: readonly PageBlock[]): Map<string, string> {
  const out = new Map<string, string>();
  const seen = new Set<string>();
  for (const b of blocks) {
    if (seen.has(b.id)) out.set(b.id, "Two blocks share an id.");
    seen.add(b.id);
    const shape = PageBlockSchema.safeParse(b);
    if (!shape.success) {
      const first = shape.error.issues[0];
      out.set(b.id, b.kind === "heading" || b.kind === "text" ? "Write the text (headings up to 120 characters, text up to 2000)." : `The block is incomplete${first ? `: ${first.path.join(".")} ${first.message}` : ""}.`);
      continue;
    }
    if (b.kind === "records" && !doc.entities.some((e) => e.id === b.entityId)) out.set(b.id, "Choose an entity that exists.");
    if (b.kind === "metric") {
      const p = widgetProblem(doc, b.widget);
      if (p) out.set(b.id, p);
    }
    if (b.kind === "approvals" && flowWorkflows(doc).length === 0) out.set(b.id, "The model has no approval workflow, so the queue would always be empty. Design a workflow first.");
  }
  if (blocks.length > MAX_PAGE_BLOCKS) out.set(blocks[MAX_PAGE_BLOCKS]?.id ?? "", `A page holds at most ${MAX_PAGE_BLOCKS} blocks.`);
  return out;
}

/** Blocks that show what the page shows now, as a starting point. A reports page starts from its metrics. */
export function seedBlocks(doc: WeaveSpecDocument, pageId: string): PageBlock[] {
  const full = completeConfig(doc);
  const page = full.appConfig?.pages.find((p) => p.id === pageId);
  if (!page) return [];
  if (page.blocks && page.blocks.length > 0) return structuredClone(page.blocks);
  const taken = takenIds(full, []);
  const heading = (text: string): PageBlock => ({ id: fresh(taken, "blk", `${pageId}:heading`), kind: "heading", text: text.slice(0, 120) });
  const width: BlockWidth = page.columns === 1 ? "full" : page.columns === 3 ? "third" : "half";
  const metrics = (): PageBlock[] => {
    const dash = full.dashboardDefinitions.find((d) => d.id === page.dashboardId) ?? full.dashboardDefinitions[0];
    return (dash?.widgets ?? []).map((w) => {
      const id = fresh(taken, "blk", `${pageId}:${w.id}`);
      return { id, kind: "metric" as const, width, widget: { ...structuredClone(w), id: fresh(taken, "wgt", id) } };
    });
  };
  switch (page.kind) {
    case "dashboard":
      return [heading(page.title), ...metrics()];
    case "reports":
      return [heading(page.title), ...metrics()];
    case "records":
      return page.entityId ? [{ id: fresh(taken, "blk", `${pageId}:records`), kind: "records", entityId: page.entityId, layout: page.layout ?? "table" }] : [heading(page.title)];
    case "approvals":
      return [{ id: fresh(taken, "blk", `${pageId}:approvals`), kind: "approvals" }];
    case "activity":
      return [{ id: fresh(taken, "blk", `${pageId}:activity`), kind: "activity" }];
    case "custom":
      return [heading(page.title)];
  }
}

/**
 * Stores a layout on a page of the draft. An empty list removes the layout, so the page shows its built-in view again
 * (a custom page then shows that it is empty). Refused when a block has a problem.
 */
export function saveLayout(doc: WeaveSpecDocument, pageId: string, blocks: readonly PageBlock[]): FlowEditResult {
  const full = completeConfig(doc);
  const config = structuredClone(full.appConfig as AppConfig);
  const i = config.pages.findIndex((p) => p.id === pageId);
  const page = config.pages[i];
  if (!page) return refuse("The page no longer exists.");
  const problems = blockProblems(full, blocks);
  if (problems.size > 0) return { ok: false, issues: [...problems.values()].map((message) => ({ code: "SCHEMA_VIOLATION", message })) };
  const next: AppPage = { ...page };
  if (blocks.length === 0) delete next.blocks;
  else next.blocks = structuredClone([...blocks]);
  config.pages[i] = next;
  return { ok: true, doc: { ...full, appConfig: config } };
}

// ---------- undo and redo of the working copy ----------

export interface LayoutHistory {
  past: PageBlock[][];
  present: PageBlock[];
  future: PageBlock[][];
}
export const MAX_UNDO = 50;

export const startHistory = (blocks: readonly PageBlock[]): LayoutHistory => ({ past: [], present: [...blocks], future: [] });

/** Records a new working copy. A change to the same content is not a step. */
export function pushHistory(h: LayoutHistory, next: PageBlock[]): LayoutHistory {
  if (JSON.stringify(next) === JSON.stringify(h.present)) return h;
  return { past: [...h.past, h.present].slice(-MAX_UNDO), present: next, future: [] };
}
export function undo(h: LayoutHistory): LayoutHistory {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] } : h;
}
export function redo(h: LayoutHistory): LayoutHistory {
  const next = h.future[0];
  return next ? { past: [...h.past, h.present], present: next, future: h.future.slice(1) } : h;
}
