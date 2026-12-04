"use client";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { defaultForm, defaultTable, type ResolvedPage } from "@/core/app/resolve";
import type { BlockWidth, PageBlock } from "@/core/weavespec/schema";
import { cn } from "@/lib/utils";
import { InsightsPanel } from "./Insights";
import { ActivityView, ApprovalsView } from "./Pages";
import { RecordsView } from "./RecordsView";
import type { Rt } from "./runtime";

/** Grid classes for a block width. Every block is full width on a phone. Literal strings so the CSS build sees them. */
export const WIDTH_CLASS: Record<BlockWidth, string> = {
  full: "md:col-span-12",
  twoThirds: "md:col-span-12 lg:col-span-8",
  half: "md:col-span-6",
  third: "md:col-span-6 lg:col-span-4",
};

function Block({ rt, rp, block }: { rt: Rt; rp: ResolvedPage; block: PageBlock }) {
  switch (block.kind) {
    case "heading":
      return <h2 className="text-xl font-semibold tracking-tight"><UntrustedText value={block.text} /></h2>;
    case "text":
      return <p className="whitespace-pre-line text-sm"><UntrustedText value={block.text} /></p>;
    case "metric":
      return <InsightsPanel rt={rt} widgets={[block.widget]} columns={1} />;
    case "records": {
      const entity = rt.doc.entities.find((e) => e.id === block.entityId);
      if (!entity) return <p className="text-sm text-danger">This block lists records of an entity that no longer exists.</p>;
      const form = rt.doc.formDefinitions.find((f) => f.entityId === entity.id) ?? defaultForm(entity, `derived-form-${entity.id}`);
      const table = rt.doc.tableDefinitions.find((t) => t.entityId === entity.id) ?? defaultTable(entity, `derived-table-${entity.id}`);
      const inner: ResolvedPage = { page: { ...rp.page, id: block.id, title: block.title ?? entity.name, kind: "records", entityId: entity.id, layout: block.layout ?? "table" }, entity, form, table, dashboard: null };
      return <RecordsView rt={rt} rp={inner} />;
    }
    case "approvals":
      return <ApprovalsView rt={rt} rp={rp} />;
    case "activity":
      return <ActivityView rt={rt} rp={rp} />;
  }
}

/** A page built in the studio: its blocks in order, in a twelve-column grid on wide screens and one column on a phone. */
export function BlocksView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const blocks = rp.page.blocks ?? [];
  if (blocks.length === 0) return <p className="text-sm text-muted" data-testid="page-empty">This page has no content yet. Add blocks to it in the studio.</p>;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-12" data-testid="page-blocks">
      {blocks.map((b) => (
        <div key={b.id} className={cn("min-w-0", WIDTH_CLASS[b.width ?? "full"])} data-testid="page-block" data-kind={b.kind} data-width={b.width ?? "full"}>
          <Block rt={rt} rp={rp} block={b} />
        </div>
      ))}
    </div>
  );
}
