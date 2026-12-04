"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { LayoutGrid, Menu, ShieldAlert, X } from "lucide-react";
import { LoadingState } from "@/components/shared/StateViews";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Select } from "@/components/ui/input";
import { effectiveRoles } from "@/core/app/access";
import { navPages, pageVisibleTo, type ResolvedPage } from "@/core/app/resolve";
import { accentVars } from "@/core/app/themes";
import { cn } from "@/lib/utils";
import { BlocksView } from "./Blocks";
import { ActivityView, ApprovalsView, DashboardView, ReportsView } from "./Pages";
import { RecordsView } from "./RecordsView";
import { useActingRole, useRuntimeLoad, type Rt } from "./runtime";

function PageContent({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  // A layout built in the studio replaces the page kind's built-in view.
  if ((rp.page.blocks?.length ?? 0) > 0 || rp.page.kind === "custom") return <BlocksView rt={rt} rp={rp} />;
  switch (rp.page.kind) {
    case "dashboard":
      return <DashboardView rt={rt} rp={rp} />;
    case "records":
      return rp.entity && rp.form && rp.table ? <RecordsView key={rp.page.id} rt={rt} rp={rp} /> : <p className="text-sm text-danger">This page lists records but its entity no longer exists.</p>;
    case "approvals":
      return <ApprovalsView rt={rt} rp={rp} />;
    case "activity":
      return <ActivityView rt={rt} rp={rp} />;
    case "reports":
      return <ReportsView rt={rt} rp={rp} />;
  }
}

/**
 * The generated end-user application. It has its own frame, apart from the builder: the application's name, navigation
 * and accent come from the model, and a permanent notice says that roles here are a local simulation.
 */
export function AppRuntime() {
  const params = useSearchParams();
  const { activeProject, status } = useWorkspace();
  const { resolvedTheme } = useTheme();
  const projectId = activeProject?.id ?? null;
  const sourceKey = params.get("source") === "draft" ? "draft" : /^\d+$/.test(params.get("version") ?? "") ? `v${params.get("version")}` : "active";
  const preview = params.get("preview") === "1";
  const { load, reload } = useRuntimeLoad(projectId, sourceKey);
  const doc = load.status === "ready" ? load.source.doc : null;
  const [role, setRole] = useActingRole(projectId, doc);
  const [flash, setFlash] = useState("");
  const [menu, setMenu] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const accent = load.status === "ready" ? load.app.accent : "forest";
  const dark = resolvedTheme === "dark";

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    // Custom properties set through the CSSOM, which the Content-Security-Policy allows (an inline style attribute would not be).
    for (const [k, v] of Object.entries(accentVars(accent, dark))) el.style.setProperty(k, v);
  }, [accent, dark, load.status]);

  const flashOnce = useCallback((m: string) => setFlash(m), []);
  const query = (page?: string) => {
    const q = new URLSearchParams();
    if (params.get("source")) q.set("source", params.get("source") as string);
    if (params.get("version")) q.set("version", params.get("version") as string);
    if (preview) q.set("preview", "1");
    if (page) q.set("page", page);
    return `/runtime?${q.toString()}`;
  };

  if (status === "loading" || load.status === "loading") return <div className="mx-auto max-w-3xl p-6"><LoadingState /></div>;
  if (!projectId) {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6" data-testid="runtime-no-project">
        <h1 className="text-xl font-semibold">No application to run</h1>
        <p className="text-sm">Create or open a project in the builder first.</p>
        <Link href="/workspace" className="text-primary underline underline-offset-2">Open the builder</Link>
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div className="mx-auto max-w-xl space-y-3 p-6" data-testid="runtime-error" role="alert">
        <h1 className="text-xl font-semibold">The application cannot run</h1>
        <p className="text-sm">{load.message}</p>
        <Link href="/studio" className="text-primary underline underline-offset-2">Open the studio</Link>
      </div>
    );
  }

  const { source, data, app } = load;
  const roles = effectiveRoles(source.doc);
  const visible = navPages(app, role);
  const requested = params.get("page");
  const current: ResolvedPage | undefined = app.pages.find((p) => p.page.id === requested && pageVisibleTo(p, role)) ?? visible[0] ?? app.pages.find((p) => pageVisibleTo(p, role));
  const rt: Rt = { projectId, projectName: activeProject?.name ?? "", doc: source.doc, app, mode: source.mode, versionId: source.versionId, versionNumber: source.versionNumber, role, data, reload, flash: flashOnce };

  const navList = (
    <ul className={cn("flex gap-1", app.navigation === "top" ? "flex-wrap" : "flex-col")} data-testid="app-nav">
      {visible.map((p) => {
        const active = current?.page.id === p.page.id;
        return (
          <li key={p.page.id}>
            <Link
              href={query(p.page.id)}
              onClick={() => { setMenu(false); setFlash(""); }}
              aria-current={active ? "page" : undefined}
              className={cn("block min-h-10 rounded-md px-3 py-2 text-sm", active ? "bg-primary-soft font-semibold text-primary" : "text-fg hover:bg-surface-2")}
            >
              {p.page.title}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div ref={root} className="min-h-dvh bg-bg text-fg" data-testid="app-runtime" data-accent={app.accent} data-density={app.density} data-mode={source.mode}>
      <a href="#app-main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2">
        Skip to the application
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2">
          <button type="button" className="flex h-10 w-10 items-center justify-center rounded-md border border-border-strong lg:hidden" aria-expanded={menu} aria-controls="app-menu" onClick={() => setMenu((m) => !m)} data-testid="app-menu-toggle" aria-label={menu ? "Close the menu" : "Open the menu"}>
            {menu ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 min-w-9 items-center justify-center rounded-md bg-primary px-1 text-sm font-bold text-primary-fg" aria-hidden="true">
              {app.logoText}
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold leading-tight" data-testid="app-name">
                {app.name}
              </p>
              {app.tagline ? <p className="truncate text-xs text-muted">{app.tagline}</p> : null}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <span className="font-medium">Acting as</span>
              <Select value={role} onChange={(e) => { setRole(e.target.value); setFlash(""); }} className="min-h-9 w-auto py-1 text-sm" data-testid="acting-role">
                {roles.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </label>
            <div className="hidden sm:block">
              <ThemeToggle testIdPrefix="app-theme" />
            </div>
            {preview ? null : (
              <Link href="/studio" className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border-strong px-3 text-sm" data-testid="open-builder">
                <LayoutGrid className="h-4 w-4" aria-hidden="true" /> Builder
              </Link>
            )}
          </div>
        </div>
        {app.navigation === "top" ? <nav aria-label="Application" className="hidden border-t border-border px-4 py-1 lg:block"><div className="mx-auto max-w-7xl">{navList}</div></nav> : null}
      </header>
      <div className="border-b border-warning bg-surface-2 px-4 py-2 text-xs" role="note" data-testid="role-simulation-notice">
        <p className="mx-auto flex max-w-7xl items-start gap-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            <strong>Local role simulation.</strong> You choose the acting role yourself. Nothing checks who you are, and the records are stored only in this browser. This is not sign-in, access control or data security.
          </span>
        </p>
      </div>
      <div className="border-b border-border bg-surface px-4 py-1.5 text-xs text-muted" data-testid="source-banner">
        <p className="mx-auto max-w-7xl">
          {source.mode === "published" ? (
            <>
              Running published version {source.versionNumber}
              {source.activeVersionId === source.versionId ? " (active)" : ""}. Records belong to the project and are shared by every version.
            </>
          ) : (
            <>
              Draft preview: this is the unpublished configuration. {source.hasPublished ? "A published version exists; " : "Nothing is published yet; "}
              <Link className="text-primary underline underline-offset-2" href={preview ? "#" : "/publish"}>
                {preview ? "published versions run in the application route" : "go to publishing"}
              </Link>
              .
            </>
          )}
        </p>
      </div>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 lg:flex-row lg:gap-8">
        {app.navigation === "sidebar" ? (
          <nav aria-label="Application" className={cn("lg:block lg:w-56 lg:shrink-0", menu ? "block" : "hidden")} id="app-menu">
            {navList}
          </nav>
        ) : (
          <nav aria-label="Application" className={cn("lg:hidden", menu ? "block" : "hidden")} id="app-menu">
            {navList}
          </nav>
        )}
        <main id="app-main" tabIndex={-1} className="min-w-0 flex-1 space-y-4" data-testid="app-main">
          <p role="status" aria-live="polite" className={cn("min-h-5 text-sm", flash ? "rounded-md border border-border bg-surface px-3 py-2" : "")} data-testid="app-flash">
            {flash}
          </p>
          {current ? <PageContent key={`${current.page.id}:${role}`} rt={rt} rp={current} /> : <p className="text-sm text-muted">No page is available to {role}.</p>}
        </main>
      </div>
    </div>
  );
}
