"use client";
import { useMemo, useState } from "react";
import { CircleCheck, RefreshCw } from "lucide-react";
import { LoadingState } from "@/components/shared/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FindingList, ValidationList } from "@/components/modeling/IssueList";
import { ReadinessCenter } from "@/components/sync/ReadinessCenter";
import { useModeling } from "@/components/modeling/useModeling";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";
import { analyzers } from "@/core/guard/analyzers";
import { allFindings } from "@/core/guard/findings";
import { proposeRoles } from "@/core/rules/extract";
import { addRoles } from "@/core/rules/review";
import { validate, type ValidationIssue } from "@/core/weavespec/validate";

function Center() {
  const m = useModeling();
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const doc = m.doc;
  const validation = useMemo<ValidationIssue[]>(() => (doc ? validate(doc).issues : []), [doc]);
  const findings = useMemo(() => (doc ? allFindings(doc) : []), [doc]);
  if (m.loading) return <LoadingState />;

  const all: ValidationIssue[] = doc ? [...validation, ...findings.map((f) => f.issue)] : [];
  const errors = all.filter((i) => i.severity === "error").length;
  const warnings = all.filter((i) => i.severity === "warning").length;
  const missingRoles = doc ? proposeRoles(doc.businessRules.filter((r) => r.status !== "rejected"), doc) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3" data-testid="validation-summary">
        <Badge tone={errors === 0 ? "success" : "danger"} data-testid="validation-status">
          {errors === 0 ? "No errors" : `${errors} error${errors === 1 ? "" : "s"}`}
        </Badge>
        <Badge tone={warnings === 0 ? "neutral" : "warning"} data-testid="warning-count">
          {warnings} warning{warnings === 1 ? "" : "s"}
        </Badge>
        <Badge>{analyzers.length} analyzers registered</Badge>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            m.refresh();
            setCheckedAt(new Date().toISOString().slice(11, 19) + " UTC");
          }}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Check again
        </Button>
        {checkedAt ? (
          <span role="status" className="text-xs text-muted">
            Checked at {checkedAt}
          </span>
        ) : null}
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted">
        {m.message}
      </p>

      {all.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-surface p-5" data-testid="validation-clean">
          <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <p className="text-sm">
            The draft passes every check: unique identifiers and names, resolved references and sources, primary keys, compatible types, defined roles, rules that read existing fields, no conflicting rules, critical rules acknowledged, one initial state per workflow, parsable expressions and catalogued actions.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {missingRoles.length > 0 ? (
            <section className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4 text-sm" data-testid="guard-roles">
              <span>
                Missing roles: <strong>{missingRoles.map((r) => r.name).join(", ")}</strong>
              </span>
              <Button
                size="sm"
                variant="secondary"
                data-testid="guard-add-roles"
                onClick={() => void m.apply((d) => ({ ok: true, doc: addRoles(d, missingRoles.map((r) => r.name)).doc }), { done: `Added ${missingRoles.length} role${missingRoles.length === 1 ? "" : "s"}.` })}
              >
                Add {missingRoles.length === 1 ? "this role" : `all ${missingRoles.length} roles`}
              </Button>
            </section>
          ) : null}
          {findings.length > 0 ? (
            <section aria-labelledby="g-findings" className="space-y-3">
              <h3 id="g-findings" className="text-base font-semibold">Findings with suggested resolutions ({findings.length})</h3>
              <FindingList findings={findings} label="Guard findings" />
            </section>
          ) : null}
          {validation.length > 0 ? (
            <section aria-labelledby="g-validation" className="space-y-3">
              <h3 id="g-validation" className="text-base font-semibold">Validator issues ({validation.length})</h3>
              <ValidationList issues={validation} label="Validator issues" />
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function GuardPage() {
  return (
    <>
      <PageHeader path="/guard" title="Validation center" description="The readiness center and the findings behind it: the model validator and the WeaveGuard analyzers run on the active project's draft. Each finding says how to resolve it and where." />
      <ProjectGate>
        <div className="space-y-8">
          <ReadinessCenter />
          <section aria-labelledby="detail-heading" className="space-y-3">
            <h2 id="detail-heading" className="text-lg font-semibold tracking-tight">Every finding in detail</h2>
            <Center />
          </section>
        </div>
      </ProjectGate>
      <DevelopmentState
        path="/guard"
        exists={[
          "The readiness center: ten categories (critical rules, conflicting policies, schemas, references, roles, workflows, migrations, actions and expressions, source documents, application configuration), blocking errors apart from warnings, each with a resolution and a link",
          "The validator: duplicate ids, dangling references, missing keys, initial states, expressions, actions and provenance warnings",
          "Eight analyzers: duplicate names, rules that read missing fields, incompatible types, broken relationships, missing roles, conflicting rules and thresholds, unacknowledged critical rules, and workflows (reachability, dead ends, loops, routes)",
          "Unsafe changes: a draft that cannot follow the newest published version, and revisions that are waiting for review",
        ]}
        planned={["Checks that run while the browser is closed (needs a hosted scheduler). Local scheduled checks run on the analytics page while the application is open"]}
      />
    </>
  );
}
