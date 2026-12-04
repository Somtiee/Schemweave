import { z } from "zod";
import type { DateValue, Value } from "../expression/evaluator";
import * as D from "../numeric/decimal";
import { APPROVED_ACTION_NAMES, isApprovedActionName } from "./catalog";
import type { RecordStore } from "./types";

export { APPROVED_ACTION_NAMES };

/**
 * Failure of a catalogued action (missing record, duplicate record, bad parameters).
 * Not to be confused with UNKNOWN_ACTION, which means the NAME is outside the catalog.
 * A known action with bad parameters is ACTION_FAILED; an unknown name is UNKNOWN_ACTION.
 */
export class ActionError extends Error {
  constructor(
    readonly actionName: string,
    message: string,
  ) {
    super(message);
    this.name = "ActionError";
  }
}

const ValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ kind: z.literal("date"), iso: z.string() }),
]);

const SetFieldParams = z.object({
  entityId: z.string().min(1),
  recordId: z.string().min(1),
  field: z.string().min(1),
  value: ValueSchema,
});
const CreateRecordParams = z.object({
  entityId: z.string().min(1),
  recordId: z.string().min(1),
  initialFields: z.record(z.string(), ValueSchema),
});
const AppendAuditParams = z.object({
  actionCode: z.string().min(1),
  subjectId: z.string(),
});
const NotifyParams = z.object({
  role: z.string().min(1).max(64),
  message: z.string().min(1).max(300),
});
const AssignRoleParams = z.object({ role: z.string().min(1).max(64) });
const SubtractFieldParams = z.object({
  entityId: z.string().min(1),
  recordId: z.string().min(1),
  field: z.string().min(1),
  amount: z.union([z.string().min(1).max(80), z.number()]),
});

function toDecimal(v: unknown): D.Decimal | null {
  if (typeof v === "number") return D.fromNumber(v);
  if (typeof v === "string") return D.parseDecimal(v.trim());
  return null;
}

/** Exported for the parameter checks of the workflow analyzer: the schema of each catalogued action. */
export const ACTION_PARAMS: Readonly<Record<string, z.ZodType>> = {
  setField: SetFieldParams,
  createRecord: CreateRecordParams,
  appendAuditEvent: AppendAuditParams,
  notify: NotifyParams,
  assignRole: AssignRoleParams,
  subtractField: SubtractFieldParams,
};

function parseParams<T>(name: string, schema: z.ZodType<T>, params: unknown): T {
  const r = schema.safeParse(params);
  if (!r.success) throw new ActionError(name, `invalid parameters for ${name}`);
  return r.data;
}

/**
 * Applies one Approved_Action to a WORKING copy of the record store (the interpreter passes a clone,
 * so the caller's store is never touched). Throws ActionError on failure.
 */
export function applyAction(store: RecordStore, name: string, params: unknown, now: DateValue): void {
  if (!isApprovedActionName(name)) throw new ActionError(name, `action "${name}" is not in the Approved_Action catalog`);
  switch (name) {
    case "setField": {
      const p = parseParams(name, SetFieldParams, params);
      const record = (store[p.entityId] ?? []).find((r) => r.id === p.recordId);
      if (!record) throw new ActionError(name, "record not found");
      Object.defineProperty(record, p.field, { value: p.value as Value, enumerable: true, writable: true, configurable: true });
      return;
    }
    case "createRecord": {
      const p = parseParams(name, CreateRecordParams, params);
      const list = store[p.entityId] ?? [];
      if (list.some((r) => r.id === p.recordId)) throw new ActionError(name, "record id already exists");
      const record: Record<string, Value> = {};
      for (const [k, v] of Object.entries(p.initialFields)) {
        Object.defineProperty(record, k, { value: v as Value, enumerable: true, writable: true, configurable: true });
      }
      record.id = p.recordId;
      list.push(record);
      Object.defineProperty(store, p.entityId, { value: list, enumerable: true, writable: true, configurable: true });
      return;
    }
    case "appendAuditEvent": {
      const p = parseParams(name, AppendAuditParams, params);
      const list = store.__auditEvents ?? [];
      list.push({ timestamp: now.iso, actor: "workflow", actionCode: p.actionCode, subjectId: p.subjectId });
      store.__auditEvents = list;
      return;
    }
    case "notify": {
      // An in-app message kept with the record store. Nothing is sent anywhere.
      const p = parseParams(name, NotifyParams, params);
      const list = store.__notifications ?? [];
      list.push({ at: now.iso, role: p.role, message: p.message });
      store.__notifications = list;
      return;
    }
    case "assignRole": {
      const p = parseParams(name, AssignRoleParams, params);
      const list = store.__assignments ?? [];
      list.push({ at: now.iso, role: p.role });
      store.__assignments = list;
      return;
    }
    case "subtractField": {
      const p = parseParams(name, SubtractFieldParams, params);
      const record = (store[p.entityId] ?? []).find((r) => r.id === p.recordId);
      if (!record) throw new ActionError(name, "record not found");
      const current = toDecimal(record[p.field]);
      const amount = toDecimal(p.amount);
      if (!current || !amount) throw new ActionError(name, "the field or the amount is not a number");
      if (amount.units < 0n) throw new ActionError(name, "the amount must not be negative");
      let result: D.Decimal;
      try {
        result = D.sub(current, amount);
      } catch {
        throw new ActionError(name, "the result is outside the exact decimal range");
      }
      if (result.units < 0n) throw new ActionError(name, "the result would be below zero");
      Object.defineProperty(record, p.field, { value: D.toString(result), enumerable: true, writable: true, configurable: true });
      return;
    }
  }
}
