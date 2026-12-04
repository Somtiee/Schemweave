"use client";
import { useCallback, useMemo, useState } from "react";
import { useModeling, type Modeling } from "@/components/modeling/useModeling";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import type { ImpactData } from "@/core/sync/impact";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { parseWeaveSpec } from "@/core/weavespec/parse";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { listAuditEvents } from "@/storage/repositories/auditEvents";
import type { AuditEventRow } from "@/storage/db";
import { listVersions, type VersionEntry } from "@/storage/repositories/deploy";
import { getVersionNotes, loadImpactData, loadSyncDocuments, type SyncDocument, type VersionNote } from "@/storage/repositories/sync";

export interface VersionView extends VersionEntry {
  doc: WeaveSpecDocument | null;
  note: VersionNote | null;
}

export interface SyncState {
  m: Modeling;
  projectId: string | null;
  docs: SyncDocument[];
  data: ImpactData;
  versions: VersionView[];
  audit: AuditEventRow[];
  loaded: boolean;
  reload: () => void;
}

const NO_DATA: ImpactData = { records: [], instances: [] };

/** Everything the revision, version and comparison screens read: the draft, the documents, the data and the versions. */
export function useSync(): SyncState {
  const m = useModeling();
  const { version, reload: reloadWorkspace } = useWorkspace();
  const projectId = m.projectId;
  const [tick, setTick] = useState(0);
  const loader = useCallback(async () => {
    if (!projectId) return { docs: [] as SyncDocument[], data: NO_DATA, versions: [] as VersionView[], audit: [] as AuditEventRow[] };
    const [docs, data, versions, notes, audit] = await Promise.all([loadSyncDocuments(projectId), loadImpactData(projectId, new Date().toISOString().slice(0, 10)), listVersions(projectId), getVersionNotes(projectId), listAuditEvents(projectId)]);
    for (const r of [docs, data, versions, notes, audit]) if (!r.ok) reportStorageError(r.error);
    return {
      audit: audit.ok ? audit.value : [],
      docs: docs.ok ? docs.value : [],
      data: data.ok ? data.value : NO_DATA,
      versions: (versions.ok ? versions.value : []).map((v): VersionView => ({ ...v, doc: parseWeaveSpec(v.row.specText).document, note: notes.ok ? (notes.value[v.row.id] ?? null) : null })),
    };
  }, [projectId]);
  const loaded = useAsyncValue(loader, version + tick + (m.loading ? 0 : 1));
  const reload = useCallback(() => {
    setTick((t) => t + 1);
    m.refresh();
    reloadWorkspace();
  }, [m, reloadWorkspace]);
  return useMemo(
    () => ({ m, projectId, docs: loaded.value?.docs ?? [], data: loaded.value?.data ?? NO_DATA, versions: loaded.value?.versions ?? [], audit: loaded.value?.audit ?? [], loaded: loaded.loaded && !m.loading, reload }),
    [m, projectId, loaded.value, loaded.loaded, reload],
  );
}
