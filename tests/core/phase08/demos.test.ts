import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApplication, type DemoSourceFile, type FactoryResult } from "../../../src/core/demo/factory";
import { importFile } from "../../../src/core/fusion/engine";
import { stableId } from "../../../src/core/schema/ids";
import { importRecords, addImportToDraft } from "../../../src/core/fusion/weavespec";
import { buildProposal, evaluateProposal, type RevisionProposal } from "../../../src/core/sync/proposal";
import { crossSimulate } from "../../../src/core/sync/crossSim";
import { preflight } from "../../../src/core/deploy/preflight";
import { DEMOS, initialFiles, type DemoDescription } from "../../../src/lib/demos/catalog";
import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../../../src/core/weavespec/schema";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const NOW = "2026-06-01T09:00:00.000Z";
const bytesOf = (file: string) => new Uint8Array(readFileSync(file));

async function buildDemo(demo: DemoDescription): Promise<FactoryResult> {
  const files: DemoSourceFile[] = initialFiles(demo).map((f) => ({ fileName: f.fileName, bytes: bytesOf(path.join(ROOT, "public", "demo", demo.id, f.fileName)) }));
  return buildApplication(files, {
    name: demo.title,
    now: NOW,
    importFile,
    acceptDocumentTables: demo.preload.acceptDocumentTables,
    approveRules: demo.preload.approveRules,
    acknowledgeCritical: demo.preload.acknowledgeCritical,
    manualRules: demo.preload.manualRules,
    workflowEntity: demo.preload.workflowEntity,
  });
}

const built = new Map<string, FactoryResult>();
beforeAll(async () => {
  for (const demo of DEMOS) built.set(demo.id, await buildDemo(demo));
}, 600_000);

describe("the five demo applications, built by the generic factory", () => {
  it("ships every source file in public/demo, and each one is a real, non-empty file", () => {
    for (const demo of DEMOS) {
      for (const f of demo.files) {
        const bytes = readFileSync(path.join(ROOT, "public", "demo", demo.id, f.fileName));
        expect(bytes.byteLength, `${demo.id}/${f.fileName}`).toBeGreaterThan(100);
      }
    }
  });

  for (const demo of DEMOS) {
    it(`${demo.title}: builds with no error, a valid model, accepted entities, approved rules and a workflow`, () => {
      const r = built.get(demo.id);
      expect(r, demo.id).toBeDefined();
      if (!r) return;
      expect(r.ok, JSON.stringify(r.ok ? [] : r.issues)).toBe(true);
      if (!r.ok) return;
      expect(r.report.entities.length).toBeGreaterThanOrEqual(2);
      expect(r.report.rules.approved).toBeGreaterThan(0);
      expect(r.report.workflow, "a workflow").not.toBeNull();
      expect(r.report.workflow?.states ?? 0).toBeGreaterThan(3);
      expect(r.doc.workflows.some((w) => w.entityId !== undefined)).toBe(true);
      // The generated configuration passes the same checks publication runs.
      expect(WeaveSpecDocumentSchema.safeParse(r.doc).success).toBe(true);
      expect(preflight(r.doc).errors, JSON.stringify(preflight(r.doc).issues.filter((i) => i.severity === "error"))).toBe(0);
    });
  }

  it("keeps a statement the rule patterns cannot read in the review queue, and says so", () => {
    const r = built.get("inventory");
    expect(r?.ok && r.report.queue.length).toBeGreaterThan(0);
    expect(r?.ok && r.report.queue.every((q) => q.sourceText.length > 0)).toBe(true);
  });

  it("the leave demo writes its balance rule from a statement, and the rule names the employee's balance", () => {
    const r = built.get("leave");
    expect(r?.ok).toBe(true);
    if (!r?.ok) return;
    const rule = r.doc.businessRules.find((x) => x.expression.includes("employee.annualLeaveBalance"));
    expect(rule?.status).toBe("approved");
    expect(rule?.details?.sourceText).toContain("annual leave balance of the employee");
    expect(r.doc.entities.find((e) => e.name === "LeaveApplication")?.fields.some((f) => f.foreignKey)).toBe(true);
  });
});

/* ---------- the flagship: the same 750,000 request under two procurement policies ---------- */

