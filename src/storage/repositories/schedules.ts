import { CODES } from "../../core/registry/codes";
import { dueRuns, MAX_RUNS_KEPT, MAX_SCHEDULES, runTask, scheduleProblem, type Schedule, type ScheduleRun, type TaskInput } from "../../core/schedule/schedule";
import { newId } from "../../core/weavespec/ids";
import { withDb, type SchemweaveDB } from "../db";
import type { Result } from "../errors";
import { loadRuntimeData } from "./app";
import { loadDraft } from "./drafts";

/**
 * Local schedules (Phase 08A), kept in the settings table under `schedule:<projectId>:` so project export, deletion and
 * restore include them. A run is claimed in one IndexedDB transaction before it starts: the claim fails when another
 * tab holds the lock or when a run already covers the slot, so the same slot never runs twice. Locks expire, so a tab
 * closed in the middle of a run does not block the schedule.
 */

const key = (projectId: string, part: "list" | "runs" | "lock") => `schedule:${projectId}:${part}`;
export const LOCK_MS = 120_000;

function parse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

async function read(db: SchemweaveDB, projectId: string): Promise<{ schedules: Schedule[]; runs: ScheduleRun[]; lock: { owner: string; until: number } | null }> {
  const [list, runs, lock] = await Promise.all([db.settings.get(key(projectId, "list")), db.settings.get(key(projectId, "runs")), db.settings.get(key(projectId, "lock"))]);
  return { schedules: parse<Schedule[]>(list?.value, []), runs: parse<ScheduleRun[]>(runs?.value, []), lock: parse<{ owner: string; until: number } | null>(lock?.value, null) };
}

export function loadSchedules(projectId: string): Promise<Result<{ schedules: Schedule[]; runs: ScheduleRun[] }>> {
  return withDb(async (db) => {
    const r = await read(db, projectId);
    return { schedules: r.schedules, runs: [...r.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)) };
  });
}

export type ScheduleWrite = { ok: true; schedule: Schedule } | { ok: false; message: string };

/** Adds or replaces a schedule. Checked against the draft, so a report export names a report that exists. */
export async function saveSchedule(projectId: string, input: Omit<Schedule, "id" | "createdAt"> & { id?: string }, now = new Date().toISOString()): Promise<Result<ScheduleWrite>> {
  const draft = await loadDraft(projectId);
  const doc = draft.ok ? (draft.value?.document ?? null) : null;
  const problem = scheduleProblem(input, doc);
  if (problem) return { ok: true, value: { ok: false, message: problem } };
  return withDb((db) =>
    db.transaction("rw", db.settings, async (): Promise<ScheduleWrite> => {
      const { schedules } = await read(db, projectId);
      const existing = input.id ? schedules.find((s) => s.id === input.id) : undefined;
      if (input.id && !existing) return { ok: false, message: "The schedule no longer exists." };
      if (!existing && schedules.length >= MAX_SCHEDULES) return { ok: false, message: `A project holds at most ${MAX_SCHEDULES} schedules.` };
      const schedule: Schedule = {
        id: existing?.id ?? newId(),
        name: input.name.trim(),
        kind: input.kind,
        ...(input.kind === "reportExport" && input.reportLayoutId ? { reportLayoutId: input.reportLayoutId } : {}),
        cadence: input.cadence,
        enabled: input.enabled,
        // Changing when a schedule runs starts it again from now, so the change never triggers a run of an old slot.
        createdAt: existing && JSON.stringify(existing.cadence) === JSON.stringify(input.cadence) ? existing.createdAt : now,
      };
      const next = existing ? schedules.map((s) => (s.id === schedule.id ? schedule : s)) : [...schedules, schedule];
      await db.settings.put({ key: key(projectId, "list"), value: JSON.stringify(next) });
      return { ok: true, schedule };
    }),
  );
}

export function setScheduleEnabled(projectId: string, id: string, enabled: boolean, now = new Date().toISOString()): Promise<Result<boolean>> {
  return withDb((db) =>
    db.transaction("rw", db.settings, async () => {
      const { schedules } = await read(db, projectId);
      if (!schedules.some((s) => s.id === id)) return false;
      // Enabling again starts from now: slots missed while it was off are not caught up.
      const next = schedules.map((s) => (s.id === id ? { ...s, enabled, ...(enabled && !s.enabled ? { createdAt: now } : {}) } : s));
      await db.settings.put({ key: key(projectId, "list"), value: JSON.stringify(next) });
      return true;
    }),
  );
}

export function removeSchedule(projectId: string, id: string): Promise<Result<boolean>> {
  return withDb((db) =>
    db.transaction("rw", db.settings, async () => {
      const { schedules } = await read(db, projectId);
      if (!schedules.some((s) => s.id === id)) return false;
      await db.settings.put({ key: key(projectId, "list"), value: JSON.stringify(schedules.filter((s) => s.id !== id)) });
      return true;
    }),
  );
}

export type Claim = { ok: true } | { ok: false; reason: "LOCKED" | "ALREADY_RAN" | "MISSING" };

/** Takes the project's schedule lock for one run. Fails when another owner holds an unexpired lock or the slot already ran. */
export function claimRun(projectId: string, scheduleId: string, slot: string, trigger: ScheduleRun["trigger"], owner: string, nowMs: number): Promise<Result<Claim>> {
  return withDb((db) =>
    db.transaction("rw", db.settings, async (): Promise<Claim> => {
      const { schedules, runs, lock } = await read(db, projectId);
      if (!schedules.some((s) => s.id === scheduleId)) return { ok: false, reason: "MISSING" };
      if (lock && lock.owner !== owner && lock.until > nowMs) return { ok: false, reason: "LOCKED" };
      if (trigger === "due" && runs.some((r) => r.scheduleId === scheduleId && r.trigger === "due" && r.slot === slot)) return { ok: false, reason: "ALREADY_RAN" };
      await db.settings.put({ key: key(projectId, "lock"), value: JSON.stringify({ owner, until: nowMs + LOCK_MS }) });
      return { ok: true };
    }),
  );
}

