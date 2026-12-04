import { CODES } from "../../src/core/registry/codes";
import { sortIssues, type ValidationIssue } from "../../src/core/weavespec/validate";
import {
  IMPLEMENTATION_STATUSES,
  PHASES,
  PRIORITIES,
  type FeatureMatrixRow,
  type ImplementationStatus,
  type Phase,
  type Priority,
  type StatusRegistry,
} from "../../src/lib/status-types";

export interface RawRow {
  requirementId: string;
  module: string;
  priority: string;
  status: string;
  route: string;
  testReference: string;
  phase: string;
  /** 1-based line in the Markdown file, 0 when unknown. */
  line: number;
  cellCount: number;
}

export const MATRIX_COLUMNS = ["Requirement_ID", "Module", "Priority", "Status", "Route", "Test Reference", "Phase"] as const;
const ID_PATTERN = /^SW-[A-Z]{2,10}-(00[1-9]|0[1-9][0-9]|[1-9][0-9]{2})$/;

function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|")) body = body.slice(0, -1);
  return body.split("|").map((c) => c.trim());
}

/** Reads only the table whose header starts with `Requirement_ID`. */
export function parseMatrix(markdown: string): { rows: RawRow[]; headerFound: boolean } {
  const lines = markdown.split(/\r?\n/);
  const headerIndex = lines.findIndex((l) => l.trim().startsWith("|") && splitRow(l)[0] === "Requirement_ID");
  if (headerIndex < 0) return { rows: [], headerFound: false };
  const rows: RawRow[] = [];
  for (let i = headerIndex + 1; i < lines.length; i++) {
    const text = lines[i] as string;
    if (!text.trim().startsWith("|")) break;
    const cells = splitRow(text);
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    rows.push({
      requirementId: cells[0] ?? "",
      module: cells[1] ?? "",
      priority: cells[2] ?? "",
      status: cells[3] ?? "",
      route: cells[4] ?? "",
      testReference: cells[5] ?? "",
      phase: cells[6] ?? "",
      line: i + 1,
      cellCount: cells.length,
    });
  }
  return { rows, headerFound: true };
}

const at = (row: RawRow, index: number) => (row.line > 0 ? `docs/FEATURE_MATRIX.md:${row.line}` : `row ${index + 1}`);

/** Reports DUPLICATE_REQUIREMENT_ID, MISSING_TEST_REFERENCE and INVALID_MATRIX_ROW. */
export function checkMatrix(rows: RawRow[]): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const seen = new Map<string, number>();
  rows.forEach((row, index) => {
    const path = at(row, index);
    const bad = (message: string) => issues.push({ code: CODES.INVALID_MATRIX_ROW, severity: "error", path, message });

    if (row.cellCount !== MATRIX_COLUMNS.length) bad(`row has ${row.cellCount} columns, expected ${MATRIX_COLUMNS.length}`);
    if (!ID_PATTERN.test(row.requirementId)) bad(`Requirement_ID "${row.requirementId}" does not match SW-<AREA>-<NNN>`);
    if (row.module.length < 1 || row.module.length > 80) bad("Module must be 1 to 80 characters");
    if (!(PRIORITIES as readonly string[]).includes(row.priority)) bad(`Priority "${row.priority}" is not must, should or could`);
    if (!(IMPLEMENTATION_STATUSES as readonly string[]).includes(row.status)) bad(`Status "${row.status}" is not planned, in-progress, implemented or verified`);
    if (!(PHASES as readonly string[]).includes(row.phase)) bad(`Phase "${row.phase}" is not Foundation, Later or Mixed`);

    if ((row.status === "verified" || row.status === "implemented") && row.testReference.trim() === "") {
      issues.push({
        code: CODES.MISSING_TEST_REFERENCE,
        severity: "error",
        path,
        message: `${row.requirementId} has status ${row.status} but no Test Reference`,
      });
    }
    if (seen.has(row.requirementId)) {
      issues.push({
        code: CODES.DUPLICATE_REQUIREMENT_ID,
        severity: "error",
        path,
        message: `${row.requirementId} also appears on line ${seen.get(row.requirementId)}`,
      });
    } else {
      seen.set(row.requirementId, row.line || index + 1);
    }
  });
  return sortIssues(issues);
}

function toTyped(row: RawRow): FeatureMatrixRow {
  return {
    requirementId: row.requirementId,
    module: row.module,
    priority: row.priority as Priority,
    status: row.status as ImplementationStatus,
    routes: row.route
      .split(",")
      .map((r) => r.trim())
      .filter((r) => r.length > 0),
    testReference: row.testReference,
    phase: row.phase as Phase,
  };
}

/** Builds the lookup structure. Call only with rows that passed `checkMatrix`. */
export function buildRegistry(rows: RawRow[]): StatusRegistry {
  const typed = rows.map(toTyped);
  const byRequirementId: StatusRegistry["byRequirementId"] = {};
  const byModule: StatusRegistry["byModule"] = {};
  const byRoute: StatusRegistry["byRoute"] = {};
  for (const row of typed) {
    byRequirementId[row.requirementId] = row;
    (byModule[row.module] ??= []).push(row);
    for (const route of row.routes) (byRoute[route] ??= []).push(row);
  }
  return { rows: typed, byRequirementId, byModule, byRoute };
}

function sortedKeys<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k] as T]));
}

/** Deterministic TypeScript source for the generated Status_Registry module. */
export function renderRegistryModule(registry: StatusRegistry): string {
  const ordered: StatusRegistry = {
    rows: registry.rows,
    byRequirementId: sortedKeys(registry.byRequirementId),
    byModule: sortedKeys(registry.byModule),
    byRoute: sortedKeys(registry.byRoute),
  };
  return [
    "// GENERATED by scripts/gen-status-registry.ts from docs/FEATURE_MATRIX.md. Do not edit by hand.",
    "// Regenerate with `npm run gen:status` after changing the matrix.",
    'import type { StatusRegistry } from "./status-types";',
    "",
    `export const STATUS_REGISTRY: StatusRegistry = ${JSON.stringify(ordered, null, 2)};`,
    "",
  ].join("\n");
}
