import { describe, expect, it } from "vitest";
import { exportBundle, importBundle } from "../../../src/core/port/bundle";
import { MAGIC, MIN_ITERATIONS, PBKDF2_ITERATIONS, checkPassword, decryptBundle, encryptBundle, envelopeInfo, isEncryptedBundle } from "../../../src/core/port/encrypt";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

const SECRET = "Quarterly-Budget-Marker-7741";
const doc: WeaveSpecDocument = {
  specVersion: "1.0.0",
  workspaceMeta: { id: "w", name: SECRET },
  importedDocuments: [],
  documentRevisions: [],
  entities: [{ id: "e", name: "Budget", sourceReferences: [], fields: [{ id: "k", name: "Code", fieldType: "string", isPrimaryKey: true, sourceReferences: [] }, { id: "v", name: "Amount", fieldType: "decimal", isPrimaryKey: false, sourceReferences: [] }] }],
  relationships: [],
  businessRules: [],
  roles: [],
  workflows: [],
  formDefinitions: [],
  tableDefinitions: [],
  dashboardDefinitions: [],
  applicationVersions: [],
  simulationScenarios: [],
  auditEvents: [],
};
const PASSWORD = "correct horse battery staple";
const FAST = { iterations: MIN_ITERATIONS };

async function bundle(): Promise<Uint8Array> {
  const out = await exportBundle({ doc, records: [{ id: "r1", entityId: "e", fields: { Code: "CC-1", Amount: "1200.50" }, createdAt: "2026-01-01T00:00:00.000Z" }], sources: [] }, { createdAt: "2026-01-01T00:00:00.000Z", recordEntityIds: ["e"], confirmSensitive: true });
  if (!out.ok) throw new Error(JSON.stringify(out.issues));
  return out.bytes;
}
const contains = (hay: Uint8Array, needle: string): boolean => Buffer.from(hay).includes(Buffer.from(needle, "utf8"));

