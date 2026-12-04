"use client";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import type { CompareOp, Comparison, Condition, ConditionField, Group, Operand } from "@/core/rules/conditions";

const OP_LABEL: Record<CompareOp, string> = { "==": "equals", "!=": "does not equal", ">": "is more than", ">=": "is at least", "<": "is less than", "<=": "is at most", empty: "is empty", notEmpty: "is not empty" };
const NUMERIC = new Set(["integer", "decimal", "currency"]);
const kind = (f?: ConditionField): Operand["kind"] => (!f ? "string" : NUMERIC.has(f.fieldType) ? "number" : f.fieldType === "boolean" ? "boolean" : f.fieldType === "date" || f.fieldType === "datetime" ? "date" : "string");
const opsFor = (f?: ConditionField): CompareOp[] => (kind(f) === "boolean" ? ["==", "!="] : kind(f) === "string" ? ["==", "!=", "empty", "notEmpty"] : ["==", "!=", ">", ">=", "<", "<=", "empty", "notEmpty"]);
const keyOf = (c: Comparison) => (c.qualifier ? `${c.qualifier}.${c.field}` : c.field);
const split = (key: string): { field: string; qualifier?: string } => {
  const i = key.indexOf(".");
  return i < 0 ? { field: key } : { qualifier: key.slice(0, i), field: key.slice(i + 1) };
};

export function newComparison(fields: readonly ConditionField[]): Comparison {
  const f = fields[0];
  const { field, qualifier } = split(f?.key ?? "field");
  return { kind: "compare", field, ...(qualifier ? { qualifier } : {}), op: kind(f) === "string" || kind(f) === "boolean" ? "==" : ">", value: defaultValue(f) };
}
function defaultValue(f?: ConditionField): Operand {
  const k = kind(f);
  if (k === "boolean") return { kind: "boolean", value: true };
  if (k === "string" && f?.enumValues?.[0]) return { kind: "string", value: f.enumValues[0] };
  return { kind: k, value: "" } as Operand;
}

function replaceAt(list: Condition[], i: number, next: Condition | null): Condition[] {
  const out = [...list];
  if (next === null) out.splice(i, 1);
  else out[i] = next;
  return out;
}

