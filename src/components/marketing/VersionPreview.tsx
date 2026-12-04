import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PreviewLabel } from "@/components/shared/PreviewLabel";
import { approvalRoute } from "./route";

/** The same request, before and after the policy revision, with the workflow it produces. Static: the working comparison is on the version history page. */
export function VersionPreview() {
  const amount = 750_000;
  const before = approvalRoute(amount, 1);
  const after = approvalRoute(amount, 2);
  const dropped = before.filter((b) => !after.some((a) => a.role === b.role));
  return (
    <div className="sw-frame" data-testid="version-preview">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <p className="text-sm font-medium">ProcurementPolicy: version 2 compared with version 1</p>
        <PreviewLabel>Illustration: synthetic policy</PreviewLabel>
      </div>
      <div className="grid gap-px bg-border md:grid-cols-2">
        <div className="space-y-3 bg-surface p-4 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Version 1</p>
          <p className="rounded-md bg-danger/10 px-3 py-2 text-sm">
            Purchase requests above <strong className="tabular">500,000</strong> require director approval.
          </p>
          <p className="text-xs text-muted">A request of 750,000 follows:</p>
          <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Route under version 1">
            {before.map((r, i) => (
              <li key={r.role} className="flex items-center gap-2">
                {i > 0 ? <span aria-hidden="true" className="text-muted">→</span> : null}
                <span className="rounded-md border border-border-strong bg-bg px-2.5 py-1">{r.role}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="space-y-3 bg-surface p-4 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Version 2</p>
          <p className="rounded-md bg-success-soft px-3 py-2 text-sm">
            Purchase requests above <strong className="tabular">1,000,000</strong> require director approval.
          </p>
          <p className="text-xs text-muted">The same request now follows:</p>
          <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Route under version 2">
            {before.map((r, i) => {
              const gone = dropped.some((d) => d.role === r.role);
              return (
                <li key={r.role} className="flex items-center gap-2">
                  {i > 0 ? <span aria-hidden="true" className="text-muted">→</span> : null}
                  <span className={gone ? "rounded-md border border-dashed border-border px-2.5 py-1 text-muted line-through" : "rounded-md border border-primary bg-primary-soft px-2.5 py-1 font-medium text-primary"}>
                    {r.role}
                    {gone ? <span className="sr-only"> (no longer required)</span> : null}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="text-xs">{after.length} approvals instead of {before.length}.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:px-6">
        <p className="max-w-xl text-sm text-muted">
          A revision never edits your application by itself. It becomes a candidate change with an impact analysis, and a person approves it before it is published.
        </p>
        <Link href="/history" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          Review changes on the version history page
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
