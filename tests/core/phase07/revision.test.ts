import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { expectCoverage } from "../../support/coverage";
import { importFile } from "../../../src/core/fusion/engine";
import type { FusionDocument } from "../../../src/core/fusion/types";
import { affectedConfiguration, analyzeImpact, type ImpactData } from "../../../src/core/sync/impact";
import { diffDocuments } from "../../../src/core/sync/docdiff";
import { matchRevision, type StoredDocument } from "../../../src/core/sync/match";
import { buildProposal, buildProposedDocument, evaluateProposal, type RevisionProposal, type RevisionSide } from "../../../src/core/sync/proposal";
import { crossSimulate } from "../../../src/core/sync/crossSim";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { budgets, flagship, phase05Sources, NOW, type Flagship } from "../phase05/support";

expectCoverage("REVISION_UNCHANGED", "validation");
expectCoverage("REVISION_DIFF_FAILED", "validation");
expectCoverage("REVISION_MATCH_UNCERTAIN", "validation");
expectCoverage("UNSAFE_CHANGE", "validation");
expectCoverage("MIGRATION_BLOCKED", "validation");

const PHASE07 = path.resolve(__dirname, "..", "..", "fixtures", "phase07");
const POLICY = "procurement-approval-policy.md";

async function load(name: string, text?: string): Promise<{ fusion: FusionDocument; bytes: Uint8Array }> {
  const bytes = new Uint8Array(text !== undefined ? Buffer.from(text) : readFileSync(path.join(PHASE07, name)));
  const r = await importFile(name, bytes);
  if (!r.ok) throw new Error(`${name} did not import`);
  return { fusion: r.document, bytes };
}

let f: Flagship;
let base: WeaveSpecDocument;
let oldSide: RevisionSide;
let newSide: RevisionSide;
let docId: string;
let proposal: RevisionProposal;
let stored: StoredDocument[];
const NEW_REV = "rev-policy-v2";
const data = (doc: WeaveSpecDocument, extra: Partial<ImpactData> = {}): ImpactData => ({ records: [], instances: [], ...extra, ...(doc ? {} : {}) });

beforeAll(async () => {
  f = await flagship();
  const sources = await phase05Sources();
  const old = sources.find((s) => s.fileName === POLICY);
  if (!old) throw new Error("no policy source");
  docId = f.doc.importedDocuments.find((d) => d.fileName === POLICY)?.id ?? "";
  const v2 = await load(POLICY);
  oldSide = { revisionId: old.revisionId, fileName: POLICY, document: old.document };
  newSide = { revisionId: NEW_REV, fileName: POLICY, document: v2.fusion };
  base = { ...f.doc, documentRevisions: [...f.doc.documentRevisions, { id: NEW_REV, importedDocumentId: docId, contentHash: v2.fusion.contentHash, importedAt: NOW }] };
  proposal = buildProposal({ base, importedDocumentId: docId, oldSide, newSide, now: NOW });
  stored = sources.map((s) => ({
    importedDocumentId: f.doc.importedDocuments.find((d) => d.fileName === s.fileName)?.id ?? s.fileName,
    fileName: s.fileName,
    fileType: s.document.fileType,
    revisions: [{ id: s.revisionId, contentHash: s.document.contentHash, structureFingerprint: s.document.structureFingerprint }],
    latest: s.document,
  }));
}, 90_000);

describe("comparing two revisions of a document", () => {
  it("finds the changed statements, with the words that went and the words that came", () => {
    const d = diffDocuments(oldSide.document, newSide.document);
    expect(d.identical).toBe(false);
    expect(d.sameStructure).toBe(true);
    expect(d.counts.changed).toBe(2);
    const director = d.units.find((u) => u.status === "changed" && u.old?.text.startsWith("Purchase requests above 500,000"));
    expect(director).toBeDefined();
    expect(director?.segments?.filter((s) => s.kind === "removed").map((s) => s.text).join("")).toContain("500,000");
    expect(director?.segments?.filter((s) => s.kind === "added").map((s) => s.text).join("")).toContain("1,000,000");
    // The segments join back to both texts.
    expect(director?.segments?.filter((s) => s.kind !== "added").map((s) => s.text).join("")).toBe(director?.old?.text);
    expect(director?.segments?.filter((s) => s.kind !== "removed").map((s) => s.text).join("")).toBe(director?.new?.text);
  });

  it("reports identical content for the same bytes", () => {
    const d = diffDocuments(oldSide.document, oldSide.document);
    expect(d.identical).toBe(true);
    expect(d.counts).toMatchObject({ added: 0, removed: 0, changed: 0 });
  });

  it("compares tables by column and by key row", async () => {
    const a = (await phase05Sources()).find((s) => s.fileName === "budgets.csv")!.document;
    const b = (await load("budgets.csv")).fusion;
    const d = diffDocuments(a, b);
    expect(d.sameStructure).toBe(false);
    const t = d.tables[0]!;
    expect(t.status).toBe("changed");
    expect(t.columnsAdded).toEqual(["Owner"]);
    expect(t.columnsRemoved).toEqual(["Department"]);
    expect(t.rowsAdded + t.rowsRemoved).toBe(0);
  });
});

