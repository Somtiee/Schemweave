"use client";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { displayName, targetFieldOf, valueToText, type FieldProblem } from "@/core/app/records";
import { isNumeric, orderedInputs } from "@/core/app/resolve";
import type { Entity, FormDefinition } from "@/core/weavespec/schema";
import type { AppResult } from "@/storage/repositories/app";
import type { Rt } from "./runtime";

/**
 * A form generated from an entity and its form definition. Controls follow the field types; every message comes from
 * the canonical validators in the storage layer, so the form never decides on its own what is valid.
 */
export function EntityForm({
  rt,
  entity,
  form,
  initial,
  mode,
  onSubmit,
  onCancel,
}: {
  rt: Rt;
  entity: Entity;
  form: FormDefinition;
  initial: Record<string, string>;
  mode: "create" | "edit";
  onSubmit: (values: Record<string, string>) => Promise<AppResult<unknown>>;
  onCancel?: () => void;
}) {
  const uid = useId();
  const inputs = useMemo(() => orderedInputs(entity, form).filter((i) => !i.hidden), [entity, form]);
  const hidden = useMemo(() => orderedInputs(entity, form).filter((i) => i.hidden), [entity, form]);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = { ...initial };
    // Defaults fill in a new record; the storage layer applies them again, so a hidden field gets its default too.
    if (mode === "create") for (const f of entity.fields) if ((out[f.name] ?? "") === "" && f.defaultValue !== undefined) out[f.name] = f.defaultValue;
    return out;
  });
  const [problems, setProblems] = useState<FieldProblem[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const options = (f: Entity["fields"][number]): Array<{ value: string; label: string }> | null => {
    const target = targetFieldOf(rt.doc, f);
    if (!target) return null;
    return rt.data.records
      .filter((r) => r.entityId === target.entity.id)
      .map((r) => ({ value: valueToText(r.fields[target.field.name]), label: `${displayName(target.entity, r)} (${valueToText(r.fields[target.field.name])})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
  };

  const submit = async () => {
    setBusy(true);
    setMessage("");
    const out = await onSubmit(values);
    setBusy(false);
    if (!out.ok) {
      setProblems(out.problems);
      setMessage(out.message);
    }
  };

  const general = problems.filter((p) => p.field === null || !inputs.some((i) => i.field.name === p.field));
  return (
    <form
      className="space-y-4"
      aria-label={form.title ?? `${mode === "create" ? "New" : "Edit"} ${entity.name}`}
      data-testid="entity-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {inputs.map(({ field, label, help }, i) => {
          const id = `${uid}-${i}`;
          const problem = problems.find((p) => p.field === field.name);
          const value = values[field.name] ?? "";
          const set = (v: string) => setValues((cur) => ({ ...cur, [field.name]: v }));
          const choices = field.fieldType === "enum" ? (field.enumValues ?? []).map((v) => ({ value: v, label: v })) : field.fieldType === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : options(field);
          const describedBy = [help ? `${id}-help` : "", problem ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
          const common = { id, "aria-invalid": problem ? true : undefined, "aria-describedby": describedBy, "aria-required": field.required === true ? true : undefined, "data-testid": `field-${field.name}` } as const;
          return (
            <div key={field.id} className="space-y-1.5">
              <label htmlFor={id} className="block text-sm font-medium">
                {label}
                {field.required ? <span className="text-danger"> (required)</span> : null}
                {field.isPrimaryKey && mode === "create" ? <span className="text-muted"> (generated if left blank)</span> : null}
              </label>
              {choices ? (
                <Select {...common} value={value} onChange={(e) => set(e.target.value)}>
                  <option value="">{field.required ? "Choose…" : "(none)"}</option>
                  {choices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              ) : field.fieldType === "date" ? (
                <Input {...common} type="date" value={value} onChange={(e) => set(e.target.value)} />
              ) : (
                <Input {...common} type="text" value={value} inputMode={isNumeric(field.fieldType) ? "decimal" : undefined} maxLength={field.validation?.maxLength} onChange={(e) => set(e.target.value)} />
              )}
              {help ? (
                <p id={`${id}-help`} className="text-xs text-muted">
                  {help}
                </p>
              ) : null}
              {problem ? (
                <p id={`${id}-err`} role="alert" className="text-xs text-danger" data-testid="field-error">
                  {problem.message}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      {hidden.length > 0 ? <p className="text-xs text-muted">{hidden.length} field{hidden.length === 1 ? " is" : "s are"} not on this form and take their default value.</p> : null}
      {message || general.length > 0 ? (
        <div role="alert" className="rounded-md border border-danger p-3 text-sm text-danger" data-testid="form-error">
          <p className="font-medium">The record was not saved.</p>
          <ul className="list-inside list-disc">
            {(general.length > 0 ? general.map((g) => g.message) : [message]).map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-fg">Your entries are kept.</p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy} data-testid="form-submit">
          {form.submitLabel ?? (mode === "create" ? `Create ${entity.name}` : "Save changes")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} data-testid="form-cancel">
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
