"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Copy, FolderOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Table, Td, Th } from "@/components/ui/table";
import { reportIfError } from "@/lib/storage-errors";
import { cn } from "@/lib/utils";
import type { ProjectRow } from "@/storage/db";
import { deleteProject } from "@/storage/dataManagement";
import { duplicateProject, projectNameError, renameProject } from "@/storage/repositories/projects";
import { useWorkspace } from "./WorkspaceProvider";

function formatWhen(iso: string | undefined): string {
  if (!iso) return "never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "unknown" : d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

type Dialog = { kind: "rename" | "delete"; project: ProjectRow } | null;

/** Lists projects and offers open, rename, duplicate and delete. Stacked cards on phones, a table from 768 px. */
export function ProjectManager() {
  const { recent, activeProject, selectProject, reload } = useWorkspace();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setDialog(null);
    setError(null);
  };

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (dialog?.kind !== "rename" || busy) return;
    const problem = projectNameError(name);
    if (problem) return setError(problem);
    setBusy(true);
    const result = await renameProject(dialog.project.id, name);
    setBusy(false);
    if (!reportIfError(result)) return setError("The project could not be renamed.");
    setMessage(`Renamed the project to ${result.value.name}.`);
    close();
    reload();
  };

  const confirmDelete = async () => {
    if (dialog?.kind !== "delete" || busy) return;
    setBusy(true);
    const result = await deleteProject(dialog.project.id);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setMessage(`Deleted ${dialog.project.name} and ${result.removed} records.`);
    close();
    reload();
  };

  const duplicate = async (project: ProjectRow) => {
    const result = await duplicateProject(project.id);
    if (!reportIfError(result)) return;
    setMessage(`Created ${result.value.name}.`);
    reload();
  };

  const open = (project: ProjectRow) => selectProject(project.id);

  const actions = (p: ProjectRow) => (
    <div className="flex flex-wrap gap-1">
      <Button size="sm" variant={p.id === activeProject?.id ? "ghost" : "secondary"} onClick={() => open(p)} aria-label={`Open ${p.name}`} disabled={p.id === activeProject?.id}>
        <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
        {p.id === activeProject?.id ? "Active" : "Open"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Rename ${p.name}`}
        onClick={() => {
          setName(p.name);
          setDialog({ kind: "rename", project: p });
        }}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        Rename
      </Button>
      <Button size="sm" variant="ghost" aria-label={`Duplicate ${p.name}`} onClick={() => void duplicate(p)}>
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        Duplicate
      </Button>
      <Button size="sm" variant="ghost" aria-label={`Delete ${p.name}`} className="text-danger" onClick={() => setDialog({ kind: "delete", project: p })}>
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        Delete
      </Button>
    </div>
  );

  return (
    <section aria-labelledby="projects-heading" className="space-y-3" data-testid="project-manager">
      <div className="flex items-center justify-between gap-3">
        <h2 id="projects-heading" className="text-lg font-semibold tracking-tight">
          Projects
        </h2>
        <Link href="/projects/new" className={cn(buttonVariants({ size: "sm" }))}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New project
        </Link>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-success" data-testid="project-message">
        {message}
      </p>

      <ul className="space-y-3 md:hidden" data-testid="project-cards">
        {recent.map((p) => (
          <li key={p.id} className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="project-item">
            <div>
              <p className="font-semibold">
                <UntrustedText value={p.name} />
              </p>
              <p className="text-xs text-muted">Opened {formatWhen(p.lastOpenedAt ?? p.createdAt)}</p>
            </div>
            {actions(p)}
          </li>
        ))}
      </ul>

      <div className="hidden md:block">
        <Table caption="Projects">
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Created</Th>
              <Th>Last opened</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {recent.map((p) => (
              <tr key={p.id} data-testid="project-row">
                <Td className="font-medium">
                  <UntrustedText value={p.name} />
                </Td>
                <Td className="text-muted">{formatWhen(p.createdAt)}</Td>
                <Td className="text-muted">{formatWhen(p.lastOpenedAt ?? p.createdAt)}</Td>
                <Td>{actions(p)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>

      <Modal open={dialog?.kind === "rename"} onClose={close} label="Rename project">
        <form onSubmit={submitRename} className="space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Rename project</h2>
          <Field label="Project name" error={error}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} data-testid="rename-input" aria-invalid={error ? true : undefined} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} data-testid="rename-save">
              Save name
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={dialog?.kind === "delete"} onClose={close} label="Delete project">
        <div className="space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Delete this project?</h2>
          <p className="text-sm">
            <strong>{dialog?.project.name}</strong> and its draft, published versions and records will be removed from this browser. This cannot be undone. Export the project from Import and export first if you
            want a copy.
          </p>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={close} data-testid="delete-cancel">
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()} disabled={busy} data-testid="delete-confirm">
              Delete project
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
