import type { DateValue, Value } from "../expression/evaluator";
import * as D from "../numeric/decimal";
import { CODES } from "../registry/codes";
import { contextForRecord, roleKey } from "../rules/compile";
import { evaluateExact, isDecimal, type ExactContext, type ExactValue } from "../rules/exact";
import { validateFieldValue } from "../schema/validateValue";
import type { Entity, Transition, WorkflowState } from "../weavespec/schema";
import { step, type GuardOutcome } from "../workflow/interpreter";
import type { RecordStore } from "../workflow/types";
import type { CompiledFlow } from "./compile";
import { AUTO_EVENT, DATA_EVENTS, finalOutcome, isAutomatic, isFinalNode, sameRole } from "./kinds";

/**
 * The WeaveFlow runtime engine: a pure layer over the Foundation interpreter (`step`). It adds what an executable
 * process needs (a record, roles, approvals, automatic nodes, visit limits, idempotent events and a transition
 * history) and never reads the clock or storage: `now` and the reference records come from the caller.
 *
 * One call processes one event completely: the person's event and every automatic step after it. Either the whole
 * chain is accepted and the instance ends in a waiting or final node, or nothing changes. A persisted instance is
 * therefore never in an automatic node.
 *
 * Roles are chosen locally by whoever uses the browser. The role check stops honest mistakes inside the declared
 * execution context; it is not authentication and not multi-user authorization.
 */

export const MAX_AUTO_STEPS = 100;
export const MAX_HISTORY = 2000;
export const MAX_PROCESSED_IDS = 1000;

export type InstanceStatus = "active" | "completed" | "rejected" | "ended";

export interface RuleEvaluation {
  ruleId: string;
  expression: string;
  result: boolean | null;
  code?: string;
}

export interface Evaluation {
  transitionId: string;
  event: string;
  to: string;
  guard?: string;
  guardResult: boolean | null;
  ruleMode: "holds" | "fails";
  rules: RuleEvaluation[];
  enabled: boolean;
  code?: string;
}

export interface HistoryEntry {
  seq: number;
  eventId: string;
  event: string;
  actorRole: string | null;
  automatic: boolean;
  from: string;
  to: string;
  transitionId: string;
  invokedActions: string[];
  evaluations: Evaluation[];
  at: string;
}

export interface Notification {
  at: string;
  role: string;
  message: string;
}

