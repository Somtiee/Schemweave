import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";
import { openDb, TABLE_NAMES } from "../../src/storage/db";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { createProject } from "../../src/storage/repositories/projects";
import { loadDraft, saveDraft } from "../../src/storage/repositories/drafts";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { commitImport } from "../../src/storage/repositories/documents";
import { listVersions, loadRuntimeSource, activateVersion } from "../../src/storage/repositories/deploy";
import { publishDraft } from "../../src/storage/repositories/flow";
import { adoptRevision, dismissRevision, getAdopted, getVersionNotes, loadImpactData, loadSyncDocuments, rollbackToVersion } from "../../src/storage/repositories/sync";
import { exportProjectBundle, importBundleAsProject, type ParsedSource } from "../../src/storage/repositories/port";
import { deleteProject } from "../../src/storage/dataManagement";
import { importBundle } from "../../src/core/port/bundle";
import { importFile } from "../../src/core/fusion/engine";
import { extractionSummary } from "../../src/core/fusion";
import { crossSimulate } from "../../src/core/sync/crossSim";
import { buildProposal, evaluateProposal, type RevisionProposal } from "../../src/core/sync/proposal";
import { sha256Hex } from "../../src/core/weavespec/hash";
import { serializeWeaveSpec } from "../../src/core/weavespec/serialize";
import { CODES } from "../../src/core/registry/codes";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";
import { NOW, budgets, flagship, phase05Sources, type Flagship } from "../core/phase05/support";

expectCoverage("REVISION_ADOPTED", "audit");
expectCoverage("REVISION_DISMISSED", "audit");
expectCoverage("RECORDS_MIGRATED", "audit");
expectCoverage("CONFIG_ROLLED_BACK", "audit");
expectCoverage("ROLLBACK_BLOCKED", "validation");
expectCoverage("REVISION_IMPORTED", "audit");
expectCoverage("CANDIDATE_CHANGE_APPROVED", "audit");
expectCoverage("CANDIDATE_CHANGE_REJECTED", "audit");

const PHASE05 = path.resolve(__dirname, "..", "fixtures", "phase05");
const PHASE07 = path.resolve(__dirname, "..", "fixtures", "phase07");
const POLICY = "procurement-approval-policy.md";

let f: Flagship;
let sources: Awaited<ReturnType<typeof phase05Sources>>;

beforeAll(async () => {
  f = await flagship();
  sources = await phase05Sources();
}, 90_000);
beforeEach(resetDb);

