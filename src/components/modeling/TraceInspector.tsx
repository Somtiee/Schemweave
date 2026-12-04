"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { explorerHref } from "@/components/explorer/DocumentExplorer";
import { listElements, traceElement, type ElementKind, type ElementRef, type TraceEntry } from "@/core/trace/resolve";
import { contributions, documentsContributing } from "@/core/schema/links";
import { useModeling } from "./useModeling";

const KIND_LABEL: Record<ElementKind, string> = { entity: "Entity", field: "Field", relationship: "Relationship", rule: "Rule" };

function Entry({ e, all }: { e: TraceEntry; all: TraceEntry[] }) {
  const refs = all.filter((x) => x.revision !== "unresolved").map((x) => ({ revisionId: x.reference.documentRevisionId, location: x.reference.location }));
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-3 text-sm" data-testid="trace-entry">
      <div className="flex flex-wrap items-center gap-2">
        {e.revision === "unresolved" ? <Badge tone="danger">unresolved</Badge> : <Badge tone="success">document found</Badge>}
        <strong>
          <UntrustedText value={e.fileName ?? "unknown document"} />
        </strong>
        <span className="text-muted">{e.sourceKind}</span>
        {e.revision !== "unresolved" ? (
          <Link href={explorerHref(e.reference.documentRevisionId, e.reference.location, refs)} className="ml-auto text-sm font-medium text-primary underline underline-offset-2" data-testid="open-source">
            Show in the document
          </Link>
        ) : null}
      </div>
      <p className="font-mono text-xs">
        <UntrustedText value={e.reference.location} />
      </p>
      <p className="font-mono text-xs text-muted">revision {e.reference.documentRevisionId}</p>
      {e.excerpt.state === "ok" ? (
        <blockquote className="whitespace-pre-wrap border-l-2 border-primary pl-3" data-testid="trace-excerpt">
          <UntrustedText value={e.excerpt.text} />
          {e.excerpt.truncated ? <span className="ml-1 text-xs text-muted">(truncated to 500 characters)</span> : null}
        </blockquote>
      ) : (
        <p className="text-muted" data-testid="trace-excerpt-unavailable">
          {e.revision === "unresolved" ? "The document revision this reference names does not exist in this project. The reference is kept as it is." : "excerpt unavailable"}
        </p>
      )}
    </li>
  );
}

/**
 * The source inspector. Select an entity, field, relationship or rule to see every source it came from: the
 * document, the location, the text found there, how it was extracted, its review status and where it is used.
 */
