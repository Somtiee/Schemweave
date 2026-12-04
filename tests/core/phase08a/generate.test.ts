import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { valueToText } from "../../../src/core/app/records";
import { buildApplication, type DemoSourceFile, type FactoryResult } from "../../../src/core/demo/factory";
import { seedRecords, sourceRows, type SeedSource } from "../../../src/core/demo/seed";
import { proposeWorkflow } from "../../../src/core/flow/generate";
import { addProposal } from "../../../src/core/flow/edit";
import { importFile } from "../../../src/core/fusion/engine";
import { generateScenarios, regenerate, sampleRows, type SourceRow } from "../../../src/core/lab/generate";
import { simulate, compareRuns, exportRuns } from "../../../src/core/lab/simulate";
import { saveScenario } from "../../../src/core/lab/scenarios";
import { approveRule, createManualRule } from "../../../src/core/rules/review";
import { driveRequest } from "../../../src/core/sync/crossSim";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { DEMOS, initialFiles } from "../../../src/lib/demos/catalog";
import { UNSEEN_USE_CASE } from "../../fixtures/phase08/unseen-catalog";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const NOW = "2026-06-01T09:00:00.000Z";

async function build(files: DemoSourceFile[], name: string, workflowEntity: string, manualRules: Parameters<typeof buildApplication>[1]["manualRules"] = []): Promise<{ doc: WeaveSpecDocument; sources: SeedSource[] }> {
  const out: FactoryResult = await buildApplication(files, { name, now: NOW, importFile, acceptDocumentTables: true, approveRules: "all", acknowledgeCritical: true, manualRules, workflowEntity });
  if (!out.ok) throw new Error(JSON.stringify(out.issues));
  const sources: SeedSource[] = [];
  for (const rev of out.doc.documentRevisions) {
    const meta = out.doc.importedDocuments.find((d) => d.id === rev.importedDocumentId);
    const f = files.find((x) => x.fileName === meta?.fileName);
    const read = f ? await importFile(f.fileName, f.bytes) : null;
    if (read?.ok) sources.push({ revisionId: rev.id, document: read.document });
  }
  return { doc: out.doc, sources };
}

const plain = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, valueToText(v as never)]));

let procurement: { doc: WeaveSpecDocument; sources: SeedSource[]; rows: SourceRow[]; linked: Record<string, Array<Record<string, unknown>>>; workflowId: string };
let loans: { doc: WeaveSpecDocument; rows: SourceRow[]; workflowId: string };

beforeAll(async () => {
  const demo = DEMOS.find((d) => d.id === "procurement")!;
  const files = initialFiles(demo).map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(ROOT, "public", "demo", demo.id, f.fileName))) }));
  const built = await build(files, demo.title, demo.preload.workflowEntity, demo.preload.manualRules);
  const pr = built.doc.entities.find((e) => e.name === "PurchaseRequest")!;
  const budget = built.doc.entities.find((e) => e.name === "DepartmentBudget")!;
  const seeded = seedRecords(built.doc, built.sources, NOW);
  procurement = {
    ...built,
    rows: sourceRows(pr, built.sources, { includeDocumentTables: true }).map((r) => ({ id: `${r.revisionId}|${r.location}`, label: `PurchaseRequestForm.docx row ${r.row}`, values: r.values })),
    linked: { [budget.id]: seeded.records.filter((x) => x.entityId === budget.id).map((x) => plain(x.fields)) },
    workflowId: built.doc.workflows.find((w) => w.entityId === pr.id)!.id,
  };

  const dir = path.join(ROOT, "tests", "fixtures", "phase08", "unseen");
  const unseenFiles = UNSEEN_USE_CASE.files.map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(dir, f.fileName))) }));
  const ub = await build(unseenFiles, UNSEEN_USE_CASE.title, UNSEEN_USE_CASE.workflowEntity);
  const loan = ub.doc.entities.find((e) => e.name === "Loan")!;
  loans = { doc: ub.doc, rows: sourceRows(loan, ub.sources, { includeDocumentTables: true }).map((r) => ({ id: `row-${r.row}`, label: `LoanForm.docx row ${r.row}`, values: r.values })), workflowId: ub.doc.workflows.find((w) => w.entityId === loan.id)!.id };
}, 300_000);

