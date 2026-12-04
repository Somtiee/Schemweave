"use client";
import { useMemo, useState } from "react";
import { FileClock } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { Tabs, panelId, useTabGroup } from "@/components/ui/tabs";
import { Timeline } from "./Timeline";
import { ChangeInspector } from "./ChangeInspector";
import { CrossVersionPanel, type CompareSource } from "./CrossVersionPanel";
import { MergePanel } from "./MergePanel";
import { RevisionUpload } from "./RevisionUpload";
import { useSync } from "./useSync";
import { VersionsPanel } from "./VersionsPanel";

/** WeaveSync: revised documents, the review of what they change, version history with rollback, and cross-version simulation. */
export function SyncWorkbench() {
  const s = useSync();
  const group = useTabGroup();
  const [tab, setTab] = useState("documents");
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const sources = useMemo<CompareSource[]>(() => {
    const out: CompareSource[] = [];
    for (const v of s.versions) if (v.doc) out.push({ id: v.row.id, label: `Version ${v.row.versionNumber}${v.active ? " (active)" : ""}`, doc: v.doc });
    if (s.m.doc) out.push({ id: "draft", label: "The draft", doc: s.m.doc });
    return out;
  }, [s.versions, s.m.doc]);

  if (!s.loaded) return <LoadingState />;
  if (!s.m.doc) return <p className="text-sm text-danger" role="alert">The draft has errors that stop it from loading, so revisions cannot be compared. Open the validation center.</p>;
  const pendingDoc = s.docs.find((d) => d.importedDocumentId === inspecting) ?? null;
  const pending = s.docs.filter((d) => d.pending);
  const open = (id: string) => {
    setNotice("");
    setInspecting(id);
    setTab("inspector");
  };

  return (
    <div className="space-y-5" data-testid="sync">
      <Tabs
        group={group}
        label="Version history sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "documents", label: "Document revisions", badge: pending.length > 0 ? <Badge tone="warning" data-testid="pending-count">{pending.length}</Badge> : undefined },
          { id: "inspector", label: "Change inspector" },
          { id: "versions", label: "Versions and rollback" },
          { id: "compare", label: "Compare versions" },
          { id: "merge", label: "Merge" },
          { id: "timeline", label: "Timeline" },
        ]}
      />
      <div role="tabpanel" id={panelId(group, tab)} aria-labelledby={`${group}-tab-${tab}`} className="space-y-5">
        {tab === "documents" ? (
          <>
            {notice ? <p role="status" className="rounded-md border border-border bg-surface p-3 text-sm" data-testid="apply-result">{notice}</p> : null}
            <RevisionUpload s={s} />
            <section aria-labelledby="dl-heading" className="space-y-3">
              <h3 id="dl-heading" className="text-base font-semibold">Documents and their revisions</h3>
              {s.docs.length === 0 ? (
                <EmptyState title="No document yet" icon={<FileClock className="h-8 w-8 text-muted" aria-hidden="true" />}>
                  <p>Import the documents a model is built from first. Then upload a revised file here to see what it changes.</p>
                </EmptyState>
              ) : (
                <Table caption="Documents, the revision the model reflects and the latest stored revision">
                  <thead><tr><Th>Document</Th><Th>Revisions</Th><Th>In the model</Th><Th>Latest</Th><Th>Status</Th></tr></thead>
                  <tbody data-testid="sync-docs">
                    {s.docs.map((d) => {
                      const n = (id: string) => d.revisions.findIndex((r) => r.id === id) + 1;
                      return (
                        <tr key={d.importedDocumentId} data-testid="sync-doc" data-file={d.fileName} data-pending={d.pending ? "yes" : "no"}>
                          <Td className="font-medium"><UntrustedText value={d.fileName} /></Td>
                          <Td className="tabular-nums">{d.revisions.length}</Td>
                          <Td className="tabular-nums">revision {n(d.adoptedRevisionId)}</Td>
                          <Td className="tabular-nums">revision {n(d.latestRevisionId)}</Td>
                          <Td>
                            {d.pending ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone="warning">revision waiting for review</Badge>
                                <Button size="sm" onClick={() => open(d.importedDocumentId)} data-testid="review-revision">Review the changes</Button>
                              </div>
                            ) : (
                              <Badge tone="success">the model reflects the latest revision</Badge>
                            )}
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              )}
            </section>
          </>
        ) : null}
        {tab === "inspector" ? (
          pendingDoc && pendingDoc.pending ? (
            <ChangeInspector key={`${pendingDoc.importedDocumentId}:${pendingDoc.latestRevisionId}`} s={s} doc={pendingDoc} onDone={(message) => { setInspecting(null); setNotice(message ?? ""); setTab("documents"); }} />
          ) : (
            <div className="space-y-3" data-testid="inspector-empty">
              <p className="text-sm text-muted">{pending.length === 0 ? "No revision waits for review. Upload a revised document to start." : "Choose a document whose revision waits for review."}</p>
              {pending.map((d) => <Button key={d.importedDocumentId} variant="secondary" onClick={() => open(d.importedDocumentId)}>Review <UntrustedText value={d.fileName} /></Button>)}
            </div>
          )
        ) : null}
        {tab === "versions" ? <VersionsPanel s={s} /> : null}
        {tab === "compare" ? (
          <CrossVersionPanel sources={sources} data={s.data} defaultA={s.versions[0]?.row.id ?? "draft"} defaultB="draft" />
        ) : null}
        {tab === "merge" ? <MergePanel s={s} /> : null}
        {tab === "timeline" ? <Timeline s={s} /> : null}
      </div>
    </div>
  );
}
