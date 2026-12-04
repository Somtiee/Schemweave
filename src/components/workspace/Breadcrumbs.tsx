"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { navItemFor } from "@/lib/nav";
import { findRoute } from "@/lib/routes";
import { useWorkspace } from "./WorkspaceProvider";

export function pageTitleFor(path: string): string {
  return navItemFor(path)?.label ?? findRoute(path)?.title ?? "Page";
}

/** Workspace, then the active project, then the current page. */
export function Breadcrumbs() {
  const pathname = usePathname();
  const { activeProject, workspaces } = useWorkspace();
  const workspace = workspaces.find((w) => w.id === activeProject?.workspaceId) ?? workspaces[0];
  const crumbs: Array<{ label: string; href?: string }> = [{ label: workspace?.name ?? "Workspace", href: "/workspace" }];
  if (activeProject && pathname !== "/projects/new") crumbs.push({ label: activeProject.name, href: "/workspace" });
  if (pathname !== "/workspace" || !activeProject) crumbs.push({ label: pathname === "/projects/new" ? "New project" : pageTitleFor(pathname) });
  else crumbs.push({ label: "Overview" });
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-sm text-muted">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${c.label}-${i}`} className={last ? "flex min-w-0 items-center gap-1 text-fg" : i === 0 && crumbs.length > 2 ? "hidden min-w-0 items-center gap-1 2xl:flex" : "hidden min-w-0 items-center gap-1 lg:flex"}>
              {c.href && !last ? (
                <Link href={c.href} className="max-w-[10rem] truncate rounded-sm hover:text-fg">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className="truncate font-medium">
                  {c.label}
                </span>
              )}
              {!last ? <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
