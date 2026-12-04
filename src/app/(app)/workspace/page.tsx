"use client";

import Link from "next/link";
import { useCallback } from "react";
import { ArrowRight, Check, FileCheck2, Play } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { LoadingState } from "@/components/shared/StateViews";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader, ProjectGate } from "@/components/workspace/PageParts";
import { ProjectManager } from "@/components/workspace/ProjectManager";
import { useDraft } from "@/components/workspace/useDraft";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { validate } from "@/core/weavespec/validate";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { cn } from "@/lib/utils";
import { listVersions } from "@/storage/repositories/deploy";

function Stat({ label, value, testId }: { label: string; value: string | number; testId?: string }) {
  return (
    <div className="border-t border-border-strong pt-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular mt-1 text-2xl font-semibold tracking-tight" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

interface Progress {
  documents: boolean;
  model: boolean;
  rules: boolean;
  workflow: boolean;
  valid: boolean;
  published: boolean;
}

/** The one thing to do next, from what the project actually contains. */
function nextStep(doc: WeaveSpecDocument | null, p: Progress, pending: number, errors: number): { title: string; text: string; href: string; cta: string } {
  if (!p.documents) return { title: "Add the documents your process lives in", text: "Spreadsheets, policies and forms are read in your browser. Nothing is uploaded.", href: "/import", cta: "Add documents" };
  if (!p.model) return { title: "Review the data model", text: "Entities and fields are proposed from your documents. Confirm the ones that are right.", href: "/schema", cta: "Review the schema" };
  if (pending > 0) return { title: `Review ${pending} candidate rule${pending === 1 ? "" : "s"}`, text: "Rules found in your documents stay candidates until you approve them. Each one shows where it came from.", href: "/rules", cta: "Review the rules" };
  if (!p.workflow) return { title: "Shape the workflow", text: "Turn the approval rules into a workflow you can see, check and run.", href: "/workflow", cta: "Open workflows" };
  if (errors > 0) return { title: `Fix ${errors} validation error${errors === 1 ? "" : "s"}`, text: "Errors stop a version from being published. The validation center lists each one with where to fix it.", href: "/guard", cta: "Open the validation center" };
  if (!p.published) return { title: "Publish your first version", text: "A published version is frozen, so you can keep editing the draft while people use the application.", href: "/publish", cta: "Publish" };
  return { title: "Your application is published", text: doc ? "Open it, simulate a change, or revise a document and review its effect." : "Open it or simulate a change.", href: "/runtime", cta: "Open the application" };
}

function Overview() {
  const { activeProject } = useWorkspace();
  const draft = useDraft();
  const projectId = activeProject?.id ?? null;
  const loader = useCallback(async () => {
    if (!projectId) return 0;
    const r = await listVersions(projectId);
    return r.ok ? r.value.length : 0;
  }, [projectId]);
  const versions = useAsyncValue(loader, 0);
  if (!activeProject) return null;
  const doc = draft.document;
  const issues = doc ? validate(doc).issues : draft.issues;
  const errors = issues.filter((i) => i.severity === "error").length;
  const fields = doc?.entities.reduce((n, e) => n + e.fields.length, 0) ?? 0;
  const transitions = doc?.workflows.reduce((n, w) => n + w.transitions.length, 0) ?? 0;
  const pending = doc?.businessRules.filter((r) => r.status === "candidate").length ?? 0;
  const progress: Progress = {
    documents: (doc?.importedDocuments.length ?? 0) > 0,
    model: (doc?.entities.length ?? 0) > 0,
    rules: (doc?.businessRules.some((r) => r.status === "approved") ?? false) && pending === 0,
    workflow: (doc?.workflows.length ?? 0) > 0,
    valid: doc !== null && errors === 0 && (doc?.entities.length ?? 0) > 0,
    published: (versions.value ?? 0) > 0,
  };
  const next = nextStep(doc, progress, pending, errors);
  const stages: Array<[string, boolean]> = [
    ["Documents", progress.documents],
    ["Model", progress.model],
    ["Rules", progress.rules],
    ["Workflow", progress.workflow],
    ["Validated", progress.valid],
    ["Published", progress.published],
  ];
  const empty = !doc || doc.entities.length === 0;

  return (
    <div className="space-y-10">
      <section aria-labelledby="active-heading" className="rounded-lg border border-border bg-surface p-5 shadow-[var(--shadow-sm)] sm:p-7" data-testid="active-project">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p id="active-heading" className="sw-eyebrow">
              Active project
            </p>
            <p className="mt-2 truncate text-2xl font-semibold tracking-tight sm:text-3xl" data-testid="active-project-name">
              <UntrustedText value={activeProject.name} />
            </p>
            <p className="mt-1 text-sm text-muted">Stored in this browser. Spec version {doc?.specVersion ?? "unknown"}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {progress.published || progress.model ? (
              <Link href="/runtime" className={cn(buttonVariants({ variant: "secondary" }))}>
                <Play className="h-4 w-4" aria-hidden="true" />
                Open the application
              </Link>
            ) : null}
            <Link href="/port" className={cn(buttonVariants({ variant: "secondary" }))}>
              <FileCheck2 className="h-4 w-4" aria-hidden="true" />
              Export a package
            </Link>
          </div>
        </div>

        <ol className="mt-6 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Progress of this project" data-testid="progress">
          {stages.map(([label, done]) => (
            <li key={label} className={cn("flex items-center gap-2 border-t-2 pt-2 text-xs", done ? "border-primary text-fg" : "border-border text-muted")} data-done={done ? "yes" : "no"}>
              {done ? <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : <span className="h-3.5 w-3.5 rounded-full border border-border-strong" aria-hidden="true" />}
              {label}
              <span className="sr-only">{done ? " done" : " not done yet"}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="next-heading" className="grid gap-4 rounded-lg border border-primary bg-primary-soft p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7" data-testid="next-step">
        <div>
          <p className="sw-eyebrow">Next step</p>
          <h2 id="next-heading" className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
            {next.title}
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted">{next.text}</p>
        </div>
        <Link href={next.href} className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}>
          {next.cta}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </section>

      {draft.loading ? (
        <LoadingState />
      ) : empty ? (
        <p className="text-sm text-muted" data-testid="project-stats">
          Model: <strong className="tabular text-fg" data-testid="stat-entities">0</strong> entities so far. Figures appear here once the project has something to count.
        </p>
      ) : (
        <section aria-labelledby="glance-heading">
          <h2 id="glance-heading" className="text-lg font-semibold tracking-tight">
            The model at a glance
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4 lg:grid-cols-8" data-testid="project-stats">
            <Stat label="Entities" value={doc?.entities.length ?? 0} testId="stat-entities" />
            <Stat label="Fields" value={fields} />
            <Stat label="Rules" value={doc?.businessRules.length ?? 0} testId="stat-rules" />
            <Stat label="Workflows" value={doc?.workflows.length ?? 0} testId="stat-workflows" />
            <Stat label="Transitions" value={transitions} />
            <Stat label="Documents" value={doc?.importedDocuments.length ?? 0} />
            <Stat label="Errors" value={errors} testId="stat-errors" />
            <Stat label="Warnings" value={issues.length - errors} />
          </dl>
        </section>
      )}
    </div>
  );
}

export default function WorkspacePage() {
  const { projects, status } = useWorkspace();
  return (
    <>
      <PageHeader path="/workspace" title="Project overview" description="The state of the active project, what to do next, and every project stored in this browser." />
      <ProjectGate>
        <div className="space-y-12">
          <Overview />
          {status === "ready" && projects.length > 0 ? <ProjectManager /> : null}
        </div>
      </ProjectGate>
    </>
  );
}