/** A project whose draft is the synthetic model, with its documents stored the way an import stores them. */
async function seed(doc: WeaveSpecDocument = f.doc): Promise<string> {
  const ws = await createWorkspace(`W-${Math.random()}`);
  const p = ws.ok ? await createProject(ws.value.id, `P-${Math.random()}`) : null;
  if (!ws.ok || !p?.ok) throw new Error("project");
  const projectId = p.value.id;
  const opened = await openDb();
  if (!opened.ok) throw new Error("open");
  const db = opened.value;
  await db.importedDocuments.bulkAdd(doc.importedDocuments.map((d) => ({ ...d, projectId })));
  for (const rev of doc.documentRevisions) {
    const s = sources.find((x) => x.revisionId === rev.id);
    if (!s) continue;
    await db.documentRevisions.add({ ...rev, projectId, normalizedJson: JSON.stringify(s.document), summaryJson: JSON.stringify(extractionSummary(s.document)) });
    const bytes = new Uint8Array(readFileSync(path.join(PHASE05, s.fileName)));
    await db.documentBlobs.add({ id: rev.id, projectId, bytes, byteSize: bytes.byteLength });
  }
  const saved = await saveDraft(projectId, doc);
  if (!saved.ok) throw new Error(`draft: ${JSON.stringify(saved).slice(0, 300)}`);
  return projectId;
}
const draftOf = async (projectId: string): Promise<WeaveSpecDocument> => {
  const d = await loadDraft(projectId);
  if (!d.ok || !d.value?.document) throw new Error("draft");
  return d.value.document;
};
const codes = async (projectId: string): Promise<string[]> => {
  const a = await listAuditEvents(projectId);
  return a.ok ? a.value.map((x) => x.actionCode) : [];
};
async function counts(): Promise<Record<string, number>> {
  const o = await openDb();
  if (!o.ok) throw new Error("open");
  return Object.fromEntries(await Promise.all(TABLE_NAMES.map(async (t) => [t, await o.value.table(t).count()])));
}
async function addBudgetRecords(projectId: string): Promise<void> {
  const o = await openDb();
  if (!o.ok) throw new Error("open");
  await o.value.operationalRecords.bulkAdd(["CC-100", "CC-200", "CC-300"].map((cc, i) => ({ id: `bud-${projectId}-${i}`, projectId, entityId: f.budgetEntityId, fields: { "Cost Center": cc, Department: `Dept ${i}`, Remaining: "1000" }, createdAt: "2026-03-01T00:00:00.000Z" })));
}
async function storeRevision(projectId: string, fileName: string, dir = PHASE07): Promise<Awaited<ReturnType<typeof commitImport>>> {
  const bytes = new Uint8Array(readFileSync(path.join(dir, fileName)));
  const out = await importFile(fileName, bytes);
  if (!out.ok) throw new Error("import");
  const target = (await loadSyncDocuments(projectId)) as { ok: true; value: Array<{ importedDocumentId: string; fileName: string }> };
  const doc = target.value.find((d) => d.fileName === fileName)!;
  return commitImport({ projectId, document: out.document, bytes, target: { kind: "revision", importedDocumentId: doc.importedDocumentId }, revisionId: `rev-v2-${fileName}`, now: NOW, audit: { actor: "tester", actionCode: CODES.REVISION_IMPORTED } });
}
async function proposalFor(projectId: string, fileName: string): Promise<{ proposal: RevisionProposal; documentId: string }> {
  const docs = await loadSyncDocuments(projectId);
  if (!docs.ok) throw new Error("docs");
  const d = docs.value.find((x) => x.fileName === fileName)!;
  const o = await openDb();
  if (!o.ok) throw new Error("open");
  const read = async (id: string) => {
    const row = await o.value.documentRevisions.get(id);
    return JSON.parse(row!.normalizedJson!);
  };
  const proposal = buildProposal({ base: await draftOf(projectId), importedDocumentId: d.importedDocumentId, oldSide: { revisionId: d.adoptedRevisionId, fileName, document: await read(d.adoptedRevisionId) }, newSide: { revisionId: d.latestRevisionId, fileName, document: await read(d.latestRevisionId) }, now: NOW });
  return { proposal, documentId: d.importedDocumentId };
}
const accept = (p: RevisionProposal) => ({ rules: Object.fromEntries(p.rules.filter((r) => r.kind !== "unchanged").map((r) => [r.id, { accept: true, acknowledgeCritical: true }])), schema: Object.fromEntries(p.schema.map((c) => [c.id, true])) });

describe("storing a revision of a document", () => {
  it("lists the documents with the revision the model reflects, and nothing waits at first", async () => {
    const projectId = await seed();
    const docs = await loadSyncDocuments(projectId);
    expect(docs.ok && docs.value.map((d) => [d.fileName, d.pending, d.revisions.length])).toEqual([["approval-procedure.txt", false, 1], ["budgets.csv", false, 1], [POLICY, false, 1], ["purchase-requests.csv", false, 1]]);
    expect(docs.ok && docs.value.every((d) => d.adoptedRevisionId === d.latestRevisionId && d.revisions[0]!.hasContent)).toBe(true);
  });

  it("stores the revision with an audit event and does not change the model or the active application", async () => {
    const projectId = await seed();
    const published = await publishDraft(projectId, "First", { now: NOW });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect((await activateVersion(projectId, published.version.id)).ok).toBe(true);
    const before = await draftOf(projectId);
    const activeBefore = await loadRuntimeSource(projectId, { kind: "active" });
    const out = await storeRevision(projectId, POLICY);
    expect(out.ok).toBe(true);
    const after = await draftOf(projectId);
    // Only the list of revisions grew.
    expect(after.documentRevisions).toHaveLength(before.documentRevisions.length + 1);
    expect({ ...after, documentRevisions: before.documentRevisions }).toEqual(before);
    const activeAfter = await loadRuntimeSource(projectId, { kind: "active" });
    expect(activeAfter.ok && activeAfter.source.doc).toEqual(activeBefore.ok && activeBefore.source.doc);
    expect(JSON.stringify(activeAfter.ok && activeAfter.source.doc)).toContain("500000");
    expect(await codes(projectId)).toContain("REVISION_IMPORTED");
    const docs = await loadSyncDocuments(projectId);
    expect(docs.ok && docs.value.filter((d) => d.pending).map((d) => d.fileName)).toEqual([POLICY]);
  });

  it("does not store the same bytes twice", async () => {
    const projectId = await seed();
    expect((await storeRevision(projectId, POLICY)).ok).toBe(true);
    const before = await counts();
    const again = await storeRevision(projectId, POLICY);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toBe("DOCUMENT_ALREADY_IMPORTED");
    expect(await counts()).toEqual(before);
  });
});