function ValueEditor({ c, subject, fields, onChange, label }: { c: Comparison; subject?: ConditionField; fields: readonly ConditionField[]; onChange: (v: Operand) => void; label: string }) {
  const k = kind(subject);
  const comparable = fields.filter((f) => kind(f) === k && f.key !== subject?.key);
  const mode = c.value?.kind === "field" ? "field" : "value";
  return (
    <div className="flex min-w-0 flex-1 flex-wrap gap-1">
      {comparable.length > 0 ? (
        <Select className="w-auto" value={mode} onChange={(e) => onChange(e.target.value === "field" ? { kind: "field", ...((x) => ({ name: x.field, ...(x.qualifier ? { qualifier: x.qualifier } : {}) }))(split(comparable[0]?.key ?? "")) } : defaultValue(subject))} aria-label={`${label}: compare with`} data-testid="cond-mode">
          <option value="value">a value</option>
          <option value="field">another field</option>
        </Select>
      ) : null}
      {c.value?.kind === "field" ? (
        <Select className="min-w-0 flex-1" value={c.value.qualifier ? `${c.value.qualifier}.${c.value.name}` : c.value.name} onChange={(e) => onChange({ kind: "field", ...((x) => ({ name: x.field, ...(x.qualifier ? { qualifier: x.qualifier } : {}) }))(split(e.target.value)) })} aria-label={`${label}: other field`} data-testid="cond-other-field">
          {comparable.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
        </Select>
      ) : k === "boolean" ? (
        <Select className="min-w-0 flex-1" value={c.value?.kind === "boolean" && c.value.value ? "true" : "false"} onChange={(e) => onChange({ kind: "boolean", value: e.target.value === "true" })} aria-label={`${label}: value`} data-testid="cond-value">
          <option value="true">yes</option>
          <option value="false">no</option>
        </Select>
      ) : subject?.enumValues && k === "string" ? (
        <Select className="min-w-0 flex-1" value={c.value?.kind === "string" ? c.value.value : ""} onChange={(e) => onChange({ kind: "string", value: e.target.value })} aria-label={`${label}: value`} data-testid="cond-value">
          {subject.enumValues.map((v) => <option key={v} value={v}>{v}</option>)}
        </Select>
      ) : (
        <Input className="min-w-0 flex-1" type={k === "date" ? "date" : "text"} inputMode={k === "number" ? "decimal" : undefined} value={c.value && (c.value.kind === "number" || c.value.kind === "string" || c.value.kind === "date") ? c.value.value : ""} onChange={(e) => onChange({ kind: k, value: e.target.value } as Operand)} aria-label={`${label}: value`} data-testid="cond-value" placeholder={k === "number" ? "500000" : ""} />
      )}
    </div>
  );
}

function ComparisonRow({ c, fields, onChange, label }: { c: Comparison; fields: readonly ConditionField[]; onChange: (c: Comparison) => void; label: string }) {
  const subject = fields.find((f) => f.key === keyOf(c));
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid="cond-row">
      <Select className="w-auto min-w-0 max-w-[14rem]" value={keyOf(c)} onChange={(e) => {
        const f = fields.find((x) => x.key === e.target.value);
        const { field, qualifier } = split(e.target.value);
        const ops = opsFor(f);
        onChange({ kind: "compare", field, ...(qualifier ? { qualifier } : {}), op: ops.includes(c.op) ? c.op : (ops[0] as CompareOp), value: defaultValue(f) });
      }} aria-label={`${label}: field`} data-testid="cond-field">
        {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
      </Select>
      <Select className="w-auto" value={c.op} onChange={(e) => {
        const op = e.target.value as CompareOp;
        const { value: _drop, ...rest } = c;
        void _drop;
        onChange(op === "empty" || op === "notEmpty" ? { ...rest, op } : { ...c, op, value: c.value ?? defaultValue(subject) });
      }} aria-label={`${label}: comparison`} data-testid="cond-op">
        {opsFor(subject).map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
      </Select>
      {c.op === "empty" || c.op === "notEmpty" ? null : <ValueEditor c={c} subject={subject} fields={fields} label={label} onChange={(v) => onChange({ ...c, value: v })} />}
    </div>
  );
}

/** Edits a nested group of conditions. Every change is a new tree; the caller turns it into expression text. */
export function ConditionGroup({ group, fields, onChange, onRemove, depth = 0, label = "Condition" }: { group: Group; fields: readonly ConditionField[]; onChange: (g: Group) => void; onRemove?: () => void; depth?: number; label?: string }) {
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= group.items.length) return;
    const items = [...group.items];
    [items[i], items[j]] = [items[j] as Condition, items[i] as Condition];
    onChange({ ...group, items });
  };
  return (
    <fieldset className={`space-y-2 rounded-md border p-2 ${depth === 0 ? "border-border" : "border-dashed border-border-strong"}`} data-testid="cond-group" data-depth={depth}>
      <legend className="flex flex-wrap items-center gap-2 px-1 text-xs">
        <Select className="h-8 min-h-8 w-auto text-xs" value={group.op} onChange={(e) => onChange({ ...group, op: e.target.value as Group["op"] })} aria-label={`${label}: combine with`} data-testid="cond-join">
          <option value="and">All of these (AND)</option>
          <option value="or">Any of these (OR)</option>
        </Select>
        <label className="flex items-center gap-1">
          <input type="checkbox" className="h-6 w-6" checked={group.negate === true} onChange={(e) => onChange({ ...group, negate: e.target.checked || undefined })} data-testid="cond-not" />
          NOT (the group must be false)
        </label>
        {onRemove ? (
          <Button size="sm" variant="ghost" className="min-h-8" onClick={onRemove} aria-label={`Remove this group of ${label.toLowerCase()}s`}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </legend>
      <ol className="space-y-2">
        {group.items.map((item, i) => {
          const itemLabel = `${label} ${depth === 0 ? "" : `${depth}.`}${i + 1}`;
          return (
            <li key={i} className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                {i > 0 ? <p className="pb-1 text-xs font-semibold uppercase text-muted">{group.op}</p> : null}
                {item.kind === "group" ? (
                  <ConditionGroup group={item} fields={fields} depth={depth + 1} label={itemLabel} onChange={(g) => onChange({ ...group, items: replaceAt(group.items, i, g) })} onRemove={() => onChange({ ...group, items: replaceAt(group.items, i, null) })} />
                ) : (
                  <ComparisonRow c={item} fields={fields} label={itemLabel} onChange={(c) => onChange({ ...group, items: replaceAt(group.items, i, c) })} />
                )}
              </div>
              <div className="flex shrink-0 flex-col">
                <Button size="sm" variant="ghost" className="h-7 min-h-7 px-1.5" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${itemLabel} up`}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                <Button size="sm" variant="ghost" className="h-7 min-h-7 px-1.5" onClick={() => move(i, 1)} disabled={i === group.items.length - 1} aria-label={`Move ${itemLabel} down`}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                {item.kind === "compare" ? <Button size="sm" variant="ghost" className="h-7 min-h-7 px-1.5" onClick={() => onChange({ ...group, items: replaceAt(group.items, i, null) })} aria-label={`Remove ${itemLabel}`} data-testid="cond-remove"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onChange({ ...group, items: [...group.items, newComparison(fields)] })} disabled={fields.length === 0} data-testid="cond-add">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Condition
        </Button>
        {depth < 5 ? (
          <Button size="sm" variant="ghost" onClick={() => onChange({ ...group, items: [...group.items, { kind: "group", op: group.op === "and" ? "or" : "and", items: [newComparison(fields)] }] })} disabled={fields.length === 0} data-testid="cond-add-group">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Group
          </Button>
        ) : null}
      </div>
      {fields.length === 0 ? <p className="text-xs text-muted">The chosen entity has no field to compare.</p> : null}
      {depth === 0 ? <span className="sr-only"><UntrustedText value={`${group.items.length} conditions`} /></span> : null}
    </fieldset>
  );
}
