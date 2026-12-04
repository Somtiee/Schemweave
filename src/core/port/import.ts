import { CODES } from "../registry/codes";
import { sha256Hex } from "../weavespec/hash";
import { parseWeaveSpec } from "../weavespec/parse";
import type { WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { MAX_PACKAGE_BYTES, MAX_PACKAGE_DEPTH, MAX_PACKAGE_ELEMENTS, PACKAGE_FORMAT } from "./envelope";

export type ImportOutcome = { ok: true; document: WeaveSpecDocument } | { ok: false; issues: ValidationIssue[] };

const issue = (code: string, message: string, path = "$"): ImportOutcome => ({
  ok: false,
  issues: [{ code, severity: "error", path, message }],
});

/** Iterative walk: returns max nesting depth (root = 1) and the count of objects and array items. */
export function measure(value: unknown, depthLimit: number, elementLimit: number): { depth: number; elements: number } {
  let depth = 0;
  let elements = 0;
  const stack: Array<{ v: unknown; d: number }> = [{ v: value, d: 1 }];
  while (stack.length > 0) {
    const { v, d } = stack.pop() as { v: unknown; d: number };
    if (v === null || typeof v !== "object") continue;
    depth = Math.max(depth, d);
    if (depth > depthLimit) return { depth, elements };
    const children = Array.isArray(v) ? v : Object.values(v as object);
    // Array entries are the WeaveSpec elements; object keys are not counted.
    if (Array.isArray(v)) elements += children.length;
    if (elements > elementLimit) return { depth, elements };
    for (const child of children) stack.push({ v: child, d: d + 1 });
  }
  return { depth, elements };
}

/**
 * Imports a WeavePort package. Checks run in strict order and stop at the first failure:
 * size, resource limits, content hash, then the full WeaveSpec load pipeline. Writes nothing.
 */
export async function importPackage(bytes: Uint8Array): Promise<ImportOutcome> {
  try {
    if (bytes.byteLength > MAX_PACKAGE_BYTES) {
      return issue(CODES.PACKAGE_TOO_LARGE, `package exceeds the size limit of ${MAX_PACKAGE_BYTES} bytes`);
    }
    let envelope: unknown;
    try {
      envelope = JSON.parse(new TextDecoder("utf-8", { fatal: false }).decode(bytes));
    } catch {
      return issue(CODES.INVALID_JSON, "package is not valid JSON");
    }
    const m = measure(envelope, MAX_PACKAGE_DEPTH, MAX_PACKAGE_ELEMENTS);
    if (m.depth <= MAX_PACKAGE_DEPTH && m.elements <= MAX_PACKAGE_ELEMENTS) {
      // The spec travels as a string, so its own nesting and element count are measured too.
      const specText = (envelope as { spec?: unknown } | null)?.spec;
      if (typeof specText === "string") {
        try {
          const inner = measure(JSON.parse(specText), MAX_PACKAGE_DEPTH, MAX_PACKAGE_ELEMENTS);
          m.depth = Math.max(m.depth, inner.depth);
          m.elements = Math.max(m.elements, inner.elements);
        } catch {
          // Not JSON: the load pipeline reports INVALID_JSON after the hash check.
        }
      }
    }
    if (m.depth > MAX_PACKAGE_DEPTH) {
      return issue(CODES.PACKAGE_RESOURCE_LIMIT_EXCEEDED, `package nesting depth exceeds the limit of ${MAX_PACKAGE_DEPTH}`);
    }
    if (m.elements > MAX_PACKAGE_ELEMENTS) {
      return issue(CODES.PACKAGE_RESOURCE_LIMIT_EXCEEDED, `package element count exceeds the limit of ${MAX_PACKAGE_ELEMENTS}`);
    }
    const env = envelope as Record<string, unknown> | null;
    if (
      env === null ||
      typeof env !== "object" ||
      Array.isArray(env) ||
      env.packageFormat !== PACKAGE_FORMAT ||
      typeof env.spec !== "string" ||
      typeof env.contentHash !== "string" ||
      typeof env.packageVersion !== "string"
    ) {
      return issue(CODES.SCHEMA_VIOLATION, "package envelope is malformed");
    }
    const actual = await sha256Hex(env.spec);
    if (actual !== env.contentHash) {
      return issue(CODES.PACKAGE_HASH_MISMATCH, "content hash does not match the package contents", "contentHash");
    }
    const parsed = parseWeaveSpec(env.spec);
    if (parsed.document === null) return { ok: false, issues: parsed.issues };
    return { ok: true, document: parsed.document };
  } catch {
    return issue(CODES.SCHEMA_VIOLATION, "package could not be imported");
  }
}
