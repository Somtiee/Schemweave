"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Download, FlaskConical, Hammer, Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { buildApplication, type DemoSourceFile } from "@/core/demo/factory";
import { DEMOS, initialFiles, type DemoDescription } from "@/lib/demos/catalog";
import { readDemoFile } from "@/lib/demos/download";
import { importInWorker } from "@/lib/fusion/importClient";
import { cn } from "@/lib/utils";
import { reportStorageError } from "@/lib/storage-errors";
import { createDemoProject, resetDemoProjects, type DemoStoredSource } from "@/storage/repositories/demos";

const BUILD_TIMEOUT_NOTE = "Building reads each document in this browser; a large demo can take up to half a minute.";

/** The demo gallery on the new-project page. Each build runs the generic factory on the downloadable documents. */
export function DemoGallery() {
  const { selectProject, reload } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, string>>({});
  const [resetMessage, setResetMessage] = useState("");

  const build = useCallback(
    async (demo: DemoDescription) => {
      setBusy(demo.id);
      const say = (text: string) => setStatus((s) => ({ ...s, [demo.id]: text }));
      say("Reading the documents in this browser.");
      try {
        const files: DemoSourceFile[] = [];
        for (const f of initialFiles(demo)) {
          files.push({ fileName: f.fileName, bytes: await readDemoFile(demo.id, f.fileName) });
        }
        say("Generating the schema, the rules and the workflow.");
        // The factory reads every file through this function. Keeping each result lets the project store the documents.
        const read = new Map<string, DemoStoredSource>();
        const built = await buildApplication(files, {
          name: demo.title,
          now: new Date().toISOString(),
          importFile: async (fileName, bytes) => {
            const outcome = await importInWorker(fileName, bytes);
            if (outcome.ok) read.set(fileName, { fileName, bytes, document: outcome.document });
            return outcome;
          },
          acceptDocumentTables: demo.preload.acceptDocumentTables,
          approveRules: demo.preload.approveRules,
          acknowledgeCritical: demo.preload.acknowledgeCritical,
          manualRules: demo.preload.manualRules,
          workflowEntity: demo.preload.workflowEntity,
        });
        if (!built.ok) {
          say(`The application could not be built: ${built.issues[0]?.message ?? "see the validation center"}.`);
          return;
        }
        const created = await createDemoProject(built.doc, [...read.values()], demo.id);
        if (!created.ok) {
          say(created.error ? created.error.message : "The project could not be created. Nothing was saved.");
          if (created.error) reportStorageError(created.error);
          return;
        }
        selectProject(created.project.id);
        reload();
        const r = built.report;
        const stored = created.seeded.records.length;
        const skipped = created.seeded.skipped.length;
        const outside = created.seeded.outsideRules.length;
        const recordNote = `${stored} starting record${stored === 1 ? "" : "s"}${skipped > 0 ? ` (${skipped} skipped as invalid)` : ""}${outside > 0 ? ` (${outside} already outside an approved rule, kept as history)` : ""}`;
        say(
          `Built: ${r.entities.length} entities (${r.entities.join(", ")}), ${recordNote}, ${r.rules.approved} rules approved, ` +
            `${r.rules.queued} statement${r.rules.queued === 1 ? "" : "s"} in the review queue${r.workflow ? `, a ${r.workflow.states}-state workflow` : ""}.`,
        );
      } catch (e) {
        say(e instanceof Error ? `Not built: ${e.message}.` : "Not built: an unexpected error occurred. Nothing was saved.");
      } finally {
        setBusy(null);
      }
    },
    [reload, selectProject],
  );

  const reset = async () => {
    setResetMessage("");
    const out = await resetDemoProjects();
    if (!out.ok) return setResetMessage(out.message);
    setResetMessage(
      out.reset.removed === 0 && out.reset.failed === 0
        ? "There are no demo projects to remove. Your own projects were not changed."
        : `Removed ${out.reset.removed} demo project${out.reset.removed === 1 ? "" : "s"}.${out.reset.failed > 0 ? ` ${out.reset.failed} could not be removed; try again.` : ""} Your own projects were not changed.`,
    );
    reload();
  };

  return (
    <section aria-labelledby="demo-heading" className="mt-10 space-y-4" data-testid="demo-gallery">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 id="demo-heading" className="text-lg font-semibold tracking-tight">
            Demo applications
          </h2>
          <p className="max-w-2xl text-sm text-muted">
            Five fictional applications, each generated from its own source documents by the same engine you use. Download a document to see its source, or build the application. Every demo is labelled as a preloaded configuration: the factory approves the rules it extracts, and you can review, change or reject each one afterwards.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void reset()} data-testid="demo-reset">
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Remove the demo projects
        </Button>
      </div>
      {resetMessage ? (
        <p role="status" className="text-sm" data-testid="demo-reset-message">
          {resetMessage}
        </p>
      ) : null}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2" data-testid="demo-list">
        {DEMOS.map((demo) => (
          <li key={demo.id} className="min-w-0">
            <Card className="flex h-full flex-col gap-3" data-testid={`demo-card-${demo.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <FlaskConical className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <CardTitle>{demo.title}</CardTitle>
                </div>
                <Badge tone="info" className="max-w-full whitespace-normal" data-testid="preloaded-label">Preloaded configuration</Badge>
              </div>
              <p className="text-sm">{demo.summary}</p>
              <p className="text-xs text-muted">{demo.scenario}</p>
              <ul className="space-y-1 text-xs" aria-label={`Source documents of ${demo.title}`}>
                {demo.files.map((f) => (
                  <li key={f.fileName} className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/demo/${demo.id}/${encodeURIComponent(f.fileName)}`}
                      download
                      className="inline-flex min-h-6 items-center gap-1 py-0.5 text-primary underline underline-offset-2"
                      data-testid={`demo-download-${demo.id}`}
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      <UntrustedText value={f.fileName} />
                    </a>
                  </li>
                ))}
              </ul>
              {demo.laterRevisions.length > 0 ? (
                <p className="text-xs text-muted">
                  A later revision, <UntrustedText value={demo.laterRevisions.join(", ")} />, is not included. Import it on the history page to see the change.
                </p>
              ) : null}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                <Button size="sm" onClick={() => void build(demo)} disabled={busy !== null} data-testid={`demo-build-${demo.id}`}>
                  <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                  {busy === demo.id ? "Building…" : "Build the application"}
                </Button>
                <Link href="/schema" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
                  Open the schema
                </Link>
              </div>
              {busy === demo.id ? <p className="text-xs text-muted">{BUILD_TIMEOUT_NOTE}</p> : null}
              {status[demo.id] ? (
                <p role="status" className="text-xs" data-testid={`demo-status-${demo.id}`}>
                  <UntrustedText value={status[demo.id] ?? ""} />
                </p>
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
