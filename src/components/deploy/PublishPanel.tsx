"use client";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { ValidationList } from "@/components/modeling/IssueList";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { useDraft } from "@/components/workspace/useDraft";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { preflight } from "@/core/deploy/preflight";
import type { ValidationIssue } from "@/core/weavespec/validate";
import { downloadText } from "@/lib/download";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { activateVersion, exportVersionPackage, listVersions } from "@/storage/repositories/deploy";
import { publishDraft } from "@/storage/repositories/flow";

const ICON = {
  pass: <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />,
  warn: <TriangleAlert className="h-4 w-4 text-warning" aria-hidden="true" />,
  fail: <CircleAlert className="h-4 w-4 text-danger" aria-hidden="true" />,
} as const;
const WORD = { pass: "passed", warn: "warnings", fail: "blocks publication" } as const;

/** WeaveDeploy: checks, publication, versions, activation and the portable export. Everything stays in this browser. */
export function PublishPanel() {
  const draft = useDraft();
  const { activeProject, reload } = useWorkspace();
  const projectId = activeProject?.id ?? null;
  const [tick, setTick] = useState(0);
  const [summary, setSummary] = useState("");
  const [message, setMessage] = useState("");
  const [blocking, setBlocking] = useState<ValidationIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [needsAck, setNeedsAck] = useState(false);
  const [ack, setAck] = useState(false);

  const loader = useCallback(async () => {
    if (!projectId) return [];
    const r = await listVersions(projectId);
    if (!r.ok) {
      reportStorageError(r.error);
      return [];
    }
    return r.value;
  }, [projectId]);
  const versions = useAsyncValue(loader, tick);
  const checks = useMemo(() => (draft.document ? preflight(draft.document) : null), [draft.document]);

  if (draft.loading || !versions.loaded) return <LoadingState />;
  if (!projectId) return null;
  const list = versions.value ?? [];
  const publish = async () => {
    setBusy(true);
    const out = await publishDraft(projectId, summary, ack ? { acknowledgeBreaking: true } : {});
    setBusy(false);
    if (out.ok) {
      setSummary("");
      setBlocking([]);
      setNeedsAck(false);
      setAck(false);
      setMessage(`Published version ${out.version.versionNumber}${out.impact && out.impact.classification !== "none" ? ` (${out.impact.classification === "potentiallyBreaking" ? "potentially breaking" : out.impact.classification} against the version before)` : ""}. It is stored in this browser. Activate it to make the application route run it.`);
      setTick((t) => t + 1);
      reload();
    } else {
      if (out.reason === "STORAGE") reportStorageError(out.error);
      setNeedsAck(out.reason === "NEEDS_ACKNOWLEDGEMENT");
      setBlocking(out.reason === "STORAGE" ? [] : out.issues);
      setMessage(out.message);
    }
  };
  const activate = async (id: string, n: number) => {
    const out = await activateVersion(projectId, id);
    if (out.ok) {
      setMessage(out.already ? `Version ${n} is already active.` : `Version ${n} is now the active version. The application route runs it.`);
      setTick((t) => t + 1);
    } else {
      if (out.error) reportStorageError(out.error);
      setMessage(out.message);
    }
  };

  return (
    <div className="space-y-8" data-testid="publish-panel">
      <section aria-labelledby="pf-heading" className="space-y-3">
        <h2 id="pf-heading" className="text-lg font-semibold tracking-tight">
          Checks before publishing
        </h2>
        {!checks ? (
          <p className="text-sm text-danger" role="alert">The draft has errors that stop it loading, so it cannot be checked. Open the validation center.</p>
        ) : (
          <>
            <ul className="space-y-2" data-testid="preflight">
              {checks.checks.map((c) => (
                <li key={c.id} className="rounded-lg border border-border bg-surface p-3" data-testid="preflight-check" data-check={c.id} data-status={c.status}>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {ICON[c.status]} {c.label}
                    <Badge tone={c.status === "pass" ? "success" : c.status === "warn" ? "warning" : "danger"}>{WORD[c.status]}</Badge>
                  </p>
                  <p className="mt-1 text-xs text-muted">{c.detail}</p>
                  {c.issues.length > 0 ? (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-sm text-primary">Show the {c.issues.length} issue{c.issues.length === 1 ? "" : "s"}</summary>
                      <div className="mt-2">
                        <ValidationList issues={c.issues} label={`Issues: ${c.label}`} />
                      </div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="text-sm" data-testid="preflight-summary">
              {checks.ok ? `The draft can be published${checks.warnings > 0 ? ` (${checks.warnings} warning${checks.warnings === 1 ? "" : "s"} do not block)` : ""}.` : `${checks.errors} error${checks.errors === 1 ? "" : "s"} must be fixed before publishing.`}
            </p>
          </>
        )}
      </section>

      <section aria-labelledby="pub-heading" className="space-y-3">
        <h2 id="pub-heading" className="text-lg font-semibold tracking-tight">
          Publish a version
        </h2>
        <p className="text-sm text-muted">Publishing freezes a copy of the whole configuration (model, rules, workflows, forms, pages and roles) with a content hash. It can never be changed. Records are not part of a version: they belong to the project and every version uses them.</p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void publish();
          }}
        >
          <Field label="Change summary (1 to 500 characters)" className="min-w-72 flex-1">
            <Input value={summary} maxLength={600} onChange={(e) => setSummary(e.target.value)} data-testid="publish-summary" />
          </Field>
          <Button type="submit" disabled={busy || (checks !== null && !checks.ok) || (needsAck && !ack)} data-testid="publish">
            Publish
          </Button>
        </form>
        {needsAck ? (
          <label className="flex items-start gap-2 rounded-md border border-border bg-surface-2 p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="publish-ack" />
            <span>I understand that the changes listed below may not fit existing records or running requests, and I want to publish anyway. Records are never deleted by publishing.</span>
          </label>
        ) : null}
        <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="publish-message">
          {message}
        </p>
        {blocking.length > 0 ? <ValidationList issues={blocking} label="Issues that blocked publication" /> : null}
      </section>

      <section aria-labelledby="ver-heading" className="space-y-3">
        <h2 id="ver-heading" className="text-lg font-semibold tracking-tight">
          Published versions
        </h2>
        {list.length === 0 ? (
          <p className="text-sm text-muted" data-testid="no-versions">
            No version is published yet. Until one is, the application route runs the draft as a preview.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table caption="Published versions, newest first">
              <thead>
                <tr>
                  <Th>Version</Th>
                  <Th>Published (UTC)</Th>
                  <Th>Summary</Th>
                  <Th>Content hash</Th>
                  <Th>Use</Th>
                </tr>
              </thead>
              <tbody data-testid="version-rows">
                {list.map(({ row, active }) => (
                  <tr key={row.id} data-testid="version-row" data-active={active ? "yes" : "no"}>
                    <Td className="font-medium tabular-nums">
                      {row.versionNumber} {active ? <Badge tone="success" data-testid="active-badge">active</Badge> : null}
                    </Td>
                    <Td className="whitespace-nowrap text-xs text-muted">{row.createdAt.slice(0, 16).replace("T", " ")}</Td>
                    <Td>
                      <UntrustedText value={row.changeSummary} />
                    </Td>
                    <Td className="font-mono text-xs">{row.contentHash.slice(0, 16)}…</Td>
                    <Td>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" disabled={active} onClick={() => void activate(row.id, row.versionNumber)} data-testid="activate">
                          Activate
                        </Button>
                        <Link href={`/runtime?version=${row.versionNumber}`} className="inline-flex min-h-9 items-center rounded-md border border-border-strong px-3 text-sm" data-testid="open-version">
                          Open
                        </Link>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void exportVersionPackage(row).then((r) => {
                              if (r.ok) {
                                downloadText(r.fileName, r.text);
                                setMessage(`Downloaded ${r.fileName}. It holds the configuration of version ${row.versionNumber} only, without records.`);
                              } else setMessage(r.message);
                            })
                          }
                          data-testid="export-version"
                        >
                          Export
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </section>

      <section aria-labelledby="where-heading" className="space-y-2 rounded-lg border border-border bg-surface-2 p-4" data-testid="local-notice">
        <h2 id="where-heading" className="text-lg font-semibold tracking-tight">
          Where the application lives
        </h2>
        <ul className="list-inside list-disc space-y-1 text-sm">
          <li>
            The application runs at <Link href="/runtime" className="font-mono text-primary underline underline-offset-2" data-testid="app-route">/runtime</Link> in this browser. It runs the active version, or the newest one when none is active.
          </li>
          <li>The application and its records are stored in this browser only. Another browser, another device or another person sees nothing unless you deliberately move the data: export the version here, export the records as CSV in the application, or use the data export.</li>
          <li>There is no share link. A link to this address would open an empty application on another computer.</li>
        </ul>
        <p className="text-sm" data-testid="deferred-hosting">
          <Badge tone="neutral">Deferred</Badge> Hosted publishing for several people needs real sign-in, server-side permission checks, separate data per customer and database security rules. None of that is built, so it is not offered. The roles in the application are a local simulation.
        </p>
      </section>
    </div>
  );
}
