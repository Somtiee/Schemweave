"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { PreviewLabel } from "@/components/shared/PreviewLabel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { step } from "@/core/workflow/interpreter";
import type { ActionLogEntry, RecordStore } from "@/core/workflow/types";
import { inventorySample } from "@/lib/samples/inventory";
import { cn } from "@/lib/utils";
import { approvalRoute } from "./route";

const NOW = { kind: "date" as const, iso: "2026-01-15" };
const EVENTS = ["submit", "approve", "reject"] as const;

const money = (n: number) => n.toLocaleString("en-US");

/**
 * An illustration of how a revised policy changes a route. The rules are the demo procurement policy's own sentences,
 * written out here as plain code. The real comparison runs the generated workflow of your own project on the version
 * history page, so this component says it is an illustration.
 */
export function RouteComparator() {
  const id = useId();
  const [amount, setAmount] = useState(750_000);
  const a = approvalRoute(amount, 1);
  const b = approvalRoute(amount, 2);
  const diff = a.length - b.length;
  return (
    <div className="sw-frame" data-testid="route-comparator">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <p className="text-sm font-medium">Procurement approval: one request, two policies</p>
        <PreviewLabel>Illustration: synthetic policy</PreviewLabel>
      </div>
      <div className="space-y-6 p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <label htmlFor={`${id}-range`} className="text-sm font-medium">
              Purchase amount
            </label>
            <input
              id={`${id}-range`}
              type="range"
              min={0}
              max={2_000_000}
              step={5_000}
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              aria-valuetext={`${money(amount)}`}
              className="mt-2 h-8 w-full accent-primary"
              data-testid="route-range"
            />
          </div>
          <p className="tabular text-3xl font-semibold tracking-tight sm:text-right" data-testid="route-amount">
            {money(amount)}
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {([[1, a, "Policy version 1", "Director approval above 500,000"], [2, b, "Policy version 2", "Director approval above 1,000,000"]] as const).map(([v, route, title, rule]) => (
            <div key={v} className={cn("rounded-lg border p-4", v === 2 ? "border-primary bg-primary-soft" : "border-border bg-bg")} data-testid={`route-v${v}`}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold">{title}</p>
                <p className="tabular text-sm text-muted" data-testid={`route-count-v${v}`}>
                  {route.length} approval{route.length === 1 ? "" : "s"}
                </p>
              </div>
              <p className="mt-0.5 text-xs text-muted">{rule}</p>
              <ol className="mt-4 space-y-2">
                {route.map((r, i) => (
                  <li key={r.role} className="flex items-center gap-3 rounded-md border border-border bg-surface px-3 py-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary font-mono text-xs text-primary-fg">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{r.role}</span>
                      <span className="block text-xs text-muted">{r.why}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        <p className="text-sm" role="status" aria-live="polite" data-testid="route-summary">
          {diff > 0 ? `Under version 2 this request needs ${diff} fewer approval${diff === 1 ? "" : "s"}.` : "Both policies send this request through the same approvals."}
        </p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span>The thresholds are those of the demo procurement policy. In the product, the route is produced by your own workflow, not by this code.</span>
          <Link href="/projects/new" className="inline-flex min-h-9 items-center gap-1 font-semibold text-primary hover:underline">
            Build it from the demo documents
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </p>
      </div>
    </div>
  );
}

/**
 * Runs the real Foundation workflow interpreter on the synthetic PurchaseOrderStatus sample.
 * The engine is real. The simulation laboratory interface around it is a preview.
 */
export function SimulationPreview() {
  const workflow = useMemo(() => inventorySample().workflows[0]!, []);
  const initial = workflow.states.find((s) => s.isInitial)!.id;
  const [state, setState] = useState(initial);
  const [store, setStore] = useState<RecordStore>({});
  const [log, setLog] = useState<ActionLogEntry[]>([]);

  const fire = (name: string) => {
    const result = step(workflow, state, store, { name }, NOW);
    setLog((l) => [...l, result.log]);
    if (result.accepted) {
      setState(result.state);
      setStore(result.store);
    }
  };
  const reset = () => {
    setState(initial);
    setStore({});
    setLog([]);
  };
  const audit = store.__auditEvents?.length ?? 0;

  return (
    <div className="sw-frame" data-testid="simulation-preview">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <p className="text-sm font-medium">PurchaseOrderStatus (synthetic sample)</p>
        <PreviewLabel>Real engine, preview interface</PreviewLabel>
      </div>
      <div className="grid gap-6 p-4 md:grid-cols-2 sm:p-6">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Current state</p>
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Workflow states">
              {workflow.states.map((s) => (
                <li key={s.id}>
                  <span
                    data-testid={s.id === state ? "sim-current-state" : undefined}
                    aria-current={s.id === state ? "true" : undefined}
                    className={cn("inline-flex min-h-8 items-center rounded-md border px-3 font-mono text-xs transition-colors", s.id === state ? "border-primary bg-primary-soft font-semibold text-primary" : "border-border-strong text-muted")}
                  >
                    {s.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Send an event</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EVENTS.map((e) => (
                <Button key={e} variant="secondary" size="sm" onClick={() => fire(e)} data-testid={`sim-event-${e}`}>
                  {e}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={reset} aria-label="Reset the simulation">
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">Try approve first: the engine rejects an event that no transition accepts and changes nothing.</p>
          </div>
          <p className="text-sm">
            Audit events written by actions: <strong className="tabular" data-testid="sim-audit-count">{audit}</strong>
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Action log</p>
          <ol className="mt-2 max-h-64 space-y-2 overflow-y-auto" data-testid="sim-log" aria-live="polite">
            {log.length === 0 ? <li className="text-sm text-muted">No events yet.</li> : null}
            {log.map((entry, i) => (
              <li key={i} className="rounded-md border border-border bg-bg px-3 py-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs">{entry.eventName}</span>
                  <Badge tone={entry.outcome === "accepted" ? "success" : "danger"}>{entry.outcome === "accepted" ? "accepted" : (entry.reasonCode ?? "rejected")}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {entry.sourceState}
                  {entry.targetState ? ` → ${entry.targetState}` : " (unchanged)"}
                  {entry.invokedActions.length > 0 ? `, actions: ${entry.invokedActions.join(", ")}` : ""}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
