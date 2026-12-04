import { withDb, type AuditEventRow } from "../db";
import type { Result } from "../errors";

/** Append-only: no update or delete is exported. Subject data is limited to identifiers. */
export function appendAuditEvent(row: AuditEventRow): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.auditEvents.add(row);
  });
}

export function listAuditEvents(projectId: string): Promise<Result<AuditEventRow[]>> {
  return withDb((db) => db.auditEvents.where("projectId").equals(projectId).sortBy("timestamp"));
}