export interface Instance {
  id: string;
  workflowId: string;
  /** The published version this instance is pinned to. Null in a simulation, which runs the draft. */
  version: { id: string; number: number; contentHash: string } | null;
  state: string;
  status: InstanceStatus;
  entityId: string | null;
  recordId: string;
  store: RecordStore;
  approvals: Record<string, boolean>;
  visits: Record<string, number>;
  history: HistoryEntry[];
  processedEventIds: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface FlowEvent {
  eventId: string;
  name: string;
  actorRole: string | null;
  data?: Record<string, unknown>;
}

export interface FlowContext {
  /** ISO timestamp supplied by the caller. Its date part is the expression `now`. */
  now: string;
  /** Records of other entities, by entity id, that the workflow's record may link to. They are read and may be changed by actions. */
  references: Readonly<Record<string, ReadonlyArray<Record<string, Value>>>>;
}

export interface Effects {
  created: Array<{ entityId: string; record: Record<string, Value> }>;
  updated: Array<{ entityId: string; record: Record<string, Value> }>;
  notifications: Notification[];
  audit: Array<{ actionCode: string; subjectId: string }>;
}

export type EventOutcome =
  | { ok: true; duplicate: boolean; instance: Instance; steps: HistoryEntry[]; effects: Effects }
  | { ok: false; code: string; message: string; details: string[]; instance: Instance; steps: HistoryEntry[]; evaluations: Evaluation[] };

const noEffects = (): Effects => ({ created: [], updated: [], notifications: [], audit: [] });

// ---------- values ----------

const NUMERIC = new Set(["integer", "decimal", "currency"]);

function decimalText(raw: string): string | null {
  const d = D.parseDecimal(raw.trim().replace(/^[$€£¥]\s?/, "").replace(/,/g, "").replace(/^\+/, ""));
  return d ? D.toString(d) : null;
}

/** Normalizes one submitted value to its stored form: exact decimal text, a boolean, a date value or trimmed text. */
export function normalizeValue(field: Entity["fields"][number], raw: unknown): Value {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  if (NUMERIC.has(field.fieldType)) {
    if (typeof raw === "number") {
      const d = D.fromNumber(raw);
      return d ? D.toString(d) : String(raw);
    }
    return typeof raw === "string" ? (decimalText(raw) ?? raw.trim()) : null;
  }
  if (field.fieldType === "boolean") {
    if (typeof raw === "boolean") return raw;
    const t = String(raw).trim().toLowerCase();
    return t === "true" || t === "yes" ? true : t === "false" || t === "no" ? false : String(raw);
  }
  if (field.fieldType === "date" && typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return { kind: "date", iso: raw.trim() };
  if (typeof raw === "object" && raw !== null && (raw as { kind?: unknown }).kind === "date") return raw as DateValue;
  if (typeof raw === "number" || typeof raw === "boolean") return raw;
  return String(raw).trim().slice(0, 2000);
}

function plain(v: Value): unknown {
  return v !== null && typeof v === "object" ? v.iso : v;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const clone = <T>(v: T): T => structuredClone(v);

// ---------- store helpers ----------

function subject(flow: CompiledFlow, store: RecordStore, recordId: string): Record<string, Value> | undefined {
  return flow.entity ? (store[flow.entity.id] ?? []).find((r) => r.id === recordId) : undefined;
}

function pkField(entity: Entity): Entity["fields"][number] | undefined {
  return entity.fields.find((f) => f.isPrimaryKey);
}

function findLinked(flow: CompiledFlow, store: RecordStore, recordId: string, entityId: string): Record<string, Value> | undefined {
  const link = flow.links.find((l) => l.entity.id === entityId);
  const rec = subject(flow, store, recordId);
  const pk = link ? pkField(link.entity) : undefined;
  if (!link || !rec || !pk) return undefined;
  const want = plain(rec[link.fieldName] ?? null);
  if (want === null || want === undefined || want === "") return undefined;
  return (store[entityId] ?? []).find((r) => String(plain(r[pk.name] ?? null)) === String(want));
}

// ---------- context and guards ----------

function eventNamespace(event: FlowEvent): Record<string, ExactValue> {
  const out: Record<string, ExactValue> = { name: event.name };
  for (const [k, v] of Object.entries(event.data ?? {})) {
    if (k === "name") continue;
    if (v === null || typeof v === "string" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "number") {
      const d = D.fromNumber(v);
      if (d) out[k] = d;
    }
  }
  return out;
}

function linkedNamespace(entity: Entity, record: Record<string, Value>): Record<string, ExactValue> {
  const ctx = contextForRecord(entity, record);
  const out: Record<string, ExactValue> = {};
  for (const [k, v] of Object.entries(ctx)) {
    if (k === "now" || v === undefined) continue;
    if (v === null || typeof v !== "object" || isDecimal(v) || (v as { kind?: unknown }).kind === "date") out[k] = v as ExactValue;
  }
  return out;
}

function contextFor(flow: CompiledFlow, working: Working, event: FlowEvent, nowDate: string): ExactContext {
  const rec = subject(flow, working.store, working.recordId) ?? {};
  const ctx: ExactContext = flow.entity ? contextForRecord(flow.entity, rec, nowDate) : { now: { kind: "date", iso: nowDate } };
  ctx.state = working.state;
  const approvals: Record<string, ExactValue> = {};
  for (const [k, v] of Object.entries(working.approvals)) approvals[k] = v;
  ctx.approvals = approvals;
  ctx.actor = { role: event.actorRole ?? null };
  ctx.event = eventNamespace(event);
  for (const link of flow.links) {
    const linked = findLinked(flow, working.store, working.recordId, link.entity.id);
    if (linked) ctx[link.key] = linkedNamespace(link.entity, linked);
  }
  return ctx;
}

function guardEvaluator(flow: CompiledFlow, ctx: ExactContext, sink: Evaluation[]) {
  return (t: Transition): GuardOutcome => {
    const ev: Evaluation = { transitionId: t.id, event: t.event, to: t.to, ruleMode: t.ruleMode ?? "holds", rules: [], guardResult: null, enabled: false, ...(t.guard !== undefined ? { guard: t.guard } : {}) };
    sink.push(ev);
    let error: string | null = null;
    let guardValue = true;
    const guard = flow.guards.get(t.id);
    if (guard) {
      const out = evaluateExact(guard, ctx);
      if (!out.ok) error = out.code;
      else if (typeof out.value !== "boolean") error = "TYPE_MISMATCH";
      else {
        guardValue = out.value;
        ev.guardResult = out.value;
      }
    }
    let holds = true;
    for (const id of t.ruleIds ?? []) {
      const r = flow.rules.get(id);
      if (!r) {
        ev.rules.push({ ruleId: id, expression: "", result: null, code: CODES.RULE_NOT_EXECUTABLE });
        error ??= CODES.RULE_NOT_EXECUTABLE;
        continue;
      }
      const out = evaluateExact(r.ast, ctx);
      if (!out.ok || typeof out.value !== "boolean") {
        const code = out.ok ? "TYPE_MISMATCH" : out.code;
        ev.rules.push({ ruleId: id, expression: r.rule.expression, result: null, code });
        error ??= code;
        continue;
      }
      ev.rules.push({ ruleId: id, expression: r.rule.expression, result: out.value });
      holds = holds && out.value;
    }
    if (error) {
      ev.code = error;
      return { ok: false, code: error };
    }
    const value = guardValue && ((t.ruleMode ?? "holds") === "holds" ? holds : !holds);
    ev.enabled = value;
    return { ok: true, value };
  };
}

// ---------- binding ----------

function bindValue(flow: CompiledFlow, working: Working, value: unknown, entityId: unknown, to: string): unknown {
  if (typeof value === "string" && value.startsWith("$")) {
    if (value === "$record") return working.recordId;
    if (value === "$new") return `${working.recordId}.${to}.${(working.visits[to] ?? 0) + 1}`;
    if (value === "$lookup" && typeof entityId === "string") {
      const linked = findLinked(flow, working.store, working.recordId, entityId);
      return linked ? linked.id : "$lookup";
    }
    if (value.startsWith("$record.")) {
      const rec = subject(flow, working.store, working.recordId);
      const v = rec ? rec[value.slice("$record.".length)] : undefined;
      return v === undefined ? null : v;
    }
    return value;
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = bindValue(flow, working, v, entityId, to);
    return out;
  }
  return value;
}

function implicitActions(target: WorkflowState): Transition["actions"] {
  if (target.kind === "notify" && target.role && target.message) return [{ name: "notify", params: { role: target.role, message: target.message } }];
  if (target.kind === "assign" && target.role) return [{ name: "assignRole", params: { role: target.role } }];
  return [];
}

/** The transitions out of the current state with the target's entry actions appended and tokens bound. */
function boundTransitions(flow: CompiledFlow, working: Working, eventName: string): Transition[] {
  return flow.workflow.transitions
    .filter((t) => t.from === working.state && t.event === eventName)
    .map((t) => {
      const target = flow.states.get(t.to);
      const all = [...t.actions, ...(target?.entryActions ?? []), ...(target ? implicitActions(target) : [])];
      return { ...t, actions: all.map((a) => ({ name: a.name, params: bindValue(flow, working, a.params, a.params.entityId, t.to) as Record<string, unknown> })) };
    });
}

// ---------- processing ----------

interface Working {
  state: string;
  recordId: string;
  store: RecordStore;
  approvals: Record<string, boolean>;
  visits: Record<string, number>;
}

type StepFail = { code: string; message: string; details: string[]; evaluations: Evaluation[] };

function takeStep(flow: CompiledFlow, working: Working, event: FlowEvent, nowDate: string, seq: number, at: string): { ok: true; entry: HistoryEntry } | { ok: false; fail: StepFail } {
  const evaluations: Evaluation[] = [];
  const ctx = contextFor(flow, working, event, nowDate);
  const transitions = boundTransitions(flow, working, event.name);
  const def = { ...flow.workflow, transitions };
  const result = step(def, working.state, working.store, { name: event.name }, { kind: "date", iso: nowDate }, { evaluateGuard: guardEvaluator(flow, ctx, evaluations) });
  const from = flow.states.get(working.state);
  if (!result.accepted) {
    const details = result.log.guardErrors.map((g) => `${g.transitionId}: ${g.code}`);
    if (result.reasonCode === "ACTION_FAILED") return { ok: false, fail: { code: CODES.ACTION_FAILED, message: `the action ${result.failedAction ?? ""} failed while leaving "${from?.label ?? working.state}"`, details, evaluations } };
    if (result.reasonCode === "UNKNOWN_ACTION") return { ok: false, fail: { code: CODES.UNKNOWN_ACTION, message: `the action ${result.failedAction ?? ""} is not catalogued`, details, evaluations } };
    const message =
      event.name === AUTO_EVENT
        ? `no route out of "${from?.label ?? working.state}" applies${details.length > 0 ? " (a condition could not be evaluated)" : ""}`
        : `"${from?.label ?? working.state}" has no enabled transition for "${event.name}"`;
    return { ok: false, fail: { code: CODES.NO_ENABLED_TRANSITION, message, details, evaluations } };
  }
  const target = flow.states.get(result.state);
  const visits = (working.visits[result.state] ?? 0) + 1;
  if (target?.maxVisits !== undefined && visits > target.maxVisits) {
    return { ok: false, fail: { code: CODES.LOOP_LIMIT_EXCEEDED, message: `"${target.label}" may be entered at most ${target.maxVisits} times`, details: [], evaluations } };
  }
  working.store = result.store;
  working.visits = { ...working.visits, [result.state]: visits };
  const entry: HistoryEntry = {
    seq,
    eventId: event.eventId,
    event: event.name,
    actorRole: event.name === AUTO_EVENT ? null : event.actorRole,
    automatic: event.name === AUTO_EVENT,
    from: working.state,
    to: result.state,
    transitionId: result.log.selectedTransitionId ?? "",
    invokedActions: result.log.invokedActions,
    evaluations,
    at,
  };
  working.state = result.state;
  return { ok: true, entry };
}

/** Runs automatic nodes until a waiting or final node is reached. */
function settle(flow: CompiledFlow, working: Working, eventId: string, nowDate: string, seq: number, at: string, steps: HistoryEntry[]): StepFail | null {
  let count = 0;
  for (;;) {
    const node = flow.states.get(working.state);
    if (!node || !isAutomatic(node)) return null;
    if (++count > MAX_AUTO_STEPS) return { code: CODES.AUTO_STEP_LIMIT_EXCEEDED, message: `more than ${MAX_AUTO_STEPS} automatic steps after one event`, details: [], evaluations: [] };
    const r = takeStep(flow, working, { eventId, name: AUTO_EVENT, actorRole: null }, nowDate, seq + steps.length, at);
    if (!r.ok) return r.fail;
    steps.push(r.entry);
  }
}

function inject(flow: CompiledFlow, store: RecordStore, references: FlowContext["references"]): Map<string, string> {
  // Linked reference records join the working store for the event, so guards can read them and actions can change them.
  const injected = new Map<string, string>();
  for (const link of flow.links) {
    const list = store[link.entity.id] ?? [];
    for (const r of references[link.entity.id] ?? []) {
      if (list.some((x) => x.id === r.id)) continue;
      const copy = clone(r);
      list.push(copy);
      injected.set(`${link.entity.id}\u0000${String(r.id)}`, JSON.stringify(r));
    }
    if (list.length > 0) store[link.entity.id] = list;
  }
  return injected;
}

function extract(before: RecordStore, after: RecordStore, injected: Map<string, string>, effects: Effects): RecordStore {
  const out: RecordStore = {};
  for (const [entityId, list] of Object.entries(after)) {
    if (entityId.startsWith("__")) {
      out[entityId] = list;
      continue;
    }
    const kept: Record<string, Value>[] = [];
    for (const r of list) {
      const key = `${entityId}\u0000${String(r.id)}`;
      const original = injected.get(key);
      if (original !== undefined) {
        if (original !== JSON.stringify(r)) effects.updated.push({ entityId, record: r });
        continue;
      }
      const prior = (before[entityId] ?? []).find((x) => x.id === r.id);
      if (!prior) effects.created.push({ entityId, record: r });
      else if (!same(prior, r)) effects.updated.push({ entityId, record: r });
      kept.push(r);
    }
    if (kept.length > 0 || before[entityId]) out[entityId] = kept;
  }
  const notes = (after.__notifications ?? []).slice((before.__notifications ?? []).length);
  for (const n of notes) effects.notifications.push({ at: String(n.at ?? ""), role: String(n.role ?? ""), message: String(n.message ?? "") });
  for (const a of (after.__auditEvents ?? []).slice((before.__auditEvents ?? []).length)) effects.audit.push({ actionCode: String(a.actionCode ?? ""), subjectId: String(a.subjectId ?? "") });
  return out;
}

function recordAudit(effects: Effects): void {
  for (const c of effects.created) effects.audit.push({ actionCode: CODES.RECORD_CREATED, subjectId: String(c.record.id) });
  for (const u of effects.updated) effects.audit.push({ actionCode: CODES.RECORD_UPDATED, subjectId: String(u.record.id) });
}

/** Validates and merges submitted values into the record. Returns the problems, field by field. */
function mergeSubmission(flow: CompiledFlow, working: Working, data: Record<string, unknown>, references: FlowContext["references"]): string[] {
  const entity = flow.entity;
  if (!entity) return ["the workflow has no entity, so it cannot receive record values"];
  const problems: string[] = [];
  const names = new Set(entity.fields.map((f) => f.name));
  for (const k of Object.keys(data)) if (!names.has(k)) problems.push(`"${k.slice(0, 64)}" is not a field of ${entity.name}`);
  const list = working.store[entity.id] ?? [];
  const current = list.find((r) => r.id === working.recordId) ?? { id: working.recordId };
  const next: Record<string, Value> = { ...current };
  for (const f of entity.fields) {
    if (Object.prototype.hasOwnProperty.call(data, f.name)) {
      const raw = data[f.name];
      const msg = validateFieldValue(f, typeof raw === "object" && raw !== null && (raw as { kind?: unknown }).kind === "date" ? (raw as DateValue).iso : raw);
      if (msg && !(f.isPrimaryKey && (raw === undefined || raw === null || String(raw).trim() === ""))) problems.push(msg);
      Object.defineProperty(next, f.name, { value: normalizeValue(f, raw), enumerable: true, writable: true, configurable: true });
    }
  }
  const pk = pkField(entity);
  if (pk && (next[pk.name] === undefined || next[pk.name] === null || next[pk.name] === "")) next[pk.name] = working.recordId;
  for (const f of entity.fields) {
    if (f.isPrimaryKey) continue;
    const v = next[f.name];
    if ((v === undefined || v === null || v === "") && (f.required === true)) problems.push(`${f.name} is required`);
  }
  for (const link of flow.links) {
    const v = plain(next[link.fieldName] ?? null);
    if (v === null || v === undefined || v === "") continue;
    const target = pkField(link.entity);
    const exists = target && (references[link.entity.id] ?? []).some((r) => String(plain(r[target.name] ?? null)) === String(v));
    if (!exists) problems.push(`${link.fieldName} "${String(v).slice(0, 64)}" does not name an existing ${link.entity.name}`);
  }
  if (problems.length > 0) return [...new Set(problems)];
  const others = list.filter((r) => r.id !== working.recordId);
  working.store = { ...working.store, [entity.id]: [...others, next] };
  return [];
}

function fail(instance: Instance, code: string, message: string, steps: HistoryEntry[] = [], details: string[] = [], evaluations: Evaluation[] = []): EventOutcome {
  return { ok: false, code, message, details, instance, steps, evaluations };
}

function finish(flow: CompiledFlow, input: Instance, working: Working, steps: HistoryEntry[], effects: Effects, eventId: string, now: string, injected: Map<string, string>, before: RecordStore): EventOutcome {
  const node = flow.states.get(working.state);
  const status: InstanceStatus = node && isFinalNode(node) ? finalOutcome(node) : "active";
  const store = extract(before, working.store, injected, effects);
  recordAudit(effects);
  if (status === "completed" || status === "ended") effects.audit.push({ actionCode: CODES.WORKFLOW_COMPLETED, subjectId: input.id });
  if (status === "rejected") effects.audit.push({ actionCode: CODES.WORKFLOW_REJECTED, subjectId: input.id });
  const instance: Instance = {
    ...input,
    state: working.state,
    status,
    store,
    approvals: working.approvals,
    visits: working.visits,
    history: [...input.history, ...steps],
    processedEventIds: [...input.processedEventIds, eventId].slice(-MAX_PROCESSED_IDS),
    revision: input.revision + 1,
    updatedAt: now,
  };
  return { ok: true, duplicate: false, instance, steps, effects };
}

/**
 * Applies one event from a person to an instance. Pure and deterministic. On any failure the returned instance is the
 * input, unchanged, and no effect is reported.
 */
export function applyEvent(flow: CompiledFlow, instance: Instance, event: FlowEvent, context: FlowContext): EventOutcome {
  if (instance.processedEventIds.includes(event.eventId) || instance.history.some((h) => h.eventId === event.eventId)) {
    return { ok: true, duplicate: true, instance, steps: [], effects: noEffects() };
  }
  if (instance.workflowId !== flow.workflow.id) return fail(instance, CODES.WORKFLOW_NOT_EXECUTABLE, "the instance belongs to another workflow");
  if (instance.status !== "active") return fail(instance, CODES.INSTANCE_NOT_ACTIVE, `the instance is ${instance.status} and accepts no event`);
  if (instance.history.length >= MAX_HISTORY) return fail(instance, CODES.INSTANCE_LIMIT_EXCEEDED, `the instance reached ${MAX_HISTORY} history entries`);
  const node = flow.states.get(instance.state);
  if (!node || isAutomatic(node) || isFinalNode(node)) return fail(instance, CODES.WORKFLOW_NOT_EXECUTABLE, `the instance is in "${instance.state.slice(0, 80)}", which is not a waiting state of this version`);
  if (event.name === AUTO_EVENT) return fail(instance, CODES.NO_ENABLED_TRANSITION, `${AUTO_EVENT} is reserved for automatic nodes`);
  if (node.role && !sameRole(node.role, event.actorRole)) {
    return fail(instance, CODES.ROLE_NOT_PERMITTED, `"${node.label}" waits for ${node.role}; the event came from ${event.actorRole ?? "no role"}`);
  }

  const nowDate = context.now.slice(0, 10);
  const before = clone(instance.store);
  const working: Working = { state: instance.state, recordId: instance.recordId, store: clone(instance.store), approvals: { ...instance.approvals }, visits: { ...instance.visits } };
  const injected = inject(flow, working.store, context.references);
  const isData = DATA_EVENTS.has(event.name) && (node.kind === "trigger" || node.kind === "return");
  if (isData) {
    const problems = mergeSubmission(flow, working, event.data ?? {}, context.references);
    if (problems.length > 0) return fail(instance, CODES.INVALID_INPUT, problems[0] as string, [], problems);
    // A new or corrected submission is a new request: earlier approvals no longer apply.
    working.approvals = {};
  }
  const steps: HistoryEntry[] = [];
  const seq = instance.history.length + 1;
  const first = takeStep(flow, working, event, nowDate, seq, context.now);
  if (!first.ok) return fail(instance, first.fail.code, first.fail.message, steps, first.fail.details, first.fail.evaluations);
  steps.push(first.entry);
  if (event.name === "approve" && node.kind === "approval" && node.role) working.approvals = { ...working.approvals, [roleKey(node.role)]: true };
  const failed = settle(flow, working, event.eventId, nowDate, seq, context.now, steps);
  if (failed) return fail(instance, failed.code, failed.message, steps, failed.details, failed.evaluations);
  const effects = noEffects();
  effects.audit.push({ actionCode: CODES.WORKFLOW_TRANSITIONED, subjectId: instance.id });
  return finish(flow, instance, working, steps, effects, event.eventId, context.now, injected, before);
}

export interface StartInput {
  instanceId: string;
  recordId: string;
  version: Instance["version"];
  /** The first event, usually `submit` with the record values. */
  submission?: FlowEvent;
}

/**
 * Creates an instance at the initial state, runs the automatic nodes after it and, when a submission is given and the
 * instance waits at a form submission, applies it. All of it succeeds together or no instance exists.
 */
export function startInstance(flow: CompiledFlow, input: StartInput, context: FlowContext): EventOutcome {
  const initial = flow.workflow.states.find((s) => s.isInitial);
  const empty: Instance = {
    id: input.instanceId,
    workflowId: flow.workflow.id,
    version: input.version,
    state: initial?.id ?? "",
    status: "active",
    entityId: flow.entity?.id ?? null,
    recordId: input.recordId,
    store: flow.entity ? { [flow.entity.id]: [{ id: input.recordId }] } : {},
    approvals: {},
    visits: initial ? { [initial.id]: 1 } : {},
    history: [],
    processedEventIds: [],
    revision: 0,
    createdAt: context.now,
    updatedAt: context.now,
  };
  if (!initial) return fail(empty, CODES.WORKFLOW_NOT_EXECUTABLE, "the workflow has no initial state");
  const nowDate = context.now.slice(0, 10);
  const before: RecordStore = {};
  const working: Working = { state: initial.id, recordId: input.recordId, store: clone(empty.store), approvals: {}, visits: { ...empty.visits } };
  const injected = inject(flow, working.store, context.references);
  const steps: HistoryEntry[] = [];
  // The automatic steps before the first submission belong to the creation, not to the submission event.
  const startId = `${input.instanceId}:start`;
  const failed = settle(flow, working, startId, nowDate, 1, context.now, steps);
  if (failed) return fail(empty, failed.code, failed.message, steps, failed.details, failed.evaluations);
  const effects = noEffects();
  effects.audit.push({ actionCode: CODES.WORKFLOW_STARTED, subjectId: input.instanceId });
  const eventId = input.submission?.eventId ?? startId;
  const node = flow.states.get(working.state);
  if (input.submission && node && node.kind === "trigger") {
    // Re-run the submission through applyEvent on the settled instance, with the injected references removed again.
    const base = finish(flow, empty, working, steps, effects, startId, context.now, injected, before);
    if (!base.ok) return base;
    const after = applyEvent(flow, { ...base.instance, processedEventIds: [], revision: 0 }, input.submission, context);
    if (!after.ok) return fail(empty, after.code, after.message, [...steps, ...after.steps], after.details, after.evaluations);
    const merged: Effects = {
      created: [...base.effects.created, ...after.effects.created.filter((c) => !base.effects.created.some((b) => b.entityId === c.entityId && b.record.id === c.record.id))],
      updated: after.effects.updated.filter((u) => !base.effects.created.some((b) => b.entityId === u.entityId && b.record.id === u.record.id)),
      notifications: [...base.effects.notifications, ...after.effects.notifications],
      audit: [],
    };
    // The record created at the start and filled by the submission is one creation, reported with its final values.
    for (const u of after.effects.updated) {
      const c = merged.created.find((b) => b.entityId === u.entityId && b.record.id === u.record.id);
      if (c) c.record = u.record;
    }
    merged.audit = [
      { actionCode: CODES.WORKFLOW_STARTED, subjectId: input.instanceId },
      ...merged.created.map((c) => ({ actionCode: CODES.RECORD_CREATED, subjectId: String(c.record.id) })),
      ...merged.updated.map((u) => ({ actionCode: CODES.RECORD_UPDATED, subjectId: String(u.record.id) })),
      ...after.effects.audit.filter((a) => a.actionCode !== CODES.RECORD_CREATED && a.actionCode !== CODES.RECORD_UPDATED),
    ];
    return { ok: true, duplicate: false, instance: { ...after.instance, revision: 1, processedEventIds: [eventId] }, steps: [...steps, ...after.steps], effects: merged };
  }
  return finish(flow, empty, working, steps, effects, eventId, context.now, injected, before);
}

/** Events the acting role can send now, in declared order without repeats. */
export function availableEvents(flow: CompiledFlow, instance: Instance, actorRole: string | null): string[] {
  if (instance.status !== "active") return [];
  const node = flow.states.get(instance.state);
  if (!node || (node.role && !sameRole(node.role, actorRole))) return [];
  return [...new Set(flow.workflow.transitions.filter((t) => t.from === node.id).map((t) => t.event))];
}

/** The workflow's record of an instance. */
export function recordOf(instance: Instance): Record<string, Value> | null {
  if (!instance.entityId) return null;
  return (instance.store[instance.entityId] ?? []).find((r) => r.id === instance.recordId) ?? null;
}

/** In-app notifications of an instance, oldest first. */
export function notificationsOf(instance: Instance): Notification[] {
  return (instance.store.__notifications ?? []).map((n) => ({ at: String(n.at ?? ""), role: String(n.role ?? ""), message: String(n.message ?? "") }));
}
