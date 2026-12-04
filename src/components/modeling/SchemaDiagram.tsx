"use client";
import "@xyflow/react/dist/style.css";
import { useCallback, useMemo, useState } from "react";
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Connection, type Edge, type Node, type NodeChangeset, type NodeProps } from "@xyflow/react";
import { useTheme } from "next-themes";
import { Key, Link2 } from "lucide-react";
import type { Entity, WeaveSpecDocument } from "@/core/weavespec/schema";
import type { Layout } from "@/storage/repositories/modeling";

/**
 * The entity-relationship canvas. Entities are cards with their fields, relationships are edges. Positions are
 * kept by the page (and stored), so the layout survives a reload. Connecting two entities asks the page to create a
 * relationship; the canvas itself never changes the draft.
 */

interface EntityData extends Record<string, unknown> {
  entity: Entity;
  selectedFieldId: string | null;
  onField: (entityId: string, fieldId: string) => void;
}

const MAX_FIELDS_SHOWN = 8;

function EntityNode({ data, selected }: NodeProps<Node<EntityData>>) {
  const { entity } = data;
  const shown = entity.fields.slice(0, MAX_FIELDS_SHOWN);
  return (
    <div className={`w-60 rounded-lg border bg-surface text-fg shadow-sm ${selected ? "border-primary ring-2 ring-primary" : "border-border-strong"}`} data-testid="entity-node">
      <Handle type="target" position={Position.Left} />
      <div className="rounded-t-lg border-b border-border bg-surface-2 px-3 py-2 text-sm font-semibold">{entity.name}</div>
      <ul className="divide-y divide-border">
        {shown.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              onClick={() => data.onField(entity.id, f.id)}
              className={`nodrag flex min-h-8 w-full items-center gap-2 px-3 py-1 text-left text-xs hover:bg-surface-2 ${data.selectedFieldId === f.id ? "bg-primary-soft" : ""}`}
              aria-label={`Inspect field ${f.name} of ${entity.name}`}
            >
              {f.isPrimaryKey ? <Key className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" /> : f.foreignKey ? <Link2 className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" /> : <span className="h-3 w-3 shrink-0" />}
              <span className="min-w-0 flex-1 truncate font-mono">{f.name}</span>
              <span className="shrink-0 text-muted">{f.fieldType}</span>
            </button>
          </li>
        ))}
        {entity.fields.length > shown.length ? <li className="px-3 py-1 text-xs text-muted">and {entity.fields.length - shown.length} more</li> : null}
      </ul>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { entity: EntityNode };

export function defaultPosition(index: number): { x: number; y: number } {
  return { x: (index % 3) * 320 + 20, y: Math.floor(index / 3) * 300 + 20 };
}

export interface SchemaDiagramProps {
  doc: WeaveSpecDocument;
  layout: Layout;
  /** False on small screens: the canvas can be viewed but not edited, and the forms are the way to edit. */
  editable: boolean;
  selectedEntityId: string | null;
  selectedFieldId: string | null;
  selectedRelationshipId: string | null;
  onSelectEntity: (id: string | null) => void;
  onSelectField: (entityId: string, fieldId: string) => void;
  onSelectRelationship: (id: string) => void;
  onMoved: (layout: Layout) => void;
  onConnect: (fromEntityId: string, toEntityId: string) => void;
}

export function SchemaDiagram(props: SchemaDiagramProps) {
  const { doc, layout, editable } = props;
  const { resolvedTheme } = useTheme();
  const { onSelectField } = props;
  // The canvas measures each card. Nodes are rebuilt from the draft, so the sizes are kept here and handed back;
  // without them a rebuilt node is not measured again and its edges are not drawn.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const nodes = useMemo<Node<EntityData>[]>(
    () =>
      doc.entities.map((entity, i) => ({
        id: entity.id,
        type: "entity",
        position: layout[entity.id] ?? defaultPosition(i),
        selected: props.selectedEntityId === entity.id,
        draggable: editable,
        ...(measured[entity.id] ? { measured: measured[entity.id] } : {}),
        data: { entity, selectedFieldId: props.selectedFieldId, onField: onSelectField },
      })),
    [doc.entities, layout, editable, measured, props.selectedEntityId, props.selectedFieldId, onSelectField],
  );

  const edges = useMemo<Edge[]>(
    () =>
      doc.relationships.map((r) => ({
        id: r.id,
        source: r.fromEntityId,
        target: r.toEntityId,
        label: r.cardinality,
        selected: props.selectedRelationshipId === r.id,
        markerEnd: { type: MarkerType.ArrowClosed },
        ariaLabel: `Relationship ${doc.entities.find((e) => e.id === r.fromEntityId)?.name ?? ""} ${r.cardinality} ${doc.entities.find((e) => e.id === r.toEntityId)?.name ?? ""}`,
      })),
    [doc.relationships, doc.entities, props.selectedRelationshipId],
  );

  const { onMoved, onSelectEntity, onConnect, onSelectRelationship } = props;
  // React Flow 13 hands over a changeset. Only a finished drag (dragging === false) is stored, so a drag is one write.
  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node<EntityData>>) => {
      const sizes: Record<string, { width: number; height: number }> = {};
      for (const c of changes.getByType("dimensions")) if (c.dimensions) sizes[c.id] = { width: c.dimensions.width, height: c.dimensions.height };
      if (Object.keys(sizes).length > 0) {
        setMeasured((prev) => {
          const changed = Object.entries(sizes).some(([id, s]) => prev[id]?.width !== s.width || prev[id]?.height !== s.height);
          return changed ? { ...prev, ...sizes } : prev;
        });
      }
      const moved: Layout = {};
      for (const c of changes.getByType("position")) if (c.position && c.dragging === false) moved[c.id] = c.position;
      if (Object.keys(moved).length > 0) onMoved({ ...layout, ...moved });
    },
    [layout, onMoved],
  );

  return (
    <div className="h-[32rem] w-full overflow-hidden rounded-lg border border-border bg-surface" data-testid="schema-diagram" role="group" aria-label="Entity relationship diagram">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        forceColorMode={resolvedTheme === "dark" ? "dark" : "light"}
        fitView
        nodesDraggable={editable}
        nodesConnectable={editable}
        elementsSelectable
        onNodesChange={onNodesChange}
        onNodeClick={(_, n) => onSelectEntity(n.id)}
        onPaneClick={() => onSelectEntity(null)}
        onEdgeClick={(_, e) => onSelectRelationship(e.id)}
        onConnect={(c: Connection) => {
          if (editable && c.source && c.target && c.source !== c.target) onConnect(c.source, c.target);
        }}
        proOptions={{ hideAttribution: true }}
        minZoom={0.3}
        maxZoom={1.5}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
