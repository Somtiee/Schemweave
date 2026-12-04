import type { WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import {
  conflictFindings,
  criticalFindings,
  duplicateNameFindings,
  relationshipFindings,
  roleFindings,
  ruleReferenceFindings,
  type GuardFinding,
} from "./findings";
import { workflowFindings } from "../flow/analyze";
import type { Analyzer } from "./types";

export type { Analyzer };

function analyzerOf(name: string, find: (doc: WeaveSpecDocument) => GuardFinding[]): Analyzer {
  return {
    name,
    analyze(doc: WeaveSpecDocument): ValidationIssue[] {
      try {
        return find(doc).map((f) => f.issue);
      } catch {
        // An analyzer never throws (Requirement 24.1). A crash is reported as an incomplete analysis, not hidden.
        return [{ code: "ANALYSIS_INCOMPLETE", severity: "warning", path: "$", message: `the ${name} analysis could not be completed` }];
      }
    },
  };
}

/**
 * Registered analyzers, in the order their output is listed. Phase 04 added the schema and rule analyzers, Phase 05 the
 * workflow analyzer (reachability, dead ends, nondeterminism, loops, roles, rule references and route coverage).
 * The unsafe-change analyzer arrives with WeaveSync.
 */
export const analyzers: Analyzer[] = [
  analyzerOf("duplicate-names", duplicateNameFindings),
  analyzerOf("rule-references", ruleReferenceFindings),
  analyzerOf("relationships", relationshipFindings),
  analyzerOf("roles", roleFindings),
  analyzerOf("critical-rules", criticalFindings),
  analyzerOf("policy-conflicts", conflictFindings),
  analyzerOf("workflows", workflowFindings),
];

/** Concatenates every analyzer's output in registration order, unmodified. */
export function runAnalyzers(doc: WeaveSpecDocument, registered: Analyzer[] = analyzers): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const analyzer of registered) out.push(...analyzer.analyze(doc));
  return out;
}
