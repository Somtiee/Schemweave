"use client";
import { Suspense } from "react";
import { LoadingState } from "@/components/shared/StateViews";
import { TraceInspector } from "@/components/modeling/TraceInspector";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function TracePage() {
  return (
    <>
      <PageHeader path="/trace" title="Source inspector" description="Where each entity, field, relationship and rule in the active project came from: the document, the location, the text found there, and how it was extracted." />
      <ProjectGate>
        <Suspense fallback={<LoadingState />}>
          <TraceInspector />
        </Suspense>
      </ProjectGate>
      <DevelopmentState
        path="/trace"
        exists={[
          "Source references on every entity, field, relationship, rule and form, kept through correction, rejection and reload",
          "The excerpt found at each location, cut at 500 characters with a visible mark, read from the stored extraction",
          "Labels for a reference to a missing revision (unresolved) and for text that cannot be read (excerpt unavailable)",
          "Extraction method, review status, associated entities, workflow references and rule history",
          "Show in the document: opens the source in the document explorer with the cell range, paragraph, step or page highlighted, and moves between the sources of one element",
        ]}
        planned={["Tracing generated application screens back to rules (WeaveStudio)"]}
      />
    </>
  );
}
