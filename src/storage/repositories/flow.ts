import type { Value } from "../../core/expression/evaluator";
import { logRevision } from "./recordHistory";
import { compileFlow, type CompiledFlow } from "../../core/flow/compile";
import { applyEvent, normalizeValue, startInstance, type Effects, type Evaluation, type EventOutcome, type HistoryEntry, type Instance } from "../../core/flow/engine";
import { preflight } from "../../core/deploy/preflight";
import { analyzeImpact, type ImpactReport } from "../../core/sync/impact";
import { unsafeChanges } from "../../core/sync/unsafe";
import type { SimulationRun } from "../../core/lab/simulate";
import { CODES } from "../../core/registry/codes";
import { validateRecord } from "../../core/schema/validateValue";
import { sha256Hex } from "../../core/weavespec/hash";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import type { Entity } from "../../core/weavespec/schema";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type AuditEventRow, type OperationalRecordRow, type PublishedVersionRow, type SchemweaveDB, type WorkflowInstanceRow } from "../db";
import type { Result, StorageError } from "../errors";
import { loadDraft } from "./drafts";
import { createPublishedVersion } from "./publishedVersions";
import { latestPublished, loadImpactData, saveVersionNote } from "./sync";

/**
 * WeaveFlow persistence (Phase 05). Draft workflows live in the draft; a running instance is pinned to one published
 * version and never reads the draft. Every event is processed in one Local_Store transaction: the instance, the
 * processed-event row, the operational records and the audit events are written together, or nothing is written and
 * the caller is told so. A repeated event id is answered from the processed-event row and applied once.
 */

export const MAX_CHANGE_SUMMARY = 500;

export type PublishOutcome =
  | { ok: true; version: PublishedVersionRow; impact: ImpactReport | null }
  | { ok: false; reason: "SUMMARY" | "BLOCKED" | "NOT_FOUND" | "NEEDS_ACKNOWLEDGEMENT"; message: string; issues: ValidationIssue[]; impact?: ImpactReport }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

/**
 * Publishes the draft as the next version after the validator and every WeaveGuard analyzer report no error
 * (Requirement 22.1 to 22.4). An invalid workflow therefore never becomes an executable configuration.
 */
export async function publishDraft(
  projectId: string,
  changeSummary: string,
  options: { actor?: string; now?: string; acknowledgeBreaking?: boolean; hooks?: { afterVersionWritten?: () => void | Promise<void> } } = {},
): Promise<PublishOutcome> {
  const summary = changeSummary.trim();
  if (summary.length < 1 || summary.length > MAX_CHANGE_SUMMARY) {
    return { ok: false, reason: "SUMMARY", message: "Write a change summary of 1 to 500 characters.", issues: [{ code: CODES.INVALID_CHANGE_SUMMARY, severity: "error", path: "changeSummary", message: `the change summary has ${summary.length} characters after trimming; 1 to 500 are allowed` }] };
  }
  const loaded = await loadDraft(projectId);
  if (!loaded.ok) return { ok: false, reason: "STORAGE", message: "The draft could not be read. Nothing was published.", error: loaded.error };
  const doc = loaded.value?.document;
  if (!doc) return { ok: false, reason: "NOT_FOUND", message: "The project has no valid draft. Nothing was published.", issues: loaded.value?.issues ?? [] };
  const errors = preflight(doc).issues.filter((i) => i.severity === "error");
  if (errors.length > 0) return { ok: false, reason: "BLOCKED", message: `Publication is blocked by ${errors.length} error${errors.length === 1 ? "" : "s"}. Nothing was published.`, issues: errors };
  // The change against the version before it: what cannot be migrated blocks, what may not fit needs a confirmation.
  const previous = await latestPublished(projectId);
  let impact: ImpactReport | null = null;
  if (previous) {
    const data = await loadImpactData(projectId, (options.now ?? new Date().toISOString()).slice(0, 10));
    if (data.ok) {
      impact = analyzeImpact(previous.doc, doc, data.value);
      const unsupported = impact.items.filter((i) => i.classification === "unsupported");
      if (unsupported.length > 0) {
        return { ok: false, reason: "BLOCKED", message: `Publication is blocked: ${unsupported[0]?.title}. Nothing was published.`, impact, issues: unsupported.map((i) => ({ code: CODES.UNSAFE_CHANGE, severity: "error" as const, path: "$", message: `${i.title}. ${i.detail}` })) };
      }
      const breaking = impact.items.filter((i) => i.classification === "potentiallyBreaking");
      const removed = unsafeChanges(previous.doc, doc);
      if ((breaking.length > 0 || removed.length > 0) && options.acknowledgeBreaking !== true) {
        return { ok: false, reason: "NEEDS_ACKNOWLEDGEMENT", message: `${breaking.length + removed.length} change${breaking.length + removed.length === 1 ? "" : "s"} against version ${previous.row.versionNumber} may not fit what exists, or remove something the published version uses. Confirm to publish. Nothing was published.`, impact, issues: [...removed, ...breaking.map((i) => ({ code: CODES.UNSAFE_CHANGE, severity: "warning" as const, path: "$", message: `${i.title}. ${i.detail}` }))] };
      }
    }
  }
  const created = await createPublishedVersion(projectId, doc, summary, { audit: { actor: options.actor ?? "user", actionCode: CODES.PUBLISH_CREATED }, ...(options.now ? { now: options.now } : {}), ...(options.hooks ? { hooks: options.hooks } : {}) });
  if (created.ok) {
    await saveVersionNote(projectId, created.version.id, { classification: impact?.classification ?? "none", parentVersion: previous?.row.versionNumber ?? null, kind: "publish", items: impact?.items.length ?? 0 });
    return { ok: true, version: created.version, impact };
  }
  if (created.error) return { ok: false, reason: "STORAGE", message: "The version was not saved. The draft and earlier versions are unchanged.", error: created.error };
  return { ok: false, reason: "BLOCKED", message: "Publication is blocked by validation errors.", issues: created.issues ?? [] };
}

