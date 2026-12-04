import { CODES } from "../registry/codes";
import { compareSemver, parseSemver } from "./semver";
import {
  CURRENT_SPEC_VERSION,
  LOWEST_SUPPORTED_SPEC_VERSION,
  WeaveSpecDocumentSchema,
} from "./schema";
import { validate, type ValidationIssue } from "./validate";

export interface MigrationStep {
  /** Lowest source version this step handles (inclusive). */
  from: string;
  /** Target version. The step handles every version v with from <= v < to. */
  to: string;
  migrate: (doc: unknown) => unknown;
}

export type MigrateResult =
  | { ok: true; document: unknown; stepsApplied: number }
  | { ok: false; issues: ValidationIssue[] };

export interface MigrateOptions {
  /** Timestamp for the SPEC_MIGRATED audit event. Injected so the migrator never reads the clock. */
  now: string;
  /** Override the step registry (used by tests to inject failing steps). */
  steps?: MigrationStep[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** 0.9.0 to 1.0.0: `enabled` becomes `status` (true to approved, false to rejected); transitions gain `priority` 0. */
export const MIGRATE_0_9_0_TO_1_0_0: MigrationStep = {
  from: "0.9.0",
  to: "1.0.0",
  migrate(input) {
    if (!isObj(input)) return input;
    const doc: Obj = { ...input };
    if (Array.isArray(doc.businessRules)) {
      doc.businessRules = doc.businessRules.map((rule: unknown) => {
        if (!isObj(rule)) return rule;
        const { enabled, ...rest } = rule;
        if (typeof enabled === "boolean" && rest.status === undefined) {
          return { ...rest, status: enabled ? "approved" : "rejected" };
        }
        return typeof enabled === "boolean" ? rest : rule;
      });
    }
    if (Array.isArray(doc.workflows)) {
      doc.workflows = doc.workflows.map((wf: unknown) => {
        if (!isObj(wf) || !Array.isArray(wf.transitions)) return wf;
        return {
          ...wf,
          transitions: wf.transitions.map((t: unknown) =>
            isObj(t) && t.priority === undefined ? { ...t, priority: 0 } : t,
          ),
        };
      });
    }
    doc.specVersion = "1.0.0";
    return doc;
  },
};

export const MIGRATION_STEPS: MigrationStep[] = [MIGRATE_0_9_0_TO_1_0_0];

function failure(code: string, path: string, message: string): MigrateResult {
  return { ok: false, issues: [{ code, severity: "error", path, message }] };
}

function uniqueAuditId(doc: Obj, base: string): string {
  const used = new Set<string>();
  const collect = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (isObj(v)) {
      if (typeof v.id === "string") used.add(v.id);
      Object.values(v).forEach(collect);
    }
  };
  collect(doc);
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  return id;
}

/**
 * Migrates a parsed JSON value to the current specVersion. Never mutates `input`.
 * Appends exactly one SPEC_MIGRATED audit event when at least one step ran.
 */
export function migrate(input: unknown, options: MigrateOptions): MigrateResult {
  if (!isObj(input) || parseSemver(input.specVersion) === null) {
    return failure(CODES.INVALID_SPEC_VERSION, "specVersion", "specVersion is missing or is not in MAJOR.MINOR.PATCH format");
  }
  const sourceVersion = input.specVersion as string;
  const source = parseSemver(sourceVersion) as [number, number, number];
  const current = parseSemver(CURRENT_SPEC_VERSION) as [number, number, number];
  const lowest = parseSemver(LOWEST_SUPPORTED_SPEC_VERSION) as [number, number, number];

  if (compareSemver(source, current) > 0) {
    return failure(CODES.UNSUPPORTED_NEWER_VERSION, "specVersion", `specVersion ${sourceVersion} is newer than the supported version ${CURRENT_SPEC_VERSION}`);
  }
  if (compareSemver(source, lowest) < 0) {
    return failure(CODES.UNSUPPORTED_OLDER_VERSION, "specVersion", `specVersion ${sourceVersion} is older than the lowest supported version ${LOWEST_SUPPORTED_SPEC_VERSION}`);
  }
  if (compareSemver(source, current) === 0) return { ok: true, document: input, stepsApplied: 0 };

  const steps = [...(options.steps ?? MIGRATION_STEPS)].sort((a, b) =>
    compareSemver(parseSemver(a.from) as [number, number, number], parseSemver(b.from) as [number, number, number]),
  );
  let working: unknown = structuredClone(input);
  let version = sourceVersion;
  let applied = 0;
  let lastFrom = sourceVersion;

  for (const step of steps) {
    const v = parseSemver(version) as [number, number, number];
    if (compareSemver(v, current) >= 0) break;
    const from = parseSemver(step.from) as [number, number, number];
    const to = parseSemver(step.to) as [number, number, number];
    if (compareSemver(v, from) < 0 || compareSemver(v, to) >= 0) continue;
    lastFrom = step.from;
    try {
      working = step.migrate(working);
    } catch (e) {
      const reason = e instanceof Error ? e.message : "unknown error";
      return failure(CODES.MIGRATION_FAILED, "specVersion", `migration step from ${step.from} failed: ${reason}`);
    }
    if (!isObj(working) || working.specVersion !== step.to) {
      return failure(CODES.MIGRATION_FAILED, "specVersion", `migration step from ${step.from} did not produce specVersion ${step.to}`);
    }
    version = step.to;
    applied++;
  }

  if (version !== CURRENT_SPEC_VERSION || !isObj(working)) {
    return failure(CODES.MIGRATION_FAILED, "specVersion", `no migration path from ${sourceVersion} to ${CURRENT_SPEC_VERSION}`);
  }

  const meta = isObj(working.workspaceMeta) ? working.workspaceMeta : {};
  const audit = Array.isArray(working.auditEvents) ? [...working.auditEvents] : [];
  audit.push({
    id: uniqueAuditId(working, `spec-migrated-${sourceVersion}-to-${CURRENT_SPEC_VERSION}`),
    timestamp: options.now,
    actor: "system",
    actionCode: CODES.SPEC_MIGRATED,
    subjectId: typeof meta.id === "string" ? meta.id : "unknown",
    sourceSpecVersion: sourceVersion,
    targetSpecVersion: CURRENT_SPEC_VERSION,
  });
  working = { ...working, auditEvents: audit };

  const parsed = WeaveSpecDocumentSchema.safeParse(working);
  const problems: string[] = parsed.success
    ? validate(parsed.data)
        .issues.filter((i) => i.severity === "error")
        .map((i) => `${i.code} at ${i.path}`)
    : parsed.error.issues.map((i) => `${CODES.SCHEMA_VIOLATION} at ${i.path.join(".") || "$"}`);
  if (problems.length > 0) {
    return failure(
      CODES.MIGRATION_FAILED,
      "specVersion",
      `migration step from ${lastFrom} produced an invalid document: ${problems.slice(0, 5).join("; ")}`,
    );
  }
  return { ok: true, document: working, stepsApplied: applied };
}
