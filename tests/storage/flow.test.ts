import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";
import { openDb } from "../../src/storage/db";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { createProject } from "../../src/storage/repositories/projects";
import { loadDraftText, saveDraft } from "../../src/storage/repositories/drafts";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { listSimulationRecords } from "../../src/storage/repositories/simulationRecords";
import { addReferenceRecord, listRecordsOf, listWorkflowInstances, publishDraft, saveSimulationResult, startWorkflowInstance, submitWorkflowEvent, type RuntimeOutcome } from "../../src/storage/repositories/flow";
import { simulate } from "../../src/core/lab/simulate";
import { approveRule, correctRule } from "../../src/core/rules/review";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";
import { REVIEW, flagship, type Flagship } from "../core/phase05/support";

expectCoverage("PUBLISH_CREATED", "audit");
expectCoverage("INVALID_CHANGE_SUMMARY", "validation");
expectCoverage("VERSION_NOT_FOUND", "workflowRejection");
expectCoverage("VERSION_HASH_MISMATCH", "workflowRejection");
expectCoverage("EVENT_ALREADY_PROCESSED", "workflowRejection");

let f: Flagship;
beforeAll(async () => {
  f = await flagship();
}, 60_000);

const CENTERS: Array<[string, string]> = [
  ["CC-100", "800000.00"],
  ["CC-300", "120000.00"],
  ["CC-400", "45000.00"],
];

async function project(doc: WeaveSpecDocument = f.doc, name = `P-${Math.random()}`): Promise<string> {
  const ws = await createWorkspace(`W-${name}`);
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, name);
  if (!p.ok) throw new Error("project");
  const saved = await saveDraft(p.value.id, doc);
  if (!saved.ok) throw new Error(`draft: ${JSON.stringify(saved).slice(0, 300)}`);
  return p.value.id;
}

async function withBudgets(projectId: string): Promise<void> {
  const budget = f.doc.entities.find((e) => e.id === f.budgetEntityId)!;
  for (const [cc, rem] of CENTERS) {
    const r = await addReferenceRecord(projectId, budget, { "Cost Center": cc, Department: "Synthetic", Remaining: rem });
    if (!r.ok) throw new Error("budget");
  }
}

async function published(projectId: string, summary = "First version"): Promise<string> {
  const p = await publishDraft(projectId, summary);
  if (!p.ok) throw new Error(`publish: ${JSON.stringify(p).slice(0, 400)}`);
  return p.version.id;
}

const okOut = (r: RuntimeOutcome) => {
  if (!r.ok) throw new Error(`${r.reason}: ${r.message}`);
  return r;
};

async function snapshot(projectId: string) {
  const opened = await openDb();
  if (!opened.ok) throw new Error("open");
  const db = opened.value;
  return {
    instances: await db.workflowInstances.where("projectId").equals(projectId).sortBy("id"),
    events: await db.workflowEvents.where("projectId").equals(projectId).sortBy("id"),
    records: await db.operationalRecords.where("projectId").equals(projectId).sortBy("id"),
    audit: (await db.auditEvents.where("projectId").equals(projectId).toArray()).map((a) => a.actionCode).sort(),
    draft: await loadDraftText(projectId),
    versions: await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber"),
  };
}

async function remaining(projectId: string, cc: string): Promise<unknown> {
  const rows = await listRecordsOf(projectId, f.budgetEntityId);
  return rows.ok ? rows.value.find((r) => r.fields["Cost Center"] === cc)?.fields.Remaining : undefined;
}

const request = (versionId: string, amount: string, cc = "CC-100", eventId = `s-${Math.random()}`) => ({ versionId, workflowId: f.workflowId, actorRole: "Requester", data: { Description: "Synthetic", "Cost Center": cc, Amount: amount }, eventId });

