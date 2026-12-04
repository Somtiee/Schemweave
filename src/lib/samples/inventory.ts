import { parseWeaveSpec } from "@/core/weavespec/parse";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import sample from "../../../fixtures/inventory-sample.json";

/** The synthetic Inventory sample (see fixtures/inventory-sample.json). Contains no real data. */
export function inventorySample(): WeaveSpecDocument {
  const parsed = parseWeaveSpec(JSON.stringify(sample));
  if (!parsed.document) throw new Error("the bundled sample is invalid");
  return parsed.document;
}

export const INVENTORY_SAMPLE_NAME = "Inventory sample (synthetic)";
