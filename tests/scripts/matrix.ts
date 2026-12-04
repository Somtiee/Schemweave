import type { RawRow } from "../../scripts/lib/featureMatrix";

export function row(overrides: Partial<RawRow> = {}): RawRow {
  return {
    requirementId: "SW-SPEC-001",
    module: "WeaveSpec Model",
    priority: "must",
    status: "planned",
    route: "",
    testReference: "",
    phase: "Foundation",
    line: 0,
    cellCount: 7,
    ...overrides,
  };
}

export function render(rows: Partial<RawRow>[]): string {
  const header = "| Requirement_ID | Module | Priority | Status | Route | Test Reference | Phase |\n|---|---|---|---|---|---|---|\n";
  return (
    "# Matrix\n\n" +
    header +
    rows
      .map((r) => {
        const x = row(r);
        return `| ${x.requirementId} | ${x.module} | ${x.priority} | ${x.status} | ${x.route} | ${x.testReference} | ${x.phase} |`;
      })
      .join("\n") +
    "\n"
  );
}
