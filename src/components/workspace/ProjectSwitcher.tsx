"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, ChevronDown, FolderKanban, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { cn } from "@/lib/utils";
import { useWorkspace } from "./WorkspaceProvider";

/** Shows the active project and opens a dialog to switch projects. */
export function ProjectSwitcher() {
  const { activeProject, recent, selectProject, status } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shown = recent.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="project-switcher"
        className="flex min-h-10 max-w-[8.5rem] items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-sm hover:bg-surface-2 min-[400px]:max-w-[12rem] sm:max-w-[16rem]"
      >
        <FolderKanban className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-left font-medium">
          {activeProject ? <UntrustedText value={activeProject.name} /> : status === "loading" ? "Loading…" : "No project"}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </button>
      <Modal open={open} onClose={close} label="Switch project">
        <h2 className="text-lg font-semibold tracking-tight">Switch project</h2>
        {recent.length > 5 ? (
          <div className="mt-3">
            <Input type="search" aria-label="Filter projects" placeholder="Filter projects" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        ) : null}
        {recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted">There are no projects yet.</p>
        ) : (
          <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto" data-testid="switcher-list">
            {shown.map((p) => {
              const active = p.id === activeProject?.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      selectProject(p.id);
                      close();
                    }}
                    aria-current={active ? "true" : undefined}
                    className={cn("flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left text-sm hover:bg-surface-2", active && "bg-primary-soft font-semibold text-primary")}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <UntrustedText value={p.name} />
                    </span>
                    {active ? <Check className="h-4 w-4" aria-label="Active project" /> : null}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No project matches.</li> : null}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
          <Link
            href="/projects/new"
            onClick={close}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-fg hover:opacity-90"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New project
          </Link>
        </div>
      </Modal>
    </>
  );
}