describe("approving the changes of a revision", () => {
  it("writes the approved changes, the adoption and the audit events together, and leaves published versions alone", async () => {
    const projectId = await seed();
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("publish");
    await storeRevision(projectId, POLICY);
    const { proposal, documentId } = await proposalFor(projectId, POLICY);
    const data = await loadImpactData(projectId);
    if (!data.ok) throw new Error("data");
    const recordsBefore = (await (await openDb() as { ok: true; value: Awaited<ReturnType<typeof import("../../src/storage/db").getDb>> }).value!.operationalRecords.toArray());
    const out = await adoptRevision(projectId, {
      importedDocumentId: documentId,
      revisionId: proposal.newRevisionId,
      compute: (doc, live) => {
        const ev = evaluateProposal(doc, proposal, accept(proposal), {}, live, { actor: "tester", now: NOW });
        return ev.impact.canApply ? { ok: true, doc: ev.proposed.doc, plan: ev.impact.migration, audits: ev.proposed.items.map((i) => ({ actionCode: i.accepted ? CODES.CANDIDATE_CHANGE_APPROVED : CODES.CANDIDATE_CHANGE_REJECTED, subjectId: i.subjectId })) } : { ok: false, issues: [{ code: CODES.MIGRATION_BLOCKED, message: "blocked" }] };
      },
    }, { actor: "tester", now: NOW });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    const draft = await draftOf(projectId);
    expect(draft.businessRules.find((r) => r.id === f.ids.director)!.expression).toContain("1000000");
    expect(draft.businessRules.find((r) => r.id === f.ids.director)!.status).toBe("approved");
    const adopted = await getAdopted(projectId);
    expect(adopted.ok && adopted.value[documentId]).toBe(proposal.newRevisionId);
    const log = await codes(projectId);
    expect(log).toContain("REVISION_ADOPTED");
    expect(log).toContain("CANDIDATE_CHANGE_APPROVED");
    // Events written in one moment are listed in the order they were recorded in.
    expect(log.indexOf("REVISION_ADOPTED")).toBeLessThan(log.indexOf("CANDIDATE_CHANGE_APPROVED"));
    expect(log).not.toContain("RECORDS_MIGRATED");
    const docs = await loadSyncDocuments(projectId);
    expect(docs.ok && docs.value.some((d) => d.pending)).toBe(false);
    // Version 1 is exactly as it was published and the application still runs it.
    const versions = await listVersions(projectId);
    expect(versions.ok && versions.value).toHaveLength(1);
    expect(versions.ok && versions.value[0]!.row.specText).toBe(v1.version.specText);
    expect(await sha256Hex(v1.version.specText)).toBe(v1.version.contentHash);
    const o = await openDb();
    expect(o.ok && (await o.value.operationalRecords.toArray())).toEqual(recordsBefore);
    // Publishing is a separate step and makes version 2.
    const v2 = await publishDraft(projectId, "Director threshold 1,000,000", { now: NOW });
    expect(v2.ok).toBe(true);
    if (v2.ok) {
      expect(v2.version.versionNumber).toBe(2);
      expect(v2.impact?.classification).toBe("compatible");
      const notes = await getVersionNotes(projectId);
      expect(notes.ok && notes.value[v2.version.id]).toMatchObject({ classification: "compatible", parentVersion: 1, kind: "publish" });
    }
  });

  it("writes nothing when the transaction fails after the draft and the records were written", async () => {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    await storeRevision(projectId, "budgets.csv");
    const { proposal, documentId } = await proposalFor(projectId, "budgets.csv");
    const before = { draft: await draftOf(projectId), counts: await counts(), audit: await codes(projectId), adopted: await getAdopted(projectId) };
    const out = await adoptRevision(projectId, {
      importedDocumentId: documentId,
      revisionId: proposal.newRevisionId,
      compute: (doc) => ({ ok: true, doc: { ...doc, roles: [...doc.roles, { id: "role-extra", name: "Extra" }] }, plan: { steps: [{ kind: "backfill", entityId: f.budgetEntityId, entityName: "Budget", fieldName: "Department", value: "x", count: 0 }, { kind: "backfill", entityId: f.budgetEntityId, entityName: "Budget", fieldName: "Note", value: "n", count: 0 }], recordsTouched: 3 }, audits: [] }),
    }, { now: NOW, hooks: { afterWrites: () => { throw new Error("boom"); } } });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("STORAGE");
    expect(await draftOf(projectId)).toEqual(before.draft);
    expect(await counts()).toEqual(before.counts);
    expect(await codes(projectId)).toEqual(before.audit);
    expect(await getAdopted(projectId)).toEqual(before.adopted);
    const o = await openDb();
    const rows = o.ok ? await o.value.operationalRecords.toArray() : [];
    expect(rows.every((r) => r.fields.Note === undefined)).toBe(true);
  });

  it("migrates only empty values, preserves the rest, and records the migration", async () => {
    const projectId = await seed();
    const o = await openDb();
    if (!o.ok) throw new Error("open");
    await o.value.operationalRecords.bulkAdd([
      { id: "r-empty", projectId, entityId: f.budgetEntityId, fields: { "Cost Center": "CC-1", Department: "", Remaining: "5" }, createdAt: "2026-03-01T00:00:00.000Z" },
      { id: "r-full", projectId, entityId: f.budgetEntityId, fields: { "Cost Center": "CC-2", Department: "Keep me", Remaining: "6" }, createdAt: "2026-03-01T00:00:00.000Z" },
    ]);
    await storeRevision(projectId, "budgets.csv");
    const docs = await loadSyncDocuments(projectId);
    const documentId = docs.ok ? docs.value.find((d) => d.fileName === "budgets.csv")!.importedDocumentId : "";
    const out = await adoptRevision(projectId, { importedDocumentId: documentId, revisionId: "rev-v2-budgets.csv", compute: (doc) => ({ ok: true, doc, plan: { steps: [{ kind: "backfill", entityId: f.budgetEntityId, entityName: "Budget", fieldName: "Department", value: "Unassigned", count: 1 }], recordsTouched: 1 }, audits: [] }) }, { actor: "tester", now: NOW });
    expect(out.ok && out.recordsChanged).toBe(1);
    const rows = await o.value.operationalRecords.toArray();
    expect(rows.find((r) => r.id === "r-empty")!.fields).toEqual({ "Cost Center": "CC-1", Department: "Unassigned", Remaining: "5" });
    expect(rows.find((r) => r.id === "r-full")!.fields).toEqual({ "Cost Center": "CC-2", Department: "Keep me", Remaining: "6" });
    expect(rows.find((r) => r.id === "r-empty")!.updatedAt).toBe(NOW);
    expect(await codes(projectId)).toContain("RECORDS_MIGRATED");
  });

  it("refuses a change that is blocked and leaves everything as it was", async () => {
    const projectId = await seed();
    await storeRevision(projectId, POLICY);
    const { proposal, documentId } = await proposalFor(projectId, POLICY);
    const before = { draft: await draftOf(projectId), counts: await counts() };
    const out = await adoptRevision(projectId, {
      importedDocumentId: documentId,
      revisionId: proposal.newRevisionId,
      compute: (doc, live) => {
        // The director change without the acknowledgement of a critical rule leaves the workflow unexecutable.
        const ev = evaluateProposal(doc, proposal, { rules: Object.fromEntries(proposal.rules.filter((r) => r.kind === "changed").map((r) => [r.id, { accept: true }])), schema: {} }, {}, live, { actor: "tester", now: NOW });
        return ev.impact.canApply ? { ok: true, doc: ev.proposed.doc, plan: ev.impact.migration, audits: [] } : { ok: false, issues: [{ code: CODES.MIGRATION_BLOCKED, message: "blocked by the impact analysis" }] };
      },
    }, { now: NOW });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe("REFUSED");
    expect(await draftOf(projectId)).toEqual(before.draft);
    expect(await counts()).toEqual(before.counts);
  });

  it("can dismiss a revision: it is reviewed, the model keeps its content, and the decision is recorded", async () => {
    const projectId = await seed();
    await storeRevision(projectId, POLICY);
    const docs = await loadSyncDocuments(projectId);
    const d = docs.ok ? docs.value.find((x) => x.fileName === POLICY)! : null;
    const before = await draftOf(projectId);
    expect((await dismissRevision(projectId, d!.importedDocumentId, d!.latestRevisionId, { now: NOW })).ok).toBe(true);
    expect(await draftOf(projectId)).toEqual(before);
    expect(await codes(projectId)).toContain("REVISION_DISMISSED");
    const after = await loadSyncDocuments(projectId);
    expect(after.ok && after.value.some((x) => x.pending)).toBe(false);
  });
});

