"use client";
import Link from "next/link";
import { useState } from "react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import type { GuardFinding } from "@/core/guard/findings";
import { renameField, updateField, type EditIssue, type EditResult, type FieldPatch } from "@/core/schema/edit";
import { previewValues, type TraceSources } from "@/core/trace/resolve";
import type { Entity, Field, FieldFormat, WeaveSpecDocument } from "@/core/weavespec/schema";
import { FindingList } from "./IssueList";

const TYPES: Field["fieldType"][] = ["string", "integer", "decimal", "currency", "boolean", "date", "datetime", "enum", "reference"];
const FORMATS: Array<FieldFormat | ""> = ["", "email", "url", "identifier"];

interface Props {
  doc: WeaveSpecDocument;
  entity: Entity;
  field: Field;
  trace: TraceSources;
  findings: GuardFinding[];
  /** Applies a pure change to the draft. Resolves to the issues when the change was refused. */
  onSave: (change: (doc: WeaveSpecDocument) => EditResult, done: string) => Promise<EditIssue[] | null>;
  onRemove: () => void;
  onClose: () => void;
}

/**
 * Edits one field. The form is keyed by the field id, so selecting another field starts from that field's values.
 * Nothing is stored until Save is pressed, and the whole draft is validated before it is stored.
 */
