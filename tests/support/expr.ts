import { evaluate, type DataContext, type EvalOutcome } from "../../src/core/expression/evaluator";
import { parseExpression } from "../../src/core/expression/parser";

export const NOW = { kind: "date", iso: "2026-01-15" } as const;

/** Parses and evaluates, throwing if the text does not parse. */
export function ev(text: string, ctx: DataContext = { now: NOW }): EvalOutcome {
  const parsed = parseExpression(text);
  if (!parsed.ok) throw new Error(`parse failed for ${text}: ${parsed.error.message}`);
  return evaluate(parsed.ast, ctx);
}

export function value(text: string, ctx: DataContext = { now: NOW }): unknown {
  const r = ev(text, ctx);
  if (!r.ok) throw new Error(`evaluation failed for ${text}: ${r.code}`);
  return r.value;
}

export function code(text: string, ctx: DataContext = { now: NOW }): string {
  const r = ev(text, ctx);
  if (r.ok) throw new Error(`expected an error for ${text}`);
  return r.code;
}
