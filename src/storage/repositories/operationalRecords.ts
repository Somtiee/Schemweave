import { withDb, type OperationalRecordRow } from "../db";
import type { Result } from "../errors";
import { logRevisions } from "./recordHistory";

export function addOperationalRecords(rows: OperationalRecordRow[]): Promise<Result<number>> {
  return withDb((db) =>
    db.transaction("rw", db.operationalRecords, db.recordRevisions, async () => {
      await db.operationalRecords.bulkAdd(rows);
      await logRevisions(db, rows.map((r) => ({ projectId: r.projectId, recordId: r.id, entityId: r.entityId, at: r.updatedAt ?? r.createdAt, actor: "import", change: "imported" as const, before: null, after: r.fields })));
      return rows.length;
    }),
  );
}
export function listOperationalRecords(projectId: string): Promise<Result<OperationalRecordRow[]>> {
  return withDb((db) => db.operationalRecords.where("projectId").equals(projectId).toArray());
}
