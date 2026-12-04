import { CODES } from "../registry/codes";
import { findDuplicates } from "../schema/composite";
import { validateRecord } from "../schema/validateValue";
import { sha256Hex } from "../weavespec/hash";
import { parseWeaveSpec } from "../weavespec/parse";
import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../weavespec/schema";
import { canonicalJson, serializeWeaveSpec } from "../weavespec/serialize";
import { validate, type ValidationIssue } from "../weavespec/validate";
import { MAX_PACKAGE_BYTES, MAX_PACKAGE_DEPTH, MAX_PACKAGE_ELEMENTS } from "./envelope";
import { measure } from "./import";
import { createZip, readZip, type ZipFile } from "./zipio";

/**
 * WeavePort bundles: one ZIP archive that carries a whole application configuration and, only when a person selects
 * them, records and original documents. Every entry is a data file. Nothing in a bundle is ever run: expressions stay
 * text and are read by the safe parser, and an entry that is not on the list below is refused.
 *
 *   manifest.json       what the bundle is, what it holds and the SHA-256 of every other entry
 *   weavespec.json      the canonical WeaveSpec: the one source of truth
 *   parts/*.json        readable views of the WeaveSpec (entities, rules, workflows ...); checked against it on import
 *   provenance.json     documents, revisions and version history as metadata, never content
 *   records/NNNN.json   optional: the records of one selected entity
 *   sources/NNNN.bin    optional: the bytes of one selected original document
 */

export const BUNDLE_FORMAT = "schemweave-bundle" as const;
export const BUNDLE_VERSION = "1.0.0";
export const SUPPORTED_BUNDLE_MAJOR = 1;
export const MAX_BUNDLE_RECORDS = 100_000;
const ENTRY = /^(?:manifest\.json|weavespec\.json|provenance\.json|parts\/[a-z]+\.json|records\/\d{4}\.json|sources\/\d{4}\.bin)$/;

type Value = string | number | boolean | { kind: "date"; iso: string } | null;

export interface BundleRecord {
  id: string;
  entityId: string;
  fields: Record<string, Value>;
  createdAt: string;
  updatedAt?: string;
}
export interface BundleSource {
  revisionId: string;
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  bytes: Uint8Array;
}
export interface BundleVersionNote {
  versionNumber: number;
  contentHash: string;
  changeSummary: string;
  createdAt: string;
}

export interface BundleInput {
  doc: WeaveSpecDocument;
  records?: readonly BundleRecord[];
  sources?: readonly BundleSource[];
  versions?: readonly BundleVersionNote[];
}

export interface BundleOptions {
  /** Entities whose records go into the bundle. Empty or absent: no record is exported. */
  recordEntityIds?: readonly string[];
  includeSourceDocuments?: boolean;
  /** Required whenever records or original documents are selected: the person confirms they may hold sensitive data. */
  confirmSensitive?: boolean;
  /** Injected, so an export never reads the clock. */
  createdAt: string;
}

export interface BundleManifest {
  bundleFormat: typeof BUNDLE_FORMAT;
  bundleVersion: string;
  specVersion: string;
  generator: string;
  createdAt: string;
  projectName: string;
  contents: Array<{ path: string; bytes: number; sha256: string; meta?: Record<string, string | number> }>;
  includes: {
    configuration: true;
    records: { included: boolean; entities: Array<{ entityId: string; name: string; count: number }> };
    sourceDocuments: { included: boolean; count: number };
    sensitiveDataConfirmed: boolean;
  };
  counts: Record<string, number>;
  /** What this bundle leaves out, in words a person can read. */
  excluded: string[];
}

const issue = (code: string, message: string, path = "$"): ValidationIssue => ({ code, severity: "error", path, message });
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

function projections(doc: WeaveSpecDocument): Record<string, unknown> {
  return {
    "parts/entities.json": doc.entities,
    "parts/relationships.json": doc.relationships,
    "parts/rules.json": doc.businessRules,
    "parts/roles.json": doc.roles,
    "parts/forms.json": doc.formDefinitions,
    "parts/tables.json": doc.tableDefinitions,
    "parts/dashboards.json": doc.dashboardDefinitions,
    "parts/workflows.json": doc.workflows,
    "parts/theme.json": doc.appConfig ?? null,
    "parts/scenarios.json": doc.simulationScenarios,
  };
}

