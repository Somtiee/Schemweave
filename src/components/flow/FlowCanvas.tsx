"use client";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge, type Node, type NodeChangeset, type NodeProps } from "@xyflow/react";
import { useTheme } from "next-themes";
import { KINDS } from "@/core/flow/kinds";
import { autoLayout, type FlowLayout } from "@/core/flow/edit";
import type { Workflow, WorkflowNodeKind, WorkflowState } from "@/core/weavespec/schema";
import type { ValidationIssue } from "@/core/weavespec/validate";

/**
 * The WeaveFlow canvas. Nodes are workflow states, edges are transitions. The canvas never changes the draft itself:
 * every change (connect, drop, delete, move) is handed to the page, which applies it through the validated path.
 */

export const DRAG_TYPE = "application/x-weaveflow-kind";

export interface Highlight {
  current: string | null;
  visited: ReadonlySet<string>;
  taken: ReadonlySet<string>;
}

interface FlowNodeData extends Record<string, unknown> {
  state: WorkflowState;
  errors: number;
  warnings: number;
  highlight: "current" | "visited" | null;
}

const ORIGIN_LABEL = { rule: "from rules", procedure: "from procedure", structure: "structure", manual: "manual" } as const;

function FlowNode({ data, selected }: NodeProps<Node<FlowNodeData>>) {
  const s = data.state;
  const kind = s.kind ? KINDS[s.kind].label : s.isFinal ? "Final state" : "State";
  const ring = data.highlight === "current" ? "ring-4 ring-accent" : data.highlight === "visited" ? "ring-2 ring-primary" : selected ? "ring-2 ring-primary" : "";
  const klass = s.kind ? KINDS[s.kind].nodeClass : s.isFinal ? "final" : "automatic";
  const stripe = klass === "waiting" ? "bg-primary" : klass === "final" ? "bg-thread" : "bg-border-strong";
  const border = data.errors > 0 ? "border-danger" : data.warnings > 0 ? "border-warning" : "border-border-strong";
  return (
    <div className={`w-52 rounded-lg border bg-surface text-fg shadow-sm ${border} ${ring}`} data-testid="flow-node" data-node={s.id} data-kind={s.kind ?? "state"} data-highlight={data.highlight ?? ""}>
      {s.isInitial ? null : <Handle type="target" position={Position.Left} />}
      <div className={`h-1 rounded-t-lg ${stripe}`} aria-hidden="true" />
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
        <span>{kind}</span>
        {data.errors + data.warnings > 0 ? (
          <span className={data.errors > 0 ? "text-danger" : "text-warning"} data-testid="node-issues">
            {data.errors > 0 ? `${data.errors} error${data.errors === 1 ? "" : "s"}` : `${data.warnings} warning${data.warnings === 1 ? "" : "s"}`}
          </span>
        ) : null}
      </div>
      <div className="space-y-1 px-3 py-2">
        <p className="text-sm font-semibold leading-snug">{s.label}</p>
        {s.role ? <p className="text-xs text-muted">Role: {s.role}</p> : null}
        {s.provenance ? <p className="text-[11px] text-muted">{ORIGIN_LABEL[s.provenance.origin]}</p> : null}
      </div>
      {s.isFinal ? null : <Handle type="source" position={Position.Right} />}
    </div>
  );
}

const nodeTypes = { flow: FlowNode };

export interface FlowCanvasProps {
  workflow: Workflow;
  layout: FlowLayout;
  editable: boolean;
  selected: { kind: "node" | "edge"; id: string } | null;
  issues: ReadonlyMap<string, ValidationIssue[]>;
  highlight?: Highlight;
  /** Rule expressions by id, shown on the edges that depend on them. */
  ruleText?: ReadonlyMap<string, string>;
  onSelect?: (sel: { kind: "node" | "edge"; id: string } | null) => void;
  onMoved?: (layout: FlowLayout) => void;
  onConnect?: (from: string, to: string) => void;
  onDropKind?: (kind: WorkflowNodeKind, position: { x: number; y: number }) => void;
  onDelete?: (nodeIds: string[], edgeIds: string[]) => void;
  label?: string;
}

function edgeLabel(t: Workflow["transitions"][number], ruleText?: ReadonlyMap<string, string>): string {
  const base = t.label ?? t.event;
  if (!t.ruleIds || t.ruleIds.length === 0) return base;
  const text = t.ruleIds.map((id) => ruleText?.get(id) ?? id).join(" and ");
  return `${base} · ${(t.ruleMode ?? "holds") === "holds" ? "if" : "unless"} ${text}`.slice(0, 120);
}

