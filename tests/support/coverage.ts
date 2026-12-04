export type CoverageKind =
  | "validation"
  | "syntax"
  | "evaluation"
  | "storage"
  | "audit"
  | "workflowRejection"
  | "package";

/**
 * No-op marker. `tests/core/registry/coverage.test.ts` statically scans test files for
 * `expectCoverage('<CODE>', '<kind>')` calls. Keep the arguments as string literals.
 */
export function expectCoverage(code: string, kind: CoverageKind): void {
  void code;
  void kind;
}