export const EXCLUDED_BY_DEFAULT = [
  "Operational records (they may hold personal or business data)",
  "The original documents that the model was built from",
  "Audit events and running workflow instances",
  "The contents of earlier published versions (only their numbers, hashes and summaries are listed)",
];

export type BundleExport = { ok: true; bytes: Uint8Array; manifest: BundleManifest; fileName: string } | { ok: false; issues: ValidationIssue[] };

export async function exportBundle(input: BundleInput, options: BundleOptions): Promise<BundleExport> {
  const schema = WeaveSpecDocumentSchema.safeParse(input.doc);
  if (!schema.success) return { ok: false, issues: schema.error.issues.map((i) => issue(CODES.SCHEMA_VIOLATION, i.message, i.path.length === 0 ? "$" : i.path.join("."))) };
  const check = validate(schema.data);
  if (!check.valid) return { ok: false, issues: check.issues };
  const wantRecords = (options.recordEntityIds ?? []).length > 0;
  const wantSources = options.includeSourceDocuments === true;
  if ((wantRecords || wantSources) && options.confirmSensitive !== true) {
    return { ok: false, issues: [issue(CODES.SENSITIVE_DATA_NOT_CONFIRMED, "Records or original documents were selected without confirming that they may hold sensitive data. Nothing was exported.")] };
  }
  const specText = serializeWeaveSpec(schema.data);
  const parsed = parseWeaveSpec(specText);
  if (!parsed.document) return { ok: false, issues: parsed.issues };
  const doc = parsed.document;

  const files: Array<ZipFile & { meta?: Record<string, string | number> }> = [];
  const put = (name: string, text: string, meta?: Record<string, string | number>) => files.push({ name, bytes: enc.encode(text), ...(meta ? { meta } : {}) });
  put("weavespec.json", specText);
  for (const [name, value] of Object.entries(projections(doc))) put(name, canonicalJson(value));

  const entityIds = new Set(options.recordEntityIds ?? []);
  const recordEntities: BundleManifest["includes"]["records"]["entities"] = [];
  let index = 0;
  for (const e of doc.entities) {
    if (!entityIds.has(e.id)) continue;
    const rows = (input.records ?? []).filter((r) => r.entityId === e.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    index += 1;
    put(`records/${String(index).padStart(4, "0")}.json`, canonicalJson({ entityId: e.id, entityName: e.name, records: rows.map((r) => ({ id: r.id, fields: r.fields, createdAt: r.createdAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) })) }), { entityId: e.id });
    recordEntities.push({ entityId: e.id, name: e.name, count: rows.length });
  }
  let sourceCount = 0;
  if (wantSources) {
    for (const s of [...(input.sources ?? [])].sort((a, b) => a.revisionId.localeCompare(b.revisionId))) {
      if (!doc.documentRevisions.some((r) => r.id === s.revisionId)) continue;
      sourceCount += 1;
      files.push({ name: `sources/${String(sourceCount).padStart(4, "0")}.bin`, bytes: s.bytes, meta: { revisionId: s.revisionId, importedDocumentId: s.importedDocumentId, fileName: s.fileName, fileType: s.fileType } });
    }
  }
  put("provenance.json", canonicalJson({
    documents: doc.importedDocuments.map((d) => ({ id: d.id, fileName: d.fileName, fileType: d.fileType, byteSize: d.byteSize, contentHash: d.contentHash })),
    revisions: doc.documentRevisions,
    sourceReferences: {
      entities: doc.entities.reduce((n, e) => n + e.sourceReferences.length + e.fields.reduce((m, f) => m + f.sourceReferences.length, 0), 0),
      rules: doc.businessRules.reduce((n, r) => n + r.sourceReferences.length, 0),
      relationships: doc.relationships.reduce((n, r) => n + r.sourceReferences.length, 0),
    },
    versionHistory: (input.versions ?? []).map((v) => ({ versionNumber: v.versionNumber, contentHash: v.contentHash, changeSummary: v.changeSummary, createdAt: v.createdAt })),
    note: "Metadata only. The text of the documents is not part of provenance.",
  }));

  const contents = [];
  for (const f of files) contents.push({ path: f.name, bytes: f.bytes.byteLength, sha256: await sha256Hex(f.bytes), ...(f.meta ? { meta: f.meta } : {}) });
  contents.sort((a, b) => a.path.localeCompare(b.path));
  const manifest: BundleManifest = {
    bundleFormat: BUNDLE_FORMAT,
    bundleVersion: BUNDLE_VERSION,
    specVersion: doc.specVersion,
    generator: "SCHEMWEAVE",
    createdAt: options.createdAt,
    projectName: doc.workspaceMeta.name,
    contents,
    includes: { configuration: true, records: { included: recordEntities.length > 0, entities: recordEntities }, sourceDocuments: { included: sourceCount > 0, count: sourceCount }, sensitiveDataConfirmed: options.confirmSensitive === true },
    counts: {
      entities: doc.entities.length,
      fields: doc.entities.reduce((n, e) => n + e.fields.length, 0),
      relationships: doc.relationships.length,
      rules: doc.businessRules.length,
      approvedRules: doc.businessRules.filter((r) => r.status === "approved").length,
      roles: doc.roles.length,
      workflows: doc.workflows.length,
      forms: doc.formDefinitions.length,
      tables: doc.tableDefinitions.length,
      dashboards: doc.dashboardDefinitions.length,
      scenarios: doc.simulationScenarios.length,
    },
    excluded: EXCLUDED_BY_DEFAULT.filter((_, i) => !(i === 0 && recordEntities.length > 0) && !(i === 1 && sourceCount > 0)),
  };
  const bytes = await createZip([{ name: "manifest.json", bytes: enc.encode(canonicalJson(manifest)) }, ...files.sort((a, b) => a.name.localeCompare(b.name))]);
  if (bytes.byteLength > MAX_PACKAGE_BYTES) return { ok: false, issues: [issue(CODES.PACKAGE_TOO_LARGE, `the bundle is ${(bytes.byteLength / 1048576).toFixed(1)} MB, over the 50 MB limit. Select fewer records or leave out the original documents.`)] };
  const safe = doc.workspaceMeta.name.replace(/[^\w.-]+/g, "_").slice(0, 60) || "application";
  return { ok: true, bytes, manifest, fileName: `${safe}.weavebundle.zip` };
}

