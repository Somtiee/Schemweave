"use client";
import { UntrustedText } from "@/components/shared/UntrustedText";
import type { Report } from "@/core/port/report";

/** The printable report. It is the only thing that prints: see the print rules in globals.css. */
export function ReportView({ report }: { report: Report }) {
  return (
    <article id="print-report" className="space-y-6 rounded-lg border border-border bg-surface p-6" data-testid="report" aria-label="Printable report">
      <header className="space-y-1">
        <h2 className="text-2xl font-semibold tracking-tight" data-testid="report-title"><UntrustedText value={report.title} /></h2>
        <p className="text-sm">Configuration report, generated {report.generatedAt.slice(0, 16).replace("T", " ")} UTC. WeaveSpec version {report.specVersion}.</p>
      </header>
      <section aria-labelledby="r-sum" className="space-y-2">
        <h3 id="r-sum" className="text-lg font-semibold">Summary</h3>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          {report.counts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs">{k}</dt>
              <dd className="font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="r-ent" className="space-y-3">
        <h3 id="r-ent" className="text-lg font-semibold">Entities and fields</h3>
        {report.entities.length === 0 ? <p className="text-sm">None.</p> : report.entities.map((e) => (
          <div key={e.name} className="space-y-1">
            <h4 className="text-sm font-semibold"><UntrustedText value={e.name} /></h4>
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Fields of {e.name}</caption>
              <thead><tr><th className="border-b border-border py-1 pr-3">Field</th><th className="border-b border-border py-1 pr-3">Type</th><th className="border-b border-border py-1 pr-3">Properties</th><th className="border-b border-border py-1">Default</th></tr></thead>
              <tbody>{e.fields.map((f) => <tr key={f.name}><td className="py-1 pr-3"><UntrustedText value={f.name} /></td><td className="py-1 pr-3">{f.type}</td><td className="py-1 pr-3">{f.flags}</td><td className="py-1"><UntrustedText value={f.defaultValue} /></td></tr>)}</tbody>
            </table>
          </div>
        ))}
        {report.relationships.length > 0 ? <ul className="list-inside list-disc text-sm" aria-label="Relationships">{report.relationships.map((r) => <li key={r}><UntrustedText value={r} /></li>)}</ul> : null}
      </section>
      <section aria-labelledby="r-rules" className="space-y-2">
        <h3 id="r-rules" className="text-lg font-semibold">Rules</h3>
        {report.rules.length === 0 ? <p className="text-sm">None.</p> : (
          <ul className="space-y-2 text-sm">
            {report.rules.map((r, i) => (
              <li key={i}>
                <strong>{r.status}{r.critical ? ", critical" : ""}:</strong> <code className="font-mono text-xs"><UntrustedText value={r.expression} /></code>
                {r.statement ? <span className="block text-xs">Source statement: <UntrustedText value={r.statement} /></span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="r-roles" className="space-y-2">
        <h3 id="r-roles" className="text-lg font-semibold">Roles</h3>
        <ul className="list-inside list-disc text-sm">{report.roles.map((r) => <li key={r.name}><UntrustedText value={r.name} /> ({r.access})</li>)}</ul>
      </section>
      <section aria-labelledby="r-wf" className="space-y-2">
        <h3 id="r-wf" className="text-lg font-semibold">Workflows</h3>
        {report.workflows.length === 0 ? <p className="text-sm">None.</p> : report.workflows.map((w) => (
          <div key={w.name} className="space-y-1 text-sm">
            <h4 className="font-semibold"><UntrustedText value={w.name} /></h4>
            <p>Steps: <UntrustedText value={w.steps.join("; ")} /></p>
            <ul className="list-inside list-disc">{w.routes.map((r, i) => <li key={i}><UntrustedText value={r} /></li>)}</ul>
          </div>
        ))}
      </section>
      <section aria-labelledby="r-app" className="space-y-2">
        <h3 id="r-app" className="text-lg font-semibold">Application</h3>
        <ul className="list-inside list-disc text-sm">{report.application.map((l) => <li key={l}><UntrustedText value={l} /></li>)}</ul>
      </section>
      <section aria-labelledby="r-ver" className="space-y-2">
        <h3 id="r-ver" className="text-lg font-semibold">Published versions</h3>
        {report.versions.length === 0 ? <p className="text-sm">None.</p> : (
          <ul className="space-y-1 text-sm">{report.versions.map((v) => <li key={v.versionNumber}>Version {v.versionNumber}, {v.createdAt.slice(0, 16).replace("T", " ")} UTC: <UntrustedText value={v.changeSummary} /> <span className="font-mono text-xs">({v.contentHash.slice(0, 12)})</span></li>)}</ul>
        )}
      </section>
      {report.readiness ? (
        <section aria-labelledby="r-ready" className="space-y-2">
          <h3 id="r-ready" className="text-lg font-semibold">Readiness</h3>
          <p className="text-sm">{report.readiness.ready ? "Ready to publish" : `${report.readiness.blocking} blocking error${report.readiness.blocking === 1 ? "" : "s"}`}, {report.readiness.warnings} warning{report.readiness.warnings === 1 ? "" : "s"}.</p>
          {report.readiness.items.length > 0 ? <ul className="list-inside list-disc text-sm">{report.readiness.items.slice(0, 40).map((i, k) => <li key={k}><UntrustedText value={i} /></li>)}</ul> : null}
        </section>
      ) : null}
      <footer className="space-y-1 border-t border-border pt-3 text-xs">
        {report.notes.map((n) => <p key={n}>{n}</p>)}
      </footer>
    </article>
  );
}
