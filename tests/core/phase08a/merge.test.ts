import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApplication } from "../../../src/core/demo/factory";
import { importFile } from "../../../src/core/fusion/engine";
import { addField, renameField, updateField } from "../../../src/core/schema/edit";
import { applyMerge, planMerge } from "../../../src/core/sync/merge";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { DEMOS, initialFiles } from "../../../src/lib/demos/catalog";

const ROOT = path.resolve(__dirname, "..", "..", "..");
let base: WeaveSpecDocument;

beforeAll(async () => {
  const demo = DEMOS.find((d) => d.id === "procurement")!;
  const files = initialFiles(demo).map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", demo.id, f.fileName))) }));
  const r = await buildApplication(files, { name: demo.title, now: "2026-06-01T09:00:00.000Z", importFile, acceptDocumentTables: true, approveRules: "all", acknowledgeCritical: true, manualRules: demo.preload.manualRules, workflowEntity: demo.preload.workflowEntity });
  if (!r.ok) throw new Error("build");
  base = r.doc;
}, 300_000);

const ok = (r: { ok: boolean; doc?: WeaveSpecDocument; issues?: unknown }): WeaveSpecDocument => {
  if (!r.ok || !r.doc) throw new Error(JSON.stringify(r.issues));
  return r.doc;
};
const supplier = () => base.entities.find((e) => e.name === "Supplier")!;
const director = () => base.businessRules.find((r) => r.expression.includes("500000"))!;
const withRule = (doc: WeaveSpecDocument, id: string, expression: string): WeaveSpecDocument => ({ ...doc, businessRules: doc.businessRules.map((r) => (r.id === id ? { ...r, expression } : r)) });

describe("three-way configuration merge", () => {
  it("merges independent changes on both sides without asking", () => {
    const current = ok(addField(base, supplier().id, "Contact Email"));
    const incoming = withRule(ok(addField(base, supplier().id, "Rating")), director().id, "amount > 600000");
    const { plan } = planMerge(base, current, incoming);
    expect(plan.conflicts).toEqual([]);
    const out = applyMerge(base, current, incoming, {});
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.doc.entities.find((e) => e.id === supplier().id)!.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["Contact Email", "Rating"]));
    expect(out.doc.businessRules.find((r) => r.id === director().id)?.expression).toBe("amount > 600000");
    expect(out.plan.automatic.some((a) => a.kind === "rule" && a.from === "incoming")).toBe(true);
  });

  it("never settles two different policies by itself: the same rule changed both ways is a conflict", () => {
    const current = withRule(base, director().id, "amount > 750000");
    const incoming = withRule(base, director().id, "amount > 1000000");
    const { plan } = planMerge(base, current, incoming);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({ kind: "rule", current: "changed", incoming: "changed" });
    expect(applyMerge(base, current, incoming, {})).toMatchObject({ ok: false, reason: "UNRESOLVED" });
    const id = plan.conflicts[0]!.id;
    const mine = applyMerge(base, current, incoming, { [id]: { take: "current" } });
    const theirs = applyMerge(base, current, incoming, { [id]: { take: "incoming" } });
    const manual = applyMerge(base, current, incoming, { [id]: { take: "manual", value: { ...director(), expression: "amount > 900000" } } });
    expect(mine.ok && mine.doc.businessRules.find((r) => r.id === director().id)?.expression).toBe("amount > 750000");
    expect(theirs.ok && theirs.doc.businessRules.find((r) => r.id === director().id)?.expression).toBe("amount > 1000000");
    expect(manual.ok && manual.doc.businessRules.find((r) => r.id === director().id)?.expression).toBe("amount > 900000");
  });

  it("treats a change on one side and a deletion on the other as a conflict, and takes a deletion made on one side only", () => {
    const field = supplier().fields.find((f) => f.name === "Country")!;
    const renamed = ok(renameField(base, supplier().id, field.id, "Country Code"));
    const withoutRule = { ...base, businessRules: base.businessRules.filter((r) => r.id !== director().id) };
    const conflict = planMerge(base, withRule(base, director().id, "amount > 1"), withoutRule).plan;
    expect(conflict.conflicts[0]).toMatchObject({ kind: "rule", current: "changed", incoming: "deleted" });
    const clean = applyMerge(base, renamed, withoutRule, {});
    expect(clean.ok).toBe(true);
    if (!clean.ok) return;
    expect(clean.doc.businessRules.some((r) => r.id === director().id)).toBe(false);
    expect(clean.doc.entities.find((e) => e.id === supplier().id)!.fields.find((f) => f.id === field.id)?.name).toBe("Country Code");
  });

  it("keeps stable identifiers and every document reference of both sides", () => {
    const incoming = { ...base, importedDocuments: [...base.importedDocuments, { ...base.importedDocuments[0]!, id: "doc-from-elsewhere", fileName: "Extra.csv" }] };
    const out = applyMerge(base, base, incoming, {});
    expect(out.ok && out.doc.importedDocuments.map((d) => d.id)).toEqual([...base.importedDocuments.map((d) => d.id), "doc-from-elsewhere"]);
    expect(out.ok && out.doc.entities.map((e) => e.id)).toEqual(base.entities.map((e) => e.id));
  });

  it("refuses a merge whose result is not a valid configuration, and names the problem", () => {
    const f = supplier().fields.find((x) => x.name === "Country")!;
    const current = ok(updateField(base, supplier().id, f.id, { fieldType: "integer" }));
    const incoming = ok(updateField(base, supplier().id, f.id, { fieldType: "date" }));
    const { plan } = planMerge(base, current, incoming);
    const id = plan.conflicts[0]!.id;
    const bad = applyMerge(base, current, incoming, { [id]: { take: "manual", value: { ...f, fieldType: "not-a-type" } } });
    expect(bad).toMatchObject({ ok: false, reason: "INVALID" });
  });

  it("is deterministic and leaves its inputs unchanged", () => {
    const current = ok(addField(base, supplier().id, "A"));
    const incoming = ok(addField(base, supplier().id, "B"));
    const before = JSON.stringify([base, current, incoming]);
    const a = applyMerge(base, current, incoming, {});
    const b = applyMerge(base, current, incoming, {});
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify([base, current, incoming])).toBe(before);
  });
});
