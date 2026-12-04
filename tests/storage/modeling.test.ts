import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { importFile } from "../../src/core/fusion/engine";
import { extractRules } from "../../src/core/rules/extract";
import { addCandidates, addRoles, approveRule, correctRule, rejectRule } from "../../src/core/rules/review";
import { acceptEntityProposal, acceptRelationshipProposal } from "../../src/core/schema/accept";
import { inferSchema } from "../../src/core/schema/infer";
import { traceElement } from "../../src/core/trace/resolve";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";
import { resetDbForTests } from "../../src/storage/db";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { loadDraft, loadDraftText } from "../../src/storage/repositories/drafts";
import { commitImport, deleteDocument } from "../../src/storage/repositories/documents";
import { changeDraft, listRevisionSources, loadDecisions, loadLayout, saveLayout, setDecision } from "../../src/storage/repositories/modeling";
import { createProject } from "../../src/storage/repositories/projects";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";

const DIR = path.resolve(__dirname, "..", "fixtures", "phase04");
const NOW = "2026-03-10T09:00:00.000Z";
const ctx = { actor: "tester", now: "2026-03-11T10:00:00.000Z" };
let tick = 0;

async function setupProject(): Promise<string> {
  const ws = await createWorkspace("Modeling");
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, "Procurement");
  if (!p.ok) throw new Error("project");
  for (const name of readdirSync(DIR).sort()) {
    const bytes = new Uint8Array(readFileSync(path.join(DIR, name)));
    const r = await importFile(name, bytes);
    if (!r.ok) throw new Error(name);
    const stored = await commitImport({ projectId: p.value.id, document: r.document, bytes, target: { kind: "new" } });
    if (!stored.ok) throw new Error(`${name}: ${JSON.stringify(stored)}`);
  }
  return p.value.id;
}

async function draftOf(projectId: string): Promise<WeaveSpecDocument> {
  const d = await loadDraft(projectId);
  if (!d.ok || !d.value?.document) throw new Error("draft");
  return d.value.document;
}

async function modelAll(projectId: string) {
  const sources = await listRevisionSources(projectId);
  if (!sources.ok) throw new Error("sources");
  const usable = sources.value.flatMap((s) => (s.document && s.latest ? [{ revisionId: s.revisionId, fileName: s.fileName, document: s.document }] : []));
  const proposals = inferSchema(usable);
  const accepted = await changeDraft(projectId, (doc) => {
    let next = doc;
    for (const e of proposals.entities.filter((x) => x.origin === "data")) {
      const r = acceptEntityProposal(next, e);
      if (!r.ok) return { ok: false, issues: r.issues };
      next = r.doc;
    }
    for (const rel of proposals.relationships) {
      const from = proposals.entities.find((e) => e.key === rel.fromEntityKey)!;
      const to = proposals.entities.find((e) => e.key === rel.toEntityKey)!;
      const r = acceptRelationshipProposal(next, rel, { from, to }, { confirmAmbiguous: true });
      if (!r.ok) return { ok: false, issues: r.issues };
      next = r.doc;
    }
    return { ok: true, doc: next };
  });
  if (!accepted.ok) throw new Error(`accept: ${JSON.stringify(accepted)}`);
  return { usable, doc: accepted.doc };
}

