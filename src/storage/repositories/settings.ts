import { withDb } from "../db";
import type { Result } from "../errors";

export function getSetting(key: string): Promise<Result<string | null>> {
  return withDb(async (db) => (await db.settings.get(key))?.value ?? null);
}

export function setSetting(key: string, value: string): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.settings.put({ key, value });
  });
}
