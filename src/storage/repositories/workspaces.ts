import { newId } from "../../core/weavespec/ids";
import { withDb, type WorkspaceRow } from "../db";
import type { Result } from "../errors";

export async function createWorkspace(name: string): Promise<Result<WorkspaceRow>> {
  return withDb(async (db) => {
    const row: WorkspaceRow = { id: newId(), name, createdAt: new Date().toISOString() };
    await db.workspaces.add(row);
    return row;
  });
}

export function listWorkspaces(): Promise<Result<WorkspaceRow[]>> {
  return withDb((db) => db.workspaces.orderBy("name").toArray());
}

export function getWorkspace(id: string): Promise<Result<WorkspaceRow | null>> {
  return withDb(async (db) => (await db.workspaces.get(id)) ?? null);
}

/** Returns the first workspace, creating the default one if none exists. */
export async function ensureDefaultWorkspace(): Promise<Result<WorkspaceRow>> {
  return withDb(async (db) => {
    return db.transaction("rw", db.workspaces, async () => {
      const existing = await db.workspaces.orderBy("name").first();
      if (existing) return existing;
      const row: WorkspaceRow = { id: newId(), name: "Default workspace", createdAt: new Date().toISOString() };
      await db.workspaces.add(row);
      return row;
    });
  });
}
