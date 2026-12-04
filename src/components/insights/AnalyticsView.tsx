"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { EntityExports, InsightsPanel } from "@/components/app/Insights";
import type { Rt } from "@/components/app/runtime";
import { useDraft } from "@/components/workspace/useDraft";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Button } from "@/components/ui/button";
import { allIds, completeConfig, defaultWidgets, resolveApp } from "@/core/app/resolve";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { loadRuntimeData } from "@/storage/repositories/app";
import { SchedulesPanel } from "@/components/schedule/SchedulesPanel";
import { ReportsWorkbench } from "./ReportsWorkbench";

/**
 * WeaveInsights in the builder: the metrics of the draft's dashboard over the real records of this project. Simulation
 * records are never read. It shows what the application's own dashboard and reports show, with a date range and CSV.
 */
export function AnalyticsView() {
  const draft = useDraft();
  const { activeProject, flash } = useFlashless();
  const projectId = activeProject?.id ?? null;
  const [tick, setTick] = useState(0);
  const loader = useCallback(async () => {
    if (!projectId) return null;
    const r = await loadRuntimeData(projectId);
    if (!r.ok) {
      reportStorageError(r.error);
      return null;
    }
    return r.value;
  }, [projectId]);
  const data = useAsyncValue(loader, tick);
  if (draft.loading || !data.loaded) return <LoadingState />;
  const doc = draft.document;
  if (!doc || !projectId || !data.value) return <EmptyState title="Analytics cannot be computed"><p>The draft or the records could not be read.</p></EmptyState>;
  if (doc.entities.length === 0) {
    return (
      <EmptyState title="No data to analyse">
        <p>Analytics reads the records of an application generated from a model. This project has no entity yet.</p>
        <Link href="/schema" className="text-primary underline underline-offset-2">Open the schema designer</Link>
      </EmptyState>
    );
  }
  const full = completeConfig(doc);
  const widgets = full.dashboardDefinitions[0]?.widgets ?? defaultWidgets(doc, allIds(doc));
  const rt: Rt = { projectId, projectName: activeProject?.name ?? "", doc, app: resolveApp(doc), mode: "draft", versionId: null, versionNumber: null, role: "Builder", data: data.value, reload: () => setTick((t) => t + 1), flash };
  return (
    <div className="space-y-6" data-testid="analytics">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted" data-testid="records-total">
          {data.value.records.length} operational record{data.value.records.length === 1 ? "" : "s"}, {data.value.instances.length} workflow instance{data.value.instances.length === 1 ? "" : "s"} in this browser.
        </p>
        <Button size="sm" variant="secondary" onClick={() => setTick((t) => t + 1)} data-testid="refresh-analytics">
          Refresh
        </Button>
        <Link href="/runtime" className="text-sm text-primary underline underline-offset-2">
          Open the application
        </Link>
      </div>
      {data.value.records.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface p-3 text-sm" data-testid="no-records-note">
          No record exists yet, so every figure below is empty or zero. Records are created in the application: open it and submit a form.
        </p>
      ) : null}
      <InsightsPanel rt={rt} widgets={widgets} showRange exportable />
      <ReportsWorkbench rt={rt} />
      <SchedulesPanel projectId={projectId} doc={doc} />
      <EntityExports rt={rt} all />
    </div>
  );
}

function useFlashless() {
  const { activeProject } = useWorkspace();
  return { activeProject, flash: () => undefined };
}
