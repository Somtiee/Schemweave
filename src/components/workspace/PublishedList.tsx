"use client";

import { useCallback } from "react";
import { History } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState, LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Table, Td, Th } from "@/components/ui/table";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { listAuditEvents } from "@/storage/repositories/auditEvents";
import { listPublishedVersions } from "@/storage/repositories/publishedVersions";
import { useWorkspace } from "./WorkspaceProvider";

/** Published versions of the active project, read from the Local_Store. There is no way to change them. */
export function PublishedList({ withAudit = false }: { withAudit?: boolean }) {
  const { activeProject, version } = useWorkspace();
  const projectId = activeProject?.id ?? null;
  const load = useCallback(async () => {
    if (!projectId) return { versions: [], audit: [], failed: false };
    const versions = await listPublishedVersions(projectId);
    const audit = withAudit ? await listAuditEvents(projectId) : null;
    if (!versions.ok) {
      reportStorageError(versions.error);
      return { versions: [], audit: [], failed: true };
    }
    return { versions: versions.value, audit: audit && audit.ok ? audit.value : [], failed: false };
  }, [projectId, withAudit]);
  const { value, loaded } = useAsyncValue(load, version);
  if (!loaded || !value) return <LoadingState />;
  if (value.failed) return <ErrorState title="Published versions could not be read">The Local_Store returned an error. See the message at the top of the page.</ErrorState>;
  return (
    <div className="space-y-8">
      {value.versions.length === 0 ? (
        <EmptyState title="No published versions" icon={<History className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>A published version is a frozen, hashed copy of the model. The screen that creates one is planned, so none exists in this project.</p>
        </EmptyState>
      ) : (
        <Table caption="Published versions">
          <thead>
            <tr>
              <Th>Version</Th>
              <Th>Created</Th>
              <Th>Summary</Th>
              <Th>Content hash</Th>
            </tr>
          </thead>
          <tbody>
            {value.versions.map((v) => (
              <tr key={v.id}>
                <Td className="tabular-nums font-medium">{v.versionNumber}</Td>
                <Td className="text-muted">{v.createdAt.slice(0, 16).replace("T", " ")} UTC</Td>
                <Td>
                  <UntrustedText value={v.changeSummary} />
                </Td>
                <Td className="font-mono text-xs">{v.contentHash.slice(0, 16)}…</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {withAudit ? (
        <section aria-labelledby="audit-heading" className="space-y-3">
          <h2 id="audit-heading" className="text-lg font-semibold tracking-tight">
            Audit events
          </h2>
          {value.audit.length === 0 ? (
            <p className="text-sm text-muted">No audit events are recorded for this project.</p>
          ) : (
            <Table caption="Audit events">
              <thead>
                <tr>
                  <Th>Time</Th>
                  <Th>Action</Th>
                  <Th>Actor</Th>
                  <Th>Subject</Th>
                </tr>
              </thead>
              <tbody>
                {value.audit.map((a) => (
                  <tr key={a.id}>
                    <Td className="text-muted">{a.timestamp}</Td>
                    <Td className="font-mono text-xs">{a.actionCode}</Td>
                    <Td>{a.actor}</Td>
                    <Td className="font-mono text-xs">{a.subjectId}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </section>
      ) : null}
    </div>
  );
}
