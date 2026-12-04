"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Ellipsis, Menu, Search, X } from "lucide-react";
import { LogoMark, Logo } from "@/components/brand/Logo";
import { StorageIndicator } from "@/components/shell/StorageIndicator";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { ScheduleAgent } from "@/components/schedule/ScheduleAgent";
import { TourCard } from "@/components/tour/TourCard";
import { Drawer } from "@/components/ui/modal";
import { MOBILE_TABS, navItemFor } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { Breadcrumbs } from "./Breadcrumbs";
import { CommandPalette } from "./CommandPalette";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { NavList, Sidebar } from "./Sidebar";
import { useWorkspace } from "./WorkspaceProvider";

function SearchButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Search projects, pages and actions"
      aria-keyshortcuts="Control+K Meta+K"
      data-testid="open-palette"
      className="flex min-h-10 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-sm text-muted hover:bg-surface-2 sm:min-w-52"
    >
      <Search className="h-4 w-4" aria-hidden="true" />
      <span className="hidden flex-1 text-left sm:inline">Search</span>
      {/* The shortcut is announced through aria-keyshortcuts; the visual hint is hidden so the visible label matches the name (WCAG 2.5.3). */}
      <kbd aria-hidden="true" className="hidden rounded-sm border border-border px-1.5 font-mono text-[11px] sm:inline">Ctrl K</kbd>
    </button>
  );
}

function BottomTabs({ onMore }: { onMore: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface lg:hidden" data-testid="bottom-tabs">
      <ul className="mx-auto flex max-w-xl items-stretch justify-around">
        {MOBILE_TABS.map((path) => {
          const entry = navItemFor(path)!;
          const Icon = entry.icon;
          const active = pathname === path;
          return (
            <li key={path} className="flex-1">
              <Link
                href={path}
                aria-current={active ? "page" : undefined}
                className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px]", active ? "font-semibold text-primary" : "text-muted")}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="max-w-full truncate">{entry.label.split(" ")[0]}</span>
              </Link>
            </li>
          );
        })}
        <li className="flex-1">
          <button type="button" onClick={onMore} data-testid="bottom-more" className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] text-muted">
            <Ellipsis className="h-5 w-5" aria-hidden="true" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** The workspace frame: collapsible sidebar and top bar on desktop, drawer and bottom tabs on small screens. */
export function AppShell({ children }: { children: ReactNode }) {
  const { sidebarCollapsed, setSidebarCollapsed } = useWorkspace();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // The generated application has its own frame: it is the end-user product, not the builder.
  if (pathname === "/runtime") return <div className="min-h-dvh"><ScheduleAgent />{children}</div>;
  return (
    <div className="min-h-dvh lg:flex">
      <ScheduleAgent />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh shrink-0 lg:block" aria-label="Sidebar">
        <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(!sidebarCollapsed)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-4 lg:px-6" data-testid="topbar">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
            aria-haspopup="dialog"
            data-testid="mobile-nav-toggle"
            className="flex h-10 w-10 items-center justify-center rounded-md border border-border-strong lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <Link href="/" aria-label="SCHEMWEAVE home" className="lg:hidden">
            <LogoMark />
          </Link>
          <ProjectSwitcher />
          <div className="hidden min-w-0 flex-1 md:block">
            <Breadcrumbs />
          </div>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <SearchButton onOpen={() => setPalette(true)} />
            <div className="hidden 2xl:block">
              <StorageIndicator />
            </div>
            <div className="hidden md:block">
              <ThemeToggle />
            </div>
          </div>
        </header>
        <div className="border-b border-border bg-surface px-4 py-2 md:hidden">
          <Breadcrumbs />
        </div>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:pb-10">
          {children}
        </main>
      </div>

      <BottomTabs onMore={() => setDrawer(true)} />

      <Drawer open={drawer} onClose={() => setDrawer(false)} label="Navigation">
        <div className="flex items-center justify-between pb-4">
          <Logo />
          <button type="button" onClick={() => setDrawer(false)} aria-label="Close navigation" className="flex h-10 w-10 items-center justify-center rounded-md border border-border-strong">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <NavList onNavigate={() => setDrawer(false)} />
        <div className="mt-6 space-y-3 border-t border-border pt-4">
          <StorageIndicator />
          <ThemeToggle testIdPrefix="drawer-theme" />
        </div>
      </Drawer>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <TourCard />
    </div>
  );
}
