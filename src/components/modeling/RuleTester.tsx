"use client";
import { useMemo, useState } from "react";
import { Field as FormField, Input } from "@/components/ui/input";
import { evaluateRule, referencedFields } from "@/core/rules/compile";
import { parseExpression } from "@/core/expression/parser";
import { dec, type ExactContext, type ExactValue } from "@/core/rules/exact";
import type { BusinessRule } from "@/core/weavespec/schema";

const NAMESPACES = new Set(["approvals", "documents", "steps"]);

function parseValue(text: string): ExactValue {
  const t = text.trim();
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === "true";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return { kind: "date", iso: t };
  const d = /^[-+]?\d+(\.\d+)?$/.test(t) ? dec(t.replace(/^\+/, "")) : null;
  if (d) return d;
  if (t === "null" || t === "") return null;
  return t;
}

/**
 * Evaluates one rule against values typed by the person. Money is compared as exact decimals, so 500000.01 is above
 * 500000 and 0.1 + 0.2 is 0.3. The rule is parsed by the safe parser and evaluated by the exact evaluator; nothing typed
 * here is ever run as code.
 */
export function RuleTester({ rule }: { rule: BusinessRule }) {
  const refs = useMemo(() => {
    const parsed = parseExpression(rule.expression);
    if (!parsed.ok) return [];
    const seen = new Set<string>();
    return referencedFields(parsed.ast).filter((r) => {
      const key = `${r.qualifier ?? ""}.${r.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [rule.expression]);
  const [values, setValues] = useState<Record<string, string>>({});

  if (refs.length === 0) return <p className="text-sm text-muted">This rule reads no values to test.</p>;

  const ctx: ExactContext = {};
  for (const r of refs) {
    const key = `${r.qualifier ?? ""}.${r.name}`;
    const raw = values[key] ?? (r.qualifier && NAMESPACES.has(r.qualifier) ? "false" : r.name === "now" ? "2026-03-10" : "");
    if (raw === "") continue;
    const v = parseValue(raw);
    if (r.qualifier) {
      const holder = (ctx[r.qualifier] as Record<string, ExactValue> | undefined) ?? {};
      holder[r.name] = v;
      ctx[r.qualifier] = holder;
    } else ctx[r.name] = v;
  }
  const outcome = evaluateRule(rule, ctx);
  const mode = rule.details?.mode ?? "constraint";

  return (
    <div className="space-y-3" data-testid="rule-tester">
      <div className="grid gap-3 sm:grid-cols-2">
        {refs.map((r) => {
          const key = `${r.qualifier ?? ""}.${r.name}`;
          const label = r.qualifier ? `${r.qualifier}.${r.name}` : r.name;
          return (
            <FormField key={key} label={label} hint={r.qualifier && NAMESPACES.has(r.qualifier) ? "true or false" : r.name === "now" ? "a date, YYYY-MM-DD" : "a number, text or date"}>
              <Input value={values[key] ?? (r.qualifier && NAMESPACES.has(r.qualifier) ? "false" : r.name === "now" ? "2026-03-10" : "")} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} data-testid={`tester-${label}`} />
            </FormField>
          );
        })}
      </div>
      <p role="status" aria-live="polite" className="rounded-md bg-surface-2 px-3 py-2 text-sm" data-testid="tester-result">
        {outcome.ok
          ? mode === "trigger"
            ? outcome.triggered
              ? `The condition is true, so this rule applies: ${rule.details?.action.replace(/-/g, " ")}${rule.details?.requiredRole ? ` by ${rule.details.requiredRole}` : ""}.`
              : "The condition is false, so this rule does not apply."
            : outcome.violated
              ? "The condition is false: this record would break the rule."
              : "The condition is true: this record satisfies the rule."
          : `Cannot evaluate (${outcome.code}): ${outcome.message}`}
      </p>
      <p className="text-xs text-muted">Exact decimal arithmetic.{outcome.ok ? ` The expression is ${String(outcome.result)}.` : ""}</p>
    </div>
  );
}