export interface RunnableWorkflow {
  id: string;
  name: string;
  executable: boolean;
  issues: ValidationIssue[];
}
export interface RunnableVersion {
  id: string;
  versionNumber: number;
  contentHash: string;
  changeSummary: string;
  createdAt: string;
  workflows: RunnableWorkflow[];
}

export function listRunnableVersions(projectId: string): Promise<Result<RunnableVersion[]>> {
  return withDb(async (db) => {
    const rows = await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber");
    return rows.reverse().map((v) => {
      const doc = parseWeaveSpec(v.specText).document;
      const workflows = (doc?.workflows ?? []).map((w) => {
        const c = doc ? compileFlow(doc, w.id) : { ok: false as const, issues: [] };
        return { id: w.id, name: w.name, executable: c.ok, issues: c.ok ? [] : c.issues };
      });
      return { id: v.id, versionNumber: v.versionNumber, contentHash: v.contentHash, changeSummary: v.changeSummary, createdAt: v.createdAt, workflows };
    });
  });
}

// ---------- running instances ----------

export type RuntimeOutcome =
  | { ok: true; duplicate: boolean; instance: Instance; steps: HistoryEntry[]; effects: Effects }
  | { ok: false; reason: "REJECTED"; code: string; message: string; details: string[]; evaluations: Evaluation[] }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

export interface RuntimeHooks {
  /** Test seam: runs inside the transaction after the instance row is written and before the records and audit. May throw. */
  afterInstanceWritten?: () => void | Promise<void>;
}

const NOT_SAVED = "The event was not saved. The instance, its records and the audit trail are unchanged.";

interface Pinned {
  version: PublishedVersionRow;
  flow: CompiledFlow;
}

/** Loads a published version, checks it against its content hash and compiles the workflow. */
async function pinned(versionId: string, workflowId: string, expectedHash?: string): Promise<{ ok: true; pinned: Pinned } | { ok: false; outcome: RuntimeOutcome }> {
  const read = await withDb(async (db) => (await db.publishedVersions.get(versionId)) ?? null);
  if (!read.ok) return { ok: false, outcome: { ok: false, reason: "STORAGE", message: NOT_SAVED, error: read.error } };
  const version = read.value;
  if (!version) return { ok: false, outcome: { ok: false, reason: "REJECTED", code: CODES.VERSION_NOT_FOUND, message: "The published version does not exist.", details: [], evaluations: [] } };
  const hash = await sha256Hex(version.specText);
  if (hash !== version.contentHash || (expectedHash !== undefined && hash !== expectedHash)) {
    return { ok: false, outcome: { ok: false, reason: "REJECTED", code: CODES.VERSION_HASH_MISMATCH, message: "The stored version does not match its content hash. Nothing runs.", details: [], evaluations: [] } };
  }
  const doc = parseWeaveSpec(version.specText).document;
  const compiled = doc ? compileFlow(doc, workflowId) : null;
  if (!compiled || !compiled.ok) {
    return { ok: false, outcome: { ok: false, reason: "REJECTED", code: CODES.WORKFLOW_NOT_EXECUTABLE, message: "This version of the workflow has errors and cannot run.", details: compiled && !compiled.ok ? compiled.issues.map((i) => `${i.code}: ${i.message}`) : [], evaluations: [] } };
  }
  return { ok: true, pinned: { version, flow: compiled.flow } };
}

