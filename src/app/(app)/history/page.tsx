"use client";
import { SyncWorkbench } from "@/components/sync/SyncWorkbench";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function HistoryPage() {
  return (
    <>
      <PageHeader
        path="/history"
        title="Version history"
        description="Upload a revised document, see exactly what it changes, approve the changes you want, and compare or roll back published versions. A new document never changes the application by itself."
      />
      <ProjectGate>
        <SyncWorkbench />
      </ProjectGate>
      <DevelopmentState
        path="/history"
        exists={[
          "Revised documents: content fingerprints, duplicate detection, automatic matching with manual choice, revision history",
          "A side by side comparison of statements and tables, the rules, schema, workflow steps and application settings a revision reaches",
          "Impact analysis sorted into additive, compatible, potentially breaking and unsupported, with a migration preview that never overwrites or deletes a value",
          "Explicit approval of each change, recorded in the audit history",
          "Immutable version history, comparison of two versions, and rollback that publishes an earlier configuration again",
          "Running the same request on two versions with the real engine",
          "A local three-way merge of the draft with another version or an exported configuration: one-sided changes are taken, each conflict waits for keep current, accept incoming or a manual value, and the result is validated before it is saved",
        ]}
        planned={["Hosted collaboration on a review (needs sign-in)", "Real-time editing by several people at once (the merge is local, one device at a time)"]}
      />
    </>
  );
}
