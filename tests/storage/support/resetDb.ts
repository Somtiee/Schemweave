import Dexie from "dexie";
import { DB_NAME, resetDbForTests } from "../../../src/storage/db";

/** Closes the singleton and deletes the database so each test starts empty. */
export async function resetDb(): Promise<void> {
  await resetDbForTests({ deleteData: true });
  await Dexie.delete(DB_NAME);
}
