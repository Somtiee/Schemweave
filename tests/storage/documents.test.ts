import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { importFile } from "../../src/core/fusion/engine";
import { tableToEntity } from "../../src/core/fusion/weavespec";
import type { FusionDocument, FusionTable } from "../../src/core/fusion/types";
import { newId } from "../../src/core/weavespec/ids";
import type { Entity } from "../../src/core/weavespec/schema";
import { resetDbForTests } from "../../src/storage/db";
import { loadDraft, loadDraftText } from "../../src/storage/repositories/drafts";
import {
  addEntityToDraft,
  commitImport,
  deleteDocument,
  getDocumentDetail,
  getOriginalBytes,
  listDocuments,
  removeDocumentFromDraft,
  renameDocument,
} from "../../src/storage/repositories/documents";
import { createProject, emptyDocument } from "../../src/storage/repositories/projects";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { resetDb } from "./support/resetDb";

const FIXTURES = path.resolve(__dirname, "..", "fixtures", "fusion");
const readFixture = (name: string) => new Uint8Array(readFileSync(path.join(FIXTURES, name)));

async function importOk(name: string, bytes: Uint8Array = readFixture(name)): Promise<FusionDocument> {
  const r = await importFile(name, bytes);
  if (!r.ok) throw new Error(`${name} did not import: ${r.issues.map((i) => i.code).join(", ")}`);
  return r.document;
}

async function setupProject(): Promise<string> {
  const ws = await createWorkspace("Documents");
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, "Documents project");
  if (!p.ok) throw new Error("project");
  return p.value.id;
}

function customersTable(doc: FusionDocument): FusionTable {
  const block = doc.blocks.find((b) => b.kind === "table");
  if (!block || block.kind !== "table") throw new Error("no table");
  return block.table;
}

