"use client";
import { PortWorkbench } from "@/components/port/PortWorkbench";
import { DevelopmentState, PageHeader } from "@/components/workspace/PageParts";

export default function PortPage() {
  return (
    <>
      <PageHeader path="/port" title="Import and export" description="Move a project in or out as a versioned bundle, export records as CSV or JSON, or print a report. Everything is checked before anything is written." />
      <PortWorkbench />
      <DevelopmentState
        path="/port"
        exists={[
          "Portable bundles (ZIP): manifest, WeaveSpec, entities, relationships, rules, forms, workflows, dashboards, theme, scenarios and provenance, each with a SHA-256 hash",
          "Optional records per entity and optional original documents, only after an explicit confirmation",
          "Import checks in order: size, archive and decompression limits, entry names, hashes, versions, the full model and the records. Nothing in a bundle is run",
          "The earlier single JSON package, CSV and JSON exports of records, and a printable report (print or save as PDF in the browser)",
          "Full data export and workspace deletion on the Data page",
          "Password-protected bundles (.swenc): AES-256-GCM with a key derived by PBKDF2-SHA-256, 600,000 rounds. A lost password cannot be recovered",
          "Merging an exported configuration into the draft on the version history page",
        ]}
        planned={["Batch import of several bundles at once", "A progress bar for very large bundles"]}
      />
    </>
  );
}