describe("publishing", () => {
  beforeEach(resetDb);

  it("refuses an empty or over-long change summary and publishes nothing", async () => {
    const projectId = await project();
    for (const s of ["", "   ", "x".repeat(501)]) {
      const r = await publishDraft(projectId, s);
      expect(r).toMatchObject({ ok: false, reason: "SUMMARY", issues: [{ code: "INVALID_CHANGE_SUMMARY" }] });
    }
    expect((await listPublishedVersions(projectId)).ok && (await listPublishedVersions(projectId))).toMatchObject({ value: [] });
  });

  it("blocks a workflow with an analysis error, so an invalid workflow never becomes a published configuration", async () => {
    const doc = structuredClone(f.doc);
    const w = doc.workflows.find((x) => x.id === f.workflowId)!;
    const approval = w.states.find((s) => s.kind === "approval")!;
    w.transitions = w.transitions.filter((t) => !(t.from === approval.id && t.event === "reject"));
    const projectId = await project(doc);
    const r = await publishDraft(projectId, "Broken");
    expect(r).toMatchObject({ ok: false, reason: "BLOCKED" });
    if (!r.ok && r.reason === "BLOCKED") expect(r.issues.map((i) => i.code)).toContain("UNHANDLED_OUTCOME");
    expect(await listPublishedVersions(projectId)).toEqual({ ok: true, value: [] });
    expect(await listAuditEvents(projectId)).toEqual({ ok: true, value: [] });
  });

  it("writes the version and its PUBLISH_CREATED audit event together, or neither", async () => {
    const projectId = await project();
    const failed = await publishDraft(projectId, "Will fail", { hooks: { afterVersionWritten: () => Promise.reject(new Error("injected")) } });
    expect(failed).toMatchObject({ ok: false, reason: "STORAGE" });
    expect(await listPublishedVersions(projectId)).toEqual({ ok: true, value: [] });
    expect(await listAuditEvents(projectId)).toEqual({ ok: true, value: [] });
    const id = await published(projectId);
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value.map((a) => [a.actionCode, a.subjectId])).toEqual([["PUBLISH_CREATED", id]]);
  });
});