describe("WeaveLab scenario generation", () => {
  it("reads the imported example requests of the procurement form as the dataset", () => {
    expect(procurement.rows.map((r) => r.values["Request Number"])).toEqual(["PR-9001", "PR-9002", "PR-9003", "PR-9004", "PR-9005"]);
  });

  it("builds a scenario per chosen record, each naming its source, and runs it with the real engine", () => {
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, selectedIds: [procurement.rows[2]!.id], linked: procurement.linked, kinds: ["record"] });
    expect(g.scenarios).toHaveLength(1);
    const s = g.scenarios[0]!;
    expect(s.source?.label).toBe("PurchaseRequestForm.docx row 3");
    expect(s.scenario.name).toContain("row 3");
    const run = simulate(procurement.doc, s.scenario);
    expect(run.simulated).toBe(true);
    expect(run.finalStatus).toBe("completed");
  });

  it("puts boundary cases just below, at and just above the 50,000 and 500,000 thresholds", () => {
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, selectedIds: [procurement.rows[0]!.id], linked: procurement.linked, kinds: ["boundary"] });
    const amounts = g.scenarios.map((s) => s.values.Amount);
    expect(amounts).toEqual(expect.arrayContaining(["49999.99", "50000", "50000.01", "499999.99", "500000", "500000.01"]));
    expect(g.scenarios.every((s) => s.ruleId)).toBe(true);
    // The director is needed only strictly above 500,000, and the run shows it.
    const director = (amount: string) => {
      const s = g.scenarios.find((x) => x.values.Amount === amount)!;
      return simulate(procurement.doc, s.scenario).steps.some((st) => procurement.doc.workflows[0]!.states.find((x) => x.id === st.stateBefore)?.role?.toLowerCase() === "director");
    };
    expect(director("500000")).toBe(false);
    expect(director("500000.01")).toBe(true);
  });

  it("generates an insufficient-budget case from the linked budget rule, and the engine refuses it", () => {
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, selectedIds: [procurement.rows[0]!.id], linked: procurement.linked, kinds: ["budget"] });
    expect(g.scenarios).toHaveLength(1);
    const s = g.scenarios[0]!;
    expect(s.values["Cost Center"]).toBe("CC-100");
    expect(s.values.Amount).toBe("800000.01");
    expect(simulate(procurement.doc, s.scenario).finalStatus).not.toBe("completed");
  });

  it("generates missing-field, invalid-value, approval and rejection cases with different outcomes", () => {
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, selectedIds: [procurement.rows[0]!.id], linked: procurement.linked, kinds: ["invalid", "decision"] });
    const invalid = g.scenarios.find((s) => s.kind === "invalid" && s.values.Amount === "not a number");
    expect(invalid).toBeDefined();
    expect(simulate(procurement.doc, invalid!.scenario).finalStatus).not.toBe("completed");
    const approved = g.scenarios.find((s) => s.kind === "decision" && s.decision === "approve")!;
    const rejected = g.scenarios.find((s) => s.kind === "decision" && s.decision === "reject")!;
    const a = simulate(procurement.doc, approved.scenario);
    const b = simulate(procurement.doc, rejected.scenario);
    expect(a.finalState).not.toBe(b.finalState);
    expect(compareRuns(a, b).rows.length).toBeGreaterThan(0);
    const missing = generateScenarios(loans.doc, { workflowId: loans.workflowId, rows: loans.rows, kinds: ["missing"] });
    expect(missing.notes.join(" ") + missing.scenarios.map((s) => s.kind).join(" ")).toMatch(/missing|required/);
  });

  it("samples deterministically and within bounds, whatever the row order", () => {
    const a = sampleRows(procurement.rows, 3, "s1").map((r) => r.id);
    const b = sampleRows([...procurement.rows].reverse(), 3, "s1").map((r) => r.id);
    expect(a).toEqual(b);
    expect(sampleRows(procurement.rows, 3, "s2").map((r) => r.id)).not.toEqual(a.length === 3 ? [] : a);
    expect(sampleRows(procurement.rows, 500).length).toBe(5);
    const all = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, linked: procurement.linked });
    expect(all.scenarios.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, linked: procurement.linked }).scenarios.map((s) => s.scenario))).toBe(JSON.stringify(all.scenarios.map((s) => s.scenario)));
  });

  it("can edit a scenario's values and rerun it, save it in the draft, and export the results", () => {
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, selectedIds: [procurement.rows[0]!.id], linked: procurement.linked, kinds: ["record"] }).scenarios[0]!;
    const edited = regenerate(procurement.doc, g, { ...g.values, Amount: "900000" }, "approve", procurement.linked);
    expect(edited.scenario.id).not.toBe(g.scenario.id);
    const saved = saveScenario(procurement.doc, edited.scenario);
    expect(saved.ok).toBe(true);
    const text = exportRuns([simulate(procurement.doc, g.scenario), simulate(procurement.doc, edited.scenario)]);
    expect(text).toContain('"simulated": true');
  });

  it("never writes a record: the model is unchanged and the linked budgets are what they were", () => {
    const before = JSON.stringify({ doc: procurement.doc, linked: procurement.linked });
    const g = generateScenarios(procurement.doc, { workflowId: procurement.workflowId, rows: procurement.rows, linked: procurement.linked });
    for (const s of g.scenarios) simulate(procurement.doc, s.scenario);
    expect(JSON.stringify({ doc: procurement.doc, linked: procurement.linked })).toBe(before);
  });

  it("works on the independently imported loan case, which no demo knows", () => {
    expect(loans.rows.map((r) => r.values["Loan Number"])).toEqual(["LN-1", "LN-2"]);
    const g = generateScenarios(loans.doc, { workflowId: loans.workflowId, rows: loans.rows });
    expect(g.scenarios.filter((s) => s.kind === "record").map((s) => s.source?.label).sort()).toEqual(["LoanForm.docx row 1", "LoanForm.docx row 2"]);
    // The only approved threshold is "loanPeriod > 0" (the "above 3 days" sentence is not read by the rule patterns and
    // waits in the review queue), so the boundary cases are -1, 0 and 1, and the engine refuses the first two.
    const boundary = g.scenarios.filter((s) => s.kind === "boundary");
    expect(boundary.map((s) => s.values["Loan Period"])).toEqual(["-1", "0", "1"]);
    expect(boundary.map((s) => simulate(loans.doc, s.scenario).finalStatus === "completed")).toEqual([false, false, true]);
    expect(g.notes.join(" ")).toMatch(/no insufficient-budget case/);
    expect(g.scenarios.some((s) => s.kind === "decision" && s.decision === "reject")).toBe(true);
    for (const s of g.scenarios) expect(simulate(loans.doc, s.scenario).simulated).toBe(true);
  });
});

