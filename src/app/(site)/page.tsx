import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Faq } from "@/components/marketing/Faq";
import { HeroScene } from "@/components/marketing/HeroScene";
import { ProductPreview } from "@/components/marketing/ProductPreview";
import { Section } from "@/components/marketing/Section";
import { Shot } from "@/components/marketing/Shot";
import { RouteComparator, SimulationPreview } from "@/components/marketing/SimulationPreview";
import { VersionPreview } from "@/components/marketing/VersionPreview";
import { DIFFERENTIATORS, FORMATS, MODULE_COPY, PRIVACY_FACTS, STEPS, USE_CASES } from "@/components/marketing/content";
import { PreviewLabel } from "@/components/shared/PreviewLabel";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { buttonVariants } from "@/components/ui/button";
import { resolveDisplayStatus } from "@/lib/status";
import { STATUS_REGISTRY } from "@/lib/status-registry.generated";
import { cn } from "@/lib/utils";

/** The five capabilities that carry the story, in the order a person meets them. Each has a real screenshot. */
const STORIES = [
  {
    module: "WeaveFusion",
    title: "Documents become data you can search and cite",
    text: "Drop in spreadsheets, policies and scans. Everything is read in your browser, and a search across all of them finds the sentence you need and opens it highlighted. A scanned page is read with OCR, line by line, with a confidence you can correct before the text is used.",
    route: "/import",
    image: "/marketing/story-documents.jpg",
    alt: "The documents workspace with imported files, progress and a scanned-page recognition panel",
  },
  {
    module: "WeaveTrace",
    title: "Every rule shows where it came from",
    text: "A rule is not a guess you have to believe. Open any rule or field and the source cell, paragraph or page opens beside it with the matching text marked. When a match is only approximate, the screen says so instead of pointing at the wrong place.",
    route: "/trace",
    image: "/marketing/story-trace.jpg",
    alt: "The source inspector showing a rule next to the passage it was extracted from",
  },
  {
    module: "WeaveSync",
    title: "A changed policy is a reviewed change, not a surprise",
    text: "Upload a revised document and see what it changes in the model, the rules and the workflow, with the effect on existing records. Approve what you want. Two edited configurations can be merged locally, conflict by conflict.",
    route: "/history",
    image: "/marketing/story-sync.jpg",
    alt: "The version history merge screen showing a three-way merge with conflicts to decide",
  },
  {
    module: "WeaveStudio",
    title: "Shape the application people will use",
    text: "Pages, forms, tables, dashboards and roles are generated from the model and stay editable. Drag blocks to arrange a page, check it at desktop, tablet and phone width, and publish. A saved layout changes the published application, not just a preview.",
    route: "/studio",
    image: "/marketing/story-studio.jpg",
    alt: "The application studio page layout builder with a block palette, a canvas and a settings panel",
  },
] as const;

