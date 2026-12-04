import { withDb, type SimulationRecordRow } from "../db";
import type { Result } from "../errors";

/** All rows are written in one transaction: every record is stored or none is. */
export function addSimulationRecords(rows: SimulationRecordRow[]): Promise<Result<number>> {
  return withDb((db) =>
    db.transaction("rw", db.simulationRecords, async () => {
      await db.simulationRecords.bulkAdd(rows);
      return rows.length;
    }),
  );
}

export function listSimulationRecords(projectId: string): Promise<Result<SimulationRecordRow[]>> {
  return withDb((db) => db.simulationRecords.where("projectId").equals(projectId).toArray());
}

/** Removes only the selected simulation records. Touches no other table. */
export function deleteSelectedSimulationRecords(projectId: string, ids: string[]): Promise<Result<number>> {
  return withDb((db) =>
    db.transaction("rw", db.simulationRecords, async () => {
      const rows = await db.simulationRecords.where("projectId").equals(projectId).filter((r) => ids.includes(r.id)).toArray();
      await db.simulationRecords.bulkDelete(rows.map((r) => r.id));
      return rows.length;
    }),
  );
}