describe("a multi-comparison approval rule routes requests in WeaveFlow", () => {
  it("adds an auditor approval only for Operations requests above 100,000", () => {
    const doc = procurement.doc;
    const pr = doc.entities.find((e) => e.name === "PurchaseRequest")!;
    const made = createManualRule(doc, { expression: 'amount > 100000 and costCenter == "CC-100"', mode: "trigger", action: "require-approval", requiredRole: "Auditor", entityId: pr.id, sourceText: "Operations requests above 100,000 need an audit." }, { actor: "t", now: NOW });
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const approved = approveRule(made.doc, made.ruleId as string, { actor: "t", now: NOW }, { acknowledgeCritical: true });
    if (!approved.ok) throw new Error(JSON.stringify(approved.issues));
    const withRole = { ...approved.doc, roles: [...approved.doc.roles, { id: "role-auditor", name: "Auditor" }] } as WeaveSpecDocument;
    const proposal = proposeWorkflow(withRole, { entityId: pr.id });
    if (!proposal.ok) throw new Error(proposal.message);
    const next = addProposal({ ...withRole, workflows: [] }, proposal.proposal);
    if (!next.ok) throw new Error(JSON.stringify(next.issues));
    const workflowId = next.doc.workflows[0]!.id;
    const roles = (amount: string, cc: string) => driveRequest(next.doc, { workflowId, values: { Description: "x", "Cost Center": cc, Amount: amount }, linked: procurement.linked, now: "2026-06-01" }).approvals.map((a) => a.role?.toLowerCase());
    expect(roles("150000", "CC-100")).toContain("auditor");
    expect(roles("150000", "CC-200")).not.toContain("auditor");
    expect(roles("100000", "CC-100")).not.toContain("auditor");
  });
});