/** Records a finished run with an audit event and releases the lock. A second record for the same due slot is dropped. */
export function finishRun(projectId: string, run: ScheduleRun, owner: string): Promise<Result<boolean>> {
  return withDb((db) =>
    db.transaction("rw", db.settings, db.auditEvents, async () => {
      const { runs, lock } = await read(db, projectId);
      const duplicate = run.trigger === "due" && runs.some((r) => r.scheduleId === run.scheduleId && r.trigger === "due" && r.slot === run.slot);
      if (!duplicate) {
        // Only the newest runs keep their exported file, so the history stays small.
        const next = [...runs, run].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).slice(-MAX_RUNS_KEPT);
        const withFiles = next.map((r, i) => (i < next.length - 10 && r.output ? (({ output: _o, ...rest }) => (void _o, rest))(r) : r));
        await db.settings.put({ key: key(projectId, "runs"), value: JSON.stringify(withFiles) });
        await db.auditEvents.add({ id: newId(), projectId, timestamp: run.finishedAt, actor: "scheduler", actionCode: CODES.SCHEDULE_RAN, subjectId: run.scheduleId });
      }
      if (lock?.owner === owner) await db.settings.delete(key(projectId, "lock"));
      return !duplicate;
    }),
  );
}

export interface RunReport {
  ran: ScheduleRun[];
  skipped: Array<{ scheduleId: string; reason: string }>;
}

async function taskInput(projectId: string, tzOffsetMinutes: number, nowMs: number): Promise<TaskInput | string> {
  const [draft, data] = await Promise.all([loadDraft(projectId), loadRuntimeData(projectId)]);
  if (!draft.ok || !draft.value?.document) return "The draft could not be read.";
  if (!data.ok) return "The records could not be read.";
  const today = new Date(nowMs - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
  const d = data.value;
  return {
    doc: draft.value.document,
    today,
    tzOffsetMinutes,
    data: {
      records: d.records,
      instances: d.instances.map((r) => ({ id: r.id, workflowId: r.workflowId, recordId: r.instance.recordId, state: r.instance.state, status: r.instance.status, createdAt: r.instance.createdAt, updatedAt: r.instance.updatedAt, history: r.instance.history.map((h) => ({ at: h.at, from: h.from, to: h.to, automatic: h.automatic, event: h.event })) })),
      audit: d.audit.map((a) => ({ timestamp: a.timestamp, actionCode: a.actionCode, subjectId: a.subjectId })),
    },
  };
}

async function runOne(projectId: string, schedule: Schedule, slot: string, missed: number, trigger: ScheduleRun["trigger"], owner: string, nowMs: number, tz: number, report: RunReport): Promise<void> {
  const claim = await claimRun(projectId, schedule.id, slot, trigger, owner, nowMs);
  if (!claim.ok || !claim.value.ok) {
    report.skipped.push({ scheduleId: schedule.id, reason: claim.ok && !claim.value.ok ? claim.value.reason : "STORAGE" });
    return;
  }
  const startedAt = new Date(nowMs).toISOString();
  const input = await taskInput(projectId, tz, nowMs);
  const result = typeof input === "string" ? { status: "failed" as const, summary: input } : runTask(schedule, input);
  const run: ScheduleRun = { id: newId(), scheduleId: schedule.id, slot, trigger, startedAt, finishedAt: new Date().toISOString(), missed, ...result };
  const done = await finishRun(projectId, run, owner);
  if (done.ok && done.value) report.ran.push(run);
  else report.skipped.push({ scheduleId: schedule.id, reason: done.ok ? "ALREADY_RAN" : "STORAGE" });
}

/** Runs every due schedule of a project once. Safe to call from several tabs at the same moment. */
export async function runDueSchedules(projectId: string, owner: string, nowMs = Date.now(), tzOffsetMinutes = new Date(nowMs).getTimezoneOffset()): Promise<RunReport> {
  const report: RunReport = { ran: [], skipped: [] };
  const loaded = await loadSchedules(projectId);
  if (!loaded.ok) return report;
  for (const due of dueRuns(loaded.value.schedules, loaded.value.runs, nowMs, tzOffsetMinutes)) {
    await runOne(projectId, due.schedule, due.slot, due.missed, "due", owner, nowMs, tzOffsetMinutes, report);
  }
  return report;
}

/** Runs one schedule now, whether or not it is due or enabled. It does not count as its next due slot. */
export async function runScheduleNow(projectId: string, scheduleId: string, owner: string, nowMs = Date.now(), tzOffsetMinutes = new Date(nowMs).getTimezoneOffset()): Promise<RunReport> {
  const report: RunReport = { ran: [], skipped: [] };
  const loaded = await loadSchedules(projectId);
  const schedule = loaded.ok ? loaded.value.schedules.find((s) => s.id === scheduleId) : undefined;
  if (!schedule) return { ran: [], skipped: [{ scheduleId, reason: "MISSING" }] };
  await runOne(projectId, schedule, new Date(nowMs).toISOString(), 0, "manual", owner, nowMs, tzOffsetMinutes, report);
  return report;
}