describe("the persisted runtime", () => {
  beforeEach(resetDb);

  it("runs the flagship request end to end: records, budget reservation, notifications and audit trail", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    const start = okOut(await startWorkflowInstance(projectId, request(versionId, "60000.00", "CC-300")));
    const id = start.instance.id;
    const sup = okOut(await submitWorkflowEvent(projectId, id, { eventId: "e-sup", name: "approve", actorRole: "Supervisor" }));
    expect(sup.instance.status).toBe("active");
    expect(await remaining(projectId, "CC-300")).toBe("120000");
    const fin = okOut(await submitWorkflowEvent(projectId, id, { eventId: "e-fin", name: "approve", actorRole: "Finance" }));
    expect(fin.instance.status).toBe("completed");
    expect(await remaining(projectId, "CC-300")).toBe("60000");
    const rows = await listWorkflowInstances(projectId);
    expect(rows.ok && rows.value.map((r) => [r.status, r.versionId])).toEqual([["completed", versionId]]);
    const requests = await listRecordsOf(projectId, f.entityId);
    expect(requests.ok && requests.value.map((r) => r.fields.Amount)).toEqual(["60000"]);
    const audit = await listAuditEvents(projectId);
    const codes = audit.ok ? audit.value.map((a) => a.actionCode) : [];
    // Events written in one transaction share a timestamp, so their order within the event is not defined; compare as a multiset.
    expect(codes.filter((c) => c !== "RECORD_CREATED" && c !== "PUBLISH_CREATED").sort()).toEqual(["RECORD_UPDATED", "WORKFLOW_COMPLETED", "WORKFLOW_STARTED", "WORKFLOW_TRANSITIONED", "WORKFLOW_TRANSITIONED", "WORKFLOW_TRANSITIONED"]);
    expect(codes.filter((c) => c === "RECORD_CREATED")).toHaveLength(CENTERS.length + 1);
  });

  it("refuses invalid input and writes nothing", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    const before = await snapshot(projectId);
    const r = await startWorkflowInstance(projectId, request(versionId, "not a number"));
    expect(r).toMatchObject({ ok: false, reason: "REJECTED", code: "INVALID_INPUT" });
    expect(await snapshot(projectId)).toEqual(before);
  });

  it("applies a repeated event once, even when both copies arrive together", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    const id = okOut(await startWorkflowInstance(projectId, request(versionId, "50000", "CC-300"))).instance.id;
    okOut(await submitWorkflowEvent(projectId, id, { eventId: "sup", name: "approve", actorRole: "Supervisor" }));
    const [a, b] = await Promise.all([submitWorkflowEvent(projectId, id, { eventId: "fin", name: "approve", actorRole: "Finance" }), submitWorkflowEvent(projectId, id, { eventId: "fin", name: "approve", actorRole: "Finance" })]);
    const outs = [okOut(a), okOut(b)];
    expect(outs.map((o) => o.duplicate).sort()).toEqual([false, true]);
    const again = okOut(await submitWorkflowEvent(projectId, id, { eventId: "fin", name: "approve", actorRole: "Finance" }));
    expect(again.duplicate).toBe(true);
    expect(await remaining(projectId, "CC-300")).toBe("70000");
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value.filter((x) => x.actionCode === "RECORD_UPDATED")).toHaveLength(1);
  });

  it("records a refused event, answers a repeat of it the same way, and changes nothing", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    const id = okOut(await startWorkflowInstance(projectId, request(versionId, "1000"))).instance.id;
    const before = (await snapshot(projectId)).instances;
    const r1 = await submitWorkflowEvent(projectId, id, { eventId: "x", name: "approve", actorRole: "Director" });
    expect(r1).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
    const r2 = await submitWorkflowEvent(projectId, id, { eventId: "x", name: "approve", actorRole: "Supervisor" });
    expect(r2).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED", details: ["EVENT_ALREADY_PROCESSED"] });
    expect((await snapshot(projectId)).instances).toEqual(before);
  });

  it("keeps a running instance on its version after the draft changes and a new version is published", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const v1 = await published(projectId);
    const a = okOut(await startWorkflowInstance(projectId, request(v1, "60000"))).instance.id;
    // Raise the finance threshold to 70,000 in the draft, approve it again, and publish version 2.
    let doc = structuredClone(f.doc);
    const c = correctRule(doc, f.ids.finance, { structured: { value: "70000" } }, REVIEW);
    if (!c.ok) throw new Error("correct");
    const ap = approveRule(c.doc, f.ids.finance, REVIEW, { acknowledgeCritical: true });
    if (!ap.ok) throw new Error("approve");
    doc = ap.doc;
    expect((await saveDraft(projectId, doc)).ok).toBe(true);
    const v2 = await published(projectId, "Finance from 70,000");
    const b = okOut(await startWorkflowInstance(projectId, request(v2, "60000"))).instance.id;
    const aSup = okOut(await submitWorkflowEvent(projectId, a, { eventId: "a1", name: "approve", actorRole: "Supervisor" }));
    const bSup = okOut(await submitWorkflowEvent(projectId, b, { eventId: "b1", name: "approve", actorRole: "Supervisor" }));
    expect(aSup.instance.status).toBe("active"); // version 1: 60,000 needs finance
    expect(bSup.instance.status).toBe("completed"); // version 2: it does not
    expect(aSup.instance.version?.id).toBe(v1);
    expect(bSup.instance.version?.id).toBe(v2);
    const versions = await listPublishedVersions(projectId);
    expect(versions.ok && versions.value.map((v) => v.versionNumber)).toEqual([1, 2]);
  });

  it("refuses to run a version that does not exist or does not match its content hash", async () => {
    const projectId = await project();
    expect(await startWorkflowInstance(projectId, request("no-such-version", "1"))).toMatchObject({ ok: false, code: "VERSION_NOT_FOUND" });
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    await opened.value.publishedVersions.add({ id: "forged", projectId, versionNumber: 99, specText: "{}", contentHash: "0".repeat(64), changeSummary: "forged", createdAt: "2026-01-01T00:00:00.000Z", active: false });
    expect(await startWorkflowInstance(projectId, request("forged", "1"))).toMatchObject({ ok: false, code: "VERSION_HASH_MISMATCH" });
  });

  it("never reports success when the write fails: a failure at any event leaves every table as it was", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    const ids: string[] = [];
    for (const amount of ["1000", "60000", "600000"]) ids.push(okOut(await startWorkflowInstance(projectId, request(versionId, amount))).instance.id);
    const ROLES = ["Supervisor", "Finance", "Director", "Requester"];
    let n = 0;
    await fc.assert(
      fc.asyncProperty(fc.nat(2), fc.constantFrom(...ROLES), fc.constantFrom("approve", "reject", "return", "withdraw"), fc.boolean(), async (which, role, name, failing) => {
        const instanceId = ids[which]!;
        const eventId = `p-${n++}`;
        const before = await snapshot(projectId);
        const out = await submitWorkflowEvent(projectId, instanceId, { eventId, name, actorRole: role }, failing ? { hooks: { afterInstanceWritten: () => Promise.reject(new Error("injected")) } } : {});
        const after = await snapshot(projectId);
        if (failing && out.ok === false && out.reason === "STORAGE") {
          expect(after).toEqual(before);
          return;
        }
        // Without a failure, or when the event is refused before anything is written, the outcome says what happened.
        if (out.ok) {
          expect(after.events.length).toBe(before.events.length + 1);
          expect(after.instances.find((i) => i.id === instanceId)?.instance).toEqual(out.instance);
        } else {
          expect(out.reason).toBe("REJECTED");
          expect(after.instances).toEqual(before.instances);
          expect(after.records).toEqual(before.records);
          expect(after.audit).toEqual(before.audit);
        }
      }),
    );
  }, 120_000);
});

