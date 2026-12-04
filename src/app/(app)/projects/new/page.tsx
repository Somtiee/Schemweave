"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowRight, FileUp, FlaskConical, PackageOpen, Sparkles } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { DemoGallery } from "@/components/demos/DemoGallery";
import { OwnDocumentsBuilder } from "@/components/demos/OwnDocumentsBuilder";
import { TourInvite } from "@/components/tour/TourInvite";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/workspace/PageParts";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { INVENTORY_SAMPLE_NAME, inventorySample } from "@/lib/samples/inventory";
import { VENUE_SAMPLE_NAME, venueSample } from "@/lib/samples/venues";
import { reportIfError } from "@/lib/storage-errors";
import { cn } from "@/lib/utils";
import { createProject, createProjectFromDocument, projectNameError } from "@/storage/repositories/projects";
import { ensureDefaultWorkspace } from "@/storage/repositories/workspaces";

export default function NewProjectPage() {
  const router = useRouter();
  const { recent, selectProject, reload } = useWorkspace();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const finish = (id: string, projectName: string) => {
    selectProject(id);
    reload();
    setCreated(projectName);
    router.push("/workspace");
  };

  const fromScratch = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = projectNameError(name);
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    const ws = await ensureDefaultWorkspace();
    if (reportIfError(ws)) {
      const project = await createProject(ws.value.id, name.trim());
      if (reportIfError(project)) finish(project.value.id, project.value.name);
    }
    setBusy(false);
  };

  const fromSample = async (which: "inventory" | "venues" = "inventory") => {
    if (busy) return;
    setBusy(true);
    const ws = await ensureDefaultWorkspace();
    if (reportIfError(ws)) {
      const result = which === "venues" ? await createProjectFromDocument(ws.value.id, VENUE_SAMPLE_NAME, venueSample()) : await createProjectFromDocument(ws.value.id, INVENTORY_SAMPLE_NAME, inventorySample());
      if (result.ok) finish(result.project.id, result.project.name);
      else if (result.error) reportIfError({ ok: false, error: result.error });
      else setError("The sample could not be validated.");
    }
    setBusy(false);
  };

  return (
    <>
      <PageHeader path="/projects/new" title="Create a project" description="A project holds one document model with its rules and workflows. Everything is stored in this browser." />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-4 lg:col-span-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>Start from scratch</CardTitle>
          </div>
          <form onSubmit={fromScratch} className="space-y-3" noValidate>
            <Field label="Project name" error={error} hint="Up to 64 characters.">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} data-testid="project-name" aria-invalid={error ? true : undefined} placeholder="Leave requests" autoComplete="off" />
            </Field>
            <Button type="submit" disabled={busy} className="w-full" data-testid="create-project">
              Create project
            </Button>
          </form>
          {created ? (
            <p role="status" data-testid="project-created" className="text-sm text-success">
              Created project <UntrustedText value={created} />.
            </p>
          ) : null}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>Start from the sample</CardTitle>
          </div>
          <p className="text-sm text-muted">A small synthetic inventory model with two entities, a rule and a purchase-order workflow. It contains no real data.</p>
          <Button variant="secondary" onClick={() => void fromSample()} disabled={busy} className="w-full" data-testid="create-sample">
            Create from the sample
          </Button>
          <p className="text-sm text-muted">Or a venue-booking model with a booking approval workflow, to see an application generated from a model.</p>
          <Button variant="secondary" onClick={() => void fromSample("venues")} disabled={busy} className="w-full" data-testid="create-sample-venues">
            Create the venue bookings sample
          </Button>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <FileUp className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>Bring documents</CardTitle>
          </div>
          <p className="text-sm text-muted">Import spreadsheets, CSV, PDF, Word, JSON and text files. Each file is read in this browser, and a package that SCHEMWEAVE exported can be imported too.</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/import" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
              Document library
            </Link>
            <Link href="/port" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
              <PackageOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Import a package
            </Link>
          </div>
        </Card>
      </div>

      <div className="mt-6">
        <TourInvite />
      </div>

      <OwnDocumentsBuilder />

      <DemoGallery />

      {recent.length > 0 ? (
        <section aria-labelledby="recent-heading" className="mt-10 space-y-3">
          <h2 id="recent-heading" className="text-lg font-semibold tracking-tight">
            Recent projects
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="recent-projects">
            {recent.slice(0, 3).map((p) => (
              <li key={p.id}>
                <Link
                  href="/workspace"
                  onClick={() => selectProject(p.id)}
                  className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 hover:bg-surface-2"
                >
                  <span className="min-w-0 truncate text-sm font-medium">
                    <UntrustedText value={p.name} />
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
