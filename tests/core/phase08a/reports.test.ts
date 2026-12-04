import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { RecordRow } from "../../../src/core/app/records";
import { buildApplication, type FactoryResult } from "../../../src/core/demo/factory";
import { seedRecords, type SeedSource } from "../../../src/core/demo/seed";
import { importFile } from "../../../src/core/fusion/engine";
import { computeReport, deleteLayout, duplicateLayout, moveSection, newLayout, saveLayout, starterLayouts, tableCsv, type TableResult } from "../../../src/core/insights/reports";
import type { InsightsContext } from "../../../src/core/insights/widgets";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import type { ReportLayout, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";
import { DEMOS, initialFiles } from "../../../src/lib/demos/catalog";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const NOW = "2026-06-01T09:00:00.000Z";
let doc: WeaveSpecDocument;
let records: RecordRow[];
const built = new Map<string, WeaveSpecDocument>();

beforeAll(async () => {
  for (const demo of DEMOS) {
    const files = initialFiles(demo).map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", demo.id, f.fileName))) }));
    const r: FactoryResult = await buildApplication(files, { name: demo.title, now: NOW, importFile, acceptDocumentTables: true, approveRules: "all", acknowledgeCritical: true, manualRules: demo.preload.manualRules, workflowEntity: demo.preload.workflowEntity });
    if (!r.ok) throw new Error(demo.id);
    built.set(demo.id, r.doc);
    if (demo.id === "procurement") {
      doc = r.doc;
      const sources: SeedSource[] = [];
      for (const rev of r.doc.documentRevisions) {
        const meta = r.doc.importedDocuments.find((d) => d.id === rev.importedDocumentId);
        const f = files.find((x) => x.fileName === meta?.fileName);
        const read = f ? await importFile(f.fileName, f.bytes) : null;
        if (read?.ok) sources.push({ revisionId: rev.id, document: read.document });
      }
      records = seedRecords(r.doc, sources, NOW).records.map((x, i) => ({ id: `r${i}`, entityId: x.entityId, fields: x.fields, createdAt: NOW }));
    }
  }
}, 300_000);

const ctx = (rows = records): InsightsContext => ({ doc, data: { records: rows, instances: [], audit: [] }, range: {}, tzOffsetMinutes: 0, today: "2026-06-01" });

describe("saved report layouts", () => {
  it("gives every demo application two configurable starting layouts, and each passes validation", () => {
    for (const [id, d] of built) {
      expect(d.reportLayouts?.map((l) => l.name), id).toHaveLength(2);
      expect(d.reportLayouts?.[0]?.name).toBe("Overview");
      expect(validate(d).valid, id).toBe(true);
    }
  });

  it("computes the register table from the real seeded records, sorted by its key", () => {
    const register = doc.reportLayouts!.find((l) => l.name.endsWith("register"))!;
    const out = computeReport(register, ctx());
    const t = out.find((r) => r.kind === "table") as TableResult;
    expect(t.total).toBeGreaterThan(0);
    const keys = t.groups[0]!.rows.map((r) => r[0]);
    expect(keys).toEqual([...keys].sort());
  });

  it("filters, groups and sorts a record table, and the numbers follow the records", () => {
    const budget = doc.entities.find((e) => e.name === "DepartmentBudget")!;
    const f = (n: string) => budget.fields.find((x) => x.name === n)!.id;
    const layout: ReportLayout = { id: "rpt-b", name: "Budgets", sections: [{ id: "s1", kind: "table", entityId: budget.id, columns: [f("Cost Center"), f("Department"), f("Remaining")], filters: [{ fieldId: f("Remaining"), op: "gte", value: "100000" }], sort: { fieldId: f("Remaining"), direction: "desc" } }] };
    const t = computeReport(layout, ctx())[0] as TableResult;
    expect(t.groups[0]!.rows.map((r) => r[0])).toEqual(["CC-100", "CC-200", "CC-600", "CC-300"]);
    const grouped = computeReport({ ...layout, sections: [{ ...(layout.sections[0] as Extract<ReportLayout["sections"][number], { kind: "table" }>), filters: [], groupBy: f("Department"), sort: undefined }] }, ctx())[0] as TableResult;
    expect(grouped.groups.map((g) => g.label)).toEqual(["Facilities", "Logistics", "Marketing", "Operations", "Research", "Training"]);
    expect(tableCsv(grouped).header[0]).toBe("Group");
    // A record changes: the same layout gives the new figure.
    const changed = records.map((r) => (r.entityId === budget.id && r.fields["Cost Center"] === "CC-400" ? { ...r, fields: { ...r.fields, Remaining: "900000" } } : r));
    expect(((computeReport(layout, ctx(changed))[0] as TableResult).groups[0]!.rows[0] ?? [])[0]).toBe("CC-400");
  });

  it("applies the layout's date range to the records it counts", () => {
    const budget = doc.entities.find((e) => e.name === "DepartmentBudget")!;
    const layout: ReportLayout = { id: "rpt-r", name: "Recent", range: { days: 7 }, sections: [{ id: "m", kind: "metric", widget: { id: "w", kind: "recordCount", entityId: budget.id } }] };
    const value = (rows: RecordRow[]) => { const r = computeReport(layout, ctx(rows))[0]; return r?.kind === "metric" && r.result.kind === "number" ? r.result.value : "?"; };
    expect(value(records.filter((r) => r.entityId === budget.id))).toBe("6");
    expect(value(records.filter((r) => r.entityId === budget.id).map((r) => ({ ...r, createdAt: "2026-01-01T00:00:00.000Z" })))).toBe("0");
  });

  it("creates, renames, duplicates, reorders and deletes layouts, refusing duplicates and broken columns", () => {
    let d = { ...doc, reportLayouts: [] };
    const a = saveLayout(d, newLayout(d, "Monthly", "x"));
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    d = a.doc as never;
    expect(saveLayout(d, newLayout(d, "monthly", "y"))).toMatchObject({ ok: false });
    const dup = duplicateLayout(d, a.reportId, "z");
    expect(dup.ok && dup.doc.reportLayouts?.map((l) => l.name)).toEqual(["Monthly", "Monthly copy"]);
    const layout: ReportLayout = { ...(d.reportLayouts![0] as ReportLayout), sections: [{ id: "t1", kind: "text", text: "One" }, { id: "t2", kind: "text", text: "Two" }] };
    expect(moveSection(layout, "t2", -1).sections.map((s) => s.id)).toEqual(["t2", "t1"]);
    expect(saveLayout(d, { ...layout, sections: [{ id: "bad", kind: "table", entityId: doc.entities[0]!.id, columns: ["no-such-field"] }] })).toMatchObject({ ok: false });
    const removed = deleteLayout(d, a.reportId);
    expect(removed.ok && removed.doc.reportLayouts).toBeUndefined();
  });

  it("serializes with the model and survives a round trip; a model without reports serializes as before", () => {
    const text = serializeWeaveSpec(doc);
    expect(text).toContain('"reportLayouts"');
    expect(serializeWeaveSpec(parseWeaveSpec(text).document as WeaveSpecDocument)).toBe(text);
    const { reportLayouts: _r, ...without } = doc;
    void _r;
    expect(serializeWeaveSpec(without as WeaveSpecDocument)).not.toContain("reportLayouts");
    expect(starterLayouts({ ...doc, entities: [] })).toEqual([]);
  });
});
