"use client";
import { useMemo } from "react";
import { LoadingState } from "@/components/shared/StateViews";
import { CrossVersionPanel, type CompareSource } from "./CrossVersionPanel";
import { useSync } from "./useSync";

/** The cross-version simulation as it appears in WeaveLab: published versions and the draft are the choices. */
export function LabCompare() {
  const s = useSync();
  const sources = useMemo<CompareSource[]>(() => {
    const out: CompareSource[] = s.versions.flatMap((v) => (v.doc ? [{ id: v.row.id, label: `Version ${v.row.versionNumber}${v.active ? " (active)" : ""}`, doc: v.doc }] : []));
    if (s.m.doc) out.push({ id: "draft", label: "The draft", doc: s.m.doc });
    return out;
  }, [s.versions, s.m.doc]);
  if (!s.loaded) return <LoadingState />;
  return <CrossVersionPanel sources={sources} data={s.data} defaultA={s.versions[0]?.row.id ?? "draft"} defaultB="draft" />;
}
