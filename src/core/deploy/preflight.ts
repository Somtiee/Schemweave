import { runAnalyzers } from "../guard/analyzers";
import type { WeaveSpecDocument } from "../weavespec/schema";
import { validate, type ValidationIssue } from "../weavespec/validate";

/**
 * WeaveDeploy checks before a version is published (Requirement 22.1 and 22.2). The same issues the validator and the
 * WeaveGuard analyzers report, grouped into the checks a person reads, plus checks that an application can be run.
 * An error anywhere blocks publication; warnings never do.
 */

export type CheckStatus = "pass" | "warn" | "fail";
export interface PreflightCheck {
  id: "model" | "schema" | "rules" | "workflows" | "application";
  label: string;
  status: CheckStatus;
  detail: string;
  issues: ValidationIssue[];
}
export interface Preflight {
  checks: PreflightCheck[];
  issues: ValidationIssue[];
  errors: number;
  warnings: number;
  ok: boolean;
}

const WORKFLOW_CODES = new Set(["MISSING_FINAL_STATE", "INVALID_NODE_CONFIGURATION", "UNDEFINED_ROLE", "WORKFLOW_BROKEN_REFERENCE", "RULE_NOT_EXECUTABLE", "CONTRADICTORY_CONDITION", "UNHANDLED_OUTCOME", "INVALID_TRANSITION_EVENT", "UNSUPPORTED_ACTION", "INVALID_CYCLE", "UNBOUNDED_LOOP", "UNREACHABLE_STATE", "DEAD_END_STATE", "NONDETERMINISTIC_TRANSITION", "INVALID_INITIAL_STATE", "UNKNOWN_ACTION"]);
const SCHEMA_CODES = new Set(["DUPLICATE_NAME", "BROKEN_RELATIONSHIP", "INCOMPATIBLE_FIELD_TYPE", "MISSING_PRIMARY_KEY"]);
const RULE_CODES = new Set(["CRITICAL_RULE_NOT_ACKNOWLEDGED", "POLICY_CONFLICT", "CANDIDATE_POLICY_CONFLICT", "CONFLICTING_THRESHOLD", "INVALID_FIELD_REFERENCE", "UNRESOLVED_RULE_FIELD", "MISSING_ROLE", "MISSING_PROVENANCE", "INVALID_EXPRESSION"]);

/** What stops an application from being usable, beyond what the validator and the analyzers find. */
function applicationIssues(doc: WeaveSpecDocument): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  if (doc.entities.length === 0) out.push({ code: "SCHEMA_VIOLATION", severity: "error", path: "entities", message: "the model has no entity, so there is nothing to generate an application from" });
  for (const [i, form] of doc.formDefinitions.entries()) {
    const entity = doc.entities.find((e) => e.id === form.entityId);
    for (const input of form.inputs) {
      const field = entity?.fields.find((f) => f.id === input.fieldId);
      if (field && input.hidden === true && field.required === true && field.defaultValue === undefined) {
        out.push({ code: "SCHEMA_VIOLATION", severity: "error", path: `formDefinitions[${i}]`, message: `the form hides ${entity?.name}.${field.name}, which is required and has no default value, so no record could be saved` });
      }
    }
    if (entity && form.inputs.every((x) => x.hidden === true)) out.push({ code: "SCHEMA_VIOLATION", severity: "error", path: `formDefinitions[${i}]`, message: `every input of the ${entity.name} form is hidden` });
  }
  for (const [i, table] of doc.tableDefinitions.entries()) {
    if (table.columns.length > 0 && !table.columns.some((c) => c.visible)) out.push({ code: "SCHEMA_VIOLATION", severity: "error", path: `tableDefinitions[${i}]`, message: "the table shows no column" });
  }
  const roles = new Set(doc.roles.map((r) => r.name.trim().toLowerCase()));
  for (const [i, p] of (doc.appConfig?.pages ?? []).entries()) {
    for (const r of p.roles ?? []) if (roles.size > 0 && !roles.has(r.trim().toLowerCase())) out.push({ code: "UNDEFINED_ROLE", severity: "warning", path: `appConfig.pages[${i}].roles`, message: `the page "${p.title}" is limited to "${r}", which the model does not define` });
  }
  return out;
}

function check(id: PreflightCheck["id"], label: string, issues: ValidationIssue[], passText: string): PreflightCheck {
  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;
  return { id, label, issues, status: errors > 0 ? "fail" : warnings > 0 ? "warn" : "pass", detail: errors > 0 ? `${errors} error${errors === 1 ? "" : "s"} block publication` : warnings > 0 ? `${warnings} warning${warnings === 1 ? "" : "s"}, none blocking` : passText };
}

export function preflight(doc: WeaveSpecDocument): Preflight {
  const all = [...validate(doc).issues, ...runAnalyzers(doc), ...applicationIssues(doc)];
  const seen = new Set<string>();
  const issues = all.filter((i) => {
    const key = `${i.code}|${i.path}|${i.message}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
  const bucket = (i: ValidationIssue): PreflightCheck["id"] => {
    if (i.path.startsWith("appConfig") || i.path.startsWith("formDefinitions") || i.path.startsWith("tableDefinitions") || i.path.startsWith("dashboardDefinitions") || i.path === "entities") return "application";
    if (WORKFLOW_CODES.has(i.code) || i.path.startsWith("workflows[")) return "workflows";
    if (RULE_CODES.has(i.code) || i.path.startsWith("businessRules[")) return "rules";
    if (SCHEMA_CODES.has(i.code) || i.path.startsWith("entities[") || i.path.startsWith("relationships[")) return "schema";
    return "model";
  };
  const by = (id: PreflightCheck["id"]) => issues.filter((i) => bucket(i) === id);
  const checks = [
    check("model", "Model structure and references", by("model"), "Identifiers, references, expressions and actions are valid."),
    check("schema", "Entities, fields and relationships", by("schema"), "Every entity has a key, names are unique, relationships and types are consistent."),
    check("rules", "Rules and critical approvals", by("rules"), "No conflicting rules, and every critical rule has an explicit approval."),
    check("workflows", "Workflows", by("workflows"), "Every workflow has a start and an end, handles every outcome and terminates."),
    check("application", "Application configuration", by("application"), "Pages, forms, tables and metrics refer to things that exist and can be used."),
  ];
  const errors = issues.filter((i) => i.severity === "error").length;
  return { checks, issues, errors, warnings: issues.filter((i) => i.severity === "warning").length, ok: errors === 0 };
}