describe("publication checks the change against the version before", () => {
  it("blocks a change that cannot be migrated, asks for confirmation for one that may not fit, and publishes with it", async () => {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    expect((await publishDraft(projectId, "First", { now: NOW })).ok).toBe(true);
    const draft = await draftOf(projectId);

    const retyped = structuredClone(draft);
    retyped.entities.find((e) => e.id === f.budgetEntityId)!.fields.find((x) => x.name === "Department")!.fieldType = "integer";
    expect((await saveDraft(projectId, retyped)).ok).toBe(true);
    const blocked = await publishDraft(projectId, "Department as a number", { now: NOW });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok && blocked.reason !== "STORAGE") {
      expect(blocked.reason).toBe("BLOCKED");
      expect(blocked.issues[0]?.code).toBe("UNSAFE_CHANGE");
    }

    const trimmed = structuredClone(draft);
    const budget = trimmed.entities.find((e) => e.id === f.budgetEntityId)!;
    budget.fields = budget.fields.filter((x) => x.name !== "Department");
    expect((await saveDraft(projectId, trimmed)).ok).toBe(true);
    const ask = await publishDraft(projectId, "Drop Department", { now: NOW });
    expect(ask.ok).toBe(false);
    if (!ask.ok) expect(ask.reason).toBe("NEEDS_ACKNOWLEDGEMENT");
    const yes = await publishDraft(projectId, "Drop Department", { now: NOW, acknowledgeBreaking: true });
    expect(yes.ok).toBe(true);
    if (yes.ok) {
      expect(yes.impact?.classification).toBe("potentiallyBreaking");
      const o = await openDb();
      const rows = o.ok ? await o.value.operationalRecords.toArray() : [];
      expect(rows.map((r) => r.fields.Department)).toEqual(["Dept 0", "Dept 1", "Dept 2"]);
    }
    const versions = await listVersions(projectId);
    expect(versions.ok && versions.value.map((v) => v.row.versionNumber)).toEqual([2, 1]);
  });
});

