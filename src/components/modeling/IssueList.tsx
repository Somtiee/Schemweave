"use client";
import Link from "next/link";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import type { GuardFinding } from "@/core/guard/findings";
import type { ValidationIssue } from "@/core/weavespec/validate";

const TONES = { error: "danger", warning: "warning", info: "info" } as const;

/** Where a finding's fix link goes. The id selects the element on the destination page. */
export function fixHref(f: GuardFinding): string | null {
  if (!f.fix || f.fix.kind !== "open") return null;
  const { page, id } = f.fix;
  if (page === "rules") return `/rules?focus=${encodeURIComponent(id)}`;
  if (page === "schema") return `/schema?focus=${encodeURIComponent(id)}`;
  if (page === "workflow") return `/workflow?workflow=${encodeURIComponent(id)}`;
  return `/trace?id=${encodeURIComponent(id)}`;
}

/** Issues in the shared format: severity, code, path and message. Message text comes from documents, so it is rendered as text. */
export function ValidationList({ issues, label }: { issues: ValidationIssue[]; label: string }) {
  if (issues.length === 0) return <p className="text-sm text-muted" data-testid="no-issues">No issues.</p>;
  return (
    <ul aria-label={label} className="space-y-2" data-testid="issue-list">
      {issues.map((i, k) => (
        <li key={`${i.code}-${i.path}-${k}`} className="flex flex-wrap items-start gap-2 text-sm" data-testid="issue">
          <Badge tone={TONES[i.severity]}>{i.severity}</Badge>
          <code className="font-mono text-xs">{i.code}</code>
          <code className="font-mono text-xs text-muted">{i.path}</code>
          <span className="min-w-0 flex-1">
            <UntrustedText value={i.message} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Findings with their suggested resolution and a link to where it can be done. */
export function FindingList({ findings, label }: { findings: GuardFinding[]; label: string }) {
  if (findings.length === 0) return null;
  return (
    <ul aria-label={label} className="space-y-3" data-testid="finding-list">
      {findings.map((f, k) => {
        const href = fixHref(f);
        return (
          <li key={`${f.issue.code}-${f.issue.path}-${k}`} className="rounded-lg border border-border bg-surface p-3 text-sm" data-testid="finding" data-code={f.issue.code}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={TONES[f.issue.severity]}>{f.issue.severity}</Badge>
              <code className="font-mono text-xs">{f.issue.code}</code>
              <code className="font-mono text-xs text-muted">{f.issue.path}</code>
            </div>
            <p className="mt-2">
              <UntrustedText value={f.issue.message} />
            </p>
            <p className="mt-1 text-muted">
              <strong className="text-fg">Suggestion:</strong> <UntrustedText value={f.suggestion} />
            </p>
            {href ? (
              <Link href={href} className="mt-2 inline-block text-sm text-primary underline underline-offset-2">
                Open it
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
