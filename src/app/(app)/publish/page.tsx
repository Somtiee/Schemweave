"use client";
import { PublishPanel } from "@/components/deploy/PublishPanel";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function PublishPage() {
  return (
    <>
      <PageHeader
        path="/publish"
        title="Publishing"
        description="Check the whole configuration, freeze it as an immutable version, choose the active version and run the application from it. Everything stays in this browser."
      />
      <ProjectGate>
        <PublishPanel />
      </ProjectGate>
      <DevelopmentState
        path="/publish"
        exists={[
          "Checks of the model, schemas and relationships, rules and critical approvals, workflows and the application configuration, run before every publication",
          "Immutable versions with a content hash and a version number that never skips or repeats",
          "Activating a version, with an audit event, and a local application route that runs it",
          "A portable export of one version",
        ]}
        planned={["Hosted multi-user publishing with real sign-in, server-side authorization, separate data per customer and database security rules (deferred: it needs credentials and a server)"]}
      />
    </>
  );
}
