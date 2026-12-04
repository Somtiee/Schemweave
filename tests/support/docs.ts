import { readFileSync } from "node:fs";
import path from "node:path";
import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../../src/core/weavespec/schema";

export const ROOT = path.resolve(__dirname, "..", "..");

export function fixtureText(name = "inventory-sample.json"): string {
  return readFileSync(path.join(ROOT, "fixtures", name), "utf8");
}

/** A fresh, mutable copy of the synthetic inventory fixture. */
export function loadFixture(): WeaveSpecDocument {
  return WeaveSpecDocumentSchema.parse(JSON.parse(fixtureText()));
}
