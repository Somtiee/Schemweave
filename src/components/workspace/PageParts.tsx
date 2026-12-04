"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { FolderPlus } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState, LoadingState } from "@/components/shared/StateViews";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { findRoute } from "@/lib/routes";
import { primaryRowForRoute, requirementIdsForRoute } from "@/lib/status";
import { cn } from "@/lib/utils";
import { useWorkspace } from "./WorkspaceProvider";

const LABELS = { planned: "Planned", "in-progress": "In progress", implemented: "Implemented", verified: "Verified" } as const;

/** Title, description and the module's real Feature_Matrix status. A planned module shows the label "Planned". */
export function PageHeader({ path, title, description, actions }: { path: string; title?: string; description: ReactNode; actions?: ReactNode }) {
  const route = findRoute(path);
  const row = primaryRowForRoute(path);
  const heading = title ?? route?.title ?? path;
  return (
    <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between" data-testid="page-header">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="page-heading" className="text-2xl font-semibold tracking-tight">
            {heading}
          </h1>
          {row && (row.status === "planned" || row.status === "in-progress") ? (
            <Badge tone={row.status === "planned" ? "neutral" : "warning"} data-testid={row.status === "planned" ? "planned-label" : "status-label"}>
              {LABELS[row.status]}
            </Badge>
          ) : null}
        </div>
        <p className="max-w-2xl text-sm text-muted">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

/** An honest description of what exists for a module, what is planned, and which requirements cover it. */
export function DevelopmentState({ path, exists, planned }: { path: string; exists: string[]; planned: string[] }) {
  const row = primaryRowForRoute(path);
  const ids = requirementIdsForRoute(path);
  const route = findRoute(path);
  return (
    <Card className="mt-8 space-y-4 bg-surface-2" data-testid="development-state">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Development state</h2>
        {row ? <StatusBadge status={row.status} /> : <StatusBadge status="Status unavailable" />}
      </div>
      <p className="text-sm text-muted">
        {route?.module ?? "This area"} is tracked in the feature matrix as <strong className="text-fg">{row?.status ?? "unknown"}</strong>. Nothing on this page is presented as working unless it is listed under
        &quot;Works today&quot;.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Works today</h3>
          {exists.length > 0 ? (
            <ul className="mt-2 list-inside list-disc space-y-1 text-sm">
              {exists.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">Nothing in this area works yet.</p>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Planned</h3>
          <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted">
            {planned.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-xs text-muted">
        Requirements: {ids.length > 0 ? ids.map((id) => <code key={id} className="mr-2 font-mono">{id}</code>) : "none mapped to this route"}
      </p>
    </Card>
  );
}

/** Renders children only when a project is active. Handles loading, storage errors and the empty workspace. */
export function ProjectGate({ children }: { children: ReactNode }) {
  const { status, error, activeProject, reload } = useWorkspace();
  if (status === "loading") return <LoadingState />;
  if (status === "error") {
    return (
      <ErrorState title="Local storage is not available" onRetry={reload}>
        {error?.message ?? "The workspace could not be read."} Use the data export option on the Data page to keep a copy of your work if it is readable.
      </ErrorState>
    );
  }
  if (!activeProject) {
    return (
      <EmptyState title="Create your first project" icon={<FolderPlus className="h-8 w-8 text-primary" aria-hidden="true" />}>
        <p>A project holds one document model with its rules and workflows. It is stored in this browser.</p>
        <Link href="/projects/new" className={cn(buttonVariants())}>
          Create a project
        </Link>
      </EmptyState>
    );
  }
  return <>{children}</>;
}

/** A page for a module that is not built: header with its real status, an empty state and the development state. */
export function ModuleShell({
  path,
  title,
  description,
  emptyTitle,
  emptyText,
  exists = [],
  planned,
  children,
}: {
  path: string;
  title?: string;
  description: ReactNode;
  emptyTitle: string;
  emptyText: ReactNode;
  exists?: string[];
  planned: string[];
  children?: ReactNode;
}) {
  return (
    <>
      <PageHeader path={path} title={title} description={description} />
      {children ?? (
        <EmptyState title={emptyTitle}>
          <p>{emptyText}</p>
        </EmptyState>
      )}
      <DevelopmentState path={path} exists={exists} planned={planned} />
    </>
  );
}