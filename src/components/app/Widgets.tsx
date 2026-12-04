"use client";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/table";
import type { WidgetResult } from "@/core/insights/widgets";

const AXIS = { fill: "var(--color-muted)", fontSize: 12 } as const;

function Values({ caption, head, rows }: { caption: string; head: [string, string]; rows: Array<[string, string]> }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-primary">Show the values ({rows.length})</summary>
      <Table caption={caption} className="mt-2">
        <thead>
          <tr>
            <Th>{head[0]}</Th>
            <Th>{head[1]}</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a}>
              <Td>
                <UntrustedText value={a} />
              </Td>
              <Td className="tabular-nums">{b}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </details>
  );
}

/** One metric. Charts are drawn with Recharts and always come with their values as a table. */
export function WidgetCard({ result, onExport }: { result: WidgetResult; onExport?: (r: WidgetResult) => void }) {
  const chartHeight = useMemo(() => (result.kind === "bars" ? Math.max(140, result.rows.length * 34 + 30) : 220), [result]);
  return (
    <Card className="flex min-w-0 flex-col gap-2" data-testid="widget" data-kind={result.kind}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold leading-snug">
          <UntrustedText value={result.title} />
        </h3>
        {onExport ? (
          <Button size="sm" variant="ghost" onClick={() => onExport(result)} aria-label={`Export ${result.title} as CSV`} data-testid="widget-export">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV
          </Button>
        ) : null}
      </div>
      {result.kind === "number" ? (
        <div>
          <p className="text-3xl font-semibold tabular-nums" data-testid="widget-value">
            {result.value}
          </p>
          {result.hint ? (
            <p className="mt-1 text-xs text-muted">
              <UntrustedText value={result.hint} />
            </p>
          ) : null}
        </div>
      ) : null}
      {result.kind === "empty" ? (
        <p className="text-sm text-muted" data-testid="widget-empty">
          <UntrustedText value={result.reason} />
        </p>
      ) : null}
      {result.kind === "bars" ? (
        <>
          <div aria-hidden="true" style={{ height: chartHeight }} data-testid="chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={result.rows} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} accessibilityLayer={false}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" />
                <XAxis type="number" tick={AXIS} allowDecimals={false} stroke="var(--color-border-strong)" />
                <YAxis type="category" dataKey="label" width={110} tick={AXIS} stroke="var(--color-border-strong)" />
                <Tooltip cursor={{ fill: "var(--color-surface-2)" }} />
                <Bar dataKey="value" name={result.unit || "value"} fill="var(--color-primary)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Values caption={result.title} head={["Group", result.unit || "Value"]} rows={result.rows.map((r) => [r.label, r.text])} />
        </>
      ) : null}
      {result.kind === "series" ? (
        <>
          <div aria-hidden="true" style={{ height: chartHeight }} data-testid="chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={result.points} margin={{ left: 0, right: 16, top: 8, bottom: 4 }} accessibilityLayer={false}>
                <CartesianGrid stroke="var(--color-border)" />
                <XAxis dataKey="label" tick={AXIS} stroke="var(--color-border-strong)" minTickGap={24} />
                <YAxis tick={AXIS} allowDecimals={false} width={48} stroke="var(--color-border-strong)" />
                <Tooltip />
                <Line type="monotone" dataKey="value" name={result.unit || "value"} stroke="var(--color-primary)" strokeWidth={2} dot={result.points.length <= 31} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <Values caption={result.title} head={["Day", result.unit || "Value"]} rows={result.points.map((p) => [p.label, p.text])} />
        </>
      ) : null}
      {result.kind === "list" ? (
        <div className="overflow-x-auto">
          <Table caption={result.title}>
            <thead>
              <tr>
                {result.columns.map((c) => (
                  <Th key={c}>{c}</Th>
                ))}
              </tr>
            </thead>
            <tbody data-testid="widget-rows">
              {result.rows.map((row, i) => (
                <tr key={result.recordIds[i] ?? i}>
                  {row.map((cell, j) => (
                    <Td key={j}>
                      <UntrustedText value={cell} />
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : null}
    </Card>
  );
}