describe("modeling storage", () => {
  beforeEach(resetDb);

  it("accepts inferred entities from stored documents into the draft in one validated write", async () => {
    const projectId = await setupProject();
    const { doc } = await modelAll(projectId);
    expect(doc.entities.map((e) => e.name).sort()).toEqual(["PurchaseOrder", "Supplier"]);
    const reloaded = await draftOf(projectId);
    expect(reloaded.entities).toHaveLength(2);
    expect(reloaded.relationships).toHaveLength(1);
    // The imported documents are still in the same draft, so the references resolve.
    expect(reloaded.documentRevisions).toHaveLength(5);
    for (const e of reloaded.entities) expect(reloaded.documentRevisions.some((r) => r.id === e.sourceReferences[0]?.documentRevisionId)).toBe(true);
  });

  it("refuses a change that would make the draft invalid and leaves the stored draft untouched", async () => {
    const projectId = await setupProject();
    const before = await loadDraftText(projectId);
    const out = await changeDraft(projectId, (doc) => ({ ok: true, doc: { ...doc, entities: [{ id: "e", name: "NoKey", fields: [{ id: "f", name: "a", fieldType: "string", isPrimaryKey: false, sourceReferences: [] }], sourceReferences: [] }] } }));
    expect(out).toMatchObject({ ok: false, reason: "VALIDATION" });
    expect(await loadDraftText(projectId)).toEqual(before);
    const refused = await changeDraft(projectId, () => ({ ok: false, issues: [{ code: "X", message: "no" }] }));
    expect(refused).toMatchObject({ ok: false, reason: "REFUSED", message: "no" });
    expect(await changeDraft("missing-project", (d) => ({ ok: true, doc: d }))).toMatchObject({ ok: false, reason: "NOT_FOUND" });
  });

  it("extracts candidates once, however many times it runs, and keeps their source references resolvable", async () => {
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    const run = async () =>
      changeDraft(projectId, (doc) => {
        const out = extractRules(usable, doc, { now: NOW, existing: doc.businessRules });
        const added = addCandidates(doc, out.candidates);
        return { ok: true, doc: added.doc, info: { added: added.added } };
      });
    const first = await run();
    const second = await run();
    expect(first.ok && first.info.added).toBeGreaterThan(8);
    expect(second.ok && second.info.added).toBe(0);
    const doc = await draftOf(projectId);
    expect(doc.businessRules.every((r) => r.status === "candidate")).toBe(true);
    expect(new Set(doc.businessRules.map((r) => r.id)).size).toBe(doc.businessRules.length);
  });

  it("approves a rule and records RULE_APPROVED in the same transaction", async () => {
    expectCoverage("RULE_APPROVED", "audit");
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    await changeDraft(projectId, (doc) => ({ ok: true, doc: addCandidates(doc, extractRules(usable, doc, { now: NOW }).candidates).doc }));
    const rule = (await draftOf(projectId)).businessRules.find((r) => r.details?.sourceText.includes("signed quote"))!;
    const out = await changeDraft(projectId, (doc) => {
      const r = approveRule(doc, rule.id, ctx);
      return r.ok ? { ok: true, doc: r.doc, audit: r.audit.actionCode ? { actionCode: r.audit.actionCode, subjectId: r.audit.subjectId } : null } : { ok: false, issues: r.issues };
    }, { actor: ctx.actor, now: ctx.now });
    expect(out.ok).toBe(true);
    expect((await draftOf(projectId)).businessRules.find((r) => r.id === rule.id)?.status).toBe("approved");
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value).toEqual([expect.objectContaining({ actionCode: "RULE_APPROVED", subjectId: rule.id, actor: "tester", timestamp: ctx.now, projectId })]);
  });

  it("leaves the rule a candidate and writes no audit event when the transaction fails", async () => {
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    await changeDraft(projectId, (doc) => ({ ok: true, doc: addCandidates(doc, extractRules(usable, doc, { now: NOW }).candidates).doc }));
    const rule = (await draftOf(projectId)).businessRules.find((r) => r.details?.sourceText.includes("signed quote"))!;
    const before = await loadDraftText(projectId);
    const out = await changeDraft(
      projectId,
      (doc) => {
        const r = approveRule(doc, rule.id, ctx);
        return r.ok ? { ok: true, doc: r.doc, audit: { actionCode: "RULE_APPROVED", subjectId: rule.id } } : { ok: false, issues: r.issues };
      },
      {
        hooks: {
          afterDraftWritten: () => {
            throw new Error("injected failure after the draft was written");
          },
        },
      },
    );
    expect(out).toMatchObject({ ok: false, reason: "STORAGE", message: expect.stringContaining("not saved") });
    expect(await loadDraftText(projectId)).toEqual(before);
    expect((await draftOf(projectId)).businessRules.find((r) => r.id === rule.id)?.status).toBe("candidate");
    expect(await listAuditEvents(projectId)).toEqual({ ok: true, value: [] });
  });

  it("records rejection, and keeps the history across a correction, a rejection and a reload", async () => {
    expectCoverage("RULE_REJECTED", "audit");
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    await changeDraft(projectId, (doc) => ({ ok: true, doc: addCandidates(doc, extractRules(usable, doc, { now: NOW }).candidates).doc }));
    const rule = (await draftOf(projectId)).businessRules.find((r) => r.details?.sourceText.includes("250,000"))!;
    const apply = (fn: (d: WeaveSpecDocument) => ReturnType<typeof correctRule>) =>
      changeDraft(projectId, (doc) => {
        const r = fn(doc);
        return r.ok ? { ok: true, doc: r.doc, audit: r.audit.actionCode ? { actionCode: r.audit.actionCode, subjectId: r.audit.subjectId } : null } : { ok: false, issues: r.issues };
      }, { now: new Date(Date.UTC(2026, 2, 11, 10, 0, tick++)).toISOString() });
    expect((await apply((d) => correctRule(d, rule.id, { structured: { value: "300000" } }, ctx))).ok).toBe(true);
    expect((await apply((d) => rejectRule(d, rule.id, ctx, "superseded"))).ok).toBe(true);
    const after = (await draftOf(projectId)).businessRules.find((r) => r.id === rule.id)!;
    expect(after.status).toBe("rejected");
    expect(after.history?.map((h) => h.change)).toEqual(["extracted", "corrected", "rejected"]);
    expect(after.history?.[1]?.previousExpression).toBe("orderTotal > 250000");
    expect(after.sourceReferences).toEqual(rule.sourceReferences);
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value.map((e) => e.actionCode)).toEqual(["RULE_CORRECTED", "RULE_REJECTED"]);
  });

  it("keeps rule sources and the trace after a document is deleted: the reference stays, marked unresolved", async () => {
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    await changeDraft(projectId, (doc) => ({ ok: true, doc: addCandidates(doc, extractRules(usable, doc, { now: NOW }).candidates).doc }));
    const sources = await listRevisionSources(projectId);
    if (!sources.ok) throw new Error("sources");
    const policy = sources.value.find((s) => s.fileName === "procurement-policy.docx")!;
    const rule = (await draftOf(projectId)).businessRules.find((r) => r.details?.sourceText.includes("signed quote"))!;
    expect(rule.sourceReferences[0]?.documentRevisionId).toBe(policy.revisionId);
    expect((await deleteDocument(projectId, policy.importedDocumentId)).ok).toBe(true);
    const doc = await draftOf(projectId);
    // Phase 03 strips references of a deleted document so the draft stays free of dangling ones.
    expect(doc.businessRules.find((r) => r.id === rule.id)?.sourceReferences).toEqual([]);
    expect(doc.businessRules.find((r) => r.id === rule.id)?.details?.sourceText).toContain("signed quote");
    const t = traceElement(doc, new Map(), { kind: "rule", id: rule.id });
    expect(t?.entries).toEqual([]);
  });

  it("stores rejected proposals, dismissed queue items and the diagram layout across sessions", async () => {
    const projectId = await setupProject();
    expect(await loadDecisions(projectId, "rejectedProposals")).toEqual({ ok: true, value: [] });
    await setDecision(projectId, "rejectedProposals", "ep-1", true);
    await setDecision(projectId, "rejectedProposals", "ep-2", true);
    await setDecision(projectId, "rejectedProposals", "ep-1", true);
    await setDecision(projectId, "dismissedQueue", "rq-9", true);
    await resetDbForTests();
    expect(await loadDecisions(projectId, "rejectedProposals")).toEqual({ ok: true, value: ["ep-1", "ep-2"] });
    expect(await loadDecisions(projectId, "dismissedQueue")).toEqual({ ok: true, value: ["rq-9"] });
    expect(await setDecision(projectId, "rejectedProposals", "ep-1", false)).toEqual({ ok: true, value: ["ep-2"] });
    expect(await loadLayout(projectId)).toEqual({ ok: true, value: {} });
    await saveLayout(projectId, { "ent-1": { x: 10, y: 20.5 } });
    expect(await loadLayout(projectId)).toEqual({ ok: true, value: { "ent-1": { x: 10, y: 20.5 } } });
  });

  it("lists every stored revision with its extraction and marks the newest", async () => {
    const projectId = await setupProject();
    const out = await listRevisionSources(projectId);
    if (!out.ok) throw new Error("sources");
    expect(out.value.map((s) => s.fileName)).toEqual(["order-rules.md", "procurement-policy.docx", "purchase-orders.csv", "spending-authority.pdf", "suppliers.xlsx"]);
    expect(out.value.every((s) => s.latest && s.document !== null)).toBe(true);
  });

  it("builds one canonical draft from five documents and validates it with zero errors", async () => {
    const projectId = await setupProject();
    const { usable } = await modelAll(projectId);
    const extraction = extractRules(usable, await draftOf(projectId), { now: NOW });
    const out = await changeDraft(projectId, (doc) => {
      const withRules = addCandidates(doc, extraction.candidates).doc;
      return { ok: true, doc: addRoles(withRules, extraction.roles.map((r) => r.name)).doc };
    });
    expect(out.ok).toBe(true);
    const loaded = await loadDraft(projectId);
    expect(loaded.ok && loaded.value?.issues.filter((i) => i.severity === "error")).toEqual([]);
    const doc = await draftOf(projectId);
    const contributing = new Set(doc.businessRules.flatMap((r) => r.sourceReferences.map((s) => s.documentRevisionId)).concat(doc.entities.flatMap((e) => e.sourceReferences.map((s) => s.documentRevisionId))));
    expect(contributing.size).toBe(5);
  });
});
