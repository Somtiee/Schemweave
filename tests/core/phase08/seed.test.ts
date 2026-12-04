import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { valueToText } from "../../../src/core/app/records";
import { buildApplication, type DemoSourceFile, type FactoryResult } from "../../../src/core/demo/factory";
import { seedRecords, type SeedReport, type SeedSource } from "../../../src/core/demo/seed";
import { importFile } from "../../../src/core/fusion/engine";
import { crossSimulate } from "../../../src/core/sync/crossSim";
import { DEMOS, initialFiles, type DemoDescription } from "../../../src/lib/demos/catalog";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const NOW = "2026-06-01T09:00:00.000Z";

/** Builds a demo and reads its files again, the way the gallery does, so the seed sees real revision ids. */
async function buildAndSeed(demo: DemoDescription): Promise<{ built: Extract<FactoryResult, { ok: true }>; seed: SeedReport }> {
  const files: DemoSourceFile[] = initialFiles(demo).map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", demo.id, f.fileName))) }));
  const built = await buildApplication(files, {
    name: demo.title,
    now: NOW,
    importFile,
    acceptDocumentTables: demo.preload.acceptDocumentTables,
    approveRules: demo.preload.approveRules,
    acknowledgeCritical: demo.preload.acknowledgeCritical,
    manualRules: demo.preload.manualRules,
    workflowEntity: demo.preload.workflowEntity,
  });
  if (!built.ok) throw new Error(`${demo.id}: ${JSON.stringify(built.issues)}`);
  const sources: SeedSource[] = [];
  for (const rev of built.doc.documentRevisions) {
    const meta = built.doc.importedDocuments.find((d) => d.id === rev.importedDocumentId);
    const file = files.find((f) => f.fileName === meta?.fileName);
    if (!file) continue;
    const read = await importFile(file.fileName, file.bytes);
    if (read.ok) sources.push({ revisionId: rev.id, document: read.document });
  }
  return { built, seed: seedRecords(built.doc, sources, NOW) };
}

const results = new Map<string, Awaited<ReturnType<typeof buildAndSeed>>>();
beforeAll(async () => {
  for (const demo of DEMOS) results.set(demo.id, await buildAndSeed(demo));
}, 600_000);

describe("starting records of the demos, read from the data tables of their files", () => {
  const EXPECTED: Record<string, Record<string, number>> = {
    inventory: { Product: 6, Supplier: 5 },
    leave: { Employee: 5 },
    procurement: { Supplier: 4, DepartmentBudget: 6 },
    assets: { Asset: 4 },
  };

  for (const [id, counts] of Object.entries(EXPECTED)) {
    it(`${id}: stores one record per row of each data table, and skips none`, () => {
      const r = results.get(id);
      expect(r?.seed.skipped, JSON.stringify(r?.seed.skipped)).toEqual([]);
      for (const [entity, n] of Object.entries(counts)) expect(r?.seed.perEntity[entity], `${id} ${entity}`).toBe(n);
    });
  }

  it("never seeds an entity that has a workflow, or a table that came from a document", () => {
    for (const demo of DEMOS) {
      const r = results.get(demo.id);
      if (!r) continue;
      const withWorkflow = new Set(r.built.doc.workflows.flatMap((w) => (w.entityId ? [w.entityId] : [])));
      for (const rec of r.seed.records) expect(withWorkflow.has(rec.entityId), `${demo.id} seeded a workflow entity`).toBe(false);
    }
    // Transcripts has one spreadsheet whose entity carries the workflow, and a staff table that sits inside a document.
    expect(results.get("transcripts")?.seed.records).toEqual([]);
  });

  it("loads history as it is: assets past their 90 day inspection are stored and reported, not dropped", () => {
    const r = results.get("assets");
    expect(r?.seed.perEntity.Asset).toBe(4);
    expect(r?.seed.skipped).toEqual([]);
    // IT-0102 (last service 2026-02-10) and IT-0103 (2026-01-12) are more than 90 days before the build date.
    expect(r?.seed.outsideRules.map((x) => x.row)).toEqual([3, 4]);
    expect(r?.seed.outsideRules[0]?.message).toContain("90 days");
  });

  it("keeps real values: the CC-100 budget is the exact amount from DepartmentBudgets.csv", () => {
    const r = results.get("procurement");
    const budget = r?.built.doc.entities.find((e) => e.name === "DepartmentBudget");
    const cc100 = r?.seed.records.find((x) => x.entityId === budget?.id && valueToText(x.fields["Cost Center"]) === "CC-100");
    // The application stores a decimal in its canonical form, with no trailing zeros, as exact text and never as a float.
    expect(valueToText(cc100?.fields.Remaining)).toBe("800000");
    expect(typeof cc100?.fields.Remaining).toBe("string");
  });

  it("the stored budget rows let the real engine route a 750,000 request to the budget, not stop at it", () => {
    const r = results.get("procurement");
    if (!r) throw new Error("procurement missing");
    const doc = r.built.doc;
    const workflow = doc.workflows.find((w) => w.entityId !== undefined);
    const budget = doc.entities.find((e) => e.name === "DepartmentBudget");
    const linked = { [budget?.id ?? ""]: r.seed.records.filter((x) => x.entityId === budget?.id).map((x) => Object.fromEntries(Object.entries(x.fields).map(([k, v]) => [k, valueToText(v)]))) };
    const run = crossSimulate(doc, doc, { workflowId: workflow?.id ?? "", values: { Description: "Synthetic purchase", "Cost Center": "CC-100", Amount: "750000" }, linked, now: "2026-06-01" });
    expect(run.a.run.finalStatus).toBe("completed");
    expect(run.approvalsA.map((a) => a.role?.toLowerCase())).toEqual(["supervisor", "finance", "director"]);

    // With no stored budget row the same request cannot pass the budget check. This is what the browser showed before seeding.
    const none = crossSimulate(doc, doc, { workflowId: workflow?.id ?? "", values: { Description: "Synthetic purchase", "Cost Center": "CC-100", Amount: "750000" }, linked: {}, now: "2026-06-01" });
    expect(none.a.run.finalStatus).not.toBe("completed");
  });
});