export function FieldInspector({ doc, entity, field, trace, findings, onSave, onRemove, onClose }: Props) {
  const [name, setName] = useState(field.name);
  const [type, setType] = useState<Field["fieldType"]>(field.fieldType);
  const [required, setRequired] = useState(field.required === true);
  const [unique, setUnique] = useState(field.unique === true);
  const [primary, setPrimary] = useState(field.isPrimaryKey);
  const [format, setFormat] = useState<FieldFormat | "">(field.format ?? "");
  const [defaultValue, setDefaultValue] = useState(field.defaultValue ?? "");
  const [min, setMin] = useState(field.validation?.min ?? "");
  const [max, setMax] = useState(field.validation?.max ?? "");
  const [maxLength, setMaxLength] = useState(field.validation?.maxLength?.toString() ?? "");
  const [enumText, setEnumText] = useState((field.enumValues ?? []).join(", "));
  const [target, setTarget] = useState(field.foreignKey ? `${field.foreignKey.entityId}|${field.foreignKey.fieldId ?? ""}` : "");
  const [errors, setErrors] = useState<EditIssue[]>([]);
  const [busy, setBusy] = useState(false);

  const preview = previewValues(doc, trace, field, 5);
  const mine = findings.filter((f) => f.subjectIds.includes(field.id) || f.subjectIds.includes(entity.id));
  const numeric = type === "integer" || type === "decimal" || type === "currency";
  const targets = doc.entities.flatMap((e) => e.fields.filter((f) => f.isPrimaryKey).map((f) => ({ value: `${e.id}|${f.id}`, label: `${e.name}.${f.name}` })));

  const save = async () => {
    setBusy(true);
    const patch: FieldPatch = {
      fieldType: type,
      isPrimaryKey: primary,
      required,
      unique,
      format: format === "" ? null : format,
      defaultValue: defaultValue === "" ? null : defaultValue,
      enumValues: type === "enum" ? enumText.split(",").map((s) => s.trim()).filter(Boolean) : null,
      validation: { min: numeric ? min : null, max: numeric ? max : null, maxLength: maxLength === "" ? null : Number(maxLength) },
      foreignKey: target === "" ? null : { entityId: target.split("|")[0] as string, ...(target.split("|")[1] ? { fieldId: target.split("|")[1] as string } : {}) },
    };
    if (maxLength !== "" && (!Number.isInteger(Number(maxLength)) || Number(maxLength) <= 0)) {
      setErrors([{ code: "SCHEMA_VIOLATION", message: "The maximum length must be a whole number above 0." }]);
      setBusy(false);
      return;
    }
    const issues = await onSave((d) => {
      let next: EditResult = { ok: true, doc: d, notes: [] };
      if (name.trim() !== field.name) next = renameField(d, entity.id, field.id, name);
      if (!next.ok) return next;
      return updateField(next.doc, entity.id, field.id, patch);
    }, `Saved ${entity.name}.${name.trim()}.`);
    setErrors(issues ?? []);
    setBusy(false);
  };

  return (
    <section aria-label={`Field inspector for ${entity.name}.${field.name}`} className="space-y-4 rounded-lg border border-border bg-surface p-4" data-testid="field-inspector">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          <UntrustedText value={`${entity.name}.${field.name}`} />
        </h3>
        <div className="flex gap-2">
          {field.isPrimaryKey ? <Badge tone="info">primary key</Badge> : null}
          {field.foreignKey ? <Badge tone="accent">foreign key</Badge> : null}
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Name">
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-testid="field-name" />
        </FormField>
        <FormField label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as Field["fieldType"])} data-testid="field-type">
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Format" hint="Checked by built-in code, never by a pattern from a document.">
          <Select value={format} onChange={(e) => setFormat(e.target.value as FieldFormat | "")}>
            {FORMATS.map((f) => (
              <option key={f} value={f}>
                {f === "" ? "none" : f}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Default value">
          <Input value={defaultValue} maxLength={200} onChange={(e) => setDefaultValue(e.target.value)} />
        </FormField>
        {numeric ? (
          <>
            <FormField label="Minimum">
              <Input value={min} inputMode="decimal" onChange={(e) => setMin(e.target.value)} />
            </FormField>
            <FormField label="Maximum">
              <Input value={max} inputMode="decimal" onChange={(e) => setMax(e.target.value)} />
            </FormField>
          </>
        ) : (
          <FormField label="Maximum length">
            <Input value={maxLength} inputMode="numeric" onChange={(e) => setMaxLength(e.target.value)} />
          </FormField>
        )}
        {type === "enum" ? (
          <FormField label="Allowed values" hint="Separate values with commas.">
            <Input value={enumText} onChange={(e) => setEnumText(e.target.value)} />
          </FormField>
        ) : null}
        <FormField label="Foreign key to" hint="The primary key this field points at.">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">not a foreign key</option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </FormField>
      </div>

      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} /> Unique
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={primary} onChange={(e) => setPrimary(e.target.checked)} /> Primary key
        </label>
      </div>

      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-danger" data-testid="field-errors">
          {errors.map((e, i) => (
            <li key={i}>{e.message}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy} data-testid="field-save">
          Save field
        </Button>
        <Button variant="danger" onClick={onRemove}>
          Remove field
        </Button>
      </div>

      <div>
        <h4 className="text-sm font-semibold">Data preview</h4>
        {preview.length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-2" aria-label="First values of the source column" data-testid="field-preview">
            {preview.map((v, i) => (
              <li key={i} className="rounded-sm bg-surface-2 px-2 py-0.5 font-mono text-xs">
                <UntrustedText value={v} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">No source values are available for this field.</p>
        )}
      </div>

      <div>
        <h4 className="text-sm font-semibold">Sources</h4>
        {field.sourceReferences.length === 0 ? (
          <p className="mt-1 text-sm text-muted">no source recorded</p>
        ) : (
          <ul className="mt-1 space-y-1 text-sm">
            {field.sourceReferences.map((s, i) => (
              <li key={i} className="font-mono text-xs">
                <UntrustedText value={s.location} />
              </li>
            ))}
          </ul>
        )}
        <Link href={`/trace?id=${encodeURIComponent(field.id)}`} className="mt-1 inline-block text-sm text-primary underline underline-offset-2">
          Open in the source inspector
        </Link>
      </div>

      <div>
        <h4 className="text-sm font-semibold">Warnings</h4>
        {mine.length === 0 ? <p className="mt-1 text-sm text-muted">No warnings for this field.</p> : <FindingList findings={mine} label="Warnings for this field" />}
      </div>
    </section>
  );
}
