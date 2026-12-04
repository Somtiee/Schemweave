import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { importFile } from "../../../src/core/fusion/engine";
import type { FusionDocument } from "../../../src/core/fusion/types";
import { acceptEntityProposal, acceptRelationshipProposal } from "../../../src/core/schema/accept";
import { inferSchema, type SchemaProposals, type SchemaSource } from "../../../src/core/schema/infer";
import { emptyDocument } from "../../../src/storage/repositories/projects";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

export const NOW = "2026-03-10T09:00:00.000Z";
export const PHASE04 = path.resolve(__dirname, "..", "..", "fixtures", "phase04");
export const FUSION = path.resolve(__dirname, "..", "..", "fixtures", "fusion");

export async function importFixture(dir: string, name: string): Promise<FusionDocument> {
  const bytes = new Uint8Array(readFileSync(path.join(dir, name)));
  const r = await importFile(name, bytes);
  if (!r.ok) throw new Error(`${name} did not import: ${r.issues.map((i) => i.code).join(", ")}`);
  return r.document;
}

/** All Phase 04 documents as schema sources, with a stable revision id per file name. */
export async function procurementSources(): Promise<SchemaSource[]> {
  const out: SchemaSource[] = [];
  for (const name of readdirSync(PHASE04).sort()) {
    out.push({ revisionId: `rev-${name}`, fileName: name, document: await importFixture(PHASE04, name) });
  }
  return out;
}

/** A draft that already knows the revisions, so source references resolve. */
export function draftWithRevisions(sources: SchemaSource[], name = "Procurement"): WeaveSpecDocument {
  const doc = emptyDocument(name);
  sources.forEach((s, i) => {
    const hash = `${i}`.padStart(64, "0");
    doc.importedDocuments.push({ id: `doc-${s.fileName}`, fileName: s.fileName, fileType: s.document.fileType, byteSize: s.document.byteSize, contentHash: hash });
    doc.documentRevisions.push({ id: s.revisionId, importedDocumentId: `doc-${s.fileName}`, contentHash: hash, importedAt: NOW });
  });
  return doc;
}

/** Accepts every data entity and every relationship (confirming ambiguous ones), as a person would after review. */
export function acceptAll(doc: WeaveSpecDocument, proposals: SchemaProposals): WeaveSpecDocument {
  let next = doc;
  for (const e of proposals.entities.filter((x) => x.origin === "data")) {
    const r = acceptEntityProposal(next, e);
    if (!r.ok) throw new Error(`accept ${e.name}: ${r.issues.map((i) => i.message).join("; ")}`);
    next = r.doc;
  }
  for (const rel of proposals.relationships) {
    const from = proposals.entities.find((e) => e.key === rel.fromEntityKey);
    const to = proposals.entities.find((e) => e.key === rel.toEntityKey);
    if (!from || !to) continue;
    const r = acceptRelationshipProposal(next, rel, { from, to }, { confirmAmbiguous: true });
    if (!r.ok) throw new Error(`relationship: ${r.issues.map((i) => i.message).join("; ")}`);
    next = r.doc;
  }
  return next;
}

export async function procurementDraft(): Promise<{ sources: SchemaSource[]; proposals: SchemaProposals; doc: WeaveSpecDocument }> {
  const sources = await procurementSources();
  const proposals = inferSchema(sources);
  return { sources, proposals, doc: acceptAll(draftWithRevisions(sources), proposals) };
}
