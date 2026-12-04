"use client";
import { Suspense } from "react";
import { FlowDesigner } from "@/components/flow/FlowDesigner";
import { LoadingState } from "@/components/shared/StateViews";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function WorkflowPage() {
  return (
    <>
      <PageHeader
        path="/workflow"
        title="Workflow designer"
        description="Design workflows on a canvas or as a list, generate them from approved rules and procedures, check them, publish them and run them on published versions."
      />
      <ProjectGate>
        <Suspense fallback={<LoadingState />}>
          <FlowDesigner />
        </Suspense>
      </ProjectGate>
      <DevelopmentState
        path="/workflow"
        exists={[
          "A canvas with a node palette, drag and drop, connections, selection, deletion, zoom, pan, a minimap, undo and redo, and automatic layout",
          "A list and inspector for phones and keyboards",
          "Workflows generated from approved rules and procedures, with the origin of every node",
          "Validation after every change, shown next to each node and transition",
          "Publication gated by every check, and a persisted runtime pinned to the published version",
          "A chosen published version is activated on the publishing page, and the generated application has a form for each workflow and a page for each approval step",
        ]}
        planned={["Sign-in and multi-user authorization"]}
      />
    </>
  );
}
