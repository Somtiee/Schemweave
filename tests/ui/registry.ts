import { buildRegistry, type RawRow } from "../../scripts/lib/featureMatrix";

export function buildRegistryForTest(rows: Array<{ requirementId: string; module: string; status: string }>) {
  return buildRegistry(
    rows.map(
      (r): RawRow => ({
        requirementId: r.requirementId,
        module: r.module,
        priority: "must",
        status: r.status,
        route: "",
        testReference: r.status === "planned" ? "" : "tests/ui/landing.test.tsx",
        phase: "Foundation",
        line: 0,
        cellCount: 7,
      }),
    ),
  );
}
