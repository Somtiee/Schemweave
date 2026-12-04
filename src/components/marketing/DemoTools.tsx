"use client";

import { useMemo, useState } from "react";
import { PreviewLabel } from "@/components/shared/PreviewLabel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { evaluate, parseExpression, printExpression, type DataContext } from "@/core/expression";
import { validate } from "@/core/weavespec/validate";
import { inventorySample } from "@/lib/samples/inventory";

/** Runs the real validator on the synthetic sample. "Break it" removes a primary key so a real error appears. */
export function ValidatorDemo() {
  const [broken, setBroken] = useState(false);
  const result = useMemo(() => {
    const doc = inventorySample();
    if (broken) doc.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
    return validate(doc);
  }, [broken]);
  const errors = result.issues.filter((i) => i.severity === "error");
  return (
    <div className="rounded-lg border border-border-strong bg-surface" data-testid="validator-demo">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <p className="text-sm font-medium">Validator on the Inventory sample</p>
        <PreviewLabel>Real validator, preview interface</PreviewLabel>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={result.valid ? "success" : "danger"} data-testid="validator-result">
            {result.valid ? "valid" : `${errors.length} error`}
          </Badge>
          <Button size="sm" variant="secondary" onClick={() => setBroken((b) => !b)} aria-pressed={broken} data-testid="break-sample">
            {broken ? "Repair the sample" : "Break the sample"}
          </Button>
        </div>
        {result.issues.length === 0 ? (
          <p className="text-sm text-muted">No issues. Every reference resolves, every entity has a primary key and every workflow has one initial state.</p>
        ) : (
          <ul className="space-y-2" data-testid="validator-issues">
            {result.issues.map((i) => (
              <li key={`${i.code}${i.path}`} className="rounded-md border border-border bg-bg px-3 py-2 text-sm">
                <span className="font-mono text-xs font-semibold text-danger">{i.code}</span> at <code className="font-mono text-xs">{i.path}</code>
                <p className="text-xs text-muted">{i.message}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Parses and evaluates an expression with the real safe expression language. Nothing is executed as JavaScript. */
export function ExpressionDemo() {
  const [text, setText] = useState("amount > 10000 and not isEmpty(approver)");
  const [amount, setAmount] = useState("12000");
  const [approver, setApprover] = useState("");

  const outcome = useMemo(() => {
    const parsed = parseExpression(text);
    if (!parsed.ok) return { kind: "syntax" as const, error: parsed.error };
    const ctx: DataContext = { now: { kind: "date", iso: "2026-01-15" }, amount: Number(amount), approver };
    return { kind: "eval" as const, canonical: printExpression(parsed.ast), result: evaluate(parsed.ast, ctx) };
  }, [text, amount, approver]);

  return (
    <div className="rounded-lg border border-border-strong bg-surface" data-testid="expression-demo">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
        <p className="text-sm font-medium">Safe expression language</p>
        <PreviewLabel>Real parser and evaluator</PreviewLabel>
      </div>
      <div className="grid gap-4 p-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Rule expression">
            <Input value={text} onChange={(e) => setText(e.target.value)} className="font-mono" spellCheck={false} data-testid="expression-input" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="amount">
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="font-mono" />
            </Field>
            <Field label="approver">
              <Input value={approver} onChange={(e) => setApprover(e.target.value)} className="font-mono" />
            </Field>
          </div>
        </div>
        <div className="space-y-3" aria-live="polite" data-testid="expression-output">
          {outcome.kind === "syntax" ? (
            <>
              <Badge tone="danger">{outcome.error.code}</Badge>
              <p className="text-sm">
                Line {outcome.error.line}, column {outcome.error.column}: {outcome.error.message}
              </p>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Canonical form</p>
              <code className="block overflow-x-auto rounded-sm bg-surface-2 px-2 py-1.5 font-mono text-xs">{outcome.canonical}</code>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Result</p>
              {outcome.result.ok ? (
                <Badge tone={outcome.result.value === true ? "success" : "neutral"} data-testid="expression-result">
                  {JSON.stringify(outcome.result.value)}
                </Badge>
              ) : (
                <div className="space-y-1">
                  <Badge tone="danger" data-testid="expression-result">
                    {outcome.result.code}
                  </Badge>
                  <p className="text-sm">{outcome.result.message}</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