function toRecord(row: OperationalRecordRow): Record<string, Value> {
  return { ...row.fields, id: row.id };
}

async function referencesFor(db: SchemweaveDB, projectId: string, flow: CompiledFlow): Promise<Record<string, Array<Record<string, Value>>>> {
  const wanted = new Set(flow.links.map((l) => l.entity.id));
  const out: Record<string, Array<Record<string, Value>>> = {};
  if (wanted.size === 0) return out;
  const rows = await db.operationalRecords.where("projectId").equals(projectId).toArray();
  for (const r of rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) {
    if (!wanted.has(r.entityId)) continue;
    (out[r.entityId] ??= []).push(toRecord(r));
  }
  return out;
}

async function writeEffects(db: SchemweaveDB, projectId: string, effects: Effects, now: string, actor: string, hooks: RuntimeHooks): Promise<void> {
  await hooks.afterInstanceWritten?.();
  for (const c of [...effects.created, ...effects.updated]) {
    const { id, ...fields } = c.record;
    const existing = await db.operationalRecords.get(String(id));
    await db.operationalRecords.put({ id: String(id), projectId, entityId: c.entityId, fields, createdAt: existing?.createdAt ?? now });
    await logRevision(db, { projectId, recordId: String(id), entityId: c.entityId, at: now, actor, change: "workflow", before: existing?.fields ?? null, after: fields });
  }
  const audit: AuditEventRow[] = effects.audit.map((a) => ({ id: newId(), projectId, timestamp: now, actor, actionCode: a.actionCode, subjectId: a.subjectId }));
  if (audit.length > 0) await db.auditEvents.bulkAdd(audit);
}

function rowOf(projectId: string, instance: Instance): WorkflowInstanceRow {
  return { id: instance.id, projectId, workflowId: instance.workflowId, versionId: instance.version?.id ?? "", status: instance.status, instance, createdAt: instance.createdAt, updatedAt: instance.updatedAt };
}

function rejected(out: Extract<EventOutcome, { ok: false }>): RuntimeOutcome {
  return { ok: false, reason: "REJECTED", code: out.code, message: out.message, details: out.details, evaluations: out.evaluations };
}

export interface StartRequest {
  versionId: string;
  workflowId: string;
  actorRole: string;
  data: Record<string, unknown>;
  eventId: string;
}

/** Creates an instance from a published version with its first submission. */
export async function startWorkflowInstance(projectId: string, request: StartRequest, options: { now?: string; hooks?: RuntimeHooks } = {}): Promise<RuntimeOutcome> {
  const now = options.now ?? new Date().toISOString();
  const p = await pinned(request.versionId, request.workflowId);
  if (!p.ok) return p.outcome;
  const { version, flow } = p.pinned;
  if (version.projectId !== projectId) return { ok: false, reason: "NOT_FOUND", message: "The version belongs to another project." };
  const written = await withDb((db) =>
    db.transaction("rw", [db.workflowInstances, db.workflowEvents, db.operationalRecords, db.auditEvents, db.recordRevisions], async (): Promise<RuntimeOutcome> => {
      const instanceId = newId();
      const references = await referencesFor(db, projectId, flow);
      const out = startInstance(
        flow,
        { instanceId, recordId: newId(), version: { id: version.id, number: version.versionNumber, contentHash: version.contentHash }, submission: { eventId: request.eventId, name: "submit", actorRole: request.actorRole, data: request.data } },
        { now, references },
      );
      if (!out.ok) return rejected(out);
      await db.workflowInstances.add(rowOf(projectId, out.instance));
      await db.workflowEvents.add({ id: `${instanceId}:${request.eventId}`, instanceId, projectId, eventId: request.eventId, processedAt: now, accepted: true, code: null, message: null });
      await writeEffects(db, projectId, out.effects, now, request.actorRole, options.hooks ?? {});
      return { ok: true, duplicate: false, instance: out.instance, steps: out.steps, effects: out.effects };
    }),
  );
  return written.ok ? written.value : { ok: false, reason: "STORAGE", message: "The request was not saved. No instance, record or audit event was created.", error: written.error };
}

