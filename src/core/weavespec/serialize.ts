import { sha256Hex } from "./hash";
import type { WeaveSpecDocument } from "./schema";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const keys = Object.keys(source)
      .filter((key) => source[key] !== undefined)
      .sort();
    // Null prototype so a "__proto__" data key stays an ordinary own property.
    const out: Record<string, unknown> = Object.create(null);
    for (const key of keys) out[key] = canonicalize(source[key]);
    return out;
  }
  return value;
}

/** Canonical JSON text of any JSON-compatible value: sorted keys, 2-space indent, one trailing newline. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value), null, 2).replace(/\n*$/, "\n");
}

/**
 * Canonical serialization (Req 3.3). Keys are sorted by UTF-16 code-unit order at every depth,
 * `undefined` values are dropped, array order is preserved, output has no BOM and ends in exactly one `\n`.
 */
export function serializeWeaveSpec(doc: WeaveSpecDocument): string {
  return canonicalJson(doc);
}

export async function hashWeaveSpec(doc: WeaveSpecDocument): Promise<string> {
  return sha256Hex(serializeWeaveSpec(doc));
}