describe("matching a revised file to a stored document", () => {
  it("proposes the document with the same name and similar content, with its reasons", async () => {
    const m = matchRevision(newSide.document, stored);
    expect(m.kind).toBe("match");
    if (m.kind === "match") {
      expect(m.target.fileName).toBe(POLICY);
      expect(m.target.reasons.join(" ")).toContain("same file name");
    }
  });

  it("detects the same bytes as a duplicate revision, whatever the file is called", () => {
    const m = matchRevision({ ...oldSide.document, fileName: "copy of policy.md" }, stored);
    expect(m.kind).toBe("duplicate");
  });

  it("is uncertain when the name is different but the content is close, and then the person chooses", async () => {
    const v2 = await load("approval-rules-final.md", readFileSync(path.join(PHASE07, POLICY), "utf8"));
    const m = matchRevision(v2.fusion, stored);
    expect(m.kind).toBe("uncertain");
    if (m.kind === "uncertain") expect(m.candidates[0]?.fileName).toBe(POLICY);
  });

  it("treats an unrelated file as a new document", async () => {
    const other = await load("people.csv", "Name,Team\nAda,Red\nBen,Blue\n");
    expect(matchRevision(other.fusion, stored).kind).toBe("new");
  });
});

describe("the changes a revised policy proposes", () => {
  it("finds exactly one changed rule, the director threshold, and leaves every other rule alone", () => {
    const changed = proposal.rules.filter((r) => r.kind === "changed");
    expect(changed).toHaveLength(1);
    const c = changed[0]!;
    expect(c.oldRule?.id).toBe(f.ids.director);
    expect(c.oldRule?.details?.value).toBe("500000");
    expect(c.newRule?.details?.value).toBe("1000000");
    expect(c.critical).toBe(true);
    expect(c.confidence).toBe("high");
    expect(c.oldText).toContain("500,000");
    expect(c.newText).toContain("1,000,000");
    expect(c.summary).toContain("500000");
    expect(c.summary).toContain("1000000");
    const unchanged = proposal.rules.filter((r) => r.kind === "unchanged").map((r) => r.oldRule?.id);
    for (const id of [f.ids.supervisor, f.ids.finance, f.ids.positive, f.ids.budget]) expect(unchanged).toContain(id);
    expect(proposal.rules.filter((r) => r.kind === "removed" || r.kind === "sourceChanged")).toEqual([]);
  });

  it("proposes no schema change for a document that has no table", () => {
    expect(proposal.schema).toEqual([]);
    expect(proposal.noModelChange).toBe(false);
  });

  it("changes nothing in the model until the person approves: without a decision only the source references move", () => {
    const built = buildProposedDocument(base, proposal, { rules: {}, schema: {} }, { actor: "tester", now: NOW });
    const director = built.doc.businessRules.find((r) => r.id === f.ids.director)!;
    expect(director.expression).toBe(base.businessRules.find((r) => r.id === f.ids.director)!.expression);
    expect(director.status).toBe("approved");
    expect(built.items.find((i) => i.kind === "rule")?.accepted).toBe(false);
    expect(base.businessRules.find((r) => r.id === f.ids.director)!.expression).toContain("500000");
  });

  it("applies an approved change to the rule with its history, and the rule keeps its identifier", () => {
    const change = proposal.rules.find((r) => r.kind === "changed")!;
    const out = evaluateProposal(base, proposal, { rules: { [change.id]: { accept: true, acknowledgeCritical: true } }, schema: {} }, {}, data(base), { actor: "tester", now: NOW });
    const rule = out.proposed.doc.businessRules.find((r) => r.id === f.ids.director)!;
    expect(rule.expression).toContain("1000000");
    expect(rule.expression).not.toContain("500000");
    expect(rule.status).toBe("approved");
    expect(rule.details?.approval?.criticalAcknowledged).toBe(true);
    expect(rule.sourceReferences.map((s) => s.documentRevisionId)).toEqual([NEW_REV]);
    const history = rule.history ?? [];
    expect(history.at(-2)).toMatchObject({ change: "corrected", previousExpression: base.businessRules.find((r) => r.id === f.ids.director)!.expression });
    expect(history.at(-1)).toMatchObject({ change: "approved" });
    expect(out.impact.canApply).toBe(true);
    expect(out.impact.items.some((i) => i.code === "RULE_CHANGED" && i.classification === "compatible")).toBe(true);
    // The workflow still refers to the same rule, so its routing follows the new value.
    expect(out.proposed.doc.workflows).toEqual(base.workflows);
  });

  it("returns a critical rule to candidate when the change is not acknowledged, and then the application is blocked", () => {
    const change = proposal.rules.find((r) => r.kind === "changed")!;
    const out = evaluateProposal(base, proposal, { rules: { [change.id]: { accept: true } }, schema: {} }, {}, data(base), { actor: "tester", now: NOW });
    expect(out.proposed.doc.businessRules.find((r) => r.id === f.ids.director)!.status).toBe("candidate");
    expect(out.impact.newErrors.some((i) => i.code === "RULE_NOT_EXECUTABLE")).toBe(true);
    expect(out.impact.canApply).toBe(false);
  });

  it("shows the workflow steps and the application configuration a rule change reaches", () => {
    const a = affectedConfiguration(base, { ruleIds: [f.ids.director] }, data(base, { instances: [{ workflowId: f.workflowId, status: "active", state: "x", versionId: "v" }] }));
    expect(a.workflowNodes.length).toBeGreaterThan(0);
    expect(a.workflowNodes.some((n) => n.role?.toLowerCase() === "director")).toBe(true);
    expect(a.runningRequests).toBe(1);
  });
});