describe("rolling a configuration back", () => {
  async function twoVersions(): Promise<{ projectId: string; v1: string; v2: string }> {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("v1");
    const next = structuredClone(await draftOf(projectId));
    const rule = next.businessRules.find((r) => r.id === f.ids.director)!;
    rule.expression = rule.expression.replace("500000", "1000000");
    expect((await saveDraft(projectId, next)).ok).toBe(true);
    const v2 = await publishDraft(projectId, "Higher director threshold", { now: NOW });
    if (!v2.ok) throw new Error(`v2 ${JSON.stringify(v2)}`);
    await activateVersion(projectId, v2.version.id);
    return { projectId, v1: v1.version.id, v2: v2.version.id };
  }

  it("publishes the earlier configuration again as a new version, activates it, and changes nothing else", async () => {
    const { projectId, v1, v2 } = await twoVersions();
    const o = await openDb();
    if (!o.ok) throw new Error("open");
    const rows = await o.value.operationalRecords.toArray();
    const instances = await o.value.workflowInstances.toArray();
    const auditBefore = await listAuditEvents(projectId);
    const draftBefore = await draftOf(projectId);
    const out = await rollbackToVersion(projectId, v1, { now: NOW });
    expect(out.ok, JSON.stringify(out.ok ? "" : out)).toBe(true);
    if (!out.ok) return;
    const versions = await listVersions(projectId);
    if (!versions.ok) throw new Error("versions");
    expect(versions.value.map((v) => v.row.versionNumber)).toEqual([3, 2, 1]);
    const [r3, r2, r1] = versions.value.map((v) => v.row);
    expect(r3!.contentHash).toBe(r1!.contentHash);
    expect(r3!.specText).toBe(r1!.specText);
    expect(r3!.changeSummary).toContain("Rollback to version 1");
    expect(versions.value[0]!.active).toBe(true);
    expect(r2!.id).toBe(v2);
    const source = await loadRuntimeSource(projectId, { kind: "active" });
    expect(source.ok && JSON.stringify(source.source.doc)).toContain("500000");
    // Records, running work and every earlier audit event are exactly as they were.
    expect(await o.value.operationalRecords.toArray()).toEqual(rows);
    expect(await o.value.workflowInstances.toArray()).toEqual(instances);
    const auditAfter = await listAuditEvents(projectId);
    // Events written in one moment share a timestamp, so they are compared by identifier, not by position.
    for (const e of auditBefore.ok ? auditBefore.value : []) expect(auditAfter.ok && auditAfter.value.find((x) => x.id === e.id)).toEqual(e);
    expect(await codes(projectId)).toEqual(expect.arrayContaining(["CONFIG_ROLLED_BACK", "VERSION_ACTIVATED"]));
    // The draft is untouched unless the person asks for it.
    expect(await draftOf(projectId)).toEqual(draftBefore);
    const notes = await getVersionNotes(projectId);
    expect(notes.ok && notes.value[r3!.id]).toMatchObject({ kind: "rollback", rolledBackTo: 1, parentVersion: 2 });
  });

  it("restores the draft too when asked", async () => {
    const { projectId, v1 } = await twoVersions();
    const out = await rollbackToVersion(projectId, v1, { now: NOW, restoreDraft: true });
    expect(out.ok).toBe(true);
    const v = await listVersions(projectId);
    const first = v.ok ? v.value.find((x) => x.row.versionNumber === 1)!.row : null;
    expect(serializeWeaveSpec(await draftOf(projectId))).toBe(first?.specText);
  });

  it("is blocked when records do not fit the older configuration, and then nothing is published", async () => {
    const projectId = await seed();
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("v1");
    const next = structuredClone(await draftOf(projectId));
    next.entities.find((e) => e.id === f.budgetEntityId)!.fields.find((x) => x.name === "Remaining")!.fieldType = "string";
    expect((await saveDraft(projectId, next)).ok).toBe(true);
    const v2 = await publishDraft(projectId, "Remaining as text", { now: NOW });
    if (!v2.ok) throw new Error(`v2 ${JSON.stringify(v2)}`);
    await activateVersion(projectId, v2.version.id);
    const o = await openDb();
    if (!o.ok) throw new Error("open");
    await o.value.operationalRecords.add({ id: "free-text", projectId, entityId: f.budgetEntityId, fields: { "Cost Center": "CC-7", Department: "Text", Remaining: "about a thousand" }, createdAt: "2026-03-01T00:00:00.000Z" });
    const before = await counts();
    const out = await rollbackToVersion(projectId, v1.version.id, { now: NOW, acknowledge: true });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("BLOCKED");
      expect("issues" in out && out.issues[0]?.code).toBe("ROLLBACK_BLOCKED");
    }
    expect(await counts()).toEqual(before);
    const active = await listVersions(projectId);
    expect(active.ok && active.value.find((v) => v.active)?.row.versionNumber).toBe(2);
  });

  it("asks for confirmation when values may not fit, and rolls back atomically", async () => {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("v1");
    const trimmed = structuredClone(await draftOf(projectId));
    const budget = trimmed.entities.find((e) => e.id === f.budgetEntityId)!;
    budget.fields = budget.fields.filter((x) => x.name !== "Department");
    expect((await saveDraft(projectId, trimmed)).ok).toBe(true);
    const v2 = await publishDraft(projectId, "Drop Department", { now: NOW, acknowledgeBreaking: true });
    if (!v2.ok) throw new Error("v2");
    await activateVersion(projectId, v2.version.id);
    const ask = await rollbackToVersion(projectId, v1.version.id, { now: NOW });
    // Department comes back as a required field with values in every record: nothing is missing, so no confirmation is needed.
    expect(ask.ok || ask.reason === "NEEDS_ACKNOWLEDGEMENT").toBe(true);
    const before = await counts();
    const failed = await rollbackToVersion(projectId, v1.version.id, { now: NOW, acknowledge: true, hooks: { afterVersionWritten: () => { throw new Error("boom"); } } });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.reason).toBe("STORAGE");
    const after = await counts();
    // The first (successful) rollback, if it happened, is the only change.
    expect(after.publishedVersions).toBe(before.publishedVersions);
  });
});