describe("document library (WeaveFusion storage)", () => {
  beforeEach(resetDb);

  it("stores a new document with its original bytes and a normalized preview", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("customers.csv");
    const doc = await importOk("customers.csv", bytes);
    const stored = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" }, now: "2026-11-30T10:00:00.000Z" });
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;

    const list = await listDocuments(projectId);
    expect(list).toMatchObject({ ok: true, value: [{ fileName: "customers.csv", fileType: "csv", revisionCount: 1, importedAt: "2026-11-30T10:00:00.000Z" }] });
    const detail = await getDocumentDetail(projectId, stored.importedDocumentId);
    expect(detail.ok && detail.value?.document?.contentHash).toBe(doc.contentHash);
    expect(await getOriginalBytes(stored.revisionId)).toEqual({ ok: true, value: bytes });
  });

  it("writes the document into the project draft in the same commit", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("expense-policy.docx");
    const doc = await importOk("expense-policy.docx", bytes);
    const stored = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" } });
    expect(stored.ok).toBe(true);
    const draft = await loadDraft(projectId);
    if (!draft.ok || !draft.value?.document) throw new Error("draft");
    expect(draft.value.document.importedDocuments.map((d) => [d.fileName, d.fileType])).toEqual([["expense-policy.docx", "docx"]]);
    expect(draft.value.document.documentRevisions).toHaveLength(1);
    expect(draft.value.issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("keeps the library after the database is closed and opened again", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("purchasing-policy.pdf");
    const doc = await importOk("purchasing-policy.pdf", bytes);
    expect((await commitImport({ projectId, document: doc, bytes, target: { kind: "new" } })).ok).toBe(true);
    await resetDbForTests();
    const list = await listDocuments(projectId);
    expect(list.ok && list.value.map((e) => e.fileName)).toEqual(["purchasing-policy.pdf"]);
  });

  it("does not store the same file twice", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("policy.md");
    const doc = await importOk("policy.md", bytes);
    const first = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" } });
    const again = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" } });
    expect(first.ok).toBe(true);
    expect(again).toMatchObject({ ok: false, reason: "DOCUMENT_ALREADY_IMPORTED", code: "DOCUMENT_ALREADY_IMPORTED" });
    const list = await listDocuments(projectId);
    expect(list.ok && list.value).toHaveLength(1);
  });

  it("stores a revised file as a new revision of the same document and keeps both originals", async () => {
    const projectId = await setupProject();
    const first = readFixture("customers.csv");
    const firstDoc = await importOk("customers.csv", first);
    const original = await commitImport({ projectId, document: firstDoc, bytes: first, target: { kind: "new" } });
    if (!original.ok) throw new Error("first import");

    const text = new TextDecoder().decode(first) + "Zed,Oslo,1.00,2026-01-01,yes\n";
    const revised = new TextEncoder().encode(text);
    const revisedDoc = await importOk("customers.csv", revised);
    const revision = await commitImport({
      projectId,
      document: revisedDoc,
      bytes: revised,
      target: { kind: "revision", importedDocumentId: original.importedDocumentId },
    });
    expect(revision).toMatchObject({ ok: true, importedDocumentId: original.importedDocumentId });
    if (!revision.ok) return;

    const list = await listDocuments(projectId);
    expect(list.ok && list.value).toMatchObject([{ importedDocumentId: original.importedDocumentId, revisionCount: 2, revisionId: revision.revisionId }]);
    const detail = await getDocumentDetail(projectId, original.importedDocumentId);
    expect(detail.ok && detail.value?.revisions.map((r) => r.id)).toEqual([original.revisionId, revision.revisionId]);
    expect(await getOriginalBytes(original.revisionId)).toEqual({ ok: true, value: first });
    expect(await getOriginalBytes(revision.revisionId)).toEqual({ ok: true, value: revised });
  });

  it("renames a document in the library and in the draft", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("orders-semicolon.csv");
    const stored = await commitImport({ projectId, document: await importOk("orders-semicolon.csv", bytes), bytes, target: { kind: "new" } });
    if (!stored.ok) throw new Error("import");
    expect(await renameDocument(projectId, stored.importedDocumentId, "  Orders Q1.csv ")).toEqual({ ok: true });
    const list = await listDocuments(projectId);
    expect(list.ok && list.value[0]?.fileName).toBe("Orders Q1.csv");
    const draft = await loadDraft(projectId);
    expect(draft.ok && draft.value?.document?.importedDocuments[0]?.fileName).toBe("Orders Q1.csv");
  });

  it("rejects an empty or over-long name and changes nothing", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("orders-semicolon.csv");
    const stored = await commitImport({ projectId, document: await importOk("orders-semicolon.csv", bytes), bytes, target: { kind: "new" } });
    if (!stored.ok) throw new Error("import");
    expect(await renameDocument(projectId, stored.importedDocumentId, "   ")).toMatchObject({ ok: false, reason: "INVALID_NAME" });
    expect(await renameDocument(projectId, stored.importedDocumentId, "x".repeat(257))).toMatchObject({ ok: false, reason: "INVALID_NAME" });
    const list = await listDocuments(projectId);
    expect(list.ok && list.value[0]?.fileName).toBe("orders-semicolon.csv");
  });

  it("deletes a document, its revisions and bytes, and strips its references from the draft", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("customers.csv");
    const doc = await importOk("customers.csv", bytes);
    const revisionId = newId();
    const mapped = tableToEntity(customersTable(doc), {
      entityId: newId(),
      entityName: "Customer",
      documentRevisionId: revisionId,
      newId,
      choices: [{ column: 0, fieldName: "Customer", primaryKey: true }],
    });
    if (!mapped.ok) throw new Error("mapping");
    const stored = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" }, entities: [mapped.entity], revisionId });
    if (!stored.ok) throw new Error(`import: ${JSON.stringify(stored)}`);
    expect(stored.revisionId).toBe(revisionId);

    expect(await deleteDocument(projectId, stored.importedDocumentId)).toEqual({ ok: true });
    expect(await listDocuments(projectId)).toEqual({ ok: true, value: [] });
    expect(await getOriginalBytes(revisionId)).toEqual({ ok: true, value: null });

    const draft = await loadDraft(projectId);
    if (!draft.ok || !draft.value?.document) throw new Error("draft");
    expect(draft.value.document.importedDocuments).toEqual([]);
    expect(draft.value.document.documentRevisions).toEqual([]);
    const entity = draft.value.document.entities[0];
    expect(entity?.name).toBe("Customer");
    expect(entity?.sourceReferences).toEqual([]);
    expect(entity?.fields.every((f) => f.sourceReferences.length === 0)).toBe(true);
  });

  it("refuses a commit that would make the draft invalid, and stores nothing", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("customers.csv");
    const doc = await importOk("customers.csv", bytes);
    const revisionId = newId();
    const mapped = tableToEntity(customersTable(doc), {
      entityId: newId(),
      entityName: "Customer",
      documentRevisionId: revisionId,
      newId,
      choices: [{ column: 0, fieldName: "Customer", primaryKey: true }],
    });
    if (!mapped.ok) throw new Error("mapping");
    const invalid: Entity = { ...mapped.entity, name: "" };
    const before = await loadDraftText(projectId);

    const result = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" }, entities: [invalid], revisionId });
    expect(result).toMatchObject({ ok: false, reason: "VALIDATION" });
    if (result.ok === false && result.reason === "VALIDATION") expect(result.issues.length).toBeGreaterThan(0);

    expect(await listDocuments(projectId)).toEqual({ ok: true, value: [] });
    expect(await getOriginalBytes(revisionId)).toEqual({ ok: true, value: null });
    expect(await loadDraftText(projectId)).toEqual(before);
  });

  it("adds an entity built from an imported table to the draft, and refuses an invalid one without changing it", async () => {
    const projectId = await setupProject();
    const bytes = readFixture("customers.csv");
    const doc = await importOk("customers.csv", bytes);
    const revisionId = newId();
    const mapped = tableToEntity(customersTable(doc), {
      entityId: newId(),
      entityName: "Customer",
      documentRevisionId: revisionId,
      newId,
      choices: [{ column: 0, fieldName: "Customer", primaryKey: true }],
    });
    if (!mapped.ok) throw new Error("mapping");
    const stored = await commitImport({ projectId, document: doc, bytes, target: { kind: "new" }, revisionId });
    if (!stored.ok) throw new Error("import");

    const beforeInvalid = await loadDraftText(projectId);
    expect(await addEntityToDraft(projectId, { ...mapped.entity, name: "" })).toMatchObject({ ok: false });
    expect(await loadDraftText(projectId)).toEqual(beforeInvalid);

    expect(await addEntityToDraft(projectId, mapped.entity)).toEqual({ ok: true });
    const draft = await loadDraft(projectId);
    expect(draft.ok && draft.value?.document?.entities.map((e) => e.name)).toEqual(["Customer"]);
  });

  it("does not revise a document that belongs to another project", async () => {
    const projectA = await setupProject();
    const projectB = await setupProject();
    const bytes = readFixture("policy.md");
    const stored = await commitImport({ projectId: projectA, document: await importOk("policy.md", bytes), bytes, target: { kind: "new" } });
    if (!stored.ok) throw new Error("import");
    const result = await commitImport({
      projectId: projectB,
      document: await importOk("policy.md", bytes),
      bytes,
      target: { kind: "revision", importedDocumentId: stored.importedDocumentId },
    });
    expect(result).toMatchObject({ ok: false, reason: "NOT_FOUND" });
  });
});

