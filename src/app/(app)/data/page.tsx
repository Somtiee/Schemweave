"use client";

import { useCallback, useState } from "react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { DevelopmentState, PageHeader } from "@/components/workspace/PageParts";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { downloadText } from "@/lib/download";
import { reportIfError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import type { WorkspaceRow } from "@/storage/db";
import { countWorkspaceRecords, deleteWorkspace, exportAll } from "@/storage/dataManagement";
import { listWorkspaces } from "@/storage/repositories/workspaces";

export default function DataPage() {
  const { reload } = useWorkspace();
  const [includeOps, setIncludeOps] = useState(false);
  const [includeAudit, setIncludeAudit] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState("");
  const [typed, setTyped] = useState("");
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);

  const loadWorkspaces = useCallback(async (): Promise<WorkspaceRow[]> => {
    const list = await listWorkspaces();
    return reportIfError(list) ? list.value : [];
  }, []);
  const { value: workspaces = [] } = useAsyncValue(loadWorkspaces, version);
  const selected = workspaces.some((w) => w.id === selectedId) ? selectedId : (workspaces[0]?.id ?? "");

  const loadCount = useCallback(async (): Promise<number | null> => {
    if (!selected) return null;
    const result = await countWorkspaceRecords(selected);
    return reportIfError(result) ? result.value : null;
  }, [selected]);
  const { value: count = null } = useAsyncValue(loadCount, version);

  const selectedWorkspace = workspaces.find((w) => w.id === selected);
  const canDelete = selectedWorkspace !== undefined && typed === selectedWorkspace.name && typed.length > 0;

  const runExport = async () => {
    const result = await exportAll({ includeOperationalRecords: includeOps, includeAuditEvents: includeAudit });
    if (!reportIfError(result)) return;
    downloadText("schemweave-export.json", JSON.stringify(result.value, null, 2) + "\n");
    setExportMessage("Export downloaded.");
  };

  const runDelete = async () => {
    if (!selectedWorkspace || !canDelete) return;
    const result = await deleteWorkspace(selectedWorkspace.id, typed);
    if (result.ok) {
      setOutcome({ ok: true, text: `Deleted ${result.removed} records.` });
      setTyped("");
      setVersion((v) => v + 1);
      reload();
    } else {
      setOutcome({ ok: false, text: result.message });
    }
  };

  return (
    <>
      <PageHeader path="/data" title="Data and privacy" description="Everything is stored in this browser. Export a copy of it, or delete a workspace for good." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4" role="group" aria-labelledby="export-heading">
          <h2 id="export-heading" className="text-lg font-semibold tracking-tight">
            Export all data
          </h2>
          <p className="text-sm text-muted">One JSON file with every workspace, project, draft and published version.</p>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={includeOps} onChange={(e) => setIncludeOps(e.target.checked)} data-testid="include-operational" className="h-4 w-4" />
            Include operational records
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={includeAudit} onChange={(e) => setIncludeAudit(e.target.checked)} data-testid="include-audit" className="h-4 w-4" />
            Include audit events
          </label>
          <Button onClick={runExport} data-testid="export-all">
            Export all data
          </Button>
          {exportMessage ? <p role="status">{exportMessage}</p> : null}
        </Card>

        <Card className="space-y-4" role="group" aria-labelledby="delete-heading">
          <h2 id="delete-heading" className="text-lg font-semibold tracking-tight">
            Delete a workspace
          </h2>
          {workspaces.length === 0 ? (
            <p className="text-sm text-muted">There is no workspace to delete.</p>
          ) : (
            <>
              <Field label="Workspace">
                <Select
                  value={selected}
                  onChange={(e) => {
                    setSelectedId(e.target.value);
                    setTyped("");
                    setOutcome(null);
                  }}
                  data-testid="workspace-select"
                >
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="text-sm" data-testid="delete-count">
                Deleting <UntrustedText value={selectedWorkspace?.name ?? ""} /> removes {count ?? "…"} records. Nothing is removed until you confirm.
              </p>
              <Field label="Type the workspace name to confirm">
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="confirm-name" autoComplete="off" />
              </Field>
              <div className="flex gap-2">
                <Button variant="danger" disabled={!canDelete} onClick={runDelete} data-testid="delete-workspace">
                  Delete workspace
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setTyped("");
                    setOutcome(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          )}
          {outcome ? (
            <p role="status" data-testid="delete-outcome" className={outcome.ok ? "" : "text-danger"}>
              {outcome.text}
            </p>
          ) : null}
        </Card>
      </div>
      <section className="mt-8 rounded-lg border border-border bg-surface p-5" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="text-lg font-semibold tracking-tight">
          What stays on your device
        </h2>
        <ul className="mt-3 list-inside list-disc space-y-1 text-sm text-muted">
          <li>Projects, drafts, published versions and records live in this browser&apos;s IndexedDB. The theme and sidebar choices are stored here too.</li>
          <li>Nothing is sent to a server. Cloud sync does not exist in this version.</li>
          <li>The data is not encrypted at rest. Anyone with access to your browser profile can read it, and clearing site data deletes it. Export a backup.</li>
        </ul>
      </section>
      <DevelopmentState
        path="/data"
        exists={["Full export with optional operational records and audit events", "Workspace deletion with a typed name, a live record count and restore on failure"]}
        planned={["Scheduled backup reminders", "Encrypted export"]}
      />
    </>
  );
}
