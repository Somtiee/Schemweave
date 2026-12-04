"use client";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight } from "lucide-react";
import { PreviewLabel } from "@/components/shared/PreviewLabel";
import { cn } from "@/lib/utils";
import { Shot } from "./Shot";

export interface ShowcaseTab {
  id: string;
  label: string;
  title: string;
  text: string;
  points: string[];
  route: string;
  image: string;
  alt: string;
}

/** Each image is a real screenshot of the running application on the synthetic procurement demo, see docs/DESIGN_REFERENCES.md. */
export const SHOWCASE: ShowcaseTab[] = [
  {
    id: "documents",
    label: "Document intelligence",
    title: "Read the documents you already have",
    text: "Spreadsheets, policies and forms are read in your browser. Search finds text inside every document, and any extracted item opens the exact cell, paragraph or page it came from.",
    points: ["Scanned PDFs are read with OCR, with a confidence for each line", "Old .xls and .doc files are read too", "Nothing is uploaded"],
    route: "/explorer",
    image: "/marketing/showcase-explorer.jpg",
    alt: "The document explorer showing search across imported files and a highlighted source",
  },
  {
    id: "schema",
    label: "Data modeling",
    title: "A data model you confirm, not one you have to trust",
    text: "Entities, fields, keys and relationships are proposed from your files. You review each one, and add rules such as fields that must be unique together.",
    points: ["Every entity and field keeps its source", "Rules combine several conditions with and, or and not", "Changes are checked before they are saved"],
    route: "/schema",
    image: "/marketing/showcase-schema.jpg",
    alt: "The schema workspace showing entities, fields and relationships",
  },
  {
    id: "workflow",
    label: "Visual workflows",
    title: "Approvals as a graph that actually runs",
    text: "Approval policies become states and transitions on a canvas. The same deterministic engine that draws the graph is the one that routes real requests.",
    points: ["Branches show the rule that decides them", "Undo, redo and automatic layout", "A list view for phones and keyboards"],
    route: "/workflow",
    image: "/marketing/showcase-workflow.jpg",
    alt: "The workflow designer showing an approval graph with branches",
  },
  {
    id: "studio",
    label: "Application studio",
    title: "Shape the application people will use",
    text: "Forms, tables, dashboards, roles and pages are generated from the model. Arrange page layouts by dragging blocks, then publish a version.",
    points: ["Saved layouts change the published application", "Desktop, tablet and phone previews", "No code to write"],
    route: "/studio",
    image: "/marketing/showcase-studio.jpg",
    alt: "The application studio with a page layout and preview",
  },
  {
    id: "simulation",
    label: "Simulation",
    title: "Try a request before anyone depends on it",
    text: "Generate scenarios from your records, run them on the real engine and read the trace step by step. Simulated data never mixes with operational records.",
    points: ["Boundary, missing and invalid values", "Compare two versions on the same request", "Every step names the rule that fired"],
    route: "/lab",
    image: "/marketing/showcase-lab.jpg",
    alt: "The simulation lab with generated scenarios and a step-by-step trace",
  },
  {
    id: "evolution",
    label: "Document evolution",
    title: "When a policy changes, review the effect first",
    text: "A revised document produces candidate changes with an impact analysis. Nothing reaches your application until a person approves it, and an earlier version can be published again.",
    points: ["Side-by-side differences", "Impact on records and running requests", "Local three-way merge of two edited configurations"],
    route: "/history",
    image: "/marketing/showcase-history.jpg",
    alt: "The version history page with a comparison of two versions",
  },
];

/** Tabs with real product screenshots. Arrow keys, Home and End move between tabs. */
export function ProductPreview() {
  const [active, setActive] = useState(0);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const tab = SHOWCASE[active] as ShowcaseTab;
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = SHOWCASE.length - 1;
    const next = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  };
  return (
    <div data-testid="product-preview">
      <div role="tablist" aria-label="Product areas" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-px sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {SHOWCASE.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`showcase-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls="showcase-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "min-h-11 shrink-0 rounded-md px-3.5 text-sm font-medium transition-colors",
              i === active ? "bg-primary text-primary-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="showcase-panel" aria-labelledby={`showcase-tab-${tab.id}`} className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)] lg:items-start">
        <div className="space-y-4">
          <h3 className="text-xl font-semibold leading-tight tracking-tight sm:text-2xl">{tab.title}</h3>
          <p className="text-muted">{tab.text}</p>
          <ul className="space-y-2 text-sm">
            {tab.points.map((p) => (
              <li key={p} className="flex gap-2">
                <span className="mt-2 h-1 w-3 shrink-0 bg-thread" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
          <Link href={tab.route} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
            Open it in the workspace
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div>
          <div className="sw-frame">
            <Shot key={tab.id} src={tab.image} alt={tab.alt} priority={active === 0} />
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            <PreviewLabel>Preview: screenshot</PreviewLabel>
            Real screenshot of the running application with synthetic procurement data.
          </p>
        </div>
      </div>
    </div>
  );
}
