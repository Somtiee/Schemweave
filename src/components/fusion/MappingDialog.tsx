"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { tableToEntity } from "@/core/fusion/weavespec";
import type { FusionBlock, FusionDocument, FusionIssue, FusionTable } from "@/core/fusion/types";
import { newId } from "@/core/weavespec/ids";
import { addEntityToDraft } from "@/storage/repositories/documents";
import { IssueList } from "./DocumentPreview";

interface ColumnPick {
  include: boolean;
  fieldName: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** The latest revision of the document. Source references name this revision. */
  revisionId: string;
  fileName: string;
  document: FusionDocument;
  onCreated: (entityName: string) => void;
}

const tablesOf = (document: FusionDocument): FusionTable[] =>
  document.blocks.filter((b): b is Extract<FusionBlock, { kind: "table" }> => b.kind === "table").map((b) => b.table);

const picksFor = (table: FusionTable | undefined): ColumnPick[] => (table?.columns ?? []).map((c) => ({ include: true, fieldName: c.name }));

/**
 * Turns one imported table into a WeaveSpec entity. The user picks the columns, the field names and one primary
 * key. The entity is validated as part of the whole draft before it is saved.
 */
export function MappingDialog({ open, onClose, projectId, revisionId, fileName, document, onCreated }: Props) {
  const tables = tablesOf(document);
  const [tableIndex, setTableIndex] = useState(0);
  const [picks, setPicks] = useState<ColumnPick[]>(() => picksFor(tables[0]));
  const [keyColumn, setKeyColumn] = useState<number | null>(0);
  const [entityName, setEntityName] = useState(() => fileName.replace(/\.[^.]+$/, "").slice(0, 64));
  const [issues, setIssues] = useState<FusionIssue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const table = tables[tableIndex];

  const chooseTable = (index: number) => {
    setTableIndex(index);
    setPicks(picksFor(tables[index]));
    setKeyColumn(0);
    setIssues([]);
    setError(null);
  };

  const create = async () => {
    if (!table) return;
    setBusy(true);
    setError(null);
    const choices = picks.flatMap((p, column) => (p.include ? [{ column, fieldName: p.fieldName, primaryKey: keyColumn === column }] : []));
    const mapped = tableToEntity(table, { entityId: newId(), entityName, documentRevisionId: revisionId, newId, choices });
    if (!mapped.ok) {
      setIssues(mapped.issues);
      setBusy(false);
      return;
    }
    setIssues(mapped.issues);
    const saved = await addEntityToDraft(projectId, mapped.entity);
    setBusy(false);
    if (saved.ok) {
      onCreated(mapped.entity.name);
      return;
    }
    if (saved.issues) setIssues(saved.issues);
    else setError(saved.error.message);
  };

  return (
    <Modal open={open} onClose={onClose} label="Map a table to an entity" className="sm:max-w-2xl">
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">Map a table to an entity</h2>
        {tables.length === 0 ? (
          <p className="text-sm text-muted">This document has no table to map.</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              Choose the columns to keep and one primary key. Nothing is saved until you press Create entity. The entity is checked against the whole draft first.
            </p>
            <Field label="Table">
              <Select value={tableIndex} onChange={(e) => chooseTable(Number(e.target.value))}>
                {tables.map((t, i) => (
                  <option key={t.id} value={i}>
                    {t.title} ({t.rows.length} rows)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Entity name" hint="Up to 64 characters.">
              <Input value={entityName} maxLength={64} onChange={(e) => setEntityName(e.target.value)} />
            </Field>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Columns of the selected table</caption>
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted">
                    <th scope="col" className="px-3 py-2">Keep</th>
                    <th scope="col" className="px-3 py-2">Source column</th>
                    <th scope="col" className="px-3 py-2">Field name</th>
                    <th scope="col" className="px-3 py-2">Primary key</th>
                  </tr>
                </thead>
                <tbody>
                  {(table?.columns ?? []).map((column, i) => (
                    <tr key={`${column.name}-${i}`} className="border-b border-border">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Keep column ${column.name}`}
                          checked={picks[i]?.include ?? false}
                          onChange={(e) => setPicks((prev) => prev.map((p, j) => (j === i ? { ...p, include: e.target.checked } : p)))}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <UntrustedText value={column.name} /> <span className="text-xs text-muted">{column.type}</span>
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          aria-label={`Field name for ${column.name}`}
                          value={picks[i]?.fieldName ?? ""}
                          maxLength={64}
                          onChange={(e) => setPicks((prev) => prev.map((p, j) => (j === i ? { ...p, fieldName: e.target.value } : p)))}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="radio"
                          name="primary-key"
                          aria-label={`Use ${column.name} as primary key`}
                          checked={keyColumn === i}
                          onChange={() => setKeyColumn(i)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {issues.length > 0 ? <IssueList issues={issues} label="Mapping warnings" /> : null}
            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={create} disabled={busy || !table}>
                Create entity
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
