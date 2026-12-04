import type { Expr } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import { CODES } from "../registry/codes";
import { executableRules } from "../rules/compile";
import type { BusinessRule, Entity, WeaveSpecDocument, Workflow, WorkflowState } from "../weavespec/schema";
import { validate, type ValidationIssue } from "../weavespec/validate";
import { analyzeWorkflow, linksOf, type FlowLink } from "./analyze";

/**
 * A workflow checked and prepared for execution. Only a workflow whose document has no validator error and whose
 * analysis has no error compiles. Rules are taken from the executable set only (approved, and acknowledged when
 * critical), so a candidate or rejected rule can never run.
 */
export interface CompiledFlow {
  doc: WeaveSpecDocument;
  workflow: Workflow;
  entity: Entity | null;
  links: FlowLink[];
  states: ReadonlyMap<string, WorkflowState>;
  rules: ReadonlyMap<string, { rule: BusinessRule; ast: Expr }>;
  guards: ReadonlyMap<string, Expr>;
  /** Non-blocking findings, for display. */
  warnings: ValidationIssue[];
}

export type CompileResult = { ok: true; flow: CompiledFlow } | { ok: false; issues: ValidationIssue[] };

export function compileFlow(doc: WeaveSpecDocument, workflowId: string): CompileResult {
  const index = doc.workflows.findIndex((w) => w.id === workflowId);
  const workflow = doc.workflows[index];
  if (!workflow) return { ok: false, issues: [{ code: CODES.WORKFLOW_BROKEN_REFERENCE, severity: "error", path: "$.workflows", message: `the workflow "${workflowId.slice(0, 80)}" does not exist` }] };
  const validation = validate(doc).issues.filter((i) => i.severity === "error");
  const findings = analyzeWorkflow(doc, index).map((f) => f.issue);
  const errors = [...validation, ...findings.filter((i) => i.severity === "error")];
  if (errors.length > 0) return { ok: false, issues: errors };

  const executable = new Map(executableRules(doc).map((r) => [r.id, r]));
  const rules = new Map<string, { rule: BusinessRule; ast: Expr }>();
  const guards = new Map<string, Expr>();
  for (const t of workflow.transitions) {
    if (t.guard !== undefined) {
      const p = parseExpression(t.guard);
      if (!p.ok) return { ok: false, issues: [{ code: CODES.INVALID_EXPRESSION, severity: "error", path: `workflows[${index}].transitions`, message: p.error.message }] };
      guards.set(t.id, p.ast);
    }
    for (const id of t.ruleIds ?? []) {
      const rule = executable.get(id);
      const p = rule ? parseExpression(rule.expression) : null;
      if (!rule || !p || !p.ok) return { ok: false, issues: [{ code: CODES.RULE_NOT_EXECUTABLE, severity: "error", path: `workflows[${index}].transitions`, message: `the rule "${id.slice(0, 80)}" cannot run` }] };
      rules.set(id, { rule, ast: p.ast });
    }
  }
  const entity = workflow.entityId ? (doc.entities.find((e) => e.id === workflow.entityId) ?? null) : null;
  return {
    ok: true,
    flow: {
      doc,
      workflow,
      entity,
      links: linksOf(doc, entity),
      states: new Map(workflow.states.map((s) => [s.id, s])),
      rules,
      guards,
      warnings: findings.filter((i) => i.severity !== "error"),
    },
  };
}
