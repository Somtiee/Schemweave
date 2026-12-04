"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { APP_NAV_GROUPS } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** Grouped navigation. In the drawer it is always expanded. `collapsed` shows icons only (desktop). */
export function NavList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="space-y-6" data-testid="primary-nav">
      {APP_NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className={cn("px-3 pb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted", collapsed && "sr-only")}>{group.label}</p>
          <ul className="space-y-0.5">
            {group.items.map((entry) => {
              const active = pathname === entry.path;
              const Icon = entry.icon;
              return (
                <li key={entry.path}>
                  <Link
                    href={entry.path}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? entry.label : undefined}
                    data-module={entry.module}
                    className={cn(
                      "relative flex min-h-10 items-center gap-3 rounded-md px-3 text-sm transition-colors",
                      collapsed && "justify-center px-0",
                      active ? "bg-primary-soft font-semibold text-primary before:absolute before:-left-2 before:top-2 before:h-6 before:w-0.5 before:rounded-full before:bg-primary" : "text-fg hover:bg-surface-2",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className={cn("min-w-0 flex-1 truncate", collapsed && "sr-only")}>{entry.label}</span>
                    {entry.module && !collapsed ? <span className="hidden font-mono text-[10px] text-muted xl:inline">{entry.module.replace("Weave", "")}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <div className={cn("flex h-dvh flex-col border-r border-border bg-surface transition-[width]", collapsed ? "w-[4.5rem]" : "w-64")} data-testid="sidebar" data-collapsed={collapsed}>
      <div className={cn("flex h-14 items-center border-b border-border px-4", collapsed && "justify-center px-0")}>
        <Link href="/" aria-label="SCHEMWEAVE home" className="rounded-md">
          {collapsed ? <LogoMark /> : <Logo />}
        </Link>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-4">
        <NavList collapsed={collapsed} />
      </div>
      <div className="border-t border-border p-2">
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          data-testid="sidebar-toggle"
          className={cn("flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm text-muted hover:bg-surface-2", collapsed && "justify-center px-0")}
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden="true" /> : <ChevronsLeft className="h-4 w-4" aria-hidden="true" />}
          <span className={cn(collapsed && "sr-only")}>Collapse</span>
        </button>
      </div>
    </div>
  );
}
