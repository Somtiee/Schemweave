import { withDb, type DocumentRevisionRow } from "../db";
import type { Result } from "../errors";

export function addDocumentRevision(row: DocumentRevisionRow): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.documentRevisions.add(row);
  });
}

export function listDocumentRevisions(importedDocumentId: string): Promise<Result<DocumentRevisionRow[]>> {
  return withDb((db) => db.documentRevisions.where("importedDocumentId").equals(importedDocumentId).toArray());
}
