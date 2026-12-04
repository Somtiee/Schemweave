"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import type { ProjectRow, WorkspaceRow } from "@/storage/db";
import type { StorageError } from "@/storage/errors";
import { listProjects, touchProject } from "@/storage/repositories/projects";
import { getSetting, setSetting } from "@/storage/repositories/settings";
import { listWorkspaces } from "@/storage/repositories/workspaces";

export const PREF_ACTIVE_PROJECT = "activeProjectId";
export const PREF_SIDEBAR_COLLAPSED = "pref:sidebarCollapsed";

interface Loaded {
  workspaces: WorkspaceRow[];
  projects: ProjectRow[];
  activeProjectId: string | null;
  sidebarCollapsed: boolean;
  error: StorageError | null;
}

export interface WorkspaceContextValue {
  status: "loading" | "ready" | "error";
  error: StorageError | null;
  workspaces: WorkspaceRow[];
  projects: ProjectRow[];
  activeProject: ProjectRow | null;
  /** Projects ordered by last opened (or created) time, newest first. */
  recent: ProjectRow[];
  sidebarCollapsed: boolean;
  /** Bumps whenever data may have changed, so dependent loaders run again. */
  version: number;
  setSidebarCollapsed: (collapsed: boolean) => void;
  selectProject: (id: string | null) => void;
  reload: () => void;
}

const Context = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(Context);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}

export function sortRecent(projects: ProjectRow[]): ProjectRow[] {
  return [...projects].sort((a, b) => (b.lastOpenedAt ?? b.createdAt).localeCompare(a.lastOpenedAt ?? a.createdAt));
}

/** Loads workspaces, projects and persisted preferences from the Local_Store and shares them with the workspace UI. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const [activeOverride, setActiveOverride] = useState<string | null | undefined>(undefined);
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | undefined>(undefined);

  const load = useCallback(async (): Promise<Loaded> => {
    const empty: Loaded = { workspaces: [], projects: [], activeProjectId: null, sidebarCollapsed: false, error: null };
    const ws = await listWorkspaces();
    if (!ws.ok) return { ...empty, error: ws.error };
    const pr = await listProjects();
    if (!pr.ok) return { ...empty, error: pr.error };
    const active = await getSetting(PREF_ACTIVE_PROJECT);
    const collapsed = await getSetting(PREF_SIDEBAR_COLLAPSED);
    return {
      workspaces: ws.value,
      projects: pr.value,
      activeProjectId: active.ok ? active.value : null,
      sidebarCollapsed: collapsed.ok && collapsed.value === "true",
      error: null,
    };
  }, []);

  const { value: data, loaded } = useAsyncValue(load, version);

  const value = useMemo<WorkspaceContextValue>(() => {
    const projects = data?.projects ?? [];
    const recent = sortRecent(projects);
    const wanted = activeOverride !== undefined ? activeOverride : (data?.activeProjectId ?? null);
    const activeProject = projects.find((p) => p.id === wanted) ?? recent[0] ?? null;
    return {
      status: !loaded ? "loading" : data?.error ? "error" : "ready",
      error: data?.error ?? null,
      workspaces: data?.workspaces ?? [],
      projects,
      activeProject,
      recent,
      sidebarCollapsed: collapsedOverride ?? data?.sidebarCollapsed ?? false,
      version,
      setSidebarCollapsed: (collapsed) => {
        setCollapsedOverride(collapsed);
        void setSetting(PREF_SIDEBAR_COLLAPSED, String(collapsed)).then((r) => {
          if (!r.ok) reportStorageError(r.error);
        });
      },
      selectProject: (id) => {
        setActiveOverride(id);
        if (id) void touchProject(id).then(() => setVersion((v) => v + 1));
        void setSetting(PREF_ACTIVE_PROJECT, id ?? "").then((r) => {
          if (!r.ok) reportStorageError(r.error);
        });
      },
      reload: () => setVersion((v) => v + 1),
    };
  }, [data, loaded, activeOverride, collapsedOverride, version]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}
