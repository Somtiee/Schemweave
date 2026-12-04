import type { Workflow } from "../../src/core/weavespec/schema";

export const NOW = { kind: "date" as const, iso: "2026-01-15" };

export interface TransitionSpec {
  id: string;
  event: string;
  from: string;
  to: string;
  priority?: number;
  guard?: string;
  actions?: { name: string; params: Record<string, unknown> }[];
}

/** Builds a Workflow with states a, b, c (a initial). */
export function makeWorkflow(transitions: TransitionSpec[], stateIds = ["a", "b", "c"]): Workflow {
  return {
    id: "wf",
    name: "W",
    states: stateIds.map((id, i) => ({ id, label: id, isInitial: i === 0, isFinal: false })),
    transitions: transitions.map((t) => ({
      id: t.id,
      event: t.event,
      from: t.from,
      to: t.to,
      priority: t.priority ?? 0,
      actions: t.actions ?? [],
      ...(t.guard !== undefined ? { guard: t.guard } : {}),
    })),
  };
}
