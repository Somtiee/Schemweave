import type { Workflow } from "@/core/weavespec/schema";
import { cn } from "@/lib/utils";

const COLS = 3;
const W = 132;
const H = 40;
const GX = 56;
const GY = 56;

/** Read-only state diagram. States sit on a grid in declaration order, transitions are arrows. A text list follows for screen readers. */
export function WorkflowDiagram({ workflow }: { workflow: Workflow }) {
  const pos = new Map<string, { x: number; y: number }>();
  workflow.states.forEach((s, i) => pos.set(s.id, { x: 16 + (i % COLS) * (W + GX), y: 16 + Math.floor(i / COLS) * (H + GY) }));
  const rows = Math.ceil(workflow.states.length / COLS);
  const width = 32 + Math.min(workflow.states.length, COLS) * W + (Math.min(workflow.states.length, COLS) - 1) * GX;
  const height = 32 + rows * H + (rows - 1) * GY;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface p-2" data-testid="workflow-diagram">
      <svg viewBox={`0 0 ${width} ${height}`} className="mx-auto h-auto w-full min-w-[20rem] max-w-3xl" role="img" aria-label={`State diagram of ${workflow.name}: ${workflow.states.length} states, ${workflow.transitions.length} transitions`}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className="fill-muted" />
          </marker>
        </defs>
        {workflow.transitions.map((t, i) => {
          const a = pos.get(t.from);
          const b = pos.get(t.to);
          if (!a || !b || t.from === t.to) return null;
          const ax = a.x + W / 2;
          const ay = a.y + H / 2;
          const bx = b.x + W / 2;
          const by = b.y + H / 2;
          const dx = bx - ax;
          const dy = by - ay;
          const len = Math.hypot(dx, dy) || 1;
          // Distance from a node's center to its edge along the direction of the arrow.
          const edge = Math.min(Math.abs(dx) > 0 ? W / 2 / (Math.abs(dx) / len) : Infinity, Math.abs(dy) > 0 ? H / 2 / (Math.abs(dy) / len) : Infinity);
          // Offset sideways per transition so parallel arrows stay apart.
          const off = ((i % 3) - 1) * 7;
          const nx = (-dy / len) * off;
          const ny = (dx / len) * off;
          const sx = ax + (dx / len) * edge + nx;
          const sy = ay + (dy / len) * edge + ny;
          const ex = bx - (dx / len) * (edge + 3) + nx;
          const ey = by - (dy / len) * (edge + 3) + ny;
          return <path key={t.id} d={`M${sx} ${sy}L${ex} ${ey}`} fill="none" strokeWidth={1.6} className="stroke-muted" markerEnd="url(#arrow)" />;
        })}
        {workflow.states.map((s) => {
          const p = pos.get(s.id)!;
          return (
            <g key={s.id}>
              <rect x={p.x} y={p.y} width={W} height={H} rx={6} strokeWidth={s.isInitial ? 2.2 : 1.4} className={cn("fill-surface-2", s.isInitial ? "stroke-primary" : s.isFinal ? "stroke-success" : "stroke-border-strong")} />
              <text x={p.x + W / 2} y={p.y + H / 2 + 4} textAnchor="middle" className="fill-fg font-mono text-[11px]">
                {s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="px-2 pb-1 text-center text-xs text-muted">
        <span className="text-primary">Indigo outline</span> marks the initial state, <span className="text-success">green outline</span> a final state.
      </p>
    </div>
  );
}
