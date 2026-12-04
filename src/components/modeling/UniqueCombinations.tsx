"use client";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import type { Value } from "@/core/expression/evaluator";
import { addUniqueConstraint, constraintLabel, findDuplicates, removeUniqueConstraint, updateUniqueConstraint, type CompositeViolation, type UniqueConstraint } from "@/core/schema/composite";
import type { EditIssue, EditResult } from "@/core/schema/edit";
import type { Entity, WeaveSpecDocument } from "@/core/weavespec/schema";
import { listRecordsOf } from "@/storage/repositories/flow";
import type { Modeling } from "./useModeling";

type Run = (m: Modeling, change: (doc: WeaveSpecDocument) => EditResult, done: string) => Promise<EditIssue[] | null>;

const NULLS_TEXT: Record<UniqueConstraint["nulls"], string> = {
  distinct: "A record with any of these fields empty is never a duplicate",
  equal: "Empty counts as a value: two records empty in the same fields are duplicates",
};

/**
 * Unique combinations of one entity: add, edit and remove. Before a combination is saved, the stored records are
 * checked, and a combination that existing records already break is refused with the records named.
 */
export function UniqueCombinations({ m, entity, run }: { m: Modeling; entity: Entity; run: Run }) {
  const list = entity.uniqueConstraints ?? [];
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [fieldIds, setFieldIds] = useState<string[]>([]);
  const [nulls, setNulls] = useState<UniqueConstraint["nulls"]>("distinct");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const [dups, setDups] = useState<CompositeViolation[]>([]);
  const [rows, setRows] = useState<Array<{ id: string; fields: Record<string, Value> }>>([]);

  useEffect(() => {
    let live = true;
    if (!m.projectId || editing === null) return;
    void listRecordsOf(m.projectId, entity.id).then((r) => {
      if (live && r.ok) setRows(r.value.map((x) => ({ id: x.id, fields: x.fields })));
    });
    return () => {
      live = false;
    };
  }, [m.projectId, entity.id, editing]);

  const open = (c?: UniqueConstraint) => {
    setEditing(c ? c.id : "new");
    setFieldIds(c ? [...c.fieldIds] : []);
    setNulls(c?.nulls ?? "distinct");
    setName(c?.name ?? "");
    setErrors([]);
    setDups([]);
  };

  const save = async () => {
    const draft: UniqueConstraint = { id: "check", fieldIds, nulls };
    const found = fieldIds.length >= 2 ? findDuplicates(entity, draft, rows) : [];
    setDups(found);
    if (found.length > 0) return;
    const input = { fieldIds, nulls, ...(name.trim() ? { name } : {}) };
    const issues = await run(m, (d) => (editing === "new" ? addUniqueConstraint(d, entity.id, input) : updateUniqueConstraint(d, entity.id, editing as string, input)), "Saved the unique combination.");
    setErrors(issues ?? []);
    if (!issues) setEditing(null);
  };

  return (
    <section className="space-y-2 rounded-md border border-border p-3" aria-label={`Unique combinations of ${entity.name}`} data-testid="unique-combinations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Unique combinations</h3>
        {editing === null ? (
          <Button size="sm" variant="secondary" onClick={() => open()} data-testid="uq-add" disabled={entity.fields.length < 2}>
            Add a combination
          </Button>
        ) : null}
      </div>
      {list.length === 0 && editing === null ? <p className="text-xs text-muted">None. Each field can still be unique on its own.</p> : null}
      <ul className="space-y-1">
        {list.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="uq-item">
            <span className="font-mono text-xs"><UntrustedText value={constraintLabel(entity, c)} /></span>
            <Badge>{c.nulls === "distinct" ? "empty never duplicates" : "empty is a value"}</Badge>
            <Button size="sm" variant="ghost" onClick={() => open(c)} aria-label={`Edit the combination ${constraintLabel(entity, c)}`}>Edit</Button>
            <Button size="sm" variant="ghost" onClick={async () => setErrors((await run(m, (d) => removeUniqueConstraint(d, entity.id, c.id), "Removed the unique combination.")) ?? [])} aria-label={`Remove the combination ${constraintLabel(entity, c)}`} data-testid="uq-remove">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {editing !== null ? (
        <div className="space-y-3 rounded-md bg-surface-2 p-3" data-testid="uq-editor">
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Fields that must be unique together (two to eight)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {entity.fields.map((f) => (
                <label key={f.id} className="flex min-h-8 items-center gap-2 text-sm">
                  <input type="checkbox" className="h-6 w-6" checked={fieldIds.includes(f.id)} onChange={(e) => setFieldIds((ids) => (e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id)))} data-testid={`uq-field-${f.name}`} />
                  <UntrustedText value={f.name} />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2 sm:grid-cols-2">
            <FormField label="Empty values">
              <Select value={nulls} onChange={(e) => setNulls(e.target.value as UniqueConstraint["nulls"])} data-testid="uq-nulls">
                <option value="distinct">{NULLS_TEXT.distinct}</option>
                <option value="equal">{NULLS_TEXT.equal}</option>
              </Select>
            </FormField>
            <FormField label="Name (optional)">
              <Input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} data-testid="uq-name" />
            </FormField>
          </div>
          {dups.length > 0 ? (
            <div role="alert" className="text-sm text-danger" data-testid="uq-duplicates">
              <p>{dups.reduce((s, g) => s + g.recordIds.length, 0)} existing records already share a combination, so it cannot be made unique. Correct these records first:</p>
              <ul className="list-inside list-disc text-xs">
                {dups.slice(0, 5).map((g, i) => (
                  <li key={i}><UntrustedText value={`${g.values.map((v) => (v === null ? "(empty)" : v)).join(", ")}: ${g.recordIds.length} records`} /></li>
                ))}
              </ul>
            </div>
          ) : null}
          {errors.length > 0 ? (
            <ul role="alert" className="text-sm text-danger" data-testid="uq-errors">
              {errors.map((e, i) => <li key={i}>{e.message}</li>)}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void save()} disabled={fieldIds.length < 2} data-testid="uq-save">Save combination</Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
