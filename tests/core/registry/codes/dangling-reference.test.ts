import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("DANGLING_REFERENCE", "validation");

const dangling = (doc: ReturnType<typeof loadFixture>) =>
  validate(doc).issues.filter((i) => i.code === "DANGLING_REFERENCE");

describe("DANGLING_REFERENCE", () => {
  it("flags a foreign key to a missing entity", () => {
    const doc = loadFixture();
    doc.entities[0]!.fields[3]!.foreignKey = { entityId: "nope" };
    expect(dangling(doc).map((i) => i.path)).toEqual(["entities[0].fields[3].foreignKey.entityId"]);
  });

  it("flags relationships, transitions, forms, tables, dashboards and scenarios", () => {
    const doc = loadFixture();
    doc.relationships[0]!.fromEntityId = "x1";
    doc.workflows[0]!.transitions[0]!.to = "x2";
    doc.formDefinitions[0]!.entityId = "x3";
    doc.tableDefinitions[0]!.columns[0]!.fieldId = "x4";
    doc.dashboardDefinitions[0]!.widgets[0]!.entityId = "x5";
    doc.simulationScenarios[0]!.workflowId = "x6";
    const paths = dangling(doc).map((i) => i.path);
    expect(paths).toContain("relationships[0].fromEntityId");
    expect(paths).toContain("workflows[0].transitions[0].to");
    expect(paths).toContain("formDefinitions[0].entityId");
    expect(paths).toContain("tableDefinitions[0].columns[0].fieldId");
    expect(paths).toContain("dashboardDefinitions[0].widgets[0].entityId");
    expect(paths).toContain("simulationScenarios[0].workflowId");
    expect(dangling(doc).every((i) => i.severity === "error")).toBe(true);
  });

  it("reports nothing for the valid fixture", () => {
    expect(dangling(loadFixture())).toEqual([]);
  });
});
