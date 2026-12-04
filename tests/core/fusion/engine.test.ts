import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { fixture, run, codes } from "./support";
import { importFile } from "../../../src/core/fusion/engine";
import { FUSION_SCHEMA, type ProgressEvent } from "../../../src/core/fusion/types";
import { sha256Hex } from "../../../src/core/weavespec/hash";

describe("import engine", () => {
  it("fingerprints the exact bytes that were imported", async () => {
    const bytes = fixture("config.json");
    const r = await importFile("config.json", bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.document).toMatchObject({ schema: FUSION_SCHEMA, fileType: "json", byteSize: bytes.byteLength });
    expect(r.document.contentHash).toBe(await sha256Hex(bytes));
    expect(r.document.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives the same document for the same bytes (deterministic output)", async () => {
    const a = await run("customers.csv");
    const b = await run("customers.csv");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("gives equal structure fingerprints for equal shapes and different ones for different shapes", async () => {
    const first = await run("customers.csv");
    const second = await run("orders-semicolon.csv");
    const other = await run("inventory.json");
    if (!first.ok || !second.ok || !other.ok) throw new Error("expected imports to succeed");
    expect(first.document.structureFingerprint).not.toBe(second.document.structureFingerprint);
    expect(first.document.structureFingerprint).not.toBe(other.document.structureFingerprint);
    const again = await run("customers.csv");
    if (!again.ok) throw new Error("expected import");
    expect(again.document.structureFingerprint).toBe(first.document.structureFingerprint);
  });

  it("reports progress in non-decreasing order and finishes at 1", async () => {
    const events: ProgressEvent[] = [];
    const r = await importFile("procedures.txt", fixture("procedures.txt"), { onProgress: (e) => events.push(e) });
    expect(r.ok).toBe(true);
    expect(events.length).toBeGreaterThan(2);
    for (let i = 1; i < events.length; i++) {
      expect(events[i]!.fraction).toBeGreaterThanOrEqual(events[i - 1]!.fraction);
    }
    expect(events.at(-1)).toEqual({ stage: "done", fraction: 1 });
  });

  it("stops with IMPORT_CANCELLED when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const r = await run("inventory-stock.xlsx", { signal: controller.signal });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(codes(r)).toEqual(["IMPORT_CANCELLED"]);
  });

  it("refuses a file with an unsupported extension before reading it", async () => {
    const r = await importFile("notes.docm", new TextEncoder().encode("x"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("never throws on arbitrary bytes in a text-based format", async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("txt", "md", "csv", "json"), fc.uint8Array({ maxLength: 400 }), async (ext, bytes) => {
        const r = await importFile(`random.${ext}`, bytes);
        expect(typeof r.ok).toBe("boolean");
        if (r.ok) {
          expect(r.document.schema).toBe(FUSION_SCHEMA);
        } else {
          expect(r.issues.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 150 },
    );
  });
});
