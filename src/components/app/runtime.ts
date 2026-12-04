"use client";
import { useCallback, useMemo, useState } from "react";
import { effectiveRoles } from "@/core/app/access";
import { resolveApp, type ResolvedApp } from "@/core/app/resolve";
import type { InsightsData, InstanceLite } from "@/core/insights/widgets";
import type { CompiledFlow } from "@/core/flow/compile";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { loadRuntimeData, type RuntimeData } from "@/storage/repositories/app";
import { loadRuntimeSource, type RuntimeSelector, type RuntimeSource } from "@/storage/repositories/deploy";
import { loadPinnedFlow } from "@/storage/repositories/flow";

/** What every page of a generated application receives. */
export interface Rt {
  projectId: string;
  projectName: string;
  doc: WeaveSpecDocument;
  app: ResolvedApp;
  mode: "published" | "draft";
  versionId: string | null;
  versionNumber: number | null;
  /** The acting role: a local simulation, not a sign-in. */
  role: string;
  data: RuntimeData;
  reload: () => void;
  flash: (message: string) => void;
}

export type RuntimeLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; source: RuntimeSource; data: RuntimeData; app: ResolvedApp };

/** Loads the configuration to run and the records, and reloads both on request. Records are the project's, whatever version runs. */
/** `key` is "active", "draft" or "v<number>". */
export function useRuntimeLoad(projectId: string | null, key: string): { load: RuntimeLoad; reload: () => void } {
  const [tick, setTick] = useState(0);
  const loader = useCallback(async (): Promise<RuntimeLoad> => {
    if (!projectId) return { status: "error", message: "There is no active project." };
    const chosen: RuntimeSelector = key === "draft" ? { kind: "draft" } : key.startsWith("v") ? { kind: "version", number: Number(key.slice(1)) } : { kind: "active" };
    const source = await loadRuntimeSource(projectId, chosen);
    if (!source.ok) {
      if (source.error) reportStorageError(source.error);
      return { status: "error", message: source.message };
    }
    const data = await loadRuntimeData(projectId);
    if (!data.ok) {
      reportStorageError(data.error);
      return { status: "error", message: "Records could not be read from this browser." };
    }
    return { status: "ready", source: source.source, data: data.value, app: resolveApp(source.source.doc) };
  }, [projectId, key]);
  const { value } = useAsyncValue(loader, tick);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { load: value ?? { status: "loading" }, reload };
}

/** The acting role for this session. Chosen locally; kept for the browser session only. */
export function useActingRole(projectId: string | null, doc: WeaveSpecDocument | null): [string, (role: string) => void] {
  const [, bump] = useState(0);
  const storageKey = projectId ? `schemweave:role:${projectId}` : null;
  const roles = useMemo(() => (doc ? effectiveRoles(doc) : []), [doc]);
  let chosen: string | null = null;
  try {
    chosen = storageKey && typeof window !== "undefined" ? window.sessionStorage.getItem(storageKey) : null;
  } catch {
    chosen = null; // session storage may be unavailable; the first role is used
  }
  const role = roles.find((r) => r.name === chosen)?.name ?? roles[0]?.name ?? "";
  const set = useCallback(
    (next: string) => {
      try {
        if (storageKey) window.sessionStorage.setItem(storageKey, next);
      } catch {
        /* see above */
      }
      bump((n) => n + 1);
    },
    [storageKey],
  );
  return [role, set];
}
/** Records, instances and audit events in the shape the metrics read. */
export function insightsData(data: RuntimeData): InsightsData {
  const instances: InstanceLite[] = data.instances.map((r) => ({
    id: r.id,
    workflowId: r.workflowId,
    recordId: r.instance.recordId,
    state: r.instance.state,
    status: r.instance.status,
    createdAt: r.instance.createdAt,
    updatedAt: r.instance.updatedAt,
    history: r.instance.history.map((h) => ({ at: h.at, from: h.from, to: h.to, automatic: h.automatic, event: h.event })),
  }));
  return { records: data.records, instances, audit: data.audit.map((a) => ({ timestamp: a.timestamp, actionCode: a.actionCode, subjectId: a.subjectId })) };
}

/** The compiled workflows that the instances run on, loaded once per version and workflow. */
export function useFlows(data: RuntimeData): ReadonlyMap<string, CompiledFlow> {
  const keys = useMemo(() => [...new Set(data.instances.flatMap((r) => (r.instance.version ? [`${r.instance.version.id}|${r.workflowId}`] : [])))].sort(), [data.instances]);
  const joined = keys.join(",");
  const loader = useCallback(async () => {
    const out = new Map<string, CompiledFlow>();
    for (const k of joined === "" ? [] : joined.split(",")) {
      const [versionId, workflowId] = k.split("|") as [string, string];
      const f = await loadPinnedFlow(versionId, workflowId);
      if (f.ok) out.set(k, f.flow);
    }
    return out;
  }, [joined]);
  const { value } = useAsyncValue(loader, 0);
  return value ?? new Map();
}

export const flowKey = (versionId: string, workflowId: string): string => `${versionId}|${workflowId}`;

export const today = (): string => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
