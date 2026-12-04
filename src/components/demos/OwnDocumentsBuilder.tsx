"use client";
import Link from "next/link";
import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { FileUp, Hammer } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { buildApplication, type DemoSourceFile, type FactoryReport, type FactoryResult } from "@/core/demo/factory";
import type { FusionDocument } from "@/core/fusion/types";
import { importInWorker } from "@/lib/fusion/importClient";
import { reportStorageError } from "@/lib/storage-errors";
import { cn } from "@/lib/utils";
import { createBuiltProject, type DemoStoredSource } from "@/storage/repositories/demos";
import { projectNameError } from "@/storage/repositories/projects";

const MAX_FILES = 20;
const ACCEPT = ".xlsx,.xls,.csv,.docx,.doc,.pdf,.txt,.md,.json";

/**
 * Builds an application from documents a person chooses, with the same engine as the demos. Nothing is saved until
 * the person has seen what the engine found and chooses Create. The project carries no demo marker, so the demo reset
 * can never remove it.
 */
export function OwnDocumentsBuilder() {
  const { selectProject, reload } = useWorkspace();
  const [name, setName] = useState("My application");
  const [files, setFiles] = useState<DemoSourceFile[]>([]);
  const [preview, setPreview] = useState<FactoryResult | null>(null);
  const [workflowEntity, setWorkflowEntity] = useState("");
  const [approve, setApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [created, setCreated] = useState<{ name: string; records: number } | null>(null);
  // What the importer read from each file in the latest build. The saved project keeps these with the original bytes.
  const reads = useRef(new Map<string, FusionDocument>());

  const importFile = useCallback(async (fileName: string, bytes: Uint8Array) => {
    const outcome = await importInWorker(fileName, bytes);
    if (outcome.ok) reads.current.set(fileName, outcome.document);
    return outcome;
  }, []);

  const options = (entity: string, approveAll: boolean) => ({
    name: name.trim(),
    now: new Date().toISOString(),
    importFile,
    acceptDocumentTables: true,
    approveRules: approveAll ? ("all" as const) : ("none" as const),
    acknowledgeCritical: approveAll,
    ...(entity ? { workflowEntity: entity } : {}),
    actor: "you",
  });

  const onFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])];
    event.target.value = "";
    setPreview(null);
    setCreated(null);
    setProblem("");
    reads.current = new Map();
    if (picked.length === 0) return setFiles([]);
    if (picked.length > MAX_FILES) {
      setFiles([]);
      return setProblem(`Choose at most ${MAX_FILES} files at a time. ${picked.length} were chosen.`);
    }
    setFiles(await Promise.all(picked.map(async (f) => ({ fileName: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  };

  const read = async () => {
    const nameProblem = projectNameError(name);
    if (nameProblem) return setProblem(nameProblem);
    if (files.length === 0) return setProblem("Choose at least one document.");
    setProblem("");
    setBusy(true);
    setCreated(null);
    try {
      const result = await buildApplication(files, options("", false));
      setPreview(result);
      setWorkflowEntity("");
    } catch (e) {
      setProblem(e instanceof Error ? `The documents could not be read: ${e.message}.` : "The documents could not be read.");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!preview?.ok) return;
    setBusy(true);
    setProblem("");
    try {
      const final = await buildApplication(files, options(workflowEntity, approve));
      if (!final.ok) return setProblem(`The application could not be built: ${final.issues[0]?.message ?? "see the validation center"}.`);
      const sources: DemoStoredSource[] = files.flatMap((f) => {
        const document = reads.current.get(f.fileName);
        return document ? [{ fileName: f.fileName, bytes: f.bytes, document }] : [];
      });
      const made = await createBuiltProject(final.doc, sources, null);
      if (!made.ok) {
        if (made.error) reportStorageError(made.error);
        return setProblem(made.error ? made.error.message : "The project could not be created. Nothing was saved.");
      }
      selectProject(made.project.id);
      reload();
      setCreated({ name: made.project.name, records: made.seeded.records.length });
      setPreview(null);
      setFiles([]);
    } catch (e) {
      setProblem(e instanceof Error ? `Not created: ${e.message}.` : "Not created. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  };

  const report: FactoryReport | null = preview ? preview.report : null;
  return (
    <section aria-labelledby="own-heading" className="mt-10 space-y-4" data-testid="own-builder">
      <div className="space-y-1">
        <h2 id="own-heading" className="text-lg font-semibold tracking-tight">
          Build from your own documents
        </h2>
        <p className="max-w-2xl text-sm text-muted">
          Choose spreadsheets, CSV, Word, PDF, text or JSON files. They are read in this browser and nothing is sent anywhere. The engine proposes the data model, the rules and a workflow, shows what it found, and saves nothing until you choose Create. Then review every part on the schema, rule and workflow pages.
        </p>
      </div>

      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <FileUp className="h-4 w-4 text-primary" aria-hidden="true" />
          <CardTitle>1. Choose your documents</CardTitle>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name of the application" hint="Up to 64 characters.">
            <Input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} data-testid="own-name" autoComplete="off" />
          </Field>
          <Field label={`Documents (up to ${MAX_FILES}, 25 MB each)`}>
            <input type="file" multiple accept={ACCEPT} onChange={(e) => void onFiles(e)} disabled={busy} data-testid="own-files" className="block w-full max-w-full text-sm" />
          </Field>
        </div>
        {files.length > 0 ? (
          <ul className="space-y-0.5 text-sm" data-testid="own-file-list" aria-label="Chosen documents">
            {files.map((f) => (
              <li key={f.fileName}>
                <UntrustedText value={f.fileName} /> <span className="text-xs text-muted">({f.bytes.byteLength.toLocaleString("en-US")} bytes)</span>
              </li>
            ))}
          </ul>
        ) : null}
        <Button size="sm" onClick={() => void read()} disabled={busy || files.length === 0} data-testid="own-read">
          <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
          {busy && !preview ? "Reading…" : "Read the documents"}
        </Button>
      </Card>

      {problem ? (
        <p role="alert" className="text-sm text-danger" data-testid="own-problem">
          <UntrustedText value={problem} />
        </p>
      ) : null}

      {preview && report ? (
        <Card className="space-y-4" data-testid="own-preview">
          <CardTitle>2. What the engine found</CardTitle>
          {!preview.ok ? (
            <div className="space-y-2" data-testid="own-refused">
              <p className="text-sm text-danger">The documents could not be turned into a valid model, so nothing can be created from them as they are.</p>
              <ul className="list-inside list-disc text-sm">
                {preview.issues.slice(0, 8).map((i, n) => (
                  <li key={n}>
                    <UntrustedText value={`${i.path}: ${i.message}`} />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2" data-testid="own-report">
                <div>
                  <dt className="inline font-medium">Documents: </dt>
                  <dd className="inline">{report.documents.length}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Entities: </dt>
                  <dd className="inline">{report.entities.length > 0 ? <UntrustedText value={report.entities.join(", ")} /> : "none found"}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Relationships: </dt>
                  <dd className="inline">{report.relationships}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Rules found: </dt>
                  <dd className="inline">{report.rules.candidates}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Statements for you to review: </dt>
                  <dd className="inline">{report.rules.queued}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Roles named: </dt>
                  <dd className="inline">{report.roles.length > 0 ? <UntrustedText value={report.roles.join(", ")} /> : "none"}</dd>
                </div>
              </dl>
              {report.entities.length === 0 ? (
                <p className="text-sm text-muted" data-testid="own-no-entities">
                  No table was found, so there is no data model yet. You can still create the project to keep the documents and the rules, and add entities by hand on the schema page.
                </p>
              ) : null}
              {report.notes.length > 0 ? (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Notes from the engine ({report.notes.length})</summary>
                  <ul className="mt-1 list-inside list-disc text-xs text-muted">
                    {report.notes.slice(0, 12).map((n, i) => (
                      <li key={i}>
                        <UntrustedText value={n} />
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Workflow for" hint="The engine drafts an approval workflow for this entity. You can edit it afterwards.">
                  <Select value={workflowEntity} onChange={(e) => setWorkflowEntity(e.target.value)} data-testid="own-workflow-entity" disabled={report.entities.length === 0}>
                    <option value="">No workflow yet</option>
                    {report.entities.map((e) => (
                      <option key={e} value={e}>
                        {e}
                      </option>
                    ))}
                  </Select>
                </Field>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={approve} onChange={(e) => setApprove(e.target.checked)} data-testid="own-approve" />
                  <span>
                    Approve the rules the engine found, including rules that decide who must approve.
                    <span className="block text-xs text-muted">Left unticked, every rule stays a candidate and nothing is enforced until you approve it on the rule review page.</span>
                  </span>
                </label>
              </div>
              <Button onClick={() => void create()} disabled={busy} data-testid="own-create">
                {busy ? "Creating…" : "3. Create the project"}
              </Button>
            </>
          )}
        </Card>
      ) : null}

      {created ? (
        <Card className="space-y-3" data-testid="own-created" role="status">
          <p className="text-sm">
            Created <strong><UntrustedText value={created.name} /></strong>
            {created.records > 0 ? ` with ${created.records} starting record${created.records === 1 ? "" : "s"} from your data tables` : ""}. It is the active project.
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              ["/schema", "Review the schema"],
              ["/rules", "Review the rules"],
              ["/workflow", "Open the workflows"],
              ["/publish", "Publish it"],
            ].map(([href, label]) => (
              <Link key={href} href={href as string} className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                {label}
              </Link>
            ))}
          </div>
        </Card>
      ) : null}
    </section>
  );
}
