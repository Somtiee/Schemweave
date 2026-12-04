"use client";
import { LabWorkbench } from "@/components/lab/LabWorkbench";
import { ScenarioGenerator } from "@/components/lab/ScenarioGenerator";
import { LabCompare } from "@/components/sync/LabCompare";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function LabPage() {
  return (
    <>
      <PageHeader
        path="/lab"
        title="Simulation laboratory"
        description="Run hypothetical requests through the draft workflow with simulated roles, step through every transition, inspect the rules, compare scenarios and export the results. Nothing operational changes."
      />
      <ProjectGate>
        <LabWorkbench />
        <div className="mt-10">
          <ScenarioGenerator />
        </div>
        <section aria-labelledby="xv-lab-heading" className="mt-10 space-y-3">
          <h2 id="xv-lab-heading" className="text-lg font-semibold tracking-tight">Run one request against two versions</h2>
          <LabCompare />
        </section>
      </ProjectGate>
      <DevelopmentState
        path="/lab"
        exists={[
          "Scenarios with hypothetical record values, simulated roles and linked records",
          "Run and step through transitions, with the path drawn on the workflow canvas",
          "Rule evaluations, simulated records and simulated notifications at every step",
          "Coverage, assertions on the final state and field values, comparison of two scenarios, saving, rerunning and export",
          "The same hypothetical request run against two versions (published versions, the draft or a proposed change) with side by side traces",
          "Scenarios generated from stored records or from the example rows of an imported document: one per record, rule thresholds, missing and invalid fields, an insufficient budget, approval and rejection, each naming its source, editable, comparable, savable and exportable",
        ]}
        planned={[]}
      />
    </>
  );
}
