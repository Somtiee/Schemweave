"use client";
import { useMemo, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { analyzeImpact, type Classification } from "@/core/sync/impact";
import { diffSpecs } from "@/core/sync/specDiff";
import { SpecChangeList } from "./DiffView";
import { reportStorageError } from "@/lib/storage-errors";
import { rollbackToVersion } from "@/storage/repositories/sync";
import type { SyncState, VersionView } from "./useSync";

const TONE: Record<Classification, "neutral" | "success" | "info" | "warning" | "danger"> = { none: "neutral", additive: "success", compatible: "info", potentiallyBreaking: "warning", unsupported: "danger" };
const LABEL: Record<Classification, string> = { none: "no change", additive: "additive", compatible: "compatible", potentiallyBreaking: "potentially breaking", unsupported: "unsupported" };

/** Immutable configuration history: what each version changed, what a rollback would meet, and the rollback itself. */
export function VersionsPanel({ s }: { s: SyncState }) {
  const draft = s.m.doc;
  const [target, setTarget] = useState<VersionView | null>(null);
  const [acknowledge, setAcknowledge] = useState(false);
  const [restoreDraft, setRestoreDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const versions = s.versions;
  const newest = versions[0];
  const active = versions.find((v) => v.active) ?? newest;
  const unpublished = useMemo(() => (draft && newest?.doc ? diffSpecs(newest.doc, draft).changes : null), [draft, newest]);
  const impact = useMemo(() => (target?.doc && active?.doc ? analyzeImpact(active.doc, target.doc, s.data) : null), [target, active, s.data]);
  const unsupported = impact?.items.filter((i) => i.classification === "unsupported") ?? [];
  const breaking = impact?.items.filter((i) => i.classification === "potentiallyBreaking") ?? [];

  const confirm = async () => {
    if (!target || !s.projectId) return;
    setBusy(true);
    setError("");
    const out = await rollbackToVersion(s.projectId, target.row.id, { acknowledge, restoreDraft });
    setBusy(false);
    if (out.ok) {
      setMessage(`Version ${target.row.versionNumber} is published again as version ${out.version.versionNumber} and is now the active version. Records, running requests and audit events were not changed.`);
      setTarget(null);
      setAcknowledge(false);
      setRestoreDraft(false);
      s.reload();
    } else {
      if (out.reason === "STORAGE") reportStorageError(out.error);
      setError(out.message);
    }
  };

  return (
    <div className="space-y-6" data-testid="versions-panel">
      <section aria-labelledby="dr-heading" className="space-y-2">
        <h3 id="dr-heading" className="text-base font-semibold">The draft against the newest version</h3>
        {!newest ? <p className="text-sm text-muted" data-testid="no-versions-yet">No version is published yet.</p> : unpublished === null ? <p className="text-sm text-muted">The draft has errors that stop it from loading.</p> : (
          <>
            <p className="text-sm" data-testid="draft-diff-summary">{unpublished.length === 0 ? `The draft is the same as version ${newest.row.versionNumber}.` : `${unpublished.length} unpublished change${unpublished.length === 1 ? "" : "s"} since version ${newest.row.versionNumber}.`}</p>
            {unpublished.length > 0 ? <details><summary className="cursor-pointer text-sm text-primary">Show the changes</summary><div className="mt-2"><SpecChangeList changes={unpublished} testId="draft-changes" /></div></details> : null}
          </>
        )}
      </section>

      <section aria-labelledby="vh-heading" className="space-y-3">
        <h3 id="vh-heading" className="text-base font-semibold">Version history</h3>
        <p className="text-sm text-muted">Every published version is kept as it was published and can be neither changed nor deleted. A rollback publishes an earlier configuration again as a new version.</p>
        {versions.length === 0 ? null : (
          <Table caption="Published versions, newest first">
            <thead><tr><Th>Version</Th><Th>Published (UTC)</Th><Th>Summary</Th><Th>Change</Th><Th>Actions</Th></tr></thead>
            <tbody data-testid="version-history">
              {versions.map((v, i) => {
                const before = versions[i + 1];
                const diff = v.doc && before?.doc ? diffSpecs(before.doc, v.doc).changes : null;
                return (
                  <tr key={v.row.id} data-testid="history-row" data-version={v.row.versionNumber}>
                    <Td className="font-medium tabular-nums">{v.row.versionNumber} {v.active ? <Badge tone="success">active</Badge> : null}</Td>
                    <Td className="whitespace-nowrap text-xs text-muted">{v.row.createdAt.slice(0, 16).replace("T", " ")}</Td>
                    <Td className="min-w-48">
                      <UntrustedText value={v.row.changeSummary} />
                      {v.note?.kind === "rollback" ? <p className="text-xs text-muted" data-testid="rollback-mark">Rollback to version {v.note.rolledBackTo}</p> : null}
                      <p className="font-mono text-xs text-muted">{v.row.contentHash.slice(0, 12)}…</p>
                    </Td>
                    <Td className="min-w-40">
                      {v.note ? <Badge tone={TONE[v.note.classification as Classification] ?? "neutral"}>{LABEL[v.note.classification as Classification] ?? v.note.classification}</Badge> : <span className="text-xs text-muted">first version</span>}
                      {diff ? <details className="mt-1"><summary className="cursor-pointer text-xs text-primary">{diff.length} change{diff.length === 1 ? "" : "s"} since version {before?.row.versionNumber}</summary><div className="mt-1"><SpecChangeList changes={diff} testId="version-changes" /></div></details> : null}
                    </Td>
                    <Td>
                      <Button size="sm" variant="secondary" disabled={v.active || busy} onClick={() => { setTarget(v); setAcknowledge(false); setRestoreDraft(false); setError(""); setMessage(""); }} data-testid={`rollback-${v.row.versionNumber}`}>
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Roll back to this
                      </Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {message ? <p role="status" className="text-sm" data-testid="rollback-result">{message}</p> : null}
      </section>

      {target && active ? (
        <section aria-labelledby="rb-heading" className="space-y-3 rounded-lg border border-border-strong bg-surface p-4" data-testid="rollback-panel">
          <h3 id="rb-heading" className="flex items-center gap-2 text-base font-semibold"><History className="h-4 w-4" aria-hidden="true" />Roll back to version {target.row.versionNumber}</h3>
          <p className="rounded-md border border-border bg-surface-2 p-3 text-sm" role="note" data-testid="rollback-notice">
            A rollback restores the configuration only: the model, rules, workflows and application settings of version {target.row.versionNumber}. It does <strong>not</strong> reverse anything that was decided or completed under the later configuration. Records, running requests and audit events stay exactly as they are, and requests already completed stay completed.
          </p>
          {impact && impact.items.length > 0 ? (
            <ul className="space-y-2" data-testid="rollback-items">
              {impact.items.map((i) => (
                <li key={i.id} className="text-sm" data-class={i.classification}>
                  <Badge tone={TONE[i.classification]}>{LABEL[i.classification]}</Badge> <UntrustedText value={i.title} /> <span className="text-muted"><UntrustedText value={i.detail} /></span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">Version {target.row.versionNumber} fits everything that exists.</p>}
          {unsupported.length > 0 ? (
            <p role="alert" className="text-sm text-danger" data-testid="rollback-blocked">The rollback is blocked: {unsupported.length} item{unsupported.length === 1 ? "" : "s"} cannot be migrated safely. Nothing was changed. Publish a new version that fixes them instead.</p>
          ) : (
            <>
              {breaking.length > 0 ? (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={acknowledge} onChange={(e) => setAcknowledge(e.target.checked)} data-testid="rollback-ack" />
                  I understand that {breaking.length} item{breaking.length === 1 ? "" : "s"} above may not fit existing records or running requests.
                </label>
              ) : null}
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={restoreDraft} onChange={(e) => setRestoreDraft(e.target.checked)} data-testid="rollback-restore-draft" />
                Also replace the draft with this version. This discards unpublished changes in the draft.
              </label>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void confirm()} disabled={busy || (breaking.length > 0 && !acknowledge)} data-testid="confirm-rollback">Roll back and activate</Button>
                <Button variant="secondary" onClick={() => setTarget(null)} disabled={busy}>Cancel</Button>
              </div>
            </>
          )}
          {error ? <p role="alert" className="text-sm text-danger" data-testid="rollback-error"><UntrustedText value={error} /></p> : null}
        </section>
      ) : null}
    </div>
  );
}
