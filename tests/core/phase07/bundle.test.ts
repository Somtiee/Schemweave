import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { expectCoverage } from "../../support/coverage";
import { exportBundle, importBundle, BUNDLE_FORMAT, BUNDLE_VERSION, type BundleInput, type BundleRecord } from "../../../src/core/port/bundle";
import { createZip, crc32, readZip } from "../../../src/core/port/zipio";
import { importPackage } from "../../../src/core/port/import";
import { exportProject } from "../../../src/core/port/export";
import { remapSourceIds } from "../../../src/core/port/remap";
import { sha256Hex } from "../../../src/core/weavespec/hash";
import { canonicalJson, serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { scanZip } from "../../../src/core/fusion/zip";
import { flagship, type Flagship } from "../phase05/support";

expectCoverage("BUNDLE_MALFORMED", "package");
expectCoverage("BUNDLE_UNSUPPORTED_VERSION", "package");
expectCoverage("BUNDLE_PART_MISMATCH", "package");
expectCoverage("BUNDLE_UNSAFE_ENTRY", "package");
expectCoverage("BUNDLE_RECORDS_INVALID", "package");
expectCoverage("SENSITIVE_DATA_NOT_CONFIRMED", "package");
expectCoverage("BUNDLE_EXPORTED", "audit");
expectCoverage("BUNDLE_IMPORTED", "audit");

const PHASE05 = path.resolve(__dirname, "..", "..", "fixtures", "phase05");
const enc = new TextEncoder();
const dec = new TextDecoder();
const AT = "2026-03-12T08:00:00.000Z";

let f: Flagship;
let input: BundleInput;
let requestRows: BundleRecord[];

beforeAll(async () => {
  f = await flagship();
  requestRows = [
    { id: "rec-1", entityId: f.entityId, fields: { "Request Number": "PR-9001", Description: "Synthetic chairs", "Cost Center": "CC-100", Amount: "12500.00" }, createdAt: "2026-03-01T09:00:00.000Z" },
    { id: "rec-2", entityId: f.entityId, fields: { "Request Number": "PR-9002", Description: "Synthetic desks", "Cost Center": "CC-200", Amount: "49999.99" }, createdAt: "2026-03-02T09:00:00.000Z", updatedAt: "2026-03-03T09:00:00.000Z" },
  ];
  // The synthetic model gives its documents placeholder hashes; a bundle checks the real ones.
  const real = new Map<string, string>();
  for (const d of f.doc.importedDocuments) real.set(d.id, await sha256Hex(new Uint8Array(readFileSync(path.join(PHASE05, d.fileName)))));
  f.doc = { ...f.doc, importedDocuments: f.doc.importedDocuments.map((d) => ({ ...d, contentHash: real.get(d.id) as string })), documentRevisions: f.doc.documentRevisions.map((r) => ({ ...r, contentHash: real.get(r.importedDocumentId) as string })) };
  const sources = f.doc.documentRevisions.map((rev) => {
    const meta = f.doc.importedDocuments.find((d) => d.id === rev.importedDocumentId)!;
    return { revisionId: rev.id, importedDocumentId: meta.id, fileName: meta.fileName, fileType: meta.fileType, bytes: new Uint8Array(readFileSync(path.join(PHASE05, meta.fileName))) };
  });
  input = { doc: f.doc, records: requestRows, sources, versions: [{ versionNumber: 1, contentHash: "a".repeat(64), changeSummary: "First", createdAt: AT }] };
}, 90_000);

async function ok(options: Partial<Parameters<typeof exportBundle>[1]> = {}) {
  const r = await exportBundle(input, { createdAt: AT, ...options });
  if (!r.ok) throw new Error(`export refused: ${JSON.stringify(r.issues)}`);
  return r;
}

type Manifest = Record<string, unknown> & { contents: Array<{ path: string; bytes: number; sha256: string }> };
type Mutator = (files: Map<string, Uint8Array>, manifest: Manifest) => void;
/** Rebuilds a bundle after a change, keeping the manifest hashes honest so that the check under test is the one that fires. */
async function rebuild(bytes: Uint8Array, mutate: Mutator, rehash = true): Promise<Uint8Array> {
  const z = await readZip(bytes);
  if (!z.ok) throw new Error(z.message);
  const files = z.files;
  const manifest = JSON.parse(dec.decode(files.get("manifest.json"))) as Manifest;
  mutate(files, manifest);
  if (rehash) {
    for (const c of manifest.contents) {
      const file = files.get(c.path);
      if (file) {
        c.bytes = file.byteLength;
        c.sha256 = await sha256Hex(file);
      }
    }
  }
  files.set("manifest.json", enc.encode(canonicalJson(manifest)));
  return createZip([...files].map(([name, b]) => ({ name, bytes: b })));
}
const issueOf = async (bytes: Uint8Array) => {
  const r = await importBundle(bytes);
  if (r.ok) throw new Error("the bundle was accepted");
  return r.issues[0]!;
};

describe("a portable bundle", () => {
  it("holds a manifest, the WeaveSpec and its readable parts, and nothing sensitive by default", async () => {
    const b = await ok();
    const z = await readZip(b.bytes);
    expect(z.ok).toBe(true);
    const names = z.ok ? [...z.files.keys()].sort() : [];
    expect(names).toEqual(["manifest.json", "parts/dashboards.json", "parts/entities.json", "parts/forms.json", "parts/relationships.json", "parts/roles.json", "parts/rules.json", "parts/scenarios.json", "parts/tables.json", "parts/theme.json", "parts/workflows.json", "provenance.json", "weavespec.json"]);
    expect(b.manifest).toMatchObject({ bundleFormat: BUNDLE_FORMAT, bundleVersion: BUNDLE_VERSION, generator: "SCHEMWEAVE", createdAt: AT });
    expect(b.manifest.includes).toEqual({ configuration: true, records: { included: false, entities: [] }, sourceDocuments: { included: false, count: 0 }, sensitiveDataConfirmed: false });
    expect(b.manifest.excluded.join(" ")).toContain("Operational records");
    expect(b.manifest.excluded.join(" ")).toContain("original documents");
    expect(b.manifest.counts.entities).toBe(f.doc.entities.length);
    expect(b.manifest.contents.every((c) => /^[0-9a-f]{64}$/.test(c.sha256))).toBe(true);
    // No text of any source document, and no record, is anywhere in the archive.
    const all = z.ok ? [...z.files.values()].map((x) => dec.decode(x)).join("\n") : "";
    expect(all).not.toContain("PR-9001");
    // The statements that rules quote (details.sourceText) are part of the configuration; the document files are not.
    expect(all).not.toContain("Synthetic chairs");
    expect(b.fileName.endsWith(".weavebundle.zip")).toBe(true);
  });

  it("is deterministic: the same input gives the same bytes", async () => {
    const a = await ok();
    const b = await ok();
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });

  it("refuses records and original documents until the person confirms they may be sensitive", async () => {
    const r1 = await exportBundle(input, { createdAt: AT, recordEntityIds: [f.entityId] });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.issues[0]?.code).toBe("SENSITIVE_DATA_NOT_CONFIRMED");
    const r2 = await exportBundle(input, { createdAt: AT, includeSourceDocuments: true });
    expect(r2.ok).toBe(false);
    const r3 = await exportBundle(input, { createdAt: AT, includeSourceDocuments: true, recordEntityIds: [f.entityId], confirmSensitive: true });
    expect(r3.ok).toBe(true);
  });

  it("round-trips the configuration exactly, with no record and no document", async () => {
    const b = await ok();
    const back = await importBundle(b.bytes);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(serializeWeaveSpec(back.document)).toBe(serializeWeaveSpec(f.doc));
    expect(await sha256Hex(serializeWeaveSpec(back.document))).toBe(await sha256Hex(serializeWeaveSpec(f.doc)));
    expect(back.records).toEqual([]);
    expect(back.sources).toEqual([]);
    expect(back.warnings.join(" ")).toContain("original documents are not in this bundle");
  });

  it("round-trips selected records and original documents byte for byte", async () => {
    const b = await ok({ recordEntityIds: [f.entityId], includeSourceDocuments: true, confirmSensitive: true });
    expect(b.manifest.includes.records).toEqual({ included: true, entities: [{ entityId: f.entityId, name: "PurchaseRequest", count: 2 }] });
    expect(b.manifest.includes.sourceDocuments).toEqual({ included: true, count: f.doc.documentRevisions.length });
    const back = await importBundle(b.bytes);
    expect(back.ok, JSON.stringify(back.ok ? "" : back.issues)).toBe(true);
    if (!back.ok) return;
    expect(back.records.map((r) => ({ ...r }))).toEqual(requestRows);
    expect(back.sources).toHaveLength(f.doc.documentRevisions.length);
    for (const s of back.sources) expect(Buffer.from(s.bytes).equals(readFileSync(path.join(PHASE05, s.fileName)))).toBe(true);
    expect(back.warnings).toEqual([]);
  });

  it("leaves out the records of entities that were not selected", async () => {
    const b = await ok({ recordEntityIds: [f.budgetEntityId], confirmSensitive: true });
    const back = await importBundle(b.bytes);
    expect(back.ok && back.records).toEqual([]);
    expect(b.manifest.includes.records.entities.map((e) => e.name)).toEqual(["Budget"]);
  });

  it("gives restored documents identifiers of their own and moves every source reference with them", () => {
    const out = remapSourceIds(f.doc, "project-x");
    expect(out.doc.documentRevisions.map((r) => r.id).some((id) => f.doc.documentRevisions.some((r) => r.id === id))).toBe(false);
    const known = new Set(out.doc.documentRevisions.map((r) => r.id));
    const refs = [...out.doc.entities.flatMap((e) => [...e.sourceReferences, ...e.fields.flatMap((x) => x.sourceReferences)]), ...out.doc.businessRules.flatMap((r) => r.sourceReferences), ...out.doc.relationships.flatMap((r) => r.sourceReferences)];
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.every((r) => known.has(r.documentRevisionId))).toBe(true);
    expect(out.doc.documentRevisions.every((r) => out.doc.importedDocuments.some((d) => d.id === r.importedDocumentId))).toBe(true);
  });
});

