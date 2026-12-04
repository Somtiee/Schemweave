import type { Metadata } from "next";
import Link from "next/link";
import { FORMATS, MODULE_COPY, USE_CASES } from "@/components/marketing/content";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { resolveDisplayStatus } from "@/lib/status";
import { STATUS_REGISTRY } from "@/lib/status-registry.generated";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Features and use cases" };

export default function FeaturesPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-14 px-4 py-12 sm:px-6 sm:py-16">
      <header className="max-w-2xl space-y-3">
        <p className="font-mono text-xs font-medium uppercase tracking-widest text-primary">Features and use cases</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">What each module does, and how far along it is</h1>
        <p className="text-muted">Status values come from the project&apos;s feature matrix. Planned means nothing works yet.</p>
      </header>

      <section aria-labelledby="f-modules" className="space-y-4">
        <h2 id="f-modules" className="text-xl font-semibold tracking-tight">
          Modules
        </h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {MODULE_COPY.map((m) => (
            <li key={m.name}>
              <Card className="flex h-full flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>{m.name}</CardTitle>
                  <StatusBadge status={resolveDisplayStatus(STATUS_REGISTRY, m.name)} />
                </div>
                <p className="flex-1 text-sm text-muted">{m.text}</p>
                <Link href={m.route} className="text-sm font-medium text-primary hover:underline">
                  Open in workspace
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="f-formats" className="space-y-4">
        <h2 id="f-formats" className="text-xl font-semibold tracking-tight">
          File formats (all seven are read in your browser)
        </h2>
        <ul className="flex flex-wrap gap-2">
          {FORMATS.map((f) => (
            <li key={f.ext}>
              <Badge>
                {f.ext} · {f.note}
              </Badge>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="f-use" className="space-y-4">
        <h2 id="f-use" className="text-xl font-semibold tracking-tight">
          Use cases (each is a demo application you can build)
        </h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {USE_CASES.map((u) => (
            <li key={u.name}>
              <Card className="h-full space-y-1">
                <CardTitle>{u.name}</CardTitle>
                <p className="text-sm text-muted">From {u.documents.toLowerCase()}.</p>
                <p className="text-sm">{u.result}.</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <Link href="/projects/new" className={cn(buttonVariants({ size: "lg" }))}>
        Start Weaving
      </Link>
    </div>
  );
}