describe("password-encrypted bundles", () => {
  it("round-trips a real bundle with records at the default 600,000 iterations, and the result imports", async () => {
    const plain = await bundle();
    const sealed = await encryptBundle(plain, PASSWORD);
    expect(isEncryptedBundle(sealed)).toBe(true);
    expect(envelopeInfo(sealed)).toEqual({ iterations: PBKDF2_ITERATIONS, version: 1 });
    const opened = await decryptBundle(sealed, PASSWORD);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(Buffer.from(opened.bytes).equals(Buffer.from(plain))).toBe(true);
    const read = await importBundle(opened.bytes);
    expect(read.ok && read.records.length).toBe(1);
    expect(read.ok && read.document.workspaceMeta.name).toBe(SECRET);
  }, 60_000);

  it("holds no plaintext project data: the name, the record values and the zip structure are not in the file", async () => {
    const plain = await bundle();
    // The plain bundle is a zip whose entry names are readable; the protected file shows none of it.
    const ZIP = "PK\u0003\u0004";
    expect(contains(plain, "weavespec.json") && contains(plain, ZIP)).toBe(true);
    const sealed = await encryptBundle(plain, PASSWORD, FAST);
    for (const s of [SECRET, "CC-1", "1200.50", "weavespec.json", "manifest.json", "records/", ZIP]) expect(contains(sealed, s), s).toBe(false);
  });

  it("refuses a wrong password, with one message that does not say which part was wrong", async () => {
    const sealed = await encryptBundle(await bundle(), PASSWORD, FAST);
    const out = await decryptBundle(sealed, "correct horse battery stapler");
    expect(out).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_DECRYPTION_FAILED" }] });
    expect((await decryptBundle(sealed, "")).ok).toBe(false);
  });

  it("detects any changed byte: ciphertext, tag, nonce, salt or iteration count", async () => {
    const sealed = await encryptBundle(await bundle(), PASSWORD, FAST);
    const headerEnd = MAGIC.length + 4 + new DataView(sealed.buffer).getUint32(MAGIC.length, false);
    const flip = (at: number) => {
      const copy = sealed.slice();
      copy[at] = (copy[at] as number) ^ 0x01;
      return copy;
    };
    for (const at of [headerEnd + 3, sealed.length - 1, Math.floor((headerEnd + sealed.length) / 2)]) expect((await decryptBundle(flip(at), PASSWORD)).ok, `byte ${at}`).toBe(false);
    // A header edit that still parses (a different iteration count) is authenticated data, so decryption fails.
    const text = new TextDecoder().decode(sealed.subarray(MAGIC.length + 4, headerEnd)).replace(`"iterations":${MIN_ITERATIONS}`, `"iterations":${MIN_ITERATIONS + 1}`);
    const header = new TextEncoder().encode(text);
    const rebuilt = new Uint8Array(MAGIC.length + 4 + header.length + (sealed.length - headerEnd));
    rebuilt.set(MAGIC, 0);
    new DataView(rebuilt.buffer).setUint32(MAGIC.length, header.length, false);
    rebuilt.set(header, MAGIC.length + 4);
    rebuilt.set(sealed.subarray(headerEnd), MAGIC.length + 4 + header.length);
    expect(await decryptBundle(rebuilt, PASSWORD)).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_DECRYPTION_FAILED" }] });
  });

  it("treats a truncated or malformed envelope as malformed, before deriving any key", async () => {
    const sealed = await encryptBundle(await bundle(), PASSWORD, FAST);
    expect(await decryptBundle(sealed.subarray(0, 20), PASSWORD)).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_MALFORMED" }] });
    const huge = sealed.slice();
    new DataView(huge.buffer).setUint32(MAGIC.length, 1_000_000, false);
    expect(await decryptBundle(huge, PASSWORD)).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_MALFORMED" }] });
    expect(await decryptBundle(new TextEncoder().encode("not an envelope at all"), PASSWORD)).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_MALFORMED" }] });
    // A crafted iteration count outside the range is refused instead of hashing for hours.
    const text = new TextDecoder().decode(sealed.subarray(MAGIC.length + 4, MAGIC.length + 4 + new DataView(sealed.buffer).getUint32(MAGIC.length, false))).replace(`"iterations":${MIN_ITERATIONS}`, '"iterations":900000000');
    const header = new TextEncoder().encode(text);
    const bad = new Uint8Array(MAGIC.length + 4 + header.length + 32);
    bad.set(MAGIC, 0);
    new DataView(bad.buffer).setUint32(MAGIC.length, header.length, false);
    bad.set(header, MAGIC.length + 4);
    expect(await decryptBundle(bad, PASSWORD)).toMatchObject({ ok: false, issues: [{ code: "BUNDLE_MALFORMED" }] });
  });

  it("draws a fresh salt and nonce every time, so no two envelopes share them", async () => {
    const plain = await bundle();
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const sealed = await encryptBundle(plain, PASSWORD, FAST);
      const h = JSON.parse(new TextDecoder().decode(sealed.subarray(MAGIC.length + 4, MAGIC.length + 4 + new DataView(sealed.buffer).getUint32(MAGIC.length, false)))) as { kdf: { salt: string }; cipher: { iv: string } };
      expect(seen.has(`iv:${h.cipher.iv}`)).toBe(false);
      expect(seen.has(`salt:${h.kdf.salt}`)).toBe(false);
      seen.add(`iv:${h.cipher.iv}`);
      seen.add(`salt:${h.kdf.salt}`);
    }
  }, 60_000);

  it("refuses short passwords, and gives guidance rather than a score", async () => {
    expect(checkPassword("short").ok).toBe(false);
    expect(checkPassword("aaaaaaaaaaaaaaaa").ok).toBe(false);
    expect(checkPassword("twelve chars", "twelve charz").ok).toBe(false);
    expect(checkPassword("four unrelated words here").ok).toBe(true);
    await expect(encryptBundle(new Uint8Array([1, 2, 3]), "short")).rejects.toThrow(/at least 12/);
  });
});
