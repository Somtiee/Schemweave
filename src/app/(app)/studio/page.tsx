"use client";
import { StudioWorkbench } from "@/components/studio/StudioWorkbench";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function StudioPage() {
  return (
    <>
      <PageHeader
        path="/studio"
        title="Application studio"
        description="Generate an application from the model and shape it: pages, navigation, forms, tables, dashboard metrics, roles, branding and a live preview at desktop and phone width."
      />
      <ProjectGate>
        <StudioWorkbench />
      </ProjectGate>
      <DevelopmentState
        path="/studio"
        exists={[
          "A generic renderer that builds an application from any valid model: records, forms, tables, dashboards, approvals, activity and reports",
          "Pages and navigation, form fields (order, labels, required, limits, defaults), table columns, dashboard metrics, roles and branding, all saved in the draft",
          "A preview of the real application at desktop and phone width",
          "Create, edit and delete with the canonical validators, relationship protection, workflow actions and activity history",
          "A drag-and-drop page layout builder: headings, text, metrics, record lists, approval queues and activity in any order and width, with keyboard reordering, undo and redo, duplicate and delete, and desktop, tablet and phone canvases",
          "Custom pages made only of layout blocks. A saved layout reaches the running application when the draft is published",
        ]}
        planned={["Hosted multi-user publishing with real sign-in (deferred: it needs credentials and a server)"]}
      />
    </>
  );
}
