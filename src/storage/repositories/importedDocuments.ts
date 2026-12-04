import { withDb, type ImportedDocumentRow } from "../db";
import type { Result } from "../errors";

export function addImportedDocument(row: ImportedDocumentRow): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.importedDocuments.add(row);
  });
}

export function listImportedDocuments(projectId: string): Promise<Result<ImportedDocumentRow[]>> {
  return withDb((db) => db.importedDocuments.where("projectId").equals(projectId).toArray());
}
