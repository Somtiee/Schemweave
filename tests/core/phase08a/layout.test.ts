import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { blockProblems, duplicateBlock, insertBlock, moveBlock, newBlock, pushHistory, redo, removeBlock, saveLayout, seedBlocks, startHistory, takenIds, undo, updateBlock } from "../../../src/core/app/layout";
import { completeConfig, resolveApp } from "../../../src/core/app/resolve";
import { addPage, generateApp } from "../../../src/core/app/studio";
import { removeEntity, removeField } from "../../../src/core/schema/edit";
import { PAGE_BLOCK_KINDS, type PageBlock, type WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";
import { gateDocument } from "../../../src/storage/repositories/drafts";
import { venueDoc } from "../phase06/support";

const ok = (r: { ok: boolean; doc?: WeaveSpecDocument; issues?: unknown }): WeaveSpecDocument => {
  if (!r.ok || !r.doc) throw new Error(JSON.stringify(r.issues));
  return r.doc;
};
const errors = (doc: WeaveSpecDocument) => validate(doc).issues.filter((i) => i.severity === "error");
const generated = ok(generateApp(venueDoc()));
const pages = () => generated.appConfig!.pages;
const dashboardPage = () => pages().find((p) => p.kind === "dashboard")!;
const venue = () => generated.entities[0]!;

describe("page layouts in the WeaveSpec", () => {
  it("a document without layouts serializes exactly as before: no blocks key appears", () => {
    expect(serializeWeaveSpec(generated)).not.toContain('"blocks"');
    expect(errors(generated)).toEqual([]);
  });

  it("starts from what a dashboard page shows now, saves, and the resolved application renders the blocks", () => {
    const page = dashboardPage();
    const blocks = seedBlocks(generated, page.id);
    const widgets = generated.dashboardDefinitions.find((d) => d.id === page.dashboardId)!.widgets;
    expect(blocks[0]).toMatchObject({ kind: "heading", text: page.title });
    expect(blocks.slice(1).map((b) => (b.kind === "metric" ? b.widget.kind : b.kind))).toEqual(widgets.map((w) => w.kind));
    const saved = ok(saveLayout(generated, page.id, blocks));
    const gate = gateDocument(saved);
    expect(gate.ok).toBe(true);
    const rp = resolveApp(saved).pages.find((p) => p.page.id === page.id)!;
    expect(rp.page.blocks?.map((b) => b.id)).toEqual(blocks.map((b) => b.id));
    expect(serializeWeaveSpec(saved)).toContain('"blocks"');
  });

  it("an empty layout removes the blocks, so the page shows its built-in view again", () => {
    const page = dashboardPage();
    const saved = ok(saveLayout(generated, page.id, seedBlocks(generated, page.id)));
    const cleared = ok(saveLayout(saved, page.id, []));
    expect(cleared.appConfig!.pages.find((p) => p.id === page.id)!.blocks).toBeUndefined();
  });

  it("a custom page holds only blocks and validates like any page", () => {
    const withPage = addPage(generated, { kind: "custom", title: "Front desk" });
    if (!withPage.ok) throw new Error("add");
    const id = withPage.id as string;
    const taken = takenIds(withPage.doc, []);
    const blocks = [newBlock(withPage.doc, "heading", taken, "a"), newBlock(withPage.doc, "records", taken, "b"), newBlock(withPage.doc, "metric", taken, "c")];
    const saved = ok(saveLayout(withPage.doc, id, blocks));
    expect(errors(saved)).toEqual([]);
    expect(saved.appConfig!.pages.find((p) => p.id === id)).toMatchObject({ kind: "custom", blocks: [{ kind: "heading" }, { kind: "records", entityId: venue().id }, { kind: "metric" }] });
  });
});

describe("refusals: an invalid layout is never stored", () => {
  it("names the problem of each block: missing text, unknown entity, a metric without the field it needs", () => {
    const taken = takenIds(generated, []);
    const heading = { ...newBlock(generated, "heading", taken, "h"), text: "" } as PageBlock;
    const records = { ...newBlock(generated, "records", taken, "r"), entityId: "ent-ghost" } as PageBlock;
    const metric = newBlock(generated, "metric", taken, "m");
    if (metric.kind !== "metric") throw new Error("kind");
    const due = { ...metric, widget: { ...metric.widget, kind: "dueDates" as const } };
    const problems = blockProblems(generated, [heading, records, due]);
    expect(problems.get(heading.id)).toMatch(/Write the text/);
    expect(problems.get(records.id)).toBe("Choose an entity that exists.");
    expect(problems.get(due.id)).toMatch(/date field/);
    expect(saveLayout(generated, dashboardPage().id, [heading])).toMatchObject({ ok: false });
    expect(saveLayout(generated, "page-ghost", [])).toMatchObject({ ok: false, issues: [{ message: "The page no longer exists." }] });
  });

  it("the validator reports a duplicate block id and a block that points at a missing entity", () => {
    const page = dashboardPage();
    const blocks = seedBlocks(generated, page.id);
    const saved = ok(saveLayout(generated, page.id, blocks));
    const dup = structuredClone(saved);
    const p = dup.appConfig!.pages.find((x) => x.id === page.id)!;
    p.blocks = [...p.blocks!, { ...p.blocks![0]! }];
    expect(errors(dup).map((i) => i.code)).toContain("DUPLICATE_ID");
    const dangling = structuredClone(saved);
    dangling.appConfig!.pages.find((x) => x.id === page.id)!.blocks!.push({ id: "blk-x", kind: "records", entityId: "ent-ghost" });
    expect(errors(dangling)).toContainEqual(expect.objectContaining({ code: "DANGLING_REFERENCE", path: expect.stringMatching(/blocks\[\d+\]\.entityId$/) }));
  });
});

describe("schema edits keep layouts valid", () => {
  it("removing a field drops the metric blocks that used it; removing an entity drops its record and metric blocks", () => {
    const withPage = addPage(generated, { kind: "custom", title: "Board" });
    if (!withPage.ok) throw new Error("add");
    const id = withPage.id as string;
    const capacity = venue().fields.find((f) => f.name === "Capacity")!;
    const name = venue().fields.find((f) => f.name === "Name")!;
    const taken = takenIds(withPage.doc, []);
    const metric = newBlock(withPage.doc, "metric", taken, "m");
    if (metric.kind !== "metric") throw new Error("kind");
    const grouped: PageBlock = { ...metric, widget: { ...metric.widget, kind: "groupedTotal", fieldId: capacity.id, groupFieldId: name.id, aggregate: "sum" } };
    const blocks = [newBlock(withPage.doc, "heading", taken, "h"), grouped, newBlock(withPage.doc, "records", taken, "r")];
    const saved = ok(saveLayout(withPage.doc, id, blocks));
    const noField = removeField(saved, venue().id, capacity.id);
    if (!noField.ok) throw new Error(JSON.stringify(noField.issues));
    expect(noField.doc.appConfig!.pages.find((p) => p.id === id)!.blocks!.map((b) => b.kind)).toEqual(["heading", "records"]);
    expect(noField.notes.join(" ")).toMatch(/page layout metric/);
    expect(errors(noField.doc).filter((i) => i.path.includes("blocks"))).toEqual([]);
    const noEntity = removeEntity(saved, venue().id);
    if (!noEntity.ok) throw new Error(JSON.stringify(noEntity.issues));
    expect(noEntity.doc.appConfig!.pages.find((p) => p.id === id)!.blocks!.map((b) => b.kind)).toEqual(["heading"]);
    expect(errors(noEntity.doc).filter((i) => i.path.includes("blocks"))).toEqual([]);
  });
});

describe("builder operations", () => {
  const full = completeConfig(generated);
  const op = fc.oneof(
    fc.record({ t: fc.constant("add" as const), kind: fc.constantFrom(...PAGE_BLOCK_KINDS.filter((k) => k !== "approvals")), at: fc.nat(12) }),
    fc.record({ t: fc.constant("move" as const), i: fc.nat(12), to: fc.nat(12) }),
    fc.record({ t: fc.constant("dup" as const), i: fc.nat(12) }),
    fc.record({ t: fc.constant("del" as const), i: fc.nat(12) }),
    fc.record({ t: fc.constant("width" as const), i: fc.nat(12), w: fc.constantFrom("full" as const, "half" as const, "third" as const, "twoThirds" as const) }),
  );

  it("property: any sequence of palette drops, moves, duplicates, deletes and width changes keeps ids unique, and the saved draft passes the validator", () => {
    const page = dashboardPage();
    fc.assert(
      fc.property(fc.array(op, { maxLength: 25 }), (ops) => {
        let blocks: PageBlock[] = [];
        let n = 0;
        for (const o of ops) {
          const at = (i: number) => blocks[i % Math.max(blocks.length, 1)];
          if (o.t === "add") blocks = insertBlock(blocks, newBlock(full, o.kind, takenIds(full, blocks), `p:${n++}`), o.at);
          else if (o.t === "move" && at(o.i)) blocks = moveBlock(blocks, at(o.i)!.id, o.to);
          else if (o.t === "dup" && at(o.i)) blocks = duplicateBlock(blocks, at(o.i)!.id, takenIds(full, blocks));
          else if (o.t === "del" && at(o.i)) blocks = removeBlock(blocks, at(o.i)!.id);
          else if (o.t === "width" && at(o.i)) blocks = updateBlock(blocks, at(o.i)!.id, { ...at(o.i)!, width: o.w });
          if (blocks.length > 40) blocks = blocks.slice(0, 40);
        }
        const ids = blocks.flatMap((b) => (b.kind === "metric" ? [b.id, b.widget.id] : [b.id]));
        expect(new Set(ids).size).toBe(ids.length);
        const saved = saveLayout(generated, page.id, blocks);
        expect(saved.ok).toBe(true);
        if (saved.ok) expect(errors(saved.doc)).toEqual([]);
      }),
      { numRuns: 60 },
    );
  });

  it("moves to an exact position, ignores unknown ids, and a duplicate lands right after its original", () => {
    const taken = takenIds(full, []);
    const [a, b, c] = ["heading", "text", "activity"].map((k, i) => newBlock(full, k as PageBlock["kind"], taken, String(i))) as [PageBlock, PageBlock, PageBlock];
    const list = [a, b, c];
    expect(moveBlock(list, c.id, 0).map((x) => x.id)).toEqual([c.id, a.id, b.id]);
    expect(moveBlock(list, a.id, 99).map((x) => x.id)).toEqual([b.id, c.id, a.id]);
    expect(moveBlock(list, "nope", 0)).toEqual(list);
    const dup = duplicateBlock(list, a.id, takenIds(full, list));
    expect(dup).toHaveLength(4);
    expect(dup[1]).toMatchObject({ kind: "heading", text: (a as { text: string }).text });
    expect(dup[1]!.id).not.toBe(a.id);
    expect(updateBlock(list, a.id, { ...b, id: a.id })).toEqual(list);
  });

  it("undo and redo walk the working copy back and forth; a new change clears the redo steps", () => {
    const taken = takenIds(full, []);
    const a = newBlock(full, "heading", taken, "u1");
    const b = newBlock(full, "text", taken, "u2");
    let h = startHistory([]);
    h = pushHistory(h, [a]);
    h = pushHistory(h, [a, b]);
    expect(pushHistory(h, [a, b])).toBe(h);
    h = undo(h);
    expect(h.present).toEqual([a]);
    h = undo(h);
    expect(h.present).toEqual([]);
    expect(undo(h)).toBe(h);
    h = redo(h);
    expect(h.present).toEqual([a]);
    h = pushHistory(h, [b]);
    expect(h.future).toEqual([]);
    expect(redo(h)).toBe(h);
  });
});