describe("demo D: a 750,000 request follows different approval routes under policy v1 and v2", () => {
  let base: WeaveSpecDocument;
  let proposal: RevisionProposal;
  let revised: WeaveSpecDocument;
  let budgetEntityId = "";
  let director = "";

  beforeAll(async () => {
    const r = built.get("procurement");
    if (!r?.ok) throw new Error("procurement did not build");
    const v1Name = "ProcurementPolicy-v1.pdf";
    const v2Name = "ProcurementPolicy-v2.pdf";
    const v1Bytes = bytesOf(path.join(ROOT, "public", "demo", "procurement", v1Name));
    const v2Bytes = bytesOf(path.join(ROOT, "public", "demo", "procurement", v2Name));
    const v1 = await importFile(v1Name, v1Bytes);
    const v2 = await importFile(v2Name, v2Bytes);
    if (!v1.ok || !v2.ok) throw new Error("policy did not import");
    const docId = stableId("doc", v1Name);
    const oldRevisionId = stableId("rev", v1Name, v1.document.contentHash);
    const newRevisionId = stableId("rev", "policy-v2", v2.document.contentHash);
    base = addImportToDraft(r.doc, importRecords(v2.document, { importedDocumentId: docId, revisionId: newRevisionId, newDocument: false }, NOW), []);
    budgetEntityId = base.entities.find((e) => e.name === "DepartmentBudget")?.id ?? "";
    director = base.roles.find((x) => x.name.toLowerCase() === "director")?.id ?? "";
    proposal = buildProposal({ base, importedDocumentId: docId, oldSide: { revisionId: oldRevisionId, fileName: v1Name, document: v1.document }, newSide: { revisionId: newRevisionId, fileName: v2Name, document: v2.document }, now: NOW });
    const changed = proposal.rules.find((x) => x.kind === "changed");
    if (!changed) throw new Error("the director threshold did not change");
    revised = evaluateProposal(base, proposal, { rules: { [changed.id]: { accept: true, acknowledgeCritical: true } }, schema: {} }, {}, { records: [], instances: [] }, { actor: "demo", now: NOW }).proposed.doc;
    expect(director).not.toBe("");
  });

  it("the revision changes exactly the director threshold, from 500000 to 1000000", () => {
    const changed = proposal.rules.filter((x) => x.kind === "changed");
    expect(changed).toHaveLength(1);
    expect(changed[0]?.oldRule?.details?.value).toBe("500000");
    expect(changed[0]?.newRule?.details?.value).toBe("1000000");
  });

  it("under version 1 a 750,000 request needs supervisor, finance and director; under version 2 only supervisor and finance", () => {
    const linked = { [budgetEntityId]: [{ id: "cc-100", "Cost Center": "CC-100", Department: "Operations", Remaining: "800000.00" }] };
    const input = { workflowId: built.get("procurement")?.ok ? (built.get("procurement") as Extract<FactoryResult, { ok: true }>).doc.workflows.find((w) => w.entityId !== undefined)!.id : "", values: { Description: "Synthetic purchase", "Cost Center": "CC-100", Amount: "750000" }, linked, now: "2026-06-01" };
    const r = crossSimulate(base, revised, input);
    expect(r.issues).toEqual([]);
    expect(r.a.run.finalStatus).toBe("completed");
    expect(r.b.run.finalStatus).toBe("completed");
    expect(r.approvalsA.map((a) => a.role?.toLowerCase())).toEqual(["supervisor", "finance", "director"]);
    expect(r.approvalsB.map((a) => a.role?.toLowerCase())).toEqual(["supervisor", "finance"]);
    expect(r.changed).toBe(true);
    const rule = r.ruleDifferences.find((d) => d.expressionA?.includes("500000") || d.expressionB?.includes("1000000"));
    expect(rule).toBeDefined();
  });

  it("a request over the remaining budget is refused by the budget rule, under either version", () => {
    const linked = { [budgetEntityId]: [{ id: "cc-500", "Cost Center": "CC-500", Department: "Logistics", Remaining: "1000.00" }] };
    const workflowId = (base.workflows.find((w) => w.entityId !== undefined) as WeaveSpecDocument["workflows"][number]).id;
    const r = crossSimulate(base, revised, { workflowId, values: { Description: "Pallet racks", "Cost Center": "CC-500", Amount: "1500" }, linked, now: "2026-06-01" });
    expect(r.a.run.finalStatus).not.toBe("completed");
    expect(r.b.run.finalStatus).not.toBe("completed");
  });
});

// Keep the type import used even when the schema check above is the only consumer.
export type { RevisionProposal };
