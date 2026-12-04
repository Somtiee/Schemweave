import type { Metadata } from "next";
import Link from "next/link";
import { ExpressionDemo, ValidatorDemo } from "@/components/marketing/DemoTools";
import { SimulationPreview } from "@/components/marketing/SimulationPreview";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Live demo" };

export default function DemoPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-12 sm:px-6 sm:py-16">
      <header className="max-w-2xl space-y-3">
        <p className="font-mono text-xs font-medium uppercase tracking-widest text-primary">Live demo</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Try the engine that exists today</h1>
        <p className="text-muted">
          Each panel below runs real SCHEMWEAVE code in your browser against a synthetic sample: the validator, the expression language and the workflow interpreter. The screens around them are
          previews. To see the whole chain from documents to a working application, build one of the five demos or your own documents on the new-project page.
        </p>
      </header>
      <section aria-labelledby="demo-validator" className="space-y-3">
        <h2 id="demo-validator" className="text-xl font-semibold tracking-tight">
          1. Validate a model
        </h2>
        <ValidatorDemo />
      </section>
      <section aria-labelledby="demo-expression" className="space-y-3">
        <h2 id="demo-expression" className="text-xl font-semibold tracking-tight">
          2. Write a rule
        </h2>
        <ExpressionDemo />
      </section>
      <section aria-labelledby="demo-workflow" className="space-y-3">
        <h2 id="demo-workflow" className="text-xl font-semibold tracking-tight">
          3. Run a workflow
        </h2>
        <SimulationPreview />
      </section>
      <section className="rounded-lg border border-border bg-surface p-6">
        <h2 className="text-xl font-semibold tracking-tight">Keep going in the workspace</h2>
        <p className="mt-2 max-w-xl text-sm text-muted">Create a project from the same sample and inspect its schema, rules, workflow and validation results.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/projects/new" className={cn(buttonVariants())}>
            Start Weaving
          </Link>
          <Link href="/features" className={cn(buttonVariants({ variant: "secondary" }))}>
            See features and use cases
          </Link>
        </div>
      </section>
    </div>
  );
}
