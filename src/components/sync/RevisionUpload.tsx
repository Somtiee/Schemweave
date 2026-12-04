"use client";
import { useMemo, useState, type ChangeEvent } from "react";
import { CircleAlert, CircleCheck, Upload } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import type { FusionDocument } from "@/core/fusion/types";
import { MAX_FILE_BYTES } from "@/core/fusion/limits";
import { CODES } from "@/core/registry/codes";
import { diffDocuments } from "@/core/sync/docdiff";
import { matchRevision, type MatchResult, type StoredDocument } from "@/core/sync/match";
import { importInWorker } from "@/lib/fusion/importClient";
import { commitImport } from "@/storage/repositories/documents";
import type { SyncState } from "./useSync";

interface Picked {
  fileName: string;
  fusion: FusionDocument;
  bytes: Uint8Array;
  match: MatchResult;
}

/** Upload a revised file. It is read and compared first; nothing is stored until the person confirms which document it revises. */
export function RevisionUpload({ s }: { s: SyncState }) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState("");

  const stored = useMemo<StoredDocument[]>(
    () =>
      s.docs.map((d) => ({
        importedDocumentId: d.importedDocumentId,
        fileName: d.fileName,
        fileType: d.fileType,
        revisions: d.revisions.map((r) => ({ id: r.id, contentHash: r.contentHash, structureFingerprint: r.structureFingerprint })),
        latest: s.m.sources.find((x) => x.revisionId === d.latestRevisionId)?.document ?? null,
      })),
    [s.docs, s.m.sources],
  );

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setMessage("");
    setFailed("");
    setPicked(null);
    if (!file || !s.projectId) return;
    if (file.size > MAX_FILE_BYTES) return setFailed("The file is larger than 25 MB. Nothing was read.");
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const out = await importInWorker(file.name, bytes, {});
      if (!out.ok) return setFailed(out.issues[0]?.message ?? "The file could not be read.");
      const match = matchRevision(out.document, stored);
      setPicked({ fileName: file.name, fusion: out.document, bytes, match });
      setChoice(match.kind === "match" ? match.target.importedDocumentId : match.kind === "new" ? "new" : "");
    } catch {
      setFailed("The file could not be read in this browser. Nothing was stored.");
    } finally {
      setBusy(false);
    }
  };

  const target = s.docs.find((d) => d.importedDocumentId === choice);
  const preview = useMemo(() => {
    if (!picked || !target) return null;
    const latest = s.m.sources.find((x) => x.revisionId === target.latestRevisionId)?.document;
    return latest ? diffDocuments(latest, picked.fusion) : null;
  }, [picked, target, s.m.sources]);

  const store = async () => {
    if (!picked || !s.projectId || choice === "") return;
    setBusy(true);
    const out = await commitImport({
      projectId: s.projectId,
      document: picked.fusion,
      bytes: picked.bytes,
      target: choice === "new" ? { kind: "new" } : { kind: "revision", importedDocumentId: choice },
      audit: { actor: "user", actionCode: CODES.REVISION_IMPORTED },
    });
    setBusy(false);
    if (out.ok) {
      const n = (target?.revisions.length ?? 0) + 1;
      setMessage(choice === "new" ? `Stored ${picked.fileName} as a new document. The model is unchanged.` : `Stored as revision ${n} of ${target?.fileName ?? "the document"}. The model is unchanged until you review the changes.`);
      setPicked(null);
      s.reload();
    } else if (out.reason === "DOCUMENT_ALREADY_IMPORTED") setMessage(`${out.message} (${CODES.REVISION_UNCHANGED})`);
    else setFailed(out.message);
  };

  return (
    <section aria-labelledby="up-heading" className="space-y-4 rounded-lg border border-border bg-surface p-4" data-testid="revision-upload">
      <div>
        <h3 id="up-heading" className="text-base font-semibold">Upload a revised document</h3>
        <p className="text-sm text-muted">The file is read and compared in this browser. Nothing changes in the model until you review and approve the proposed changes.</p>
      </div>
      <Field label="Revised file (.xlsx, .xls, .csv, .docx, .doc, .pdf, .txt, .md or .json, up to 25 MB)">
        <input type="file" onChange={(e) => void onFile(e)} disabled={busy || !s.projectId} data-testid="revision-file" className="block w-full max-w-full text-sm" />
      </Field>
      {busy ? <p role="status" className="text-sm text-muted">Working…</p> : null}
      {failed ? <p role="alert" className="flex items-start gap-2 text-sm text-danger" data-testid="revision-error"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><UntrustedText value={failed} /></p> : null}
      {message ? <p role="status" className="flex items-start gap-2 text-sm" data-testid="revision-message"><CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /><span>{message}</span></p> : null}
      {picked ? (
        <div className="space-y-3 rounded-md border border-border bg-surface-2 p-3" data-testid="revision-match" data-match={picked.match.kind}>
          <p className="text-sm font-medium"><UntrustedText value={picked.fileName} /></p>
          {picked.match.kind === "duplicate" ? (
            <p role="status" className="text-sm" data-testid="revision-duplicate">
              This exact file is already stored as a revision of <strong><UntrustedText value={picked.match.fileName} /></strong>. It would not be stored again ({CODES.REVISION_UNCHANGED}).
            </p>
          ) : (
            <>
              {picked.match.kind === "match" ? (
                <p className="text-sm"><Badge tone="success">likely match</Badge> It looks like a new revision of <strong><UntrustedText value={picked.match.target.fileName} /></strong>: {picked.match.target.reasons.join("; ")}.</p>
              ) : picked.match.kind === "uncertain" ? (
                <p className="text-sm" role="status"><Badge tone="warning">not sure</Badge> {CODES.REVISION_MATCH_UNCERTAIN}: several stored documents are possible, or none is clearly right. Choose one, or store the file as a new document.</p>
              ) : (
                <p className="text-sm"><Badge>new</Badge> No stored document is similar to this file.</p>
              )}
              {picked.match.candidates.length > 0 ? (
                <Table caption="Stored documents ranked by how well they match the file">
                  <thead><tr><Th>Document</Th><Th>Match</Th><Th>Why</Th></tr></thead>
                  <tbody>
                    {picked.match.candidates.slice(0, 5).map((c) => (
                      <tr key={c.importedDocumentId}>
                        <Td><UntrustedText value={c.fileName} /></Td>
                        <Td className="tabular-nums">{Math.round(c.score * 100)}%</Td>
                        <Td className="text-xs text-muted">{c.reasons.join("; ") || "no similarity found"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              ) : null}
              <Field label="This file is a revision of">
                <Select value={choice} onChange={(e) => setChoice(e.target.value)} data-testid="revision-target">
                  <option value="">Choose a document…</option>
                  {s.docs.map((d) => <option key={d.importedDocumentId} value={d.importedDocumentId}>{d.fileName} (revision {d.revisions.length})</option>)}
                  <option value="new">None: store it as a new document</option>
                </Select>
              </Field>
              {preview ? (
                <p className="text-sm" data-testid="revision-preview">
                  Against the latest revision: {preview.counts.changed} statement{preview.counts.changed === 1 ? "" : "s"} changed, {preview.counts.added} new, {preview.counts.removed} gone
                  {preview.tables.some((t) => t.status !== "same") ? `, ${preview.tables.filter((t) => t.status !== "same").length} table${preview.tables.filter((t) => t.status !== "same").length === 1 ? "" : "s"} changed` : ""}.
                </p>
              ) : null}
              <Button onClick={() => void store()} disabled={busy || choice === ""} data-testid="store-revision">
                <Upload className="h-4 w-4" aria-hidden="true" />
                {choice === "new" ? "Store as a new document" : "Store as a new revision"}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
