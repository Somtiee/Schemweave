"use client";
import { useCallback, useState } from "react";
import { History } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Table, Td, Th } from "@/components/ui/table";
import { valueToText, type RecordRow } from "@/core/app/records";
import type { Value } from "@/core/expression/evaluator";
import type { Entity } from "@/core/weavespec/schema";
import { useAsyncValue } from "@/lib/useAsyncValue";
import type { RecordRevisionRow } from "@/storage/db";
import { versionOf } from "@/storage/repositories/app";
import { listRecordHistory, previewRestore, restoreRecord, type RestorePreview } from "@/storage/repositories/recordHistory";
import type { Rt } from "./runtime";

const CHANGE_LABEL: Record<RecordRevisionRow["change"], string> = { created: "created", updated: "edited", deleted: "deleted", restored: "restored", workflow: "changed by its workflow", migrated: "changed by a model revision", imported: "imported" };

function changed(r: RecordRevisionRow): string[] {
  const keys = [...new Set([...Object.keys(r.before ?? {}), ...Object.keys(r.after ?? {})])];
  return keys.filter((k) => valueToText((r.before ?? {})[k] as Value) !== valueToText((r.after ?? {})[k] as Value));
}

/**
 * The value history of one record and, where allowed, restoring earlier values. A restoration is a new change that
 * is validated like an edit; it never removes history and never reverses a workflow decision.
 */
export function RecordHistory({ rt, entity, row, canRestore }: { rt: Rt; entity: Entity; row: RecordRow; canRestore: boolean }) {
  const loader = useCallback(async () => {
    const r = await listRecordHistory(rt.projectId, row.id);
    return r.ok ? r.value : [];
  }, [rt.projectId, row.id]);
  // Reload whenever the record changes: its version time, as a number.
  const history = useAsyncValue(loader, Date.parse(versionOf(row)) || 0);
  const list = history.value ?? [];
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [error, setError] = useState("");

  const open = async (rev: RecordRevisionRow) => {
    setError("");
    const p = await previewRestore(rt.doc, rt.projectId, rev.id);
    if (!p.ok || !p.value) return setError("The history entry could not be read. Nothing was changed.");
    setPreview(p.value);
  };
  const confirm = async () => {
    if (!preview) return;
    const out = await restoreRecord(rt.doc, rt.projectId, preview.revision.id, { actor: rt.role, expectedVersion: versionOf(row) });
    if (out.ok) {
      setPreview(null);
      rt.flash(`Restored the values of ${preview.revision.at.slice(0, 16).replace("T", " ")} UTC. The earlier history is kept.`);
      rt.reload();
    } else if (out.reason === "BLOCKED") setPreview({ ...preview, blocked: out.blocked });
    else setError(out.reason === "STORAGE" ? "The record could not be restored. Nothing was changed." : out.message);
  };

  return (
    <section aria-labelledby="record-history" className="space-y-2" data-testid="record-history">
      <h3 id="record-history" className="flex items-center gap-2 text-base font-semibold"><History className="h-4 w-4" aria-hidden="true" />Value history</h3>
      {list.length === 0 ? <p className="text-sm text-muted">No change is recorded yet. Changes made from now on are listed here.</p> : null}
      <ol className="space-y-1 text-sm">
        {[...list].reverse().map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2" data-testid="history-entry" data-change={r.change}>
            <Badge>{CHANGE_LABEL[r.change]}</Badge>
            <span className="text-xs text-muted">{r.at.slice(0, 16).replace("T", " ")} UTC by <UntrustedText value={r.actor} /></span>
            {changed(r).length > 0 ? <span className="text-xs"><UntrustedText value={changed(r).join(", ")} /></span> : null}
            {r.restoredFrom ? <span className="text-xs text-muted">(restored an earlier entry)</span> : null}
            {canRestore && r.after && i > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => void open(r)} data-testid="history-restore">Restore these values</Button>
            ) : null}
          </li>
        ))}
      </ol>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {preview ? (
        <Modal open onClose={() => setPreview(null)} label="Restore earlier values">
          <div className="space-y-3" data-testid="restore-dialog">
            <h2 className="text-lg font-semibold">Restore the values of {preview.revision.at.slice(0, 16).replace("T", " ")} UTC?</h2>
            <p className="text-sm">The record gets these values again as a new change. Its earlier history stays as it is, and nothing outside this record is changed or reversed.</p>
            {preview.changes.length === 0 ? <p className="text-sm text-muted">The record already has these values.</p> : (
              <div className="max-w-full overflow-x-auto">
                <Table caption={`Values of ${entity.name} now and after restoring`}>
                  <thead><tr><Th>Field</Th><Th>Now</Th><Th>Restored</Th></tr></thead>
                  <tbody data-testid="restore-changes">
                    {preview.changes.map((c) => (
                      <tr key={c.field}><Td><UntrustedText value={c.field} /></Td><Td><UntrustedText value={c.current} /></Td><Td><UntrustedText value={c.restored} /></Td></tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
            {preview.dependents ? <p className="text-sm" data-testid="restore-dependents">Other records point at this one: <UntrustedText value={preview.dependents} />. A change to its key is refused while they do.</p> : null}
            {preview.blocked.length > 0 ? (
              <ul role="alert" className="list-inside list-disc text-sm text-danger" data-testid="restore-blocked">
                {preview.blocked.map((b, i) => <li key={i}><UntrustedText value={b.message} /></li>)}
              </ul>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button>
              <Button onClick={() => void confirm()} disabled={preview.blocked.length > 0 || preview.changes.length === 0} data-testid="restore-confirm">Restore</Button>
            </div>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
