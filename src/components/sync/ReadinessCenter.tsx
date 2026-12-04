"use client";
import Link from "next/link";
import { useMemo } from "react";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { assessReadiness, type PendingRevision, type Readiness, type ReadinessCategory } from "@/core/sync/readiness";
import { buildProposal, evaluateProposal } from "@/core/sync/proposal";
import { useSync } from "./useSync";

const ICON = {
  pass: <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />,
  warn: <TriangleAlert className="h-4 w-4 text-warning" aria-hidden="true" />,
  fail: <CircleAlert className="h-4 w-4 text-danger" aria-hidden="true" />,
} as const;
const WORD = { pass: "passed", warn: "warnings", fail: "blocks publication" } as const;

function Category({ c }: { c: ReadinessCategory }) {
  return (
    <li className="rounded-lg border border-border bg-surface p-3" data-testid="readiness-category" data-category={c.id} data-status={c.status}>
      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
        {ICON[c.status]} {c.label}
        <Badge tone={c.status === "pass" ? "success" : c.status === "warn" ? "warning" : "danger"}>{WORD[c.status]}</Badge>
      </p>
      <p className="mt-1 text-xs text-muted">{c.question}</p>
      {c.items.length > 0 ? (
        <ul className="mt-2 space-y-2">
          {c.items.map((i) => (
            <li key={i.id} className="space-y-1 rounded-md border border-border bg-surface-2 p-2 text-sm" data-testid="readiness-item" data-severity={i.severity} data-code={i.code}>
              <p className="flex flex-wrap items-center gap-2">
                <Badge tone={i.severity === "error" ? "danger" : i.severity === "warning" ? "warning" : "neutral"}>{i.severity === "error" ? "blocks publication" : i.severity}</Badge>
                <span className="font-mono text-xs">{i.code}</span>
              </p>
              <p><UntrustedText value={i.message} /></p>
              <p className="text-xs text-muted"><strong>How to resolve:</strong> <UntrustedText value={i.resolution} /></p>
              <p className="text-xs"><Link href={i.href} className="text-primary underline underline-offset-2" data-testid="readiness-link">{i.hrefLabel}</Link></p>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The one place that answers "can this application be published?": ten categories, blocking errors apart from warnings. */
export function ReadinessCenter() {
  const s = useSync();
  const readiness = useMemo<Readiness | null>(() => {
    const doc = s.m.doc;
    if (!doc || !s.loaded) return null;
    const stored = new Set(s.m.sources.filter((x) => x.document).map((x) => x.revisionId));
    const now = new Date().toISOString();
    const pending: PendingRevision[] = [];
    for (const d of s.docs.filter((x) => x.pending)) {
      const oldSrc = s.m.sources.find((x) => x.revisionId === d.adoptedRevisionId);
      const newSrc = s.m.sources.find((x) => x.revisionId === d.latestRevisionId);
      if (!oldSrc?.document || !newSrc?.document) {
        pending.push({ importedDocumentId: d.importedDocumentId, fileName: d.fileName, changes: 0, blocking: 0 });
        continue;
      }
      const proposal = buildProposal({ base: doc, importedDocumentId: d.importedDocumentId, oldSide: { revisionId: oldSrc.revisionId, fileName: oldSrc.fileName, document: oldSrc.document }, newSide: { revisionId: newSrc.revisionId, fileName: newSrc.fileName, document: newSrc.document }, now });
      const accept = { rules: Object.fromEntries(proposal.rules.filter((r) => r.kind !== "unchanged").map((r) => [r.id, { accept: true, acknowledgeCritical: true }])), schema: Object.fromEntries(proposal.schema.map((c) => [c.id, true])) };
      const ev = evaluateProposal(doc, proposal, accept, {}, s.data, { actor: "user", now });
      pending.push({ importedDocumentId: d.importedDocumentId, fileName: d.fileName, changes: proposal.rules.filter((r) => r.kind !== "unchanged").length + proposal.schema.filter((c) => !c.informational).length, blocking: ev.impact.blocking.length + ev.impact.newErrors.length });
    }
    const newest = s.versions[0];
    return assessReadiness(doc, { storedRevisionIds: stored, pending, data: s.data, ...(newest?.doc ? { previous: { versionNumber: newest.row.versionNumber, doc: newest.doc } } : {}) });
  }, [s.m.doc, s.m.sources, s.docs, s.data, s.versions, s.loaded]);

  if (!s.loaded) return <LoadingState />;
  if (!readiness) return null;
  return (
    <section aria-labelledby="rd-heading" className="space-y-3" data-testid="readiness">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="rd-heading" className="text-lg font-semibold tracking-tight">Readiness center</h2>
        <Badge tone={readiness.ready ? "success" : "danger"} data-testid="readiness-status">{readiness.ready ? "Ready to publish" : `${readiness.blocking} blocking error${readiness.blocking === 1 ? "" : "s"}`}</Badge>
        <Badge tone={readiness.warnings === 0 ? "neutral" : "warning"} data-testid="readiness-warnings">{readiness.warnings} warning{readiness.warnings === 1 ? "" : "s"}</Badge>
      </div>
      <p className="text-sm text-muted">Errors block publication. Warnings never do, but each says what to check. Every finding names the page where it is fixed.</p>
      <ul className="grid gap-3 lg:grid-cols-2" aria-label="Readiness checks">
        {readiness.categories.map((c) => <Category key={c.id} c={c} />)}
      </ul>
    </section>
  );
}