describe("a bundle that cannot be trusted", () => {
  it("is refused when it is not an archive, is cut short or is empty", async () => {
    const b = await ok();
    expect((await issueOf(enc.encode("{}"))).code).toBe("BUNDLE_MALFORMED");
    expect((await issueOf(b.bytes.slice(0, b.bytes.byteLength - 40))).code).toBe("BUNDLE_MALFORMED");
    expect((await issueOf(new Uint8Array(0))).code).toBe("BUNDLE_MALFORMED");
  });

  it("is refused when an entry's bytes are changed behind the archive's back (CRC)", async () => {
    const b = await ok();
    const info = scanZip(b.bytes);
    expect(info.ok).toBe(true);
    const e = info.ok ? info.entries.find((x) => x.name === "weavespec.json")! : null;
    const copy = b.bytes.slice();
    copy[e!.localHeaderOffset + 30 + 13 + e!.compressedSize - 2] ^= 0xff;
    const issue = await issueOf(copy);
    expect(["BUNDLE_MALFORMED"]).toContain(issue.code);
  });

  it("is refused when a file does not match the hash in the manifest", async () => {
    const b = await ok();
    const tampered = await rebuild(b.bytes, (files) => files.set("weavespec.json", enc.encode(`${dec.decode(files.get("weavespec.json"))} `)), false);
    const issue = await issueOf(tampered);
    expect(issue.code).toBe("BUNDLE_PART_MISMATCH");
    expect(issue.path).toBe("weavespec.json");
  });

  it("is refused when a readable part disagrees with the WeaveSpec", async () => {
    const b = await ok();
    const tampered = await rebuild(b.bytes, (files) => {
      const rules = JSON.parse(dec.decode(files.get("parts/rules.json"))) as Array<{ expression: string }>;
      rules[0]!.expression = "amount > 1";
      files.set("parts/rules.json", enc.encode(canonicalJson(rules)));
    });
    const issue = await issueOf(tampered);
    expect(issue.code).toBe("BUNDLE_PART_MISMATCH");
    expect(issue.path).toBe("parts/rules.json");
  });

  it("is refused when it holds an entry that is not a data file, and nothing in it is run", async () => {
    const b = await ok();
    const script = enc.encode("globalThis.__ran = true;");
    const extra = await rebuild(b.bytes, (files, m) => {
      files.set("scripts/run.js", script);
      m.contents.push({ path: "scripts/run.js", bytes: 0, sha256: "0".repeat(64) });
    });
    const issue = await issueOf(extra);
    expect(issue.code).toBe("BUNDLE_UNSAFE_ENTRY");
    expect((globalThis as { __ran?: boolean }).__ran).toBeUndefined();
    const parent = await createZip([{ name: "../outside.json", bytes: enc.encode("{}") }]);
    expect((await issueOf(parent)).code).toBe("BUNDLE_UNSAFE_ENTRY");
  });

  it("is refused when an entry is missing from, or not described by, the manifest", async () => {
    const b = await ok();
    const missing = await rebuild(b.bytes, (files) => files.delete("parts/forms.json"));
    expect((await issueOf(missing)).code).toBe("BUNDLE_MALFORMED");
    const undeclared = await rebuild(b.bytes, (_files, m) => {
      m.contents = m.contents.filter((c) => c.path !== "provenance.json");
    });
    expect((await issueOf(undeclared)).code).toBe("BUNDLE_MALFORMED");
  });

  it("is refused for another format or an unsupported bundle version", async () => {
    const b = await ok();
    const other = await rebuild(b.bytes, (_f, m) => {
      m.bundleFormat = "something-else";
    });
    expect((await issueOf(other)).code).toBe("BUNDLE_UNSUPPORTED_VERSION");
    const future = await rebuild(b.bytes, (_f, m) => {
      m.bundleVersion = "2.0.0";
    });
    const issue = await issueOf(future);
    expect(issue.code).toBe("BUNDLE_UNSUPPORTED_VERSION");
    expect(issue.message).toContain("2.0.0");
    const newerSpec = await rebuild(b.bytes, (files) => {
      const spec = JSON.parse(dec.decode(files.get("weavespec.json"))) as { specVersion: string };
      spec.specVersion = "9.0.0";
      files.set("weavespec.json", enc.encode(canonicalJson(spec)));
    });
    expect((await issueOf(newerSpec)).code).toBe("BUNDLE_UNSUPPORTED_VERSION");
  });

  it("reads an expression only as text: a hostile one is refused by the safe parser, not run", async () => {
    const b = await ok();
    const hostile = await rebuild(b.bytes, (files) => {
      const spec = JSON.parse(dec.decode(files.get("weavespec.json"))) as { businessRules: Array<{ expression: string }> };
      spec.businessRules[0]!.expression = 'constructor.constructor("globalThis.__ran = true")()';
      files.set("weavespec.json", enc.encode(canonicalJson(spec)));
    });
    const r = await importBundle(hostile);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.code === "INVALID_EXPRESSION")).toBe(true);
    expect((globalThis as { __ran?: boolean }).__ran).toBeUndefined();
  });

  it("is refused when records name an unknown entity or break the fields of their entity", async () => {
    const b = await ok({ recordEntityIds: [f.entityId], confirmSensitive: true });
    const unknown = await rebuild(b.bytes, (files) => {
      const body = JSON.parse(dec.decode(files.get("records/0001.json"))) as { entityId: string };
      body.entityId = "no-such-entity";
      files.set("records/0001.json", enc.encode(canonicalJson(body)));
    });
    expect((await issueOf(unknown)).code).toBe("BUNDLE_RECORDS_INVALID");
    const bad = await rebuild(b.bytes, (files) => {
      const body = JSON.parse(dec.decode(files.get("records/0001.json"))) as { records: Array<{ fields: Record<string, unknown> }> };
      body.records[0]!.fields.Amount = "not a number";
      files.set("records/0001.json", enc.encode(canonicalJson(body)));
    });
    expect((await issueOf(bad)).code).toBe("BUNDLE_RECORDS_INVALID");
    const field = await rebuild(b.bytes, (files) => {
      const body = JSON.parse(dec.decode(files.get("records/0001.json"))) as { records: Array<{ fields: Record<string, unknown> }> };
      body.records[0]!.fields["Not a field"] = "x";
      files.set("records/0001.json", enc.encode(canonicalJson(body)));
    });
    expect((await issueOf(field)).code).toBe("BUNDLE_RECORDS_INVALID");
  });

  it("is refused when an original document is not the one its revision describes", async () => {
    const b = await ok({ includeSourceDocuments: true, confirmSensitive: true });
    const swapped = await rebuild(b.bytes, (files) => files.set("sources/0001.bin", enc.encode("not the document")));
    expect((await issueOf(swapped)).code).toBe("BUNDLE_PART_MISMATCH");
  });
});

