import type { Value } from "../expression/evaluator";

/**
 * Record migrations (WeaveSync). A migration is a list of explicit steps chosen by a person. It can fill a value that is
 * empty and move a value to the new name of a renamed field. It never overwrites a value, never deletes one, and
 * leaves every other key of a record as it is: a field removed from the model keeps its values in the stored records.
 */

export type MigrationStep =
  | { kind: "backfill"; entityId: string; entityName: string; fieldName: string; value: Value; count: number }
  | { kind: "renameKey"; entityId: string; entityName: string; from: string; to: string; count: number }
  /** Nothing is written: the values stay in the records and the person confirmed it. */
  | { kind: "keep"; entityId: string; entityName: string; fieldName: string; note: string; count: number };

export interface MigrationPlan {
  steps: MigrationStep[];
  /** Records that the steps would change. */
  recordsTouched: number;
}

export interface MigratableRecord {
  id: string;
  entityId: string;
  fields: Record<string, unknown>;
}

export interface MigrationChange {
  recordId: string;
  entityId: string;
  step: number;
  field: string;
  before: unknown;
  after: unknown;
}

export const isEmptyValue = (v: unknown): boolean => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** The changes the steps would make, one per value, without changing anything. */
export function migrationChanges(plan: MigrationPlan, records: readonly MigratableRecord[]): MigrationChange[] {
  const out: MigrationChange[] = [];
  // Steps run in order on a working copy, so a rename followed by a backfill sees the renamed value.
  const working = new Map(records.map((r) => [r.id, { ...r.fields }]));
  plan.steps.forEach((step, index) => {
    if (step.kind === "keep") return;
    for (const r of records) {
      if (r.entityId !== step.entityId) continue;
      const f = working.get(r.id) as Record<string, unknown>;
      if (step.kind === "backfill") {
        if (!isEmptyValue(f[step.fieldName])) continue;
        out.push({ recordId: r.id, entityId: r.entityId, step: index, field: step.fieldName, before: f[step.fieldName] ?? null, after: step.value });
        f[step.fieldName] = step.value;
      } else {
        if (isEmptyValue(f[step.from]) || !isEmptyValue(f[step.to])) continue;
        out.push({ recordId: r.id, entityId: r.entityId, step: index, field: step.to, before: f[step.to] ?? null, after: f[step.from] });
        f[step.to] = f[step.from];
        delete f[step.from];
      }
    }
  });
  return out;
}

/** Applies a plan. Returns new record objects for the records that changed; the others are returned as they were. */
export function applyMigration<T extends MigratableRecord>(plan: MigrationPlan, records: readonly T[]): { records: T[]; changedIds: string[]; changes: MigrationChange[] } {
  const changes = migrationChanges(plan, records);
  const touched = new Set(changes.map((c) => c.recordId));
  const working = new Map<string, Record<string, unknown>>();
  for (const r of records) if (touched.has(r.id)) working.set(r.id, { ...r.fields });
  plan.steps.forEach((step) => {
    if (step.kind === "keep") return;
    for (const r of records) {
      const f = working.get(r.id);
      if (!f || r.entityId !== step.entityId) continue;
      if (step.kind === "backfill") {
        if (isEmptyValue(f[step.fieldName])) f[step.fieldName] = step.value;
      } else if (!isEmptyValue(f[step.from]) && isEmptyValue(f[step.to])) {
        f[step.to] = f[step.from];
        delete f[step.from];
      }
    }
  });
  return { records: records.map((r) => (working.has(r.id) ? { ...r, fields: working.get(r.id) as Record<string, unknown> } : r)), changedIds: [...touched].sort(), changes };
}

export interface MigrationPreview {
  /** A few records with their values before and after, for the screen. */
  samples: Array<{ recordId: string; entityName: string; before: Record<string, unknown>; after: Record<string, unknown> }>;
  recordsTouched: number;
  valuesChanged: number;
  perStep: number[];
}

export function previewMigration(plan: MigrationPlan, records: readonly MigratableRecord[], limit = 5): MigrationPreview {
  const changes = migrationChanges(plan, records);
  const result = applyMigration(plan, records);
  const names = new Map<string, string>();
  for (const s of plan.steps) names.set(s.entityId, s.entityName);
  const samples = result.changedIds.slice(0, limit).map((id) => {
    const before = records.find((r) => r.id === id) as MigratableRecord;
    const after = result.records.find((r) => r.id === id) as MigratableRecord;
    return { recordId: id, entityName: names.get(before.entityId) ?? before.entityId, before: before.fields, after: after.fields };
  });
  return { samples, recordsTouched: result.changedIds.length, valuesChanged: changes.length, perStep: plan.steps.map((_, i) => changes.filter((c) => c.step === i).length) };
}