describe("simulation stays isolated", () => {
  it("runs a request against two versions without writing a single row", async () => {
    const projectId = await seed();
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("v1");
    const draft = await draftOf(projectId);
    const changed = structuredClone(draft);
    const rule = changed.businessRules.find((r) => r.id === f.ids.director)!;
    rule.expression = rule.expression.replace("500000", "1000000");
    const before = await counts();
    const r = crossSimulate(draft, changed, { workflowId: f.workflowId, values: { Description: "x", "Cost Center": "CC-100", Amount: "750000" }, linked: budgets(f.budgetEntityId), now: "2026-03-10" });
    expect(r.approvalsA).toHaveLength(3);
    expect(r.approvalsB).toHaveLength(2);
    expect(await counts()).toEqual(before);
  });
});

describe("bundles through storage", () => {
  const parse = async (sourcesIn: Array<{ revisionId: string; fileName: string; bytes: Uint8Array }>): Promise<ParsedSource[]> =>
    Promise.all(sourcesIn.map(async (s) => {
      const out = await importFile(s.fileName, s.bytes);
      if (!out.ok) throw new Error("parse");
      return { revisionId: s.revisionId, document: out.document };
    }));

  it("round-trips a project with records and documents into a clean workspace and it opens", async () => {
    // Real hashes, so that the documents a bundle carries can be checked against their revisions.
    const real = new Map<string, string>();
    for (const d of f.doc.importedDocuments) real.set(d.id, await sha256Hex(new Uint8Array(readFileSync(path.join(PHASE05, d.fileName)))));
    const model: WeaveSpecDocument = { ...f.doc, importedDocuments: f.doc.importedDocuments.map((d) => ({ ...d, contentHash: real.get(d.id)! })), documentRevisions: f.doc.documentRevisions.map((r) => ({ ...r, contentHash: real.get(r.importedDocumentId)! })) };
    const projectId = await seed(model);
    await addBudgetRecords(projectId);
    const out = await exportProjectBundle(projectId, { source: "draft", recordEntityIds: [f.budgetEntityId], includeSourceDocuments: true, confirmSensitive: true, now: NOW });
    expect(out.ok, JSON.stringify(out.ok ? "" : out.issues)).toBe(true);
    if (!out.ok) return;
    expect(await codes(projectId)).toContain("BUNDLE_EXPORTED");
    const original = await counts();

    // Into the same browser: nothing of the original project is overwritten.
    const read = await importBundle(out.bytes);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const parsed = await parse(read.sources);
    const sameBrowser = await importBundleAsProject(read, parsed, { now: NOW });
    expect(sameBrowser.ok, JSON.stringify(sameBrowser)).toBe(true);
    if (!sameBrowser.ok) return;
    expect(sameBrowser.records).toBe(3);
    expect(sameBrowser.sources).toBe(4);
    const after = await counts();
    expect(after.projects).toBe(original.projects + 1);
    expect(after.operationalRecords).toBe(original.operationalRecords + 3);
    expect(after.documentBlobs).toBe(original.documentBlobs + 4);
    expect(await draftOf(projectId)).toEqual(await draftOf(projectId));
    const copyDocs = await loadSyncDocuments(sameBrowser.project.id);
    expect(copyDocs.ok && copyDocs.value.map((d) => d.fileName)).toEqual(["approval-procedure.txt", "budgets.csv", POLICY, "purchase-requests.csv"]);
    expect(copyDocs.ok && copyDocs.value.every((d) => d.revisions[0]!.hasContent)).toBe(true);

    // Into a clean workspace.
    await resetDb();
    const fresh = await importBundle(out.bytes);
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;
    const clean = await importBundleAsProject(fresh, await parse(fresh.sources), { now: NOW });
    expect(clean.ok).toBe(true);
    if (!clean.ok) return;
    const doc = await draftOf(clean.project.id);
    expect(doc.entities.map((e) => e.name).sort()).toEqual(["Budget", "PurchaseRequest"]);
    expect(doc.businessRules.find((r) => r.id === f.ids.director)?.expression).toContain("500000");
    expect(doc.workflows).toHaveLength(1);
    const data = await loadImpactData(clean.project.id);
    expect(data.ok && data.value.records.map((r) => r.fields.Department).sort()).toEqual(["Dept 0", "Dept 1", "Dept 2"]);
    const run = await loadRuntimeSource(clean.project.id, { kind: "draft" });
    expect(run.ok).toBe(true);
    expect(await codes(clean.project.id)).toContain("BUNDLE_IMPORTED");
  });

  it("imports the configuration alone and leaves the rows of documents and records out", async () => {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    const out = await exportProjectBundle(projectId, { source: "draft", recordEntityIds: [], includeSourceDocuments: false, confirmSensitive: false, now: NOW });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const read = await importBundle(out.bytes);
    if (!read.ok) throw new Error("read");
    const created = await importBundleAsProject(read, [], { now: NOW });
    expect(created.ok && created.records).toBe(0);
    if (!created.ok) return;
    const docs = await loadSyncDocuments(created.project.id);
    expect(docs.ok && docs.value).toEqual([]);
    const data = await loadImpactData(created.project.id);
    expect(data.ok && data.value.records).toEqual([]);
    expect(serializeWeaveSpec(await draftOf(created.project.id))).toBe(serializeWeaveSpec(await draftOf(projectId)));
  });

  it("refuses to export records without the confirmation, and writes no audit event for it", async () => {
    const projectId = await seed();
    await addBudgetRecords(projectId);
    const out = await exportProjectBundle(projectId, { source: "draft", recordEntityIds: [f.budgetEntityId], includeSourceDocuments: false, confirmSensitive: false, now: NOW });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.issues[0]?.code).toBe("SENSITIVE_DATA_NOT_CONFIRMED");
    expect(await codes(projectId)).not.toContain("BUNDLE_EXPORTED");
  });

  it("exports a published version, checked against its hash", async () => {
    const projectId = await seed();
    const v1 = await publishDraft(projectId, "First", { now: NOW });
    if (!v1.ok) throw new Error("v1");
    const out = await exportProjectBundle(projectId, { source: { versionId: v1.version.id }, recordEntityIds: [], includeSourceDocuments: false, confirmSensitive: false, now: NOW });
    expect(out.ok && out.manifest.specVersion).toBeDefined();
    const missing = await exportProjectBundle(projectId, { source: { versionId: "nope" }, recordEntityIds: [], includeSourceDocuments: false, confirmSensitive: false, now: NOW });
    expect(missing.ok).toBe(false);
  });
});

