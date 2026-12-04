import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { addSimulationRecords, listSimulationRecords } from "../../src/storage/repositories/simulationRecords";
import { resetDb } from "./support/resetDb";

// Feature: schemweave-platform, Property 15: Local_Store batch writes are all-or-nothing
describe("Property 15: batch writes are all-or-nothing", () => {
  it("stores every record of a batch or none of them", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 15 }),
        fc.option(fc.nat(), { nil: undefined }),
        async (size, duplicateAt) => {
          await resetDb();
          const rows = Array.from({ length: size }, (_, i) => ({ id: `r${i}`, projectId: "p", scenarioId: "s", entityId: "e", fields: { i } }));
          if (duplicateAt !== undefined && size > 1) rows[duplicateAt % size] = { ...(rows[(duplicateAt + 1) % size] as (typeof rows)[number]) };
          const result = await addSimulationRecords(rows);
          const listed = await listSimulationRecords("p");
          expect(listed.ok).toBe(true);
          const stored = listed.ok ? listed.value.length : -1;
          if (result.ok) expect(stored).toBe(rows.length);
          else expect(stored).toBe(0);
        },
      ),
    );
  });
});