describe("designer changes reach the draft quickly (Requirement 17.2)", () => {
  beforeEach(resetDb);

  it("saves an edit to a 100-node workflow within 500 ms", async () => {
    const { createWorkflow, addNode, connect, updateNode } = await import("../../src/core/flow/edit");
    const { changeDraft } = await import("../../src/storage/repositories/modeling");
    let doc = structuredClone(f.doc);
    const created = createWorkflow(doc, "Large", f.entityId);
    if (!created.ok) throw new Error("create");
    doc = created.doc;
    const wf = created.id ?? "";
    let prev = doc.workflows.find((w) => w.id === wf)!.states[0]!.id;
    for (let i = 0; i < 98; i++) {
      const r = addNode(doc, wf, "wait", `Step ${i}`);
      if (!r.ok) throw new Error("add");
      doc = r.doc;
      const c = connect(doc, wf, prev, r.id ?? "", `go${i}`);
      if (!c.ok) throw new Error("connect");
      doc = c.doc;
      prev = r.id ?? "";
    }
    const projectId = await project(doc);
    const target = doc.workflows.find((w) => w.id === wf)!.states[50]!.id;
    const t0 = performance.now();
    const out = await changeDraft(projectId, (d) => {
      const r = updateNode(d, wf, target, { label: "Renamed step" });
      return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
    });
    const ms = performance.now() - t0;
    expect(out.ok).toBe(true);
    expect(ms).toBeLessThan(500);
  });
});

describe("simulation stays apart from operational data", () => {
  beforeEach(resetDb);

  it("never changes operational records, instances, audit events, the draft or published versions", async () => {
    const projectId = await project();
    await withBudgets(projectId);
    const versionId = await published(projectId);
    okOut(await startWorkflowInstance(projectId, request(versionId, "60000", "CC-300")));
    const before = await snapshot(projectId);
    let saved = 0;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("0", "49999.99", "50000", "500000.01", "45000.01"), fc.array(fc.constantFrom("Supervisor", "Finance", "Director"), { maxLength: 3 }), async (amount, roles) => {
        const run = simulate(f.doc, {
          id: `sim-${saved % 3}`,
          workflowId: f.workflowId,
          now: "2026-03-10",
          initialRecords: { [f.budgetEntityId]: [{ id: "b", "Cost Center": "CC-400", Department: "x", Remaining: "45000.00" }] },
          events: [{ name: "submit", actorRole: "Requester", data: { Description: "x", "Cost Center": "CC-400", Amount: amount } }, ...roles.map((r) => ({ name: "approve", actorRole: r }))],
          assertions: [],
        });
        const r = await saveSimulationResult(projectId, run);
        expect(r.ok).toBe(true);
        saved++;
        expect(await snapshot(projectId)).toEqual(before);
      }),
    );
    const sims = await listSimulationRecords(projectId);
    expect(sims.ok && sims.value.length).toBeGreaterThan(0);
    // The simulated budget never touched the operational one.
    expect(await remaining(projectId, "CC-400")).toBe("45000");
  }, 120_000);
});