describe("removeDocumentFromDraft", () => {
  it("removes only the references that point at the removed revisions", () => {
    const draft = emptyDocument("Refs");
    draft.importedDocuments = [
      { id: "doc-a", fileName: "a.csv", fileType: "csv", byteSize: 1, contentHash: "a".repeat(64) },
      { id: "doc-b", fileName: "b.csv", fileType: "csv", byteSize: 1, contentHash: "b".repeat(64) },
    ];
    draft.documentRevisions = [
      { id: "rev-a", importedDocumentId: "doc-a", contentHash: "a".repeat(64), importedAt: "2026-01-01T00:00:00.000Z" },
      { id: "rev-b", importedDocumentId: "doc-b", contentHash: "b".repeat(64), importedAt: "2026-01-01T00:00:00.000Z" },
    ];
    draft.entities = [
      {
        id: "ent",
        name: "Thing",
        fields: [
          {
            id: "f1",
            name: "Code",
            fieldType: "string",
            isPrimaryKey: true,
            sourceReferences: [
              { documentRevisionId: "rev-a", location: "csv:R1C1" },
              { documentRevisionId: "rev-b", location: "csv:R1C1" },
            ],
          },
        ],
        sourceReferences: [{ documentRevisionId: "rev-a", location: "csv:R1C1" }],
      },
    ];

    const next = removeDocumentFromDraft(draft, "doc-a", new Set(["rev-a"]));
    expect(next.importedDocuments.map((d) => d.id)).toEqual(["doc-b"]);
    expect(next.documentRevisions.map((r) => r.id)).toEqual(["rev-b"]);
    expect(next.entities[0]?.fields[0]?.sourceReferences).toEqual([{ documentRevisionId: "rev-b", location: "csv:R1C1" }]);
    expect(next.entities[0]?.sourceReferences).toEqual([]);
  });
});