// ---------- import ----------

export interface ImportedBundleSource {
  revisionId: string;
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  bytes: Uint8Array;
}

export type BundleImport =
  | { ok: true; document: WeaveSpecDocument; manifest: BundleManifest; records: BundleRecord[]; sources: ImportedBundleSource[]; warnings: string[] }
  | { ok: false; issues: ValidationIssue[] };

const fail = (code: string, message: string, path = "$"): BundleImport => ({ ok: false, issues: [issue(code, message, path)] });

function json(file: Uint8Array | undefined, name: string): { ok: true; value: unknown } | { ok: false; issue: ValidationIssue } {
  if (!file) return { ok: false, issue: issue(CODES.BUNDLE_MALFORMED, `the entry ${name} is missing`, name) };
  try {
    const value: unknown = JSON.parse(dec.decode(file));
    const m = measure(value, MAX_PACKAGE_DEPTH, MAX_PACKAGE_ELEMENTS);
    if (m.depth > MAX_PACKAGE_DEPTH || m.elements > MAX_PACKAGE_ELEMENTS) return { ok: false, issue: issue(CODES.PACKAGE_RESOURCE_LIMIT_EXCEEDED, `the entry ${name} is nested deeper or holds more elements than the limits allow`, name) };
    return { ok: true, value };
  } catch {
    return { ok: false, issue: issue(CODES.INVALID_JSON, `the entry ${name} is not valid JSON`, name) };
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isValue = (v: unknown): v is Value => v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean" || (isRecord(v) && v.kind === "date" && typeof v.iso === "string" && Object.keys(v).length === 2);

function readManifest(value: unknown): { ok: true; manifest: BundleManifest } | { ok: false; issue: ValidationIssue } {
  const bad = (m: string) => ({ ok: false as const, issue: issue(CODES.BUNDLE_MALFORMED, m, "manifest.json") });
  if (!isRecord(value)) return bad("the manifest is not an object");
  if (value.bundleFormat !== BUNDLE_FORMAT) return { ok: false, issue: issue(CODES.BUNDLE_UNSUPPORTED_VERSION, "this is not a SCHEMWEAVE bundle", "manifest.json") };
  const v = typeof value.bundleVersion === "string" ? /^(\d+)\.\d+\.\d+$/.exec(value.bundleVersion) : null;
  if (!v) return bad("the bundle version is missing or malformed");
  if (Number(v[1]) !== SUPPORTED_BUNDLE_MAJOR) return { ok: false, issue: issue(CODES.BUNDLE_UNSUPPORTED_VERSION, `bundle version ${value.bundleVersion} is not supported; this version reads ${SUPPORTED_BUNDLE_MAJOR}.x`, "manifest.json") };
  if (typeof value.specVersion !== "string" || typeof value.createdAt !== "string" || typeof value.projectName !== "string" || !Array.isArray(value.contents) || !isRecord(value.includes)) return bad("the manifest lacks a required field");
  const contents: BundleManifest["contents"] = [];
  for (const c of value.contents) {
    if (!isRecord(c) || typeof c.path !== "string" || typeof c.bytes !== "number" || typeof c.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(c.sha256)) return bad("an entry of the content list is malformed");
    contents.push({ path: c.path, bytes: c.bytes, sha256: c.sha256, ...(isRecord(c.meta) ? { meta: c.meta as Record<string, string | number> } : {}) });
  }
  return { ok: true, manifest: { ...(value as unknown as BundleManifest), contents } };
}

export async function importBundle(bytes: Uint8Array): Promise<BundleImport> {
  try {
    if (bytes.byteLength > MAX_PACKAGE_BYTES) return fail(CODES.PACKAGE_TOO_LARGE, `the bundle exceeds the size limit of ${MAX_PACKAGE_BYTES} bytes`);
    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return fail(CODES.BUNDLE_MALFORMED, "the file is not a ZIP archive");
    const zip = await readZip(bytes);
    if (!zip.ok) return fail(zip.code === "ARCHIVE_LIMIT_EXCEEDED" ? CODES.PACKAGE_RESOURCE_LIMIT_EXCEEDED : zip.code, zip.message);
    for (const name of zip.files.keys()) {
      if (!ENTRY.test(name)) return fail(CODES.BUNDLE_UNSAFE_ENTRY, `the entry ${name.slice(0, 80)} is not a data file a bundle may hold. Nothing was read from it and nothing was run.`, name.slice(0, 80));
    }
    const mf = json(zip.files.get("manifest.json"), "manifest.json");
    if (!mf.ok) return { ok: false, issues: [mf.issue] };
    const manifest = readManifest(mf.value);
    if (!manifest.ok) return { ok: false, issues: [manifest.issue] };
    const m = manifest.manifest;

    const listed = new Set(m.contents.map((c) => c.path));
    if (listed.size !== m.contents.length) return fail(CODES.BUNDLE_MALFORMED, "the manifest lists an entry twice", "manifest.json");
    for (const name of zip.files.keys()) if (name !== "manifest.json" && !listed.has(name)) return fail(CODES.BUNDLE_MALFORMED, `the entry ${name} is not described by the manifest`, name);
    for (const c of m.contents) {
      const file = zip.files.get(c.path);
      if (!file) return fail(CODES.BUNDLE_MALFORMED, `the manifest lists ${c.path}, which is not in the archive`, c.path);
      if (file.byteLength !== c.bytes || (await sha256Hex(file)) !== c.sha256) return fail(CODES.BUNDLE_PART_MISMATCH, `${c.path} does not match the hash in the manifest`, c.path);
    }

    const specFile = zip.files.get("weavespec.json");
    if (!specFile) return fail(CODES.BUNDLE_MALFORMED, "weavespec.json is missing", "weavespec.json");
    const specText = dec.decode(specFile);
    const specMeasure = json(specFile, "weavespec.json");
    if (!specMeasure.ok) return { ok: false, issues: [specMeasure.issue] };
    const parsed = parseWeaveSpec(specText);
    if (!parsed.document) return { ok: false, issues: parsed.issues.map((i) => (i.code === CODES.UNSUPPORTED_NEWER_VERSION ? { ...i, code: CODES.BUNDLE_UNSUPPORTED_VERSION } : i)) };
    const doc = parsed.document;

    for (const [name, expected] of Object.entries(projections(doc))) {
      const part = json(zip.files.get(name), name);
      if (!part.ok) return { ok: false, issues: [part.issue] };
      if (canonicalJson(part.value) !== canonicalJson(expected)) return fail(CODES.BUNDLE_PART_MISMATCH, `${name} does not match weavespec.json`, name);
    }

    const prov = json(zip.files.get("provenance.json"), "provenance.json");
    if (!prov.ok) return { ok: false, issues: [prov.issue] };
    const records: BundleRecord[] = [];
    for (const name of [...zip.files.keys()].filter((n) => n.startsWith("records/")).sort()) {
      const file = json(zip.files.get(name), name);
      if (!file.ok) return { ok: false, issues: [file.issue] };
      const body = file.value;
      if (!isRecord(body) || typeof body.entityId !== "string" || !Array.isArray(body.records)) return fail(CODES.BUNDLE_RECORDS_INVALID, `${name} is not a record file`, name);
      const entity = doc.entities.find((e) => e.id === body.entityId);
      if (!entity) return fail(CODES.BUNDLE_RECORDS_INVALID, `${name} holds records of an entity that is not in the model`, name);
      for (const raw of body.records) {
        if (!isRecord(raw) || typeof raw.id !== "string" || !isRecord(raw.fields) || typeof raw.createdAt !== "string") return fail(CODES.BUNDLE_RECORDS_INVALID, `a record in ${name} is malformed`, name);
        const fields: Record<string, Value> = {};
        for (const [k, v] of Object.entries(raw.fields)) {
          if (!entity.fields.some((f) => f.name === k)) return fail(CODES.BUNDLE_RECORDS_INVALID, `a record in ${name} has a value for "${k.slice(0, 40)}", which is not a field of ${entity.name}`, name);
          if (!isValue(v)) return fail(CODES.BUNDLE_RECORDS_INVALID, `a record in ${name} has a value of an unsupported kind`, name);
          fields[k] = v;
        }
        const plain = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v !== null && typeof v === "object" ? v.iso : v]));
        const problems = validateRecord(entity, plain);
        if (problems.length > 0) return fail(CODES.BUNDLE_RECORDS_INVALID, `a record of ${entity.name} does not satisfy its fields: ${problems[0]?.message ?? "invalid"}`, name);
        records.push({ id: raw.id, entityId: entity.id, fields, createdAt: raw.createdAt, ...(typeof raw.updatedAt === "string" ? { updatedAt: raw.updatedAt } : {}) });
        if (records.length > MAX_BUNDLE_RECORDS) return fail(CODES.PACKAGE_RESOURCE_LIMIT_EXCEEDED, `the bundle holds more than ${MAX_BUNDLE_RECORDS} records`, name);
      }
    }
    const seen = new Set<string>();
    for (const r of records) {
      if (seen.has(r.id)) return fail(CODES.BUNDLE_RECORDS_INVALID, "two records share an identifier", "records");
      seen.add(r.id);
    }
    // A unique combination of the model must hold across the imported records, as it would for records typed in.
    for (const entity of doc.entities) {
      for (const c of entity.uniqueConstraints ?? []) {
        const dup = findDuplicates(entity, c, records.filter((r) => r.entityId === entity.id));
        if (dup.length > 0) return fail(CODES.BUNDLE_RECORDS_INVALID, `${dup[0]?.recordIds.length ?? 2} records of ${entity.name} share the combination ${dup[0]?.label ?? ""}, which the model requires to be unique`, "records");
      }
    }

    const sources: ImportedBundleSource[] = [];
    for (const c of m.contents.filter((x) => x.path.startsWith("sources/"))) {
      const meta = c.meta ?? {};
      const revision = doc.documentRevisions.find((r) => r.id === meta.revisionId);
      if (!revision || typeof meta.revisionId !== "string" || typeof meta.importedDocumentId !== "string" || typeof meta.fileName !== "string" || typeof meta.fileType !== "string") return fail(CODES.BUNDLE_MALFORMED, `${c.path} is not described by a revision of the model`, c.path);
      const file = zip.files.get(c.path) as Uint8Array;
      if ((await sha256Hex(file)) !== revision.contentHash) return fail(CODES.BUNDLE_PART_MISMATCH, `${c.path} is not the document that revision ${revision.id.slice(0, 40)} describes`, c.path);
      sources.push({ revisionId: meta.revisionId, importedDocumentId: meta.importedDocumentId, fileName: meta.fileName, fileType: meta.fileType, bytes: file });
    }
    const warnings: string[] = [];
    if (doc.documentRevisions.length > 0 && sources.length === 0) warnings.push("The original documents are not in this bundle. Rules and fields still name them as their sources, but a revision of those documents cannot be compared until they are imported again.");
    if (m.includes.records.included === false && doc.entities.length > 0) warnings.push("No records are included. The application starts empty.");
    return { ok: true, document: doc, manifest: m, records, sources, warnings };
  } catch {
    return fail(CODES.BUNDLE_MALFORMED, "the bundle could not be read");
  }
}
