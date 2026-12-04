"use client";
import { useCallback, useRef, useState, type DragEvent } from "react";
import { Download, Eye, FileUp, Map as MapIcon, Pencil, Trash2, X } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { LoadingState } from "@/components/shared/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Table, Td, Th } from "@/components/ui/table";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { MAX_FILE_BYTES, MAX_FILES_PER_IMPORT } from "@/core/fusion/limits";
import type { FusionIssue, ImportOutcome } from "@/core/fusion/types";
import { downloadText } from "@/lib/download";
import { importInWorker } from "@/lib/fusion/importClient";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import {
  commitImport,
  deleteDocument,
  getDocumentDetail,
  listDocuments,
  renameDocument,
  type CommitTarget,
  type LibraryEntry,
} from "@/storage/repositories/documents";
import { DocumentPreview, IssueList } from "./DocumentPreview";
import { MappingDialog } from "./MappingDialog";
import { OcrPanel } from "./OcrPanel";

const ACCEPT = ".xlsx,.xls,.csv,.pdf,.docx,.doc,.json,.txt,.md,.markdown";

type ItemStatus = "queued" | "processing" | "stored" | "duplicate" | "failed" | "cancelled";

interface QueueItem {
  id: string;
  fileName: string;
  status: ItemStatus;
  progress: number;
  stage: string;
  message: string;
  issues: FusionIssue[];
  /** The original file is kept, so the row can be tried again. */
  retryable?: boolean;
}

