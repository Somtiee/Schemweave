"use client";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Play, Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { cadenceLabel, nextSlotAfter, WEEKDAYS, type Cadence, type RunStatus, type Schedule, type ScheduleKind, type ScheduleRun } from "@/core/schedule/schedule";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { downloadText } from "@/lib/download";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { loadSchedules, removeSchedule, runScheduleNow, saveSchedule, setScheduleEnabled } from "@/storage/repositories/schedules";
import { SCHEDULES_CHANGED } from "./ScheduleAgent";

const TONE: Record<RunStatus, "success" | "warning" | "danger"> = { succeeded: "success", attention: "warning", failed: "danger" };
const STATUS: Record<RunStatus, string> = { succeeded: "succeeded", attention: "needs attention", failed: "failed" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Local schedules of checks and report exports, their next run and their run history. */
export function SchedulesPanel({ projectId, doc }: { projectId: string; doc: WeaveSpecDocument }) {
  const [tick, setTick] = useState(0);
  const loader = useCallback(async () => {
    const r = await loadSchedules(projectId);
    const at = Date.now();
    if (!r.ok) {
      reportStorageError(r.error);
      return { schedules: [] as Schedule[], runs: [] as ScheduleRun[], at };
    }
    return { ...r.value, at };
  }, [projectId]);
  const loaded = useAsyncValue(loader, tick);
  const [owner] = useState(() => globalThis.crypto.randomUUID());
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ScheduleKind>("check");
  const reports = doc.reportLayouts ?? [];
  const [reportId, setReportId] = useState(reports[0]?.id ?? "");
  const [every, setEvery] = useState<Cadence["every"]>("day");
  const [at, setAt] = useState("08:00");
  const [weekday, setWeekday] = useState(1);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    window.addEventListener(SCHEDULES_CHANGED, on);
    return () => window.removeEventListener(SCHEDULES_CHANGED, on);
  }, []);

  const schedules = loaded.value?.schedules ?? [];
  const runs = loaded.value?.runs ?? [];
  const tz = new Date().getTimezoneOffset();
  const nameOf = (id: string) => schedules.find((s) => s.id === id)?.name ?? "(deleted schedule)";

  const add = async () => {
    setError("");
    setMessage("");
    const cadence: Cadence = every === "hour" ? { every } : every === "day" ? { every, at } : { every, at, weekday };
    const out = await saveSchedule(projectId, { name, kind, ...(kind === "reportExport" ? { reportLayoutId: reportId } : {}), cadence, enabled: true });
    if (!out.ok) return reportStorageError(out.error);
    if (!out.value.ok) return setError(out.value.message);
    setMessage(`Added ${out.value.schedule.name}. It first runs at ${when(new Date(nextSlotAfter(cadence, Date.now(), tz)).toISOString())}, if SCHEMWEAVE is open then.`);
    setName("");
    setTick((t) => t + 1);
  };
  const runNow = async (s: Schedule) => {
    setError("");
    const r = await runScheduleNow(projectId, s.id, owner);
    const run = r.ran[0];
    setMessage(run ? `${s.name}: ${run.summary}` : `${s.name} did not run: ${r.skipped[0]?.reason === "LOCKED" ? "another tab is running a schedule right now; try again in a moment" : "it could not be started"}.`);
    setTick((t) => t + 1);
  };

  return (
    <section aria-labelledby="sched-h" className="space-y-4 rounded-lg border border-border bg-surface p-4" data-testid="schedules">
      <h2 id="sched-h" className="flex items-center gap-2 text-lg font-semibold tracking-tight"><CalendarClock className="h-5 w-5" aria-hidden="true" /> Scheduled checks and exports</h2>
      <p className="rounded-md bg-surface-2 p-2 text-sm" role="note" data-testid="schedules-local-note">
        Schedules run in this browser only while SCHEMWEAVE is open. If it was closed when a run was due, the latest missed run happens once when it opens again, and the run says how many it covers. Running while the browser is closed needs a hosted scheduler, which is not available in local mode.
      </p>

      <form className="flex flex-wrap items-end gap-3" aria-label="Add a schedule" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Field label="Name" className="min-w-48 flex-1">
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-testid="schedule-name" />
        </Field>
        <Field label="Task">
          <Select value={kind} onChange={(e) => setKind(e.target.value as ScheduleKind)} data-testid="schedule-kind">
            <option value="check">Check the draft (validation and policy findings)</option>
            <option value="reportExport" disabled={reports.length === 0}>Export a saved report as CSV</option>
          </Select>
        </Field>
        {kind === "reportExport" ? (
          <Field label="Report">
            <Select value={reportId} onChange={(e) => setReportId(e.target.value)} data-testid="schedule-report">
              {reports.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Repeats">
          <Select value={every} onChange={(e) => setEvery(e.target.value as Cadence["every"])} data-testid="schedule-every">
            <option value="hour">Every hour</option>
            <option value="day">Every day</option>
            <option value="week">Every week</option>
          </Select>
        </Field>
        {every === "week" ? (
          <Field label="Weekday">
            <Select value={String(weekday)} onChange={(e) => setWeekday(Number(e.target.value))} data-testid="schedule-weekday">
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </Select>
          </Field>
        ) : null}
        {every !== "hour" ? (
          <Field label="Local time">
            <Input type="time" value={at} onChange={(e) => setAt(e.target.value)} data-testid="schedule-at" />
          </Field>
        ) : null}
        <Button type="submit" disabled={name.trim() === ""} data-testid="schedule-add">Add schedule</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-danger" data-testid="schedule-error">{error}</p> : null}
      <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="schedule-message">{message}</p>

      {schedules.length === 0 ? <p className="text-sm text-muted" data-testid="no-schedules">No schedule yet.</p> : (
        <Table caption="Schedules of this project">
          <thead><tr><Th>Name</Th><Th>Task</Th><Th>When</Th><Th>Next run</Th><Th>Last run</Th><Th>Actions</Th></tr></thead>
          <tbody data-testid="schedule-list">
            {schedules.map((s) => {
              const last = runs.find((r) => r.scheduleId === s.id);
              const lastDue = runs.filter((r) => r.scheduleId === s.id && r.trigger === "due").map((r) => Date.parse(r.slot)).reduce((m, v) => Math.max(m, v), Date.parse(s.createdAt));
              const next = nextSlotAfter(s.cadence, Math.max(lastDue, (loaded.value?.at ?? 0) - 1), tz);
              return (
                <tr key={s.id} data-testid="schedule-row" data-enabled={s.enabled ? "yes" : "no"}>
                  <Td className="font-medium"><UntrustedText value={s.name} /></Td>
                  <Td>{s.kind === "check" ? "Check the draft" : `Export ${reports.find((l) => l.id === s.reportLayoutId)?.name ?? "(missing report)"}`}</Td>
                  <Td>{cadenceLabel(s.cadence)}</Td>
                  <Td className="whitespace-nowrap text-xs">{s.enabled ? when(new Date(next).toISOString()) : "off"}</Td>
                  <Td>{last ? <Badge tone={TONE[last.status]}>{STATUS[last.status]}</Badge> : <span className="text-xs text-muted">never</span>}</Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" className="h-6 w-6" checked={s.enabled} onChange={(e) => { const { checked } = e.target; void setScheduleEnabled(projectId, s.id, checked).then(() => setTick((t) => t + 1)); }} data-testid="schedule-enabled" /> On
                      </label>
                      <Button size="sm" variant="secondary" onClick={() => void runNow(s)} data-testid="schedule-run-now"><Play className="h-3.5 w-3.5" aria-hidden="true" /> Run now</Button>
                      <Button size="sm" variant="danger" onClick={() => void removeSchedule(projectId, s.id).then(() => setTick((t) => t + 1))} aria-label={`Delete the schedule ${s.name}`} data-testid="schedule-delete"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      {runs.length > 0 ? (
        <Table caption="Run history, newest first">
          <thead><tr><Th>Started</Th><Th>Schedule</Th><Th>How</Th><Th>Status</Th><Th>Result</Th><Th>File</Th></tr></thead>
          <tbody data-testid="schedule-runs">
            {runs.slice(0, 30).map((r) => (
              <tr key={r.id} data-testid="schedule-run" data-status={r.status} data-trigger={r.trigger}>
                <Td className="whitespace-nowrap text-xs">{when(r.startedAt)}</Td>
                <Td><UntrustedText value={nameOf(r.scheduleId)} /></Td>
                <Td className="text-xs">{r.trigger === "manual" ? "run now" : r.missed > 0 ? `catch-up, covers ${r.missed + 1} missed runs` : "on time"}</Td>
                <Td><Badge tone={TONE[r.status]}>{STATUS[r.status]}</Badge></Td>
                <Td className="min-w-48 text-sm"><UntrustedText value={r.summary} /></Td>
                <Td>{r.output ? <Button size="sm" variant="ghost" onClick={() => downloadText(r.output!.fileName, r.output!.text, "text/csv")} data-testid="schedule-download">Download</Button> : <span className="text-xs text-muted">none</span>}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      ) : null}
    </section>
  );
}
