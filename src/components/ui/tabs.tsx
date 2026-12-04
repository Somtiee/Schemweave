"use client";
import { useId, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface TabDef {
  id: string;
  label: string;
  /** A short count or marker shown after the label. */
  badge?: ReactNode;
}

/**
 * Tabs with the ARIA tablist pattern: arrow keys, Home and End move between tabs. The panel is rendered by the
 * caller, which should give it `role="tabpanel"` and `aria-labelledby={tabId(group, id)}`.
 */
export function Tabs({ tabs, value, onChange, label, group }: { tabs: TabDef[]; value: string; onChange: (id: string) => void; label: string; group: string }) {
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    const target = tabs[next];
    if (target) {
      onChange(target.id);
      document.getElementById(tabId(group, target.id))?.focus();
    }
  };
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-border">
      {tabs.map((t, i) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            id={tabId(group, t.id)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(group, t.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "-mb-px inline-flex min-h-10 items-center gap-2 border-b-2 px-3 text-sm font-medium",
              selected ? "border-primary text-primary" : "border-transparent text-muted hover:text-fg",
            )}
          >
            {t.label}
            {t.badge !== undefined ? <span className="rounded-sm bg-surface-2 px-1.5 text-xs tabular-nums text-muted">{t.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export const tabId = (group: string, id: string): string => `${group}-tab-${id}`;
export const panelId = (group: string, id: string): string => `${group}-panel-${id}`;

/** A stable id prefix for one tab group. */
export function useTabGroup(): string {
  return useId().replace(/:/g, "");
}
