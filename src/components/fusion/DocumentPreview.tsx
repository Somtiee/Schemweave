"use client";
import type { FusionBlock, FusionDocument, FusionIssue, FusionTable } from "@/core/fusion/types";
import { MAX_TABLE_PREVIEW_ROWS } from "@/core/fusion/limits";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/table";

/** Blocks shown in one preview. Longer documents are cut here and the cut is stated. */
const MAX_PREVIEW_BLOCKS = 200;

const SEVERITY_TONE = { error: "danger", warning: "warning", info: "neutral" } as const;

export function IssueList({ issues, label }: { issues: FusionIssue[]; label: string }) {
  if (issues.length === 0) return <p className="text-sm text-muted">No warnings.</p>;
  return (
    <ul aria-label={label} className="space-y-2">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`} className="flex flex-wrap items-start gap-2 text-sm">
          <Badge tone={SEVERITY_TONE[issue.severity]}>{issue.severity}</Badge>
          <span className="font-mono text-xs">{issue.code}</span>
          <span className="min-w-0 flex-1">
            <UntrustedText value={issue.message} />
            {issue.count !== undefined ? ` (${issue.count})` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TablePreview({ table }: { table: FusionTable }) {
  const rows = table.rows.slice(0, MAX_TABLE_PREVIEW_ROWS);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        <UntrustedText value={table.title} /> <span className="text-muted">({table.rows.length} rows)</span>
      </p>
      <Table caption={`Table ${table.title}`}>
        <thead>
          <tr>
            {table.columns.map((c) => (
              <Th key={c.name}>
                <UntrustedText value={c.name} /> <span className="normal-case">{c.type}</span>
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={table.sourceRows[r] ?? r}>
              {row.map((cell, c) => (
                <Td key={c} className="max-w-xs break-words">
                  <UntrustedText value={cell.raw ?? ""} />
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
      {table.rows.length > rows.length ? <p className="text-xs text-muted">Showing the first {rows.length} rows.</p> : null}
    </div>
  );
}

function BlockView({ block }: { block: FusionBlock }) {
  switch (block.kind) {
    case "heading":
      return <p className="font-semibold"><UntrustedText value={block.text} /></p>;
    case "paragraph":
      return <p className="text-sm"><UntrustedText value={block.text} /></p>;
    case "statement":
      return (
        <p className="rounded-md border-l-2 border-primary bg-surface-2 px-3 py-2 text-sm">
          <UntrustedText value={block.text} />{" "}
          <span className="text-xs text-muted">candidate: {block.reasons.join(", ")}</span>
        </p>
      );
    case "procedure":
      return (
        <ol className="list-decimal space-y-1 pl-6 text-sm">
          {block.steps.map((s) => (
            <li key={s.number}>
              <UntrustedText value={s.text} />
            </li>
          ))}
        </ol>
      );
    case "field":
      return (
        <p className="text-sm">
          <UntrustedText value={block.label} />: {block.value === null ? <span className="text-muted">no value in the file</span> : <UntrustedText value={block.value} />}{" "}
          <span className="text-xs text-muted">({block.fieldKind})</span>
        </p>
      );
    case "table":
      return <TablePreview table={block.table} />;
  }
}

/** Plain-text preview of a normalized document. Every value is rendered as text, never as markup. */
export function DocumentPreview({ document, label }: { document: FusionDocument; label: string }) {
  const shown = document.blocks.slice(0, MAX_PREVIEW_BLOCKS);
  return (
    <section aria-label={label} className="space-y-6" data-testid="document-preview">
      <div>
        <h2 className="text-base font-semibold">Warnings</h2>
        <div className="mt-2">
          <IssueList issues={document.issues} label="Document warnings" />
        </div>
      </div>
      {document.blocks.length === 0 ? (
        <p className="text-sm text-muted">No content was extracted from this file.</p>
      ) : (
        <div className="space-y-4">
          {shown.map((block) => (
            <div key={block.id} data-block-kind={block.kind}>
              <BlockView block={block} />
            </div>
          ))}
          {document.blocks.length > shown.length ? (
            <p className="text-xs text-muted">Showing the first {shown.length} of {document.blocks.length} blocks.</p>
          ) : null}
        </div>
      )}
    </section>
  );
}
