import type { ValidationIssue } from "../weavespec/validate";
import type { WeaveSpecDocument } from "../weavespec/schema";

/** A WeaveGuard analyzer. Must be pure and deterministic, return [] when nothing is found, and never throw. */
export interface Analyzer {
  name: string;
  analyze(doc: WeaveSpecDocument): ValidationIssue[];
}
