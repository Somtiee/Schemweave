import { beforeEach, describe, expect, it } from "vitest";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { createProject } from "../../src/storage/repositories/projects";
import { saveDraft } from "../../src/storage/repositories/drafts";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { claimRun, finishRun, LOCK_MS, loadSchedules, removeSchedule, runDueSchedules, runScheduleNow, saveSchedule, setScheduleEnabled } from "../../src/storage/repositories/schedules";
import { deleteProject } from "../../src/storage/dataManagement";
import { getDb } from "../../src/storage/db";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";

expectCoverage("SCHEDULE_RAN", "audit");

function model(): WeaveSpecDocument {
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "w", name: "Schedules" },
    importedDocuments: [],
    documentRevisions: [],
    entities: [{ id: "item", name: "Item", sourceReferences: [], fields: [{ id: "pk", name: "Code", fieldType: "string", isPrimaryKey: true, sourceReferences: [] }] }],
    relationships: [],
    businessRules: [],
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  } as unknown as WeaveSpecDocument;
}

async function setup() {
  const ws = await createWorkspace(`W-${Math.random()}`);
  if (!ws.ok) throw new Error("ws");
  const p = await createProject(ws.value.id, `P-${Math.random()}`);
  if (!p.ok) throw new Error("p");
  const saved = await saveDraft(p.value.id, model());
  if (!saved.ok) throw new Error("draft");
  return p.value.id;
}
const CREATED = "2026-03-10T07:00:00.000Z";
async function daily(projectId: string) {
  const s = await saveSchedule(projectId, { name: "Daily check", kind: "check", cadence: { every: "day", at: "08:00" }, enabled: true }, CREATED);
  if (!s.ok || !s.value.ok) throw new Error("save");
  return s.value.schedule;
}

describe("local schedules", () => {
  beforeEach(resetDb);

  it("runs a due check once, records it with an audit event, and does not run it again for the same slot", async () => {
    const projectId = await setup();
    const s = await daily(projectId);
    const now = Date.parse("2026-03-10T09:00:00.000Z");
    const first = await runDueSchedules(projectId, "tab-a", now, 0);
    expect(first.ran).toHaveLength(1);
    expect(first.ran[0]).toMatchObject({ scheduleId: s.id, slot: "2026-03-10T08:00:00.000Z", trigger: "due", status: "succeeded" });
    expect((await runDueSchedules(projectId, "tab-a", now + 60_000, 0)).ran).toEqual([]);
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value.filter((a) => a.actionCode === "SCHEDULE_RAN").length).toBe(1);
  });

  it("two tabs at the same moment: exactly one of them runs the slot", async () => {
    const projectId = await setup();
    await daily(projectId);
    const now = Date.parse("2026-03-10T09:00:00.000Z");
    const [a, b] = await Promise.all([runDueSchedules(projectId, "tab-a", now, 0), runDueSchedules(projectId, "tab-b", now, 0)]);
    expect(a.ran.length + b.ran.length).toBe(1);
    const loaded = await loadSchedules(projectId);
    expect(loaded.ok && loaded.value.runs.length).toBe(1);
  });

  it("a held lock refuses another tab until it expires; a recorded slot refuses a second claim", async () => {
    const projectId = await setup();
    const s = await daily(projectId);
    const now = Date.parse("2026-03-10T09:00:00.000Z");
    expect(await claimRun(projectId, s.id, "2026-03-10T08:00:00.000Z", "due", "tab-a", now)).toEqual({ ok: true, value: { ok: true } });
    expect(await claimRun(projectId, s.id, "2026-03-10T08:00:00.000Z", "due", "tab-b", now + 1000)).toEqual({ ok: true, value: { ok: false, reason: "LOCKED" } });
    // tab-a closed in the middle of the run: the lock expires.
    expect(await claimRun(projectId, s.id, "2026-03-10T08:00:00.000Z", "due", "tab-b", now + LOCK_MS + 1)).toEqual({ ok: true, value: { ok: true } });
    const finished = await finishRun(projectId, { id: "r1", scheduleId: s.id, slot: "2026-03-10T08:00:00.000Z", trigger: "due", startedAt: "2026-03-10T09:00:00.000Z", finishedAt: "2026-03-10T09:00:01.000Z", status: "succeeded", summary: "ok", missed: 0 }, "tab-b");
    expect(finished).toEqual({ ok: true, value: true });
    expect(await claimRun(projectId, s.id, "2026-03-10T08:00:00.000Z", "due", "tab-c", now + LOCK_MS + 2)).toEqual({ ok: true, value: { ok: false, reason: "ALREADY_RAN" } });
  });

  it("catches up once after three closed days, and a run now does not use up the next due slot", async () => {
    const projectId = await setup();
    const s = await daily(projectId);
    await runDueSchedules(projectId, "tab", Date.parse("2026-03-10T09:00:00.000Z"), 0);
    const later = await runDueSchedules(projectId, "tab", Date.parse("2026-03-13T12:00:00.000Z"), 0);
    expect(later.ran).toMatchObject([{ slot: "2026-03-13T08:00:00.000Z", missed: 2 }]);
    const manual = await runScheduleNow(projectId, s.id, "tab", Date.parse("2026-03-13T20:00:00.000Z"), 0);
    expect(manual.ran).toMatchObject([{ trigger: "manual" }]);
    expect((await runDueSchedules(projectId, "tab", Date.parse("2026-03-14T08:05:00.000Z"), 0)).ran).toMatchObject([{ slot: "2026-03-14T08:00:00.000Z" }]);
  });

  it("a disabled schedule never runs; enabling it again does not catch up the slots it was off for", async () => {
    const projectId = await setup();
    const s = await daily(projectId);
    await setScheduleEnabled(projectId, s.id, false, "2026-03-10T07:30:00.000Z");
    expect((await runDueSchedules(projectId, "tab", Date.parse("2026-03-12T09:00:00.000Z"), 0)).ran).toEqual([]);
    await setScheduleEnabled(projectId, s.id, true, "2026-03-12T09:00:00.000Z");
    expect((await runDueSchedules(projectId, "tab", Date.parse("2026-03-12T09:30:00.000Z"), 0)).ran).toEqual([]);
    expect((await runDueSchedules(projectId, "tab", Date.parse("2026-03-13T08:01:00.000Z"), 0)).ran).toMatchObject([{ missed: 0 }]);
  });

  it("refuses an invalid schedule, removes one, and deleting the project removes its schedules", async () => {
    const projectId = await setup();
    const bad = await saveSchedule(projectId, { name: "Export", kind: "reportExport", reportLayoutId: "missing", cadence: { every: "hour" }, enabled: true });
    expect(bad).toMatchObject({ ok: true, value: { ok: false, message: expect.stringMatching(/no longer exists/) } });
    const s = await daily(projectId);
    expect(await removeSchedule(projectId, s.id)).toEqual({ ok: true, value: true });
    await daily(projectId);
    const db = getDb()!;
    expect((await db.settings.filter((x) => x.key.startsWith(`schedule:${projectId}:`)).toArray()).length).toBeGreaterThan(0);
    const removed = await deleteProject(projectId);
    expect(removed.ok).toBe(true);
    expect(await db.settings.filter((x) => x.key.startsWith(`schedule:${projectId}:`)).count()).toBe(0);
  });
});
