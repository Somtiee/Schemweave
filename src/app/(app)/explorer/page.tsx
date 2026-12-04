"use client";
import { Suspense } from "react";
import { DocumentExplorer } from "@/components/explorer/DocumentExplorer";
import { LoadingState } from "@/components/shared/StateViews";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function ExplorerPage() {
  return (
    <>
      <PageHeader path="/explorer" title="Document explorer" description="Search every document of the active project, open a result at its source location, and read each document as it was extracted." />
      <ProjectGate>
        <Suspense fallback={<LoadingState />}>
          <DocumentExplorer />
        </Suspense>
      </ProjectGate>
      <DevelopmentState
        path="/explorer"
        exists={[
          "Search across every stored document of the project: spreadsheet cells, CSV values, PDF text, Word paragraphs, JSON and text, with phrases, file-type and document filters, counts and snippets",
          "Results open the document at the exact cell, paragraph, step or page they came from, with keyboard navigation through the list",
          "The index is rebuilt for new, revised and deleted documents, and holds only the active project's documents",
          "Source highlighting from the source inspector, with navigation between the sources of one element, and an explicit label when a match is approximate",
        ]}
        planned={["Links from extracted items to the schema elements built from them"]}
      />
    </>
  );
}
