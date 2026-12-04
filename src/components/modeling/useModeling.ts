"use client";
import { useCallback, useMemo, useState } from "react";
import { useDraft } from "@/components/workspace/useDraft";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import type { SchemaSource } from "@/core/schema/infer";
import type { TraceSources } from "@/core/trace/resolve";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import {
  changeDraft,
  listRevisionSources,
  loadDecisions,
  setDecision,
  type ChangeOutcome,
  type DecisionKind,
  type DraftChange,
  type DraftRefusal,
  type RevisionSource,
} from "@/storage/repositories/modeling";

interface Loaded {
  sources: RevisionSource[];
  rejected: string[];
  dismissed: string[];
}

export interface Modeling {
  loading: boolean;
  projectId: string | null;
  doc: WeaveSpecDocument | null;
  /** Every stored revision with its extraction. */
  sources: RevisionSource[];
  /** The newest revision of each document, ready for inference and extraction. */
  latest: SchemaSource[];
  /** All stored extractions by revision id, for the trace. `null` marks a revision whose content is not stored. */
  trace: TraceSources;
  rejected: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
  message: string;
  setMessage: (text: string) => void;
  /** Applies one validated change to the draft in one transaction, then reloads. Returns the outcome. */
  apply: (change: (doc: WeaveSpecDocument) => DraftChange | DraftRefusal, options?: { done?: string; actor?: string }) => Promise<ChangeOutcome>;
  decide: (kind: DecisionKind, key: string, present: boolean) => Promise<void>;
  refresh: () => void;
}

/** Text for a refused or failed change, naming the first reason. */
export function describeFailure(outcome: Exclude<ChangeOutcome, { ok: true }>): string {
  if (outcome.reason === "VALIDATION") {
    const first = outcome.issues.find((i) => i.severity === "error") ?? outcome.issues[0];
    return `${outcome.message}${first ? ` ${first.code} at ${first.path}: ${first.message}` : ""}`;
  }
  return outcome.message;
}

/**
 * Everything the modeling pages need: the active draft, the stored extractions of its documents, and the saved
 * decisions. Every change goes through `apply`, which validates the whole draft before it is stored.
 */
export function useModeling(): Modeling {
  const draft = useDraft();
  const { version, reload } = useWorkspace();
  const projectId = draft.projectId;
  const [tick, setTick] = useState(0);
  const [message, setMessage] = useState("");

  const loader = useCallback(async (): Promise<Loaded> => {
    if (!projectId) return { sources: [], rejected: [], dismissed: [] };
    const [sources, rejected, dismissed] = await Promise.all([listRevisionSources(projectId), loadDecisions(projectId, "rejectedProposals"), loadDecisions(projectId, "dismissedQueue")]);
    if (!sources.ok) reportStorageError(sources.error);
    return { sources: sources.ok ? sources.value : [], rejected: rejected.ok ? rejected.value : [], dismissed: dismissed.ok ? dismissed.value : [] };
  }, [projectId]);
  const loaded = useAsyncValue(loader, version + tick);

  const sources = useMemo(() => loaded.value?.sources ?? [], [loaded.value]);
  const latest = useMemo<SchemaSource[]>(() => sources.filter((s) => s.latest && s.document).map((s) => ({ revisionId: s.revisionId, fileName: s.fileName, document: s.document as NonNullable<RevisionSource["document"]> })), [sources]);
  const trace = useMemo<TraceSources>(() => new Map(sources.map((s) => [s.revisionId, s.document])), [sources]);
  const rejected = useMemo(() => new Set(loaded.value?.rejected ?? []), [loaded.value]);
  const dismissed = useMemo(() => new Set(loaded.value?.dismissed ?? []), [loaded.value]);

  const refresh = useCallback(() => {
    setTick((t) => t + 1);
    reload();
  }, [reload]);

  const apply = useCallback<Modeling["apply"]>(
    async (change, options = {}) => {
      if (!projectId) return { ok: false, reason: "NOT_FOUND", message: "There is no active project." };
      const outcome = await changeDraft(projectId, change, options.actor ? { actor: options.actor } : {});
      if (outcome.ok) {
        setMessage(options.done ?? "Saved.");
        refresh();
      } else {
        if (outcome.reason === "STORAGE") reportStorageError(outcome.error);
        setMessage(describeFailure(outcome));
      }
      return outcome;
    },
    [projectId, refresh],
  );

  const decide = useCallback<Modeling["decide"]>(
    async (kind, key, present) => {
      if (!projectId) return;
      const out = await setDecision(projectId, kind, key, present);
      if (!out.ok) reportStorageError(out.error);
      refresh();
    },
    [projectId, refresh],
  );

  return { loading: draft.loading || !loaded.loaded, projectId, doc: draft.document, sources, latest, trace, rejected, dismissed, message, setMessage, apply, decide, refresh };
}
