"use client";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import type { Entity } from "@/core/weavespec/schema";

/**
 * Inputs for the fields of a record. Values are kept as text exactly as typed; the engine validates and normalizes
 * them (exact decimals, dates) when the record is submitted, so nothing is rounded in the browser.
 */
export function RecordForm({
  entity,
  values,
  onChange,
  idPrefix,
  skipKey = true,
  options = {},
}: {
  entity: Entity;
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  idPrefix: string;
  /** Leave out the primary key; the runtime fills it in when it is blank. */
  skipKey?: boolean;
  /** Allowed values per field name, for example the cost centers a reference field may name. */
  options?: Record<string, string[]>;
}) {
  const fields = entity.fields.filter((f) => !(skipKey && f.isPrimaryKey));
  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid={`${idPrefix}-form`}>
      {fields.map((f) => {
        const value = values[f.name] ?? "";
        const set = (v: string) => onChange({ ...values, [f.name]: v });
        const label = `${f.name}${f.required ? " (required)" : ""}`;
        const choices = f.fieldType === "enum" ? (f.enumValues ?? []) : f.fieldType === "boolean" ? ["true", "false"] : options[f.name];
        return (
          <FormField key={f.id} label={label} hint={f.fieldType === "date" ? "YYYY-MM-DD" : f.fieldType === "decimal" || f.fieldType === "currency" || f.fieldType === "integer" ? "Exact number, for example 50000.00" : undefined}>
            {choices && choices.length > 0 ? (
              <Select value={value} onChange={(e) => set(e.target.value)} data-testid={`${idPrefix}-${f.name}`}>
                <option value="">(none)</option>
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            ) : (
              <Input value={value} onChange={(e) => set(e.target.value)} inputMode={f.fieldType === "decimal" || f.fieldType === "currency" || f.fieldType === "integer" ? "decimal" : undefined} data-testid={`${idPrefix}-${f.name}`} />
            )}
          </FormField>
        );
      })}
    </div>
  );
}
