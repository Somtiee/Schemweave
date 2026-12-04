import { readFileSync } from "node:fs";
import path from "node:path";
import { importFile } from "../../../src/core/fusion/engine";
import type { FusionBlock, FusionDocument, FusionTable, ImportOutcome } from "../../../src/core/fusion/types";

export const FIXTURES = path.resolve(__dirname, "..", "..", "fixtures", "fusion");

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(FIXTURES, name)));
}

export async function run(name: string, options?: Parameters<typeof importFile>[2]): Promise<ImportOutcome> {
  return importFile(name, fixture(name), options);
}

export async function doc(name: string): Promise<FusionDocument> {
  const r = await run(name);
  if (!r.ok) throw new Error(`${name} failed: ${r.issues.map((i) => i.code).join(", ")}`);
  return r.document;
}

export const tablesOf = (d: FusionDocument): FusionTable[] =>
  d.blocks.filter((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table").map((b) => b.table);

export const codes = (d: { issues: readonly { code: string }[] }): string[] => d.issues.map((i) => i.code);