export interface EventRequest {
  eventId: string;
  name: string;
  actorRole: string;
  data?: Record<string, unknown>;
}

/** Applies one event to a running instance, exactly once per event id. */
export async function submitWorkflowEvent(projectId: string, instanceId: string, request: EventRequest, options: { now?: string; hooks?: RuntimeHooks } = {}): Promise<RuntimeOutcome> {
  const now = options.now ?? new Date().toISOString();
  const head = await withDb(async (db) => (await db.workflowInstances.get(instanceId)) ?? null);
  if (!head.ok) return { ok: false, reason: "STORAGE", message: NOT_SAVED, error: head.error };
  if (!head.value || head.value.projectId !== projectId) return { ok: false, reason: "NOT_FOUND", message: "The instance does not exist." };
  const pin = head.value.instance.version;
  if (!pin) return { ok: false, reason: "REJECTED", code: CODES.VERSION_NOT_FOUND, message: "The instance is not pinned to a published version.", details: [], evaluations: [] };
  const p = await pinned(pin.id, head.value.workflowId, pin.contentHash);
  if (!p.ok) return p.outcome;
  const { flow } = p.pinned;
  const written = await withDb((db) =>
    db.transaction("rw", [db.workflowInstances, db.workflowEvents, db.operationalRecords, db.auditEvents, db.recordRevisions], async (): Promise<RuntimeOutcome> => {
      const key = `${instanceId}:${request.eventId}`;
      const row = await db.workflowInstances.get(instanceId);
      if (!row) return { ok: false, reason: "NOT_FOUND", message: "The instance does not exist." };
      const seen = await db.workflowEvents.get(key);
      if (seen) {
        if (!seen.accepted) return { ok: false, reason: "REJECTED", code: seen.code ?? CODES.EVENT_ALREADY_PROCESSED, message: seen.message ?? "This event was already refused.", details: [CODES.EVENT_ALREADY_PROCESSED], evaluations: [] };
        return { ok: true, duplicate: true, instance: row.instance, steps: [], effects: { created: [], updated: [], notifications: [], audit: [] } };
      }
      const references = await referencesFor(db, projectId, flow);
      const out = applyEvent(flow, row.instance, { eventId: request.eventId, name: request.name, actorRole: request.actorRole, ...(request.data ? { data: request.data } : {}) }, { now, references });
      if (!out.ok) {
        await db.workflowEvents.add({ id: key, instanceId, projectId, eventId: request.eventId, processedAt: now, accepted: false, code: out.code, message: out.message.slice(0, 500) });
        return rejected(out);
      }
      if (out.duplicate) return { ok: true, duplicate: true, instance: row.instance, steps: [], effects: out.effects };
      await db.workflowInstances.put(rowOf(projectId, out.instance));
      await db.workflowEvents.add({ id: key, instanceId, projectId, eventId: request.eventId, processedAt: now, accepted: true, code: null, message: null });
      await writeEffects(db, projectId, out.effects, now, request.actorRole, options.hooks ?? {});
      return { ok: true, duplicate: false, instance: out.instance, steps: out.steps, effects: out.effects };
    }),
  );
  return written.ok ? written.value : { ok: false, reason: "STORAGE", message: NOT_SAVED, error: written.error };
}

export function listWorkflowInstances(projectId: string): Promise<Result<WorkflowInstanceRow[]>> {
  return withDb(async (db) => (await db.workflowInstances.where("projectId").equals(projectId).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)));
}

/** The compiled workflow of a published version, for showing an instance's available events. */
export async function loadPinnedFlow(versionId: string, workflowId: string): Promise<{ ok: true; flow: CompiledFlow } | { ok: false; message: string }> {
  const p = await pinned(versionId, workflowId);
  return p.ok ? { ok: true, flow: p.pinned.flow } : { ok: false, message: p.outcome.ok ? "" : p.outcome.message };
}

// ---------- reference records (for example budgets) ----------

export type ReferenceOutcome = { ok: true; id: string } | { ok: false; reason: "INVALID"; issues: string[] } | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

