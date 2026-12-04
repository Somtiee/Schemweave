import type { Metadata } from "next";
import { DOCS_INDEX } from "@/components/marketing/content";
import { Card, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Documentation" };

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-12 sm:px-6 sm:py-16">
      <header className="max-w-2xl space-y-3">
        <p className="font-mono text-xs font-medium uppercase tracking-widest text-primary">Documentation</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Read how it works</h1>
        <p className="text-muted">
          The documents live in the <code className="font-mono text-sm">docs</code> folder of the repository as Markdown. An in-app documentation viewer is planned, so for now these are file names
          to open in the repository.
        </p>
      </header>
      <ul className="grid gap-4 md:grid-cols-2" data-testid="docs-index">
        {DOCS_INDEX.map((d) => (
          <li key={d.file}>
            <Card className="h-full space-y-1">
              <CardTitle>{d.title}</CardTitle>
              <p className="text-sm text-muted">{d.text}</p>
              <p className="pt-1 font-mono text-xs">docs/{d.file}</p>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