const STATUS_TEXT: Record<ItemStatus, string> = {
  queued: "Waiting",
  processing: "Reading",
  stored: "Stored",
  duplicate: "Already in project",
  failed: "Not imported",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<ItemStatus, "neutral" | "info" | "success" | "warning" | "danger"> = {
  queued: "neutral",
  processing: "info",
  stored: "success",
  duplicate: "warning",
  failed: "danger",
  cancelled: "neutral",
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const warningCount = (entry: LibraryEntry): number => (entry.summary?.issues ?? []).filter((i) => i.severity !== "info").length;

/**
 * The document library of the active project: drop files, watch each one process in its own worker, then
 * browse, preview, rename, revise, map, download the summary or delete. Everything is stored in this browser.
 */
export function FusionLibrary() {
  const { activeProject, version } = useWorkspace();
  const projectId = activeProject?.id ?? null;
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const listLoader = useCallback(async (): Promise<LibraryEntry[]> => {
    if (!projectId) return [];
    const r = await listDocuments(projectId);
    if (!r.ok) {
      reportStorageError(r.error);
      return [];
    }
    return r.value;
  }, [projectId]);
  const library = useAsyncValue(listLoader, tick + version);
  const entries = library.value ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailLoader = useCallback(async () => {
    if (!projectId || !selectedId) return null;
    const r = await getDocumentDetail(projectId, selectedId);
    if (!r.ok) {
      reportStorageError(r.error);
      return null;
    }
    return r.value;
  }, [projectId, selectedId]);
  const detail = useAsyncValue(detailLoader, tick);
  const selected = selectedId && detail.value ? detail.value : null;

  const [items, setItems] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<{ count: number } | null>(null);
  // The original File of each queue row, so a failed or cancelled row can be tried again without choosing it again.
  const filesRef = useRef(new Map<string, { file: File; target: CommitTarget }>());
  const itemControllers = useRef(new Map<string, AbortController>());
  const batchCounter = useRef(0);
  const [notice, setNotice] = useState("");
  const controllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const revisionInputRef = useRef<HTMLInputElement>(null);
  const revisionTargetRef = useRef<string | null>(null);
  const [renaming, setRenaming] = useState<LibraryEntry | null>(null);
  const [mapping, setMapping] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Changing the selected document always closes any mapping dialog that was open for the previous one.
  const select = (id: string | null) => {
    setSelectedId(id);
    setMapping(false);
  };

  const patch = (id: string, change: Partial<QueueItem>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...change } : i)));

  const importFiles = async (files: File[], target: CommitTarget, retryOf?: string) => {
    if (!projectId || files.length === 0 || busy) return;
    setBusy(true);
    setNotice("");
    const controller = new AbortController();
    controllerRef.current = controller;
    const stamp = ++batchCounter.current;
    const batch = files.slice(0, MAX_FILES_PER_IMPORT).map((file, i) => ({ id: retryOf ?? `${stamp}-${i}`, file }));
    const refused = files.slice(MAX_FILES_PER_IMPORT).map((file, i) => ({
      id: `${stamp}-refused-${i}`,
      fileName: file.name,
      status: "failed" as const,
      progress: 0,
      stage: "",
      message: `More than ${MAX_FILES_PER_IMPORT} files were selected. Import this file in another batch.`,
      issues: [],
    }));
    for (const { id, file } of batch) {
      filesRef.current.set(id, { file, target });
      itemControllers.current.set(id, new AbortController());
    }
    const fresh: QueueItem[] = batch.map(({ id, file }) => ({ id, fileName: file.name, status: "queued" as const, progress: 0, stage: "", message: "", issues: [], retryable: true }));
    // A retry replaces its own row in place; a new batch replaces the list.
    setItems((prev) => (retryOf ? prev.map((i) => (i.id === retryOf ? (fresh[0] as QueueItem) : i)) : [...fresh, ...refused]));

    // One file at a time, so memory use and progress stay predictable for a 20-file batch.
    for (const { id, file } of batch) {
      const own = itemControllers.current.get(id) as AbortController;
      if (controller.signal.aborted || own.signal.aborted) {
        patch(id, { status: "cancelled", message: "Cancelled before it started." });
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        patch(id, {
          status: "failed",
          message: "The file is larger than 25 MB.",
          issues: [{ code: "FILE_TOO_LARGE", severity: "error", path: file.name, message: "the file is larger than 25 MB" }],
        });
        continue;
      }
      patch(id, { status: "processing", stage: "detect" });
      let outcome: ImportOutcome;
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
        // Either the batch-wide cancel or this file's own cancel stops the worker.
        const signal = AbortSignal.any ? AbortSignal.any([controller.signal, own.signal]) : own.signal;
        outcome = await importInWorker(file.name, bytes, {
          signal,
          onProgress: (e) => patch(id, { progress: e.fraction, stage: e.stage }),
        });
      } catch {
        // A failure here must not stop the rest of the batch. The message is fixed, so no file content leaves.
        patch(id, { status: "failed", message: "The file could not be read in this browser. Nothing was stored." });
        continue;
      }
      if (!outcome.ok) {
        const cancelled = outcome.issues.some((i) => i.code === "IMPORT_CANCELLED");
        patch(id, {
          status: cancelled ? "cancelled" : "failed",
          message: outcome.issues[0]?.message ?? "The file could not be imported.",
          issues: outcome.issues,
        });
        continue;
      }
      const stored = await commitImport({ projectId, document: outcome.document, bytes, target });
      if (stored.ok) {
        patch(id, {
          status: "stored",
          progress: 1,
          stage: "done",
          message: target.kind === "revision" ? "Stored as a new revision of this document." : "Stored in this project.",
          issues: outcome.document.issues,
        });
      } else if (stored.reason === "DOCUMENT_ALREADY_IMPORTED") {
        patch(id, { status: "duplicate", progress: 1, message: stored.message, issues: [] });
      } else if (stored.reason === "VALIDATION") {
        patch(id, { status: "failed", message: stored.message, issues: stored.issues });
      } else {
        patch(id, { status: "failed", message: stored.message, issues: [] });
      }
    }
    controllerRef.current = null;
    setBusy(false);
    refresh();
  };

  // Child elements fire their own enter and leave events, so a counter decides when the pointer has really left.
  const depth = useRef(0);
  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    depth.current++;
    const files = [...event.dataTransfer.items].filter((i) => i.kind === "file").length;
    setDragging(files > 0 ? { count: files } : { count: 0 });
  };
  const onDragLeave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(null);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    depth.current = 0;
    setDragging(null);
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return setNotice("Nothing to import: only files can be dropped here, not text or links.");
    if (busy) return setNotice("An import is running. Drop the files again when it has finished.");
    void importFiles(files, { kind: "new" });
  };
  const retry = (id: string) => {
    const kept = filesRef.current.get(id);
    if (kept) void importFiles([kept.file], kept.target, id);
  };
  const cancelOne = (id: string) => itemControllers.current.get(id)?.abort();

  const onRevisionChosen = (file: File | undefined) => {
    const target = revisionTargetRef.current;
    revisionTargetRef.current = null;
    if (file && target) void importFiles([file], { kind: "revision", importedDocumentId: target });
  };

  const remove = async (id: string) => {
    if (!projectId) return;
    const result = await deleteDocument(projectId, id);
    setConfirmDelete(null);
    if (result.ok) {
      if (selectedId === id) select(null);
      setNotice("Document deleted, with its revisions, stored bytes and draft references.");
      refresh();
    } else setNotice(result.message);
  };

  const hasItems = items.length > 0;

  return (
    <div className="space-y-8">
      <div
        className={`rounded-lg border-2 border-dashed p-6 transition-colors ${dragging ? (dragging.count > 0 ? "border-primary bg-primary-soft" : "border-danger bg-surface-2") : "border-border-strong bg-surface"}`}
        data-testid="dropzone"
        data-drag={dragging ? (dragging.count > 0 ? "files" : "nothing") : "idle"}
        role="region"
        aria-label="File drop area"
        onDragEnter={onDragEnter}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = busy || !projectId ? "none" : "copy";
        }}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <FileUp className="h-8 w-8 text-muted" aria-hidden="true" />
          <p className="font-semibold" data-testid="dropzone-title">
            {dragging ? (dragging.count > 0 ? `Release to import ${dragging.count} file${dragging.count === 1 ? "" : "s"}` : "Only files can be dropped here") : `Drop up to ${MAX_FILES_PER_IMPORT} files here, or choose them`}
          </p>
          <p className="max-w-xl text-sm text-muted">
            Accepted: XLSX, XLS (Excel 97-2003), CSV, PDF, DOCX, DOC (Word 97-2003, text and tables), JSON, TXT and Markdown. Each file is limited to 25 MB and 60 seconds. Files are read in this browser and never sent to a server or an AI service.
          </p>
          <Button variant="secondary" disabled={busy || !projectId} onClick={() => fileInputRef.current?.click()}>
            Choose files
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            aria-label="Choose source documents"
            data-testid="file-input"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void importFiles(files, { kind: "new" });
            }}
          />
          <input
            ref={revisionInputRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-label="Choose a revised document"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              onRevisionChosen(file);
            }}
          />
        </div>
      </div>

      {hasItems ? (
        <section aria-labelledby="queue-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="queue-heading" className="text-lg font-semibold">Import progress</h2>
            {busy ? (
              <Button variant="outline" size="sm" onClick={() => controllerRef.current?.abort()}>
                Cancel remaining files
              </Button>
            ) : null}
          </div>
          <ul className="space-y-3" data-testid="import-queue">
            {items.map((item) => (
              <li key={item.id} className="rounded-lg border border-border bg-surface p-4" data-status={item.status}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 font-medium">
                    <UntrustedText value={item.fileName} />
                  </span>
                  <Badge tone={STATUS_TONE[item.status]}>{STATUS_TEXT[item.status]}</Badge>
                </div>
                {item.status === "processing" || item.status === "stored" ? (
                  <progress
                    className="mt-2 h-2 w-full"
                    max={1}
                    value={item.progress}
                    aria-label={`Progress for ${item.fileName}`}
                  />
                ) : null}
                {item.stage && item.status === "processing" ? <p className="mt-1 text-xs text-muted">Step: {item.stage}</p> : null}
                {item.message ? <p className="mt-1 text-sm">{item.message}</p> : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {item.status === "queued" || item.status === "processing" ? (
                    <Button size="sm" variant="ghost" onClick={() => cancelOne(item.id)} data-testid="queue-cancel" aria-label={`Cancel ${item.fileName}`}>
                      Cancel this file
                    </Button>
                  ) : null}
                  {(item.status === "failed" || item.status === "cancelled") && item.retryable && !busy ? (
                    <Button size="sm" variant="secondary" onClick={() => retry(item.id)} data-testid="queue-retry" aria-label={`Try ${item.fileName} again`}>
                      Try again
                    </Button>
                  ) : null}
                </div>
                {item.issues.length > 0 ? (
                  <div className="mt-2">
                    <IssueList issues={item.issues} label={`Warnings for ${item.fileName}`} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p role="status" aria-live="polite" className="text-sm text-muted">
        {notice}
      </p>

      <section aria-labelledby="library-heading" className="space-y-3">
        <h2 id="library-heading" className="text-lg font-semibold">Document library</h2>
        {library.loaded === false ? (
          <LoadingState />
        ) : entries.length === 0 ? (
          <EmptyState title="No documents in this project yet">
            <p>Every file you import is listed here with its type, size, revisions and warnings.</p>
          </EmptyState>
        ) : (
          <Table caption="Imported documents">
            <thead>
              <tr>
                <Th>File</Th>
                <Th>Type</Th>
                <Th>Size</Th>
                <Th>Revisions</Th>
                <Th>Warnings</Th>
                <Th>Imported</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.importedDocumentId} data-testid="library-row">
                  <Td className="font-medium">
                    <button
                      type="button"
                      className="text-left underline-offset-2 hover:underline"
                      aria-pressed={selectedId === entry.importedDocumentId}
                      onClick={() => select(entry.importedDocumentId)}
                    >
                      <UntrustedText value={entry.fileName} />
                    </button>
                    <div className="font-mono text-xs text-muted" title="Content hash of the latest revision">
                      {entry.contentHash.slice(0, 12)}
                    </div>
                  </Td>
                  <Td>{entry.fileType}</Td>
                  <Td className="tabular-nums">{formatBytes(entry.byteSize)}</Td>
                  <Td className="tabular-nums">{entry.revisionCount}</Td>
                  <Td className="tabular-nums">{warningCount(entry)}</Td>
                  <Td className="whitespace-nowrap text-xs">{entry.importedAt.slice(0, 16).replace("T", " ")}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      <Button variant="ghost" size="sm" onClick={() => select(entry.importedDocumentId)} aria-label={`Preview ${entry.fileName}`}>
                        <Eye className="h-4 w-4" aria-hidden="true" /> Preview
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setRenaming(entry)} aria-label={`Rename ${entry.fileName}`}>
                        <Pencil className="h-4 w-4" aria-hidden="true" /> Rename
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-label={`Import a revised version of ${entry.fileName}`}
                        onClick={() => {
                          revisionTargetRef.current = entry.importedDocumentId;
                          revisionInputRef.current?.click();
                        }}
                      >
                        Revised file
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!entry.summary}
                        aria-label={`Download the extraction summary of ${entry.fileName}`}
                        onClick={() => entry.summary && downloadText(`${entry.fileName}.summary.json`, JSON.stringify(entry.summary, null, 2))}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" /> Summary
                      </Button>
                      {confirmDelete === entry.importedDocumentId ? (
                        <Button variant="danger" size="sm" onClick={() => void remove(entry.importedDocumentId)}>
                          Confirm delete
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(entry.importedDocumentId)} aria-label={`Delete ${entry.fileName}`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                        </Button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      {selected ? (
        <section aria-labelledby="preview-heading" className="space-y-4 rounded-lg border border-border bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="preview-heading" className="text-lg font-semibold">
                Preview: <UntrustedText value={selected.entry.fileName} />
              </h2>
              <p className="text-sm text-muted">
                {selected.entry.fileType}, {formatBytes(selected.entry.byteSize)}, {selected.entry.revisionCount} revision(s), content hash{" "}
                <span className="font-mono">{selected.entry.contentHash.slice(0, 16)}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setMapping(true)} disabled={!selected.document}>
                <MapIcon className="h-4 w-4" aria-hidden="true" /> Map a table to an entity
              </Button>
              <Button variant="ghost" size="sm" onClick={() => select(null)} aria-label="Close preview">
                <X className="h-4 w-4" aria-hidden="true" /> Close
              </Button>
            </div>
          </div>
          {selected.document && projectId && selected.entry.fileType === "pdf" && (selected.document.scannedPages ?? []).length > 0 ? (
            <OcrPanel key={selected.entry.revisionId} projectId={projectId} revisionId={selected.entry.revisionId} document={selected.document} onApplied={(text) => { setNotice(text); refresh(); }} />
          ) : null}
          {selected.document?.ocr ? (
            <p className="text-sm" data-testid="ocr-summary">
              Text of page{selected.document.ocr.pages.length === 1 ? "" : "s"} {selected.document.ocr.pages.map((p) => `${p.page} (${p.meanConfidence}%${p.corrected > 0 ? `, ${p.corrected} corrected` : ""})`).join(", ")} was recognized by {selected.document.ocr.engine}. Mean confidence per page in brackets.
            </p>
          ) : null}
          {selected.document ? (
            <DocumentPreview document={selected.document} label={`Preview of ${selected.entry.fileName}`} />
          ) : (
            <p className="text-sm text-muted">The normalized content of this document is not stored, so it cannot be previewed.</p>
          )}
          {mapping && selected.document ? (
            <MappingDialog
              open={mapping}
              onClose={() => setMapping(false)}
              projectId={projectId ?? ""}
              revisionId={selected.entry.revisionId}
              fileName={selected.entry.fileName}
              document={selected.document}
              onCreated={(name) => {
                setMapping(false);
                setNotice(`Entity "${name}" was added to the draft.`);
              }}
            />
          ) : null}
        </section>
      ) : null}

      {renaming ? (
        <RenameDialog
          key={renaming.importedDocumentId}
          entry={renaming}
          projectId={projectId}
          onClose={() => setRenaming(null)}
          onRenamed={() => {
            setRenaming(null);
            setNotice("Document renamed.");
            refresh();
          }}
          onError={setNotice}
        />
      ) : null}
    </div>
  );
}

/** Rendered with a key per document, so each opening starts from that document's current name. */
function RenameDialog({
  entry,
  projectId,
  onClose,
  onRenamed,
  onError,
}: {
  entry: LibraryEntry;
  projectId: string | null;
  onClose: () => void;
  onRenamed: () => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(entry.fileName);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!projectId) return;
    const result = await renameDocument(projectId, entry.importedDocumentId, name);
    if (result.ok) onRenamed();
    else if (result.reason === "INVALID_NAME" || result.reason === "VALIDATION") setError(result.message);
    else onError(result.message);
  };
  return (
    <Modal open onClose={onClose} label="Rename document">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 className="text-lg font-semibold">Rename document</h2>
        <Field label="File name" error={error}>
          <Input value={name} maxLength={256} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save name</Button>
        </div>
      </form>
    </Modal>
  );
}