export default function LandingPage() {
  const working = STATUS_REGISTRY.rows.filter((r) => r.status === "implemented" || r.status === "verified");
  return (
    <>
      <section aria-labelledby="hero-heading" className="relative overflow-hidden border-b border-border">
        <div className="sw-grid-bg pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-12 sm:px-6 sm:pb-24 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] lg:items-center lg:gap-14">
          <div>
            <p className="sw-fade-up sw-eyebrow">Local-first. No account. Early build.</p>
            <h1 id="hero-heading" className="sw-display sw-fade-up sw-d1 mt-5">
              From scattered documents to connected software.
            </h1>
            <p className="sw-lead sw-fade-up sw-d2 mt-6 max-w-xl text-muted">
              Your spreadsheets hold the data. Your documents hold the rules. SCHEMWEAVE brings them together into functional business applications.
            </p>
            <p className="sw-fade-up sw-d2 mt-2 text-sm text-muted">Weave your documents into software.</p>
            <div className="sw-fade-up sw-d3 mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/projects/new" className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}>
                Start Weaving
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href="/demo" className={cn(buttonVariants({ size: "lg", variant: "secondary" }), "w-full sm:w-auto")}>
                Explore Live Demo
              </Link>
            </div>
            <p className="sw-fade-up sw-d3 mt-5 max-w-md text-sm text-muted">Build from your own documents, one of five demo applications, or an exported package. Everything stays in your browser.</p>
          </div>
          <HeroScene />
        </div>
      </section>

      <Section
        id="formats"
        eyebrow="What it reads"
        title="Nine formats, read in your browser"
        intro="Each file is read in a worker on your device and treated as data. Scanned PDF pages go through OCR (English printed text; handwriting is not supported)."
      >
        <ul className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-9 lg:gap-x-4" data-testid="formats">
          {FORMATS.map((f) => (
            <li key={f.ext} className="border-t-2 border-border-strong pt-3">
              <p className="font-mono text-sm font-semibold">{f.ext}</p>
              <p className="mt-0.5 text-xs text-muted">{f.note}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="preview" eyebrow="The product" title="One workspace from file to finished application" tone="raised" intro="These are screenshots of the running application on synthetic procurement data. Pick an area to see what it does.">
        <ProductPreview />
      </Section>

      <Section id="how" eyebrow="How it works" title="Import. Understand. Design. Simulate. Publish. Evolve.">
        <ol className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="sw-reveal relative border-t border-border-strong pt-5">
              <p className="font-mono text-xs text-accent">{String(i + 1).padStart(2, "0")}</p>
              <h3 className="mt-2 text-xl font-semibold tracking-tight">{s.title}</h3>
              <p className="mt-2 text-sm text-muted">{s.text}</p>
              <Link href={s.route} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                Open {s.title.toLowerCase()}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      </Section>

      <section id="stories" aria-label="Capabilities in depth" className="border-y border-border bg-surface">
        <div className="mx-auto max-w-6xl space-y-20 px-4 py-16 sm:space-y-28 sm:px-6 sm:py-24">
          {STORIES.map((s, i) => (
            <article key={s.module} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-14">
              <div className={cn("space-y-4", i % 2 === 1 && "lg:order-2")}>
                <p className="flex items-center gap-3">
                  <span className="sw-eyebrow">{s.module}</span>
                  <StatusBadge status={resolveDisplayStatus(STATUS_REGISTRY, s.module)} />
                </p>
                <h3 className="sw-title">{s.title}</h3>
                <p className="text-muted">{s.text}</p>
                <Link href={s.route} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                  Open {s.module}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <div className={cn(i % 2 === 1 && "lg:order-1")}>
                <div className="sw-frame sw-reveal">
                  <Shot src={s.image} alt={s.alt} />
                </div>
                <p className="mt-2 text-xs text-muted">Screenshot, synthetic data.</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <Section
        id="simulation"
        eyebrow="WeaveLab"
        title="Change an amount. Watch the approval route change."
        intro="Move the slider to see who has to approve a purchase under two versions of a policy. Below it, the real workflow engine runs a request you drive yourself."
      >
        <div className="space-y-8">
          <RouteComparator />
          <SimulationPreview />
        </div>
      </Section>

      <Section id="versioning" eyebrow="Document evolution" title="When a document changes, you review the effect" tone="raised" intro="A revised policy produces candidate changes instead of silent edits. The workflow it generates changes in a way you can see before you publish.">
        <VersionPreview />
      </Section>

      <Section id="use-cases" eyebrow="Use cases" title="Five business applications, built from synthetic documents" intro="Each was generated by the same engine you use on your own files. Build one from the new-project page and open it.">
        <ul className="grid gap-x-8 gap-y-12 md:grid-cols-2 lg:grid-cols-3">
          {USE_CASES.map((u) => (
            <li key={u.id} className="flex flex-col">
              <div className="sw-frame">
                <Shot src={u.image} alt={u.alt} />
              </div>
              <h3 className="mt-4 text-lg font-semibold tracking-tight">{u.name}</h3>
              <dl className="mt-2 flex-1 space-y-2 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">From</dt>
                  <dd>{u.documents}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted">To</dt>
                  <dd>{u.result}</dd>
                </div>
              </dl>
              <Link href="/projects/new" className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                Launch the {u.name.toLowerCase()} demo
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">(demo available)</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="modules" eyebrow="The whole system" title="Eight modules, each with its real status" tone="raised" intro="The status comes from the project's feature matrix. A module marked planned has no working feature yet.">
        <ul className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
          {MODULE_COPY.map((m) => (
            <li key={m.name} className="bg-surface" data-testid="module-card">
              <div className="flex h-full flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-muted">{m.title}</p>
                    <h3 className="mt-1 text-base font-semibold tracking-tight">{m.name}</h3>
                  </div>
                  <StatusBadge status={resolveDisplayStatus(STATUS_REGISTRY, m.name)} />
                </div>
                <p className="flex-1 text-sm text-muted">{m.text}</p>
                <Link href={m.route} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline">
                  Open in workspace
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="privacy" eyebrow="Privacy and ownership" title="Your data stays where you put it">
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {PRIVACY_FACTS.map((p) => (
            <li key={p.title} className="border-t border-border-strong pt-4">
              <h3 className="font-semibold tracking-tight">{p.title}</h3>
              <p className="mt-2 text-sm text-muted">{p.text}</p>
            </li>
          ))}
        </ul>
        <ul className="mt-12 grid gap-4 md:grid-cols-3" id="differentiators">
          {DIFFERENTIATORS.map((d) => (
            <li key={d.name} className="rounded-lg border border-border bg-surface p-5">
              <p className="flex items-center justify-between gap-2 text-sm font-semibold">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  {d.name}
                </span>
                <StatusBadge status={resolveDisplayStatus(STATUS_REGISTRY, d.name)} />
              </p>
              <h3 className="mt-3 font-semibold tracking-tight">{d.title}</h3>
              <p className="mt-2 text-sm text-muted">{d.text}</p>
              <Link href={d.route} className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary hover:underline">
                Open {d.name}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-8">
          <Link href="/data" className={cn(buttonVariants({ variant: "secondary" }))}>
            Open data export and deletion
          </Link>
        </div>
      </Section>

      <Section id="works-today" eyebrow="Honest status" title="What works today" tone="raised">
        {working.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2" data-testid="works-today">
            {working.map((row) => (
              <li key={row.requirementId} className="flex items-center justify-between gap-3 rounded-md border border-border bg-bg px-4 py-2.5 text-sm">
                <span>{row.module}</span>
                <span className="font-mono text-xs text-muted">
                  {row.status}, {row.requirementId}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">No capability is marked implemented or verified in the Feature_Matrix yet.</p>
        )}
      </Section>

      <Section id="docs" eyebrow="Documentation" title="Read how it works before you rely on it" intro="The design, the data model, the expression language grammar and the security model are documented in the repository.">
        <Link href="/docs" className={cn(buttonVariants({ variant: "secondary" }))}>
          Browse documentation
        </Link>
      </Section>

      <Section id="faq" eyebrow="FAQ" title="Questions you should ask" tone="raised">
        <div className="max-w-3xl">
          <Faq />
        </div>
      </Section>

      <section aria-labelledby="cta-heading" className="py-20 sm:py-28">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <PreviewLabel>Early build</PreviewLabel>
          <h2 id="cta-heading" className="sw-title mt-4">
            Start with your own documents, a demo or a blank project.
          </h2>
          <p className="sw-lead mt-4 text-muted">It takes a few seconds, needs no account, and everything stays in your browser.</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/projects/new" className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}>
              Start Weaving
            </Link>
            <Link href="/demo" className={cn(buttonVariants({ size: "lg", variant: "secondary" }), "w-full sm:w-auto")}>
              Explore Live Demo
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
