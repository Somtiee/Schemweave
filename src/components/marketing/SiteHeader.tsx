"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { buttonVariants } from "@/components/ui/button";
import { Drawer } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

export const SITE_LINKS = [
  { href: "/#preview", label: "Product" },
  { href: "/#how", label: "How it works" },
  { href: "/#use-cases", label: "Use cases" },
  { href: "/#privacy", label: "Privacy" },
  { href: "/docs", label: "Documentation" },
  { href: "/#faq", label: "FAQ" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg/90 pt-[env(safe-area-inset-top)] backdrop-blur-md" data-testid="site-header">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="SCHEMWEAVE home" className="rounded-md">
          <Logo />
        </Link>
        <nav aria-label="Site" className="ml-6 hidden flex-1 lg:block">
          <ul className="flex items-center gap-1">
            {SITE_LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="inline-flex min-h-10 items-center rounded-md px-3 text-sm text-muted hover:bg-surface-2 hover:text-fg">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden md:block">
            <ThemeToggle />
          </div>
          <Link href="/projects/new" className={cn(buttonVariants({ size: "md" }), "hidden sm:inline-flex")}>
            Start Weaving
          </Link>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-haspopup="dialog"
            data-testid="site-menu-toggle"
            className="flex h-10 w-10 items-center justify-center rounded-md border border-border-strong lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} label="Site menu" side="right">
        <div className="flex items-center justify-between pb-4">
          <Logo />
          <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-md border border-border-strong">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <ul className="space-y-1">
          {SITE_LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} onClick={() => setOpen(false)} className="flex min-h-12 items-center rounded-md px-3 text-base hover:bg-surface-2">
                {l.label}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/demo" onClick={() => setOpen(false)} className="flex min-h-12 items-center rounded-md px-3 text-base hover:bg-surface-2">
              Live demo
            </Link>
          </li>
        </ul>
        <div className="mt-6 space-y-4 border-t border-border pt-4">
          <Link href="/projects/new" onClick={() => setOpen(false)} className={cn(buttonVariants({ size: "lg" }), "w-full")}>
            Start Weaving
          </Link>
          <ThemeToggle testIdPrefix="site-drawer-theme" />
        </div>
      </Drawer>
    </header>
  );
}
