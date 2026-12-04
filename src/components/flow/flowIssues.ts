import { analyzeWorkflow } from "@/core/flow/analyze";
import type { GuardFinding } from "@/core/guard/findings";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { validate, type ValidationIssue } from "@/core/weavespec/validate";

export interface FlowIssues {
  /** Issues by state or transition id, so each one can be shown next to the element it is about. */
  byId: Map<string, ValidationIssue[]>;
  findings: GuardFinding[];
  validation: ValidationIssue[];
  errors: number;
  warnings: number;
}

/** Validator issues and WeaveFlow findings of one workflow, attached to its states and transitions. */
export function flowIssues(doc: WeaveSpecDocument, workflowId: string): FlowIssues {
  const index = doc.workflows.findIndex((w) => w.id === workflowId);
  const w = doc.workflows[index];
  const byId = new Map<string, ValidationIssue[]>();
  const add = (id: string, issue: ValidationIssue) => byId.set(id, [...(byId.get(id) ?? []), issue]);
  if (!w) return { byId, findings: [], validation: [], errors: 0, warnings: 0 };
  const prefix = `workflows[${index}]`;
  const validation = validate(doc).issues.filter((i) => i.path === prefix || i.path.startsWith(`${prefix}.`));
  for (const i of validation) {
    const m = /^workflows\[\d+\]\.(states|transitions)\[(\d+)\]/.exec(i.path);
    const el = m ? (m[1] === "states" ? w.states[Number(m[2])] : w.transitions[Number(m[2])]) : undefined;
    if (el) add(el.id, i);
  }
  const findings = analyzeWorkflow(doc, index);
  const ids = new Set([...w.states.map((s) => s.id), ...w.transitions.map((t) => t.id)]);
  for (const f of findings) for (const id of f.subjectIds) if (ids.has(id)) add(id, f.issue);
  const all = [...validation, ...findings.map((f) => f.issue)];
  return { byId, findings, validation, errors: all.filter((i) => i.severity === "error").length, warnings: all.filter((i) => i.severity === "warning").length };
}
