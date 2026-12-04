"use client";
import { Suspense } from "react";
import { LoadingState } from "@/components/shared/StateViews";
import { SchemaDesigner } from "@/components/modeling/SchemaDesigner";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function SchemaPage() {
  return (
    <>
      <PageHeader
        path="/schema"
        title="Schema designer"
        description="Entities, fields, keys and relationships of the active project. Proposals are inferred from your documents; nothing changes the draft until you accept it."
      />
      <ProjectGate>
        <Suspense fallback={<LoadingState />}>
          <SchemaDesigner />
        </Suspense>
      </ProjectGate>
      <DevelopmentState
        path="/schema"
        exists={[
          "Inference of entities, field types, keys, required and unique flags, formats, enumerations and relationships from imported tables",
          "Relationship evidence (overlap, matching values, samples) and an explicit decision for ambiguous ones",
          "A diagram editor, a form editor for small screens, a field inspector with data preview, merge, split, and validation after every change",
          "Form definitions proposed from form lines in Word and PDF documents",
          "Schema changes from a revised data file are proposed on the version history page, and applied only when you approve them",
          "Composite unique keys: two to eight fields that must be unique together, enforced on every record, on import and in change review",
        ]}
        planned={["Automatic layout of large diagrams"]}
      />
    </>
  );
}