/** Adds an operational record of a reference entity, such as a cost center budget, with its audit event. */
export async function addReferenceRecord(projectId: string, entity: Entity, values: Record<string, unknown>, options: { now?: string; actor?: string } = {}): Promise<ReferenceOutcome> {
  const now = options.now ?? new Date().toISOString();
  const fields: Record<string, Value> = {};
  for (const f of entity.fields) if (Object.prototype.hasOwnProperty.call(values, f.name)) fields[f.name] = normalizeValue(f, values[f.name]);
  const issues = validateRecord(entity, Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v !== null && typeof v === "object" ? v.iso : v]))).map((i) => i.message);
  if (issues.length > 0) return { ok: false, reason: "INVALID", issues };
  const pk = entity.fields.find((f) => f.isPrimaryKey);
  const written = await withDb((db) =>
    db.transaction("rw", db.operationalRecords, db.auditEvents, db.recordRevisions, async (): Promise<ReferenceOutcome> => {
      if (pk) {
        const same = await db.operationalRecords.where("projectId").equals(projectId).filter((r) => r.entityId === entity.id && String(r.fields[pk.name]) === String(fields[pk.name])).count();
        if (same > 0) return { ok: false, reason: "INVALID", issues: [`a ${entity.name} with ${pk.name} ${String(fields[pk.name])} already exists`] };
      }
      const id = newId();
      await db.operationalRecords.add({ id, projectId, entityId: entity.id, fields, createdAt: now });
      await logRevision(db, { projectId, recordId: id, entityId: entity.id, at: now, actor: options.actor ?? "user", change: "created", before: null, after: fields });
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: options.actor ?? "user", actionCode: CODES.RECORD_CREATED, subjectId: id });
      return { ok: true, id };
    }),
  );
  return written.ok ? written.value : { ok: false, reason: "STORAGE", message: "The record was not saved.", error: written.error };
}

export function listRecordsOf(projectId: string, entityId: string): Promise<Result<OperationalRecordRow[]>> {
  return withDb(async (db) => (await db.operationalRecords.where("projectId").equals(projectId).toArray()).filter((r) => r.entityId === entityId).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
}

// ---------- designer layout (settings table) ----------

export type FlowLayout = Record<string, { x: number; y: number }>;
const layoutKey = (projectId: string, workflowId: string) => `flow:${projectId}:${workflowId}:layout`;

export function loadFlowLayout(projectId: string, workflowId: string): Promise<Result<FlowLayout>> {
  return withDb(async (db) => {
    const row = await db.settings.get(layoutKey(projectId, workflowId));
    if (!row) return {};
    try {
      const value: unknown = JSON.parse(row.value);
      const out: FlowLayout = {};
      if (value && typeof value === "object" && !Array.isArray(value)) {
        for (const [id, pos] of Object.entries(value as Record<string, { x?: unknown; y?: unknown }>)) {
          if (typeof pos?.x === "number" && typeof pos?.y === "number" && Number.isFinite(pos.x) && Number.isFinite(pos.y)) out[id] = { x: pos.x, y: pos.y };
        }
      }
      return out;
    } catch {
      return {};
    }
  });
}

export function saveFlowLayout(projectId: string, workflowId: string, layout: FlowLayout): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.settings.put({ key: layoutKey(projectId, workflowId), value: JSON.stringify(layout) });
  });
}

// ---------- simulation results (simulation table only) ----------

/**
 * Stores the final simulated records of a run in the Simulation_Record table, replacing the previous run of the same
 * scenario. Only that table is opened, so the transaction cannot touch operational records, the draft or a version.
 */
export function saveSimulationResult(projectId: string, run: SimulationRun): Promise<Result<number>> {
  const last = run.steps[run.steps.length - 1];
  const records = last?.records ?? {};
  return withDb((db) =>
    db.transaction("rw", db.simulationRecords, async () => {
      const old = await db.simulationRecords.where("scenarioId").equals(run.scenarioId).filter((r) => r.projectId === projectId).primaryKeys();
      await db.simulationRecords.bulkDelete(old);
      const rows = Object.entries(records).flatMap(([entityId, list]) =>
        list.map((r) => {
          const { id, ...fields } = r;
          return { id: `${run.scenarioId}:${entityId}:${String(id)}`, projectId, scenarioId: run.scenarioId, entityId, fields };
        }),
      );
      await db.simulationRecords.bulkAdd(rows);
      return rows.length;
    }),
  );
}

