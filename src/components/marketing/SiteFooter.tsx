import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { StorageIndicator } from "@/components/shell/StorageIndicator";

const COLUMNS: Array<{ title: string; links: Array<{ href: string; label: string }> }> = [
  {
    title: "Product",
    links: [
      { href: "/#how", label: "How it works" },
      { href: "/#modules", label: "Modules" },
      { href: "/features", label: "Features and use cases" },
      { href: "/demo", label: "Live demo" },
    ],
  },
  {
    title: "Workspace",
    links: [
      { href: "/projects/new", label: "Start a project" },
      { href: "/workspace", label: "Open the workspace" },
      { href: "/port", label: "Import and export" },
      { href: "/data", label: "Data and privacy" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/docs", label: "Documentation" },
      { href: "/#privacy", label: "Privacy and data ownership" },
      { href: "/#faq", label: "FAQ" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface" data-testid="site-footer">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm text-muted">Weave your documents into software. Local-first, source-linked and reviewed by people before anything is enforced.</p>
          <StorageIndicator />
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-semibold">{c.title}</h2>
            <ul className="mt-3 space-y-1">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-9 items-center text-sm text-muted hover:text-fg">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:px-6 md:flex-row md:justify-between">
          <p>Released under the MIT License. Copyright 2026 SCHEMWEAVE contributors.</p>
          <p>
            A Frankenstein-category Kiroween 2026 entry. This site makes no claim of competition registration, eligibility or endorsement.
          </p>
        </div>
      </div>
    </footer>
  );
}