function Canvas(props: FlowCanvasProps) {
  const { workflow, layout, editable, highlight, issues, ruleText } = props;
  const { resolvedTheme } = useTheme();
  const { screenToFlowPosition, fitView } = useReactFlow();
  // When nodes are added or removed, fit the view again so that every node, including a new one, is on screen.
  const nodeKey = workflow.states.map((s) => s.id).join("|");
  useEffect(() => {
    const timer = setTimeout(() => void fitView({ padding: 0.15, maxZoom: 1.2 }), 60);
    return () => clearTimeout(timer);
  }, [nodeKey, fitView]);
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const auto = useMemo(() => autoLayout(workflow), [workflow]);

  const nodes = useMemo<Node<FlowNodeData>[]>(
    () =>
      workflow.states.map((s) => {
        const list = issues.get(s.id) ?? [];
        return {
          id: s.id,
          type: "flow",
          position: layout[s.id] ?? auto[s.id] ?? { x: 0, y: 0 },
          selected: props.selected?.kind === "node" && props.selected.id === s.id,
          draggable: editable,
          ...(measured[s.id] ? { measured: measured[s.id] } : {}),
          data: {
            state: s,
            errors: list.filter((i) => i.severity === "error").length,
            warnings: list.filter((i) => i.severity === "warning").length,
            highlight: highlight ? (highlight.current === s.id ? "current" : highlight.visited.has(s.id) ? "visited" : null) : null,
          },
        };
      }),
    [workflow.states, layout, auto, editable, measured, issues, highlight, props.selected],
  );

  const edges = useMemo<Edge[]>(
    () =>
      workflow.transitions.map((t) => {
        const taken = highlight?.taken.has(t.id) ?? false;
        const bad = (issues.get(t.id) ?? []).some((i) => i.severity === "error");
        return {
          id: t.id,
          source: t.from,
          target: t.to,
          label: edgeLabel(t, ruleText),
          selected: props.selected?.kind === "edge" && props.selected.id === t.id,
          animated: taken,
          markerEnd: { type: MarkerType.ArrowClosed },
          ...(taken ? { style: { strokeWidth: 3, stroke: "var(--color-accent, #0f766e)" } } : bad ? { style: { stroke: "var(--color-danger, #b91c1c)" } } : {}),
          ariaLabel: `Transition ${t.event} from ${workflow.states.find((s) => s.id === t.from)?.label ?? t.from} to ${workflow.states.find((s) => s.id === t.to)?.label ?? t.to}${taken ? ", taken in this run" : ""}`,
        };
      }),
    [workflow.transitions, workflow.states, highlight, issues, ruleText, props.selected],
  );

  const { onMoved } = props;
  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node<FlowNodeData>>) => {
      const sizes: Record<string, { width: number; height: number }> = {};
      for (const c of changes.getByType("dimensions")) if (c.dimensions) sizes[c.id] = { width: c.dimensions.width, height: c.dimensions.height };
      if (Object.keys(sizes).length > 0) {
        setMeasured((prev) => (Object.entries(sizes).some(([id, s]) => prev[id]?.width !== s.width || prev[id]?.height !== s.height) ? { ...prev, ...sizes } : prev));
      }
      const moved: FlowLayout = {};
      for (const c of changes.getByType("position")) if (c.position && c.dragging === false) moved[c.id] = c.position;
      if (onMoved && Object.keys(moved).length > 0) {
        const full: FlowLayout = {};
        for (const s of workflow.states) full[s.id] = layout[s.id] ?? auto[s.id] ?? { x: 0, y: 0 };
        onMoved({ ...full, ...moved });
      }
    },
    [onMoved, workflow.states, layout, auto],
  );

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const kind = e.dataTransfer.getData(DRAG_TYPE) as WorkflowNodeKind;
    if (!editable || !props.onDropKind || !(kind in KINDS)) return;
    e.preventDefault();
    props.onDropKind(kind, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  return (
    <div
      className="h-[min(78vh,46rem)] min-h-[30rem] w-full overflow-hidden rounded-lg border border-border bg-surface shadow-[var(--shadow-sm)]"
      data-testid="flow-canvas"
      role="group"
      aria-label={props.label ?? `Workflow ${workflow.name}`}
      onDragOver={(e) => {
        if (!editable) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }}
      onDrop={onDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        forceColorMode={resolvedTheme === "dark" ? "dark" : "light"}
        fitView
        nodesDraggable={editable}
        nodesConnectable={editable}
        elementsSelectable
        deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => props.onSelect?.({ kind: "node", id: n.id })}
        onEdgeClick={(_, e) => props.onSelect?.({ kind: "edge", id: e.id })}
        onPaneClick={() => props.onSelect?.(null)}
        onDelete={({ nodes: ns, edges: es }) => {
          if (editable) props.onDelete?.(ns.map((n) => n.id), es.map((x) => x.id));
        }}
        onConnect={(c: Connection) => {
          if (editable && c.source && c.target) props.onConnect?.(c.source, c.target);
        }}
        proOptions={{ hideAttribution: true }}
        minZoom={0.2}
        maxZoom={1.6}
      >
        <Background gap={20} size={1.2} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable ariaLabel="Workflow overview" />
      </ReactFlow>
    </div>
  );
}

export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}
