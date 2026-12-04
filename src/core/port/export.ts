import { sha256Hex } from "../weavespec/hash";
import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../weavespec/schema";
import { canonicalJson, serializeWeaveSpec } from "../weavespec/serialize";
import { CODES } from "../registry/codes";
import { validate, type ValidationIssue } from "../weavespec/validate";
import { PACKAGE_FORMAT, type WeavePortPackage } from "./envelope";

export type ExportResult =
  | { ok: true; package: WeavePortPackage; text: string }
  | { ok: false; issues: ValidationIssue[] };

/** Exports a validated document as a WeavePort package. Produces nothing when the validator reports an error. */
export async function exportProject(doc: WeaveSpecDocument): Promise<ExportResult> {
  try {
    const schema = WeaveSpecDocumentSchema.safeParse(doc);
    if (!schema.success) {
      return {
        ok: false,
        issues: schema.error.issues.map((i) => ({
          code: CODES.SCHEMA_VIOLATION,
          severity: "error" as const,
          path: i.path.length === 0 ? "$" : i.path.join("."),
          message: i.message,
        })),
      };
    }
    const result = validate(schema.data);
    if (!result.valid) return { ok: false, issues: result.issues };
    const spec = serializeWeaveSpec(schema.data);
    const pkg: WeavePortPackage = {
      packageFormat: PACKAGE_FORMAT,
      packageVersion: schema.data.specVersion,
      contentHash: await sha256Hex(spec),
      spec,
    };
    return { ok: true, package: pkg, text: canonicalJson(pkg) };
  } catch {
    return {
      ok: false,
      issues: [{ code: CODES.SCHEMA_VIOLATION, severity: "error", path: "$", message: "document could not be exported" }],
    };
  }
}
