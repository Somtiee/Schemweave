"use client";

import { useCallback } from "react";
import type { ValidationIssue } from "@/core/weavespec/validate";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { loadDraft } from "@/storage/repositories/drafts";
import { useWorkspace } from "./WorkspaceProvider";

export interface DraftView {
  /** True until the first load for the active project finishes. */
  loading: boolean;
  projectId: string | null;
  document: WeaveSpecDocument | null;
  issues: ValidationIssue[];
  specText: string | null;
  failed: boolean;
}

/** The active project's draft, parsed through the full load pipeline. */
export function useDraft(): DraftView {
  const { activeProject, version, status } = useWorkspace();
  const projectId = activeProject?.id ?? null;
  const loader = useCallback(async () => {
    if (!projectId) return { projectId: null as string | null, loaded: null, failed: false };
    const result = await loadDraft(projectId);
    if (!result.ok) {
      reportStorageError(result.error);
      return { projectId, loaded: null, failed: true };
    }
    return { projectId, loaded: result.value, failed: false };
  }, [projectId]);
  const { value, loaded } = useAsyncValue(loader, version);
  const current = value && value.projectId === projectId ? value : null;
  return {
    loading: status === "loading" || !loaded || (projectId !== null && current === null),
    projectId,
    document: current?.loaded?.document ?? null,
    issues: current?.loaded?.issues ?? [],
    specText: current?.loaded?.specText ?? null,
    failed: current?.failed ?? false,
  };
}