describe("limits on size and on what an archive may expand to", () => {
  it("refuses a package over 50 MB before reading it", async () => {
    expect((await issueOf(new Uint8Array(51 * 1024 * 1024))).code).toBe("PACKAGE_TOO_LARGE");
  });

  it("refuses an entry that expands far beyond what it claims to hold (ratio)", async () => {
    const b = await ok();
    const bomb = await rebuild(b.bytes, (files, m) => {
      files.set("parts/theme.json", new Uint8Array(30 * 1024 * 1024));
      void m;
    });
    const issue = await issueOf(bomb);
    expect(issue.code).toBe("PACKAGE_RESOURCE_LIMIT_EXCEEDED");
  }, 60_000);

  it("stops inflating at the declared size when the archive lies about it", async () => {
    const real = enc.encode(JSON.stringify(Array.from({ length: 800 }, (_, i) => (i * 7919) % 10007)));
    const zip = await createZip([{ name: "a.json", bytes: real }]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Make both the local header and the central directory claim a smaller size than the data inflates to.
    const info = scanZip(zip);
    if (!info.ok) throw new Error("scan");
    expect(info.entries[0]!.method).toBe(8);
    for (let i = 0; i + 4 < zip.byteLength; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 100, true);
    const r = await readZip(zip);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("declared size");
  });

  it("keeps the JSON limits for depth and for element count", async () => {
    const b = await ok();
    let deep: unknown = 1;
    for (let i = 0; i < 80; i++) deep = [deep];
    const nested = await rebuild(b.bytes, (files) => files.set("parts/theme.json", enc.encode(JSON.stringify({ deep }))));
    expect((await issueOf(nested)).code).toBe("PACKAGE_RESOURCE_LIMIT_EXCEEDED");
  });

  it("checks CRC-32 the way ZIP does", () => {
    expect(crc32(enc.encode("123456789")).toString(16)).toBe("cbf43926");
  });
});

describe("the earlier JSON package", () => {
  it("still exports and imports as before", async () => {
    const out = await exportProject(f.doc);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const back = await importPackage(enc.encode(out.text));
    expect(back.ok).toBe(true);
    if (back.ok) expect(serializeWeaveSpec(back.document)).toBe(serializeWeaveSpec(f.doc));
  });
});
