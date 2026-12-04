import { CODES } from "../registry/codes";
import { migrate, type MigrationStep } from "./migrate";
import { compareSemver, parseSemver } from "./semver";
import {
  CURRENT_SPEC_VERSION,
  WeaveSpecDocumentSchema,
  type WeaveSpecDocument,
} from "./schema";
import { sortIssues, validate, type ValidationIssue } from "./validate";

export interface ParseResult {
  document: WeaveSpecDocument | null;
  issues: ValidationIssue[];
}

export interface ParseOptions {
  /** Timestamp for a SPEC_MIGRATED event. Defaults to the current time when omitted. */
  now?: string;
  /** Test hook: replaces the migration step registry. */
  steps?: MigrationStep[];
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function fail(issues: ValidationIssue[]): ParseResult {
  return { document: null, issues: sortIssues(issues) };
}

function lineColumn(text: string, position: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const end = Math.min(Math.max(position, 0), text.length);
  for (let i = 0; i < end; i++) {
    if (text[i] === "\n") {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

function describeJsonError(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  let position: number | null = null;
  const pos = /position (\d+)/.exec(message);
  if (pos) position = Number(pos[1]);
  else if (text.trim().length === 0 || /end of JSON input/i.test(message)) position = text.length;
  const lc = position === null ? { line: 1, column: 1 } : lineColumn(text, position);
  return `invalid JSON at line ${lc.line}, column ${lc.column}`;
}

function formatPath(path: PropertyKey[]): string {
  if (path.length === 0) return "$";
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out === "" ? String(part) : `.${String(part)}`;
  }
  return out;
}

/** Loads an already-parsed JSON value through the version check, migration, schema and validator. */
export function loadWeaveSpecValue(value: unknown, options: ParseOptions = {}): ParseResult {
  if (!isObj(value)) {
    return fail([{ code: CODES.SCHEMA_VIOLATION, severity: "error", path: "$", message: "document must be a JSON object" }]);
  }
  if (!Object.prototype.hasOwnProperty.call(value, "specVersion") || value.specVersion === undefined) {
    return fail([{ code: CODES.SCHEMA_VIOLATION, severity: "error", path: "specVersion", message: "specVersion is required" }]);
  }
  const version = parseSemver(value.specVersion);
  if (version === null) {
    return fail([
      {
        code: CODES.INVALID_SPEC_VERSION,
        severity: "error",
        path: "specVersion",
        message: "specVersion must be a string in MAJOR.MINOR.PATCH format without leading zeros",
      },
    ]);
  }

  let working: unknown = value;
  const current = parseSemver(CURRENT_SPEC_VERSION) as [number, number, number];
  if (compareSemver(version, current) !== 0) {
    // The migrator reports UNSUPPORTED_NEWER_VERSION and UNSUPPORTED_OLDER_VERSION itself.
    const result = migrate(value, { now: options.now ?? new Date().toISOString(), steps: options.steps });
    if (!result.ok) return fail(result.issues);
    working = result.document;
  }

  const parsed = WeaveSpecDocumentSchema.safeParse(working);
  if (!parsed.success) {
    return fail(
      parsed.error.issues.map((i) => ({
        code: CODES.SCHEMA_VIOLATION,
        severity: "error" as const,
        path: formatPath(i.path),
        message: i.message,
      })),
    );
  }
  const result = validate(parsed.data);
  if (!result.valid) return { document: null, issues: result.issues };
  return { document: parsed.data, issues: result.issues };
}

/** Full load pipeline for text: JSON, version check, migration, schema, then referential validation. */
export function parseWeaveSpec(text: string, options: ParseOptions = {}): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return fail([{ code: CODES.INVALID_JSON, severity: "error", path: "$", message: describeJsonError(text, e) }]);
  }
  return loadWeaveSpecValue(value, options);
}
