import type { ReactNode } from "react";

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong p-8 text-center" data-testid="empty-state">
      {icon}
      <p className="text-lg font-semibold tracking-tight">{title}</p>
      {children ? <div className="max-w-prose space-y-3 text-sm text-muted">{children}</div> : null}
    </div>
  );
}