describe("running the same request against both configurations", () => {
  const values = (amount: string) => ({ Description: "Synthetic purchase", "Cost Center": "CC-100", Amount: amount });
  let revised: WeaveSpecDocument;
  beforeAll(() => {
    const change = proposal.rules.find((r) => r.kind === "changed")!;
    revised = evaluateProposal(base, proposal, { rules: { [change.id]: { accept: true, acknowledgeCritical: true } }, schema: {} }, {}, data(base), { actor: "tester", now: NOW }).proposed.doc;
  });

  it("needs three approvals for 750,000 under the original policy and two under the revised one", () => {
    const before = structuredClone(f.doc);
    const r = crossSimulate(f.doc, revised, { workflowId: f.workflowId, values: values("750000"), linked: budgets(f.budgetEntityId), now: "2026-03-10" });
    expect(r.issues).toEqual([]);
    expect(r.approvalsA.map((a) => a.role)).toHaveLength(3);
    expect(r.approvalsB.map((a) => a.role)).toHaveLength(2);
    expect(r.approvalsA.map((a) => a.role?.toLowerCase())).toContain("director");
    expect(r.approvalsB.map((a) => a.role?.toLowerCase())).not.toContain("director");
    expect(r.a.run.finalStatus).toBe("completed");
    expect(r.b.run.finalStatus).toBe("completed");
    expect(r.changed).toBe(true);
    expect(r.comparison.firstDifference).not.toBeNull();
    const rule = r.ruleDifferences.find((d) => d.ruleId === f.ids.director);
    expect(rule).toMatchObject({ resultA: true, resultB: false });
    expect(rule?.expressionA).toContain("500000");
    expect(rule?.expressionB).toContain("1000000");
    // The simulation is in memory: neither document was touched.
    expect(f.doc).toEqual(before);
  });

  it("gives the same outcome when the amount is below both thresholds", () => {
    const r = crossSimulate(f.doc, revised, { workflowId: f.workflowId, values: values("400000"), linked: budgets(f.budgetEntityId), now: "2026-03-10" });
    expect(r.approvalsA).toHaveLength(2);
    expect(r.approvalsB).toHaveLength(2);
    expect(r.changed).toBe(false);
    expect(r.ruleDifferences.filter((d) => d.resultA === d.resultB && d.expressionA === d.expressionB)).toEqual([]);
  });

  it("walks the same way for a rejection and reports a refusal instead of guessing", () => {
    const rejected = crossSimulate(f.doc, revised, { workflowId: f.workflowId, values: values("750000"), linked: budgets(f.budgetEntityId), now: "2026-03-10", decision: "reject" });
    expect(rejected.a.run.finalStatus).toBe("rejected");
    expect(rejected.b.run.finalStatus).toBe("rejected");
    const noBudget = crossSimulate(f.doc, revised, { workflowId: f.workflowId, values: values("750000"), linked: budgets(f.budgetEntityId, { "CC-100": "1000.00" }), now: "2026-03-10" });
    expect(noBudget.a.run.finalStatus).not.toBe("completed");
  });

  it("says so when the workflow is missing from one configuration", () => {
    const r = crossSimulate(f.doc, { ...revised, workflows: [] }, { workflowId: f.workflowId, values: values("750000"), linked: budgets(f.budgetEntityId), now: "2026-03-10" });
    expect(r.issues[0]?.message).toContain("second configuration");
    expect(r.b.stoppedBecause).toContain("does not exist");
  });
});

describe("the impact of the revised policy on what exists", () => {
  it("is compatible for a threshold change, and unaffected records stay untouched", () => {
    const change = proposal.rules.find((r) => r.kind === "changed")!;
    const out = evaluateProposal(base, proposal, { rules: { [change.id]: { accept: true, acknowledgeCritical: true } }, schema: {} }, {}, data(base, { records: [{ id: "r1", entityId: f.entityId, fields: { "Request Number": "PR-1", Amount: "750000" } }] }), { actor: "tester", now: NOW });
    expect(out.impact.classification).toBe("compatible");
    expect(out.impact.migration.steps).toEqual([]);
    expect(analyzeImpact(base, base, data(base)).classification).toBe("none");
  });
});