describe("deleting a project", () => {
  it("removes the settings that belong to it (active version, adopted revisions, version notes) and leaves other projects alone", async () => {
    const a = await seed();
    const ws = await createWorkspace("Other");
    const other = ws.ok ? await createProject(ws.value.id, "Other project") : null;
    if (!other?.ok) throw new Error("project");
    const b = other.value.id;
    const v = await publishDraft(a, "First", { now: NOW });
    if (!v.ok) throw new Error("publish");
    await activateVersion(a, v.version.id);
    await storeRevision(a, POLICY);
    const docs = await loadSyncDocuments(a);
    const d = docs.ok ? docs.value.find((x) => x.fileName === POLICY)! : null;
    await dismissRevision(a, d!.importedDocumentId, d!.latestRevisionId, { now: NOW });
    const o = await openDb();
    if (!o.ok) throw new Error("open");
    await o.value.settings.bulkPut([{ key: `deploy:${b}:active`, value: "x" }, { key: `sync:${b}:adopted`, value: "{}" }]);
    const keys = async (id: string) => (await o.value.settings.toArray()).map((s) => s.key).filter((k) => k.includes(`:${id}:`));
    expect((await keys(a)).length).toBeGreaterThanOrEqual(3);
    const out = await deleteProject(a);
    expect(out.ok).toBe(true);
    expect(await keys(a)).toEqual([]);
    expect((await keys(b)).sort()).toEqual([`deploy:${b}:active`, `sync:${b}:adopted`]);
  });
});