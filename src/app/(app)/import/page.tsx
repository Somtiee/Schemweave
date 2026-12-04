"use client";
import { FusionLibrary } from "@/components/fusion/FusionLibrary";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function ImportPage() {
  return (
    <>
      <PageHeader
        path="/import"
        title="Document library"
        description="Import source documents for the active project. Each file is read in its own browser worker and stored in this browser only."
      />
      <ProjectGate>
        <FusionLibrary />
      </ProjectGate>
      <DevelopmentState
        path="/import"
        exists={[
          "XLSX, CSV, PDF, DOCX, JSON, TXT and Markdown import, one worker per file, with a 25 MB and 60-second limit",
          "Stored original files, revisions, rename, delete, and a plain-text preview with warnings",
          "A downloadable extraction summary that holds structure and counts, and no document text",
          "Column mapping of imported tables into WeaveSpec entities, checked against the whole draft",
          "Build from your own documents in one step on the new-project page, with the same engine as the demo applications",
          "A revised document is compared with the one the model reflects on the version history page",
          "Office 97-2003 .xls workbooks and .doc documents, read in the browser",
          "Scanned PDF pages read by OCR (Tesseract, English printed text, self-hosted) with progress, cancellation, a confidence for each line, and corrections before the text is used",
          "Drag and drop of several files, with cancel and retry for each file",
        ]}
        planned={["Handwriting recognition and OCR in languages other than English"]}
      />
    </>
  );
}