export function TraceInspector() {
  const m = useModeling();
  const params = useSearchParams();
  const focus = params.get("id");
  const [picked, setPicked] = useState<ElementRef | null>(null);
  const [filter, setFilter] = useState("");
  const doc = m.doc;

  const elements = useMemo(() => (doc ? listElements(doc) : []), [doc]);
  if (m.loading || !doc) return <LoadingState />;

  const fromLink = focus ? elements.find((e) => e.id === focus) : undefined;
  const selected: ElementRef | null = picked ?? (fromLink ? { kind: fromLink.kind, id: fromLink.id } : null);
  const detail = selected ? traceElement(doc, m.trace, selected) : null;
  const list = elements.filter((e) => filter.trim() === "" || e.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const groups = [...new Set(list.map((e) => e.group))];
  const contrib = contributions(doc);

  if (elements.length === 0) {
    return (
      <EmptyState title="Nothing to trace yet">
        <p>Accept entities from the schema designer or extract rules from your documents. Each element you create from a document records where it came from.</p>
        <Link href="/schema" className="text-primary underline underline-offset-2">
          Go to the schema designer
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-6" data-testid="trace-inspector">
      <section aria-labelledby="contrib-h" className="space-y-2" data-testid="contributions">
        <h3 id="contrib-h" className="text-base font-semibold">
          Documents behind this specification ({documentsContributing(contrib)} of {contrib.length} contribute)
        </h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">What each document contributes</caption>
            <thead>
              <tr className="border-b border-border text-xs uppercase text-muted">
                <th scope="col" className="px-3 py-2">Document</th>
                <th scope="col" className="px-3 py-2">Entities</th>
                <th scope="col" className="px-3 py-2">Fields</th>
                <th scope="col" className="px-3 py-2">Relationships</th>
                <th scope="col" className="px-3 py-2">Rules</th>
                <th scope="col" className="px-3 py-2">Forms</th>
              </tr>
            </thead>
            <tbody>
              {contrib.map((c) => (
                <tr key={c.revisionId} className="border-b border-border" data-testid="contribution-row">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    <UntrustedText value={c.fileName} />
                  </th>
                  <td className="px-3 py-2 tabular-nums">{c.entities}</td>
                  <td className="px-3 py-2 tabular-nums">{c.fields}</td>
                  <td className="px-3 py-2 tabular-nums">{c.relationships}</td>
                  <td className="px-3 py-2 tabular-nums">{c.rules}</td>
                  <td className="px-3 py-2 tabular-nums">{c.forms}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <nav aria-label="Elements with sources" className="space-y-3">
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter elements" aria-label="Filter elements" />
          <div className="max-h-[32rem] space-y-4 overflow-y-auto pr-1">
            {groups.map((g) => (
              <div key={g}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{g}</h4>
                <ul className="mt-1 space-y-1">
                  {list
                    .filter((e) => e.group === g)
                    .map((e) => (
                      <li key={`${e.kind}-${e.id}`}>
                        <button
                          type="button"
                          onClick={() => setPicked({ kind: e.kind, id: e.id })}
                          aria-pressed={selected?.id === e.id}
                          className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-left text-sm ${selected?.id === e.id ? "border-primary bg-primary-soft" : "border-border bg-surface hover:bg-surface-2"}`}
                          data-testid="trace-item"
                        >
                          <span className="min-w-0 truncate">
                            <UntrustedText value={e.name} />
                          </span>
                          <span className={`shrink-0 text-xs ${e.sources === 0 ? "text-muted" : "text-primary"}`}>{e.sources === 0 ? "no source" : `${e.sources} source${e.sources === 1 ? "" : "s"}`}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <section aria-label="Source details" className="space-y-4" data-testid="trace-detail">
          {!detail ? (
            <p className="text-sm text-muted">Select an element to see where it came from.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{KIND_LABEL[detail.element.kind]}</Badge>
                <h3 className="text-lg font-semibold">
                  <UntrustedText value={detail.element.name} />
                </h3>
              </div>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div>
                  <dt className="inline text-muted">Extraction method: </dt>
                  <dd className="inline font-medium">
                    <UntrustedText value={detail.extractionMethod} />
                  </dd>
                </div>
                <div>
                  <dt className="inline text-muted">Review status: </dt>
                  <dd className="inline font-medium" data-testid="trace-status">{detail.reviewStatus}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="inline text-muted">Associated entities: </dt>
                  <dd className="inline font-medium">{detail.entities.length === 0 ? "none" : detail.entities.map((e) => e.name).join(", ")}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="inline text-muted">Workflow references: </dt>
                  <dd className="inline font-medium" data-testid="trace-workflows">
                    {detail.workflowRefs.length === 0 ? "none (no workflow state or transition refers to it)" : detail.workflowRefs.map((w) => `${w.workflowName}: ${w.kind} ${w.label}`).join("; ")}
                  </dd>
                </div>
              </dl>
              {detail.element.kind === "rule" ? (
                <p className="text-sm">
                  <Link href={`/rules?focus=${encodeURIComponent(detail.element.id)}`} className="text-primary underline underline-offset-2">
                    Open this rule in the review center
                  </Link>
                </p>
              ) : null}
              {detail.sourceText ? (
                <div>
                  <h4 className="text-sm font-semibold">Original statement</h4>
                  <blockquote className="mt-1 border-l-2 border-primary pl-3 text-sm">
                    <UntrustedText value={detail.sourceText} />
                  </blockquote>
                </div>
              ) : null}
              {detail.confidence ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">Confidence {detail.confidence.score.toFixed(2)} and its evidence</summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {detail.confidence.evidence.map((e, i) => (
                      <li key={i}>
                        <span className="font-mono text-xs">{e.weight >= 0 ? "+" : ""}{e.weight.toFixed(2)}</span> {e.signal}: <UntrustedText value={e.matched} />
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div>
                <h4 className="text-sm font-semibold">Sources ({detail.entries.length})</h4>
                {detail.entries.length === 0 ? (
                  <p className="mt-1 text-sm text-muted" data-testid="no-source">no source recorded</p>
                ) : (
                  <ul className="mt-2 space-y-3">
                    {detail.entries.map((e, i) => (
                      <Entry key={`${e.reference.documentRevisionId}-${e.reference.location}-${i}`} e={e} all={detail.entries} />
                    ))}
                  </ul>
                )}
              </div>
              {detail.history.length > 0 ? (
                <div>
                  <h4 className="text-sm font-semibold">History</h4>
                  <ol className="mt-1 space-y-1 text-sm" data-testid="trace-history">
                    {detail.history.map((h, i) => (
                      <li key={i}>
                        <span className="font-mono text-xs text-muted">{h.at.slice(0, 19).replace("T", " ")}</span> <strong>{h.change}</strong> by {h.actor}
                        {h.previousExpression ? <> (was <code className="font-mono text-xs">{h.previousExpression}</code>)</> : null}
                        {h.note ? <span className="text-muted">: <UntrustedText value={h.note} /></span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
