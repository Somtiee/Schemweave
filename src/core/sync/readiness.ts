import { preflight } from "../deploy/preflight";
import { allFindings } from "../guard/findings";
import type { WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { analyzeImpact, type ImpactData } from "./impact";
import { unsafeChanges } from "./unsafe";

/**
 * The readiness center (WeaveGuard). One assessment of a draft that gathers every check into ten named categories,
 * separates what blocks from what only warns, and gives each finding a resolution and a link to where it is fixed.
 * It reads the same validator and analyzers as publication, so the center and the publish button never disagree.
 */

export type CategoryId = "criticalRules" | "policyConflicts" | "schemas" | "references" | "roles" | "workflows" | "migrations" | "actions" | "sources" | "application";

export interface ReadinessItem {
  id: string;
  category: CategoryId;
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  path: string;
  /** What to do, in a sentence. */
  resolution: string;
  href: string;
  hrefLabel: string;
}

export interface ReadinessCategory {
  id: CategoryId;
  label: string;
  question: string;
  status: "pass" | "warn" | "fail";
  items: ReadinessItem[];
}

export interface Readiness {
  categories: ReadinessCategory[];
  items: ReadinessItem[];
  /** Findings that stop publication. */
  blocking: number;
  warnings: number;
  ready: boolean;
}

export interface PendingRevision {
  importedDocumentId: string;
  fileName: string;
  /** Items the person still has to resolve before the change can be applied. */
  blocking: number;
  /** Changes the revision proposes. */
  changes: number;
}

export interface ReadinessContext {
  /** Revisions whose extraction is stored in this browser. Absent: the check is skipped. */
  storedRevisionIds?: ReadonlySet<string>;
  pending?: readonly PendingRevision[];
  /** The newest published version, to check that the draft can follow it safely. */
  previous?: { versionNumber: number; doc: WeaveSpecDocument };
  data?: ImpactData;
}

export const CATEGORIES: ReadonlyArray<{ id: CategoryId; label: string; question: string }> = [
  { id: "criticalRules", label: "Critical rules", question: "Is every critical rule approved, and was it acknowledged?" },
  { id: "policyConflicts", label: "Conflicting policies", question: "Do any two rules contradict each other?" },
  { id: "schemas", label: "Schemas", question: "Does every entity have a key, a unique name and fields that fit together?" },
  { id: "references", label: "References", question: "Does every reference point at something that exists?" },
  { id: "roles", label: "Roles", question: "Is every role that a rule or a step names defined?" },
  { id: "workflows", label: "Workflows", question: "Can every workflow start, handle every outcome and end?" },
  { id: "migrations", label: "Migrations", question: "Can the draft follow the published version, and are revisions reviewed?" },
  { id: "actions", label: "Actions and expressions", question: "Is every action supported and every expression readable?" },
  { id: "sources", label: "Source documents", question: "Does every rule and field trace to a document that is in this project?" },
  { id: "application", label: "Application configuration", question: "Can the generated application be used?" },
];

const POLICY = new Set(["POLICY_CONFLICT", "CANDIDATE_POLICY_CONFLICT", "CONFLICTING_THRESHOLD"]);
const SCHEMA = new Set(["DUPLICATE_NAME", "MISSING_PRIMARY_KEY", "INCOMPATIBLE_FIELD_TYPE"]);
const REFERENCES = new Set(["DANGLING_REFERENCE", "BROKEN_RELATIONSHIP", "INVALID_FIELD_REFERENCE", "UNRESOLVED_RULE_FIELD", "WORKFLOW_BROKEN_REFERENCE", "DUPLICATE_ID"]);
const ROLES = new Set(["MISSING_ROLE", "UNDEFINED_ROLE"]);
const WORKFLOWS = new Set(["MISSING_FINAL_STATE", "INVALID_NODE_CONFIGURATION", "INVALID_INITIAL_STATE", "UNHANDLED_OUTCOME", "INVALID_TRANSITION_EVENT", "INVALID_CYCLE", "UNBOUNDED_LOOP", "UNREACHABLE_STATE", "DEAD_END_STATE", "NONDETERMINISTIC_TRANSITION", "CONTRADICTORY_CONDITION"]);
const ACTIONS = new Set(["UNKNOWN_ACTION", "UNSUPPORTED_ACTION", "INVALID_EXPRESSION", "ACTION_FAILED"]);
const SOURCES = new Set(["UNRESOLVED_SOURCE", "MISSING_PROVENANCE"]);
const APPLICATION_PATH = /^(appConfig|formDefinitions|tableDefinitions|dashboardDefinitions)/;

const RESOLUTION: Record<string, string> = {
  CRITICAL_RULE_NOT_ACKNOWLEDGED: "Open the rule and approve it again, confirming that you have read what it enforces.",
  POLICY_CONFLICT: "Correct one of the two rules, or reject the one that is wrong.",
  CANDIDATE_POLICY_CONFLICT: "Decide which candidate is right, correct it and reject the other before approving.",
  CONFLICTING_THRESHOLD: "Give the two rules thresholds that do not overlap, or reject one.",
  DUPLICATE_NAME: "Rename one of the two so that every name is different.",
  MISSING_PRIMARY_KEY: "Mark one field of the entity as its primary key.",
  INCOMPATIBLE_FIELD_TYPE: "Change the type of the field, or the rule or default that does not fit it.",
  DANGLING_REFERENCE: "Point the reference at an element that exists, or remove it.",
  BROKEN_RELATIONSHIP: "Connect the relationship to two entities that exist, or delete it.",
  INVALID_FIELD_REFERENCE: "Name a field of the entity, or correct the spelling in the rule.",
  UNRESOLVED_RULE_FIELD: "Choose the field the rule is about on the rule review page.",
  WORKFLOW_BROKEN_REFERENCE: "Open the workflow, select the item that is named and point it at something that exists.",
  DUPLICATE_ID: "Two elements share an identifier. Re-import the project from a clean export.",
  MISSING_ROLE: "Add the role in the studio, or change the rule to an existing role.",
  UNDEFINED_ROLE: "Add the role in the studio, or choose a defined role for the step.",
  MISSING_FINAL_STATE: "Add a completion, rejection or end step.",
  INVALID_NODE_CONFIGURATION: "Open the step and complete its kind, role or message.",
  INVALID_INITIAL_STATE: "Mark exactly one step as the start.",
  UNHANDLED_OUTCOME: "Connect a transition for every outcome the step can have.",
  INVALID_TRANSITION_EVENT: "Use an event that the step answers.",
  INVALID_CYCLE: "Put a step that waits for a person inside the loop, or break the loop.",
  UNBOUNDED_LOOP: "Set a visit limit on one step of the loop.",
  UNREACHABLE_STATE: "Connect the step to the flow, or delete it.",
  DEAD_END_STATE: "Connect the step to the next one, or mark it final.",
  NONDETERMINISTIC_TRANSITION: "Give the transitions different priorities.",
  CONTRADICTORY_CONDITION: "Correct the guard or the rules so that some value satisfies them all.",
  RULE_NOT_EXECUTABLE: "Approve the rule (acknowledging it when it is critical), or remove it from the transition.",
  UNKNOWN_ACTION: "Replace the action with one from the catalog.",
  UNSUPPORTED_ACTION: "Replace the action, or give it the parameters it needs.",
  INVALID_EXPRESSION: "Correct the expression. Only the documented operators and functions are allowed.",
  UNRESOLVED_SOURCE: "Import the document the reference names, or remove the reference.",
  MISSING_PROVENANCE: "Link the approved rule to the statement it came from, or mark it as written by hand.",
  SCHEMA_VIOLATION: "Correct the value named in the message.",
  UNSAFE_CHANGE: "Resolve the item in the change inspector, or revise the change so that existing data still fits.",
};

function hrefFor(path: string, code: string): { href: string; label: string } {
  if (code === "UNSAFE_CHANGE" || code === "MIGRATION_BLOCKED") return { href: "/history", label: "Open the change inspector" };
  if (path.startsWith("businessRules") || code.includes("RULE") || POLICY.has(code)) return { href: "/rules", label: "Open rule review" };
  if (path.startsWith("workflows") || WORKFLOWS.has(code)) return { href: "/workflow", label: "Open the workflow" };
  if (APPLICATION_PATH.test(path) || path.startsWith("roles")) return { href: "/studio", label: "Open the studio" };
  if (path.startsWith("importedDocuments") || path.startsWith("documentRevisions") || SOURCES.has(code)) return { href: "/import", label: "Open the documents" };
  if (path.startsWith("simulationScenarios")) return { href: "/lab", label: "Open the lab" };
  return { href: "/schema", label: "Open the schema designer" };
}

function categoryOf(i: ValidationIssue, criticalRuleIds: ReadonlySet<string>): CategoryId {
  if (APPLICATION_PATH.test(i.path)) return "application";
  if (i.code === "CRITICAL_RULE_NOT_ACKNOWLEDGED") return "criticalRules";
  if (i.code === "RULE_NOT_EXECUTABLE") return [...criticalRuleIds].some((id) => i.message.includes(id)) ? "criticalRules" : "workflows";
  if (POLICY.has(i.code)) return "policyConflicts";
  if (ROLES.has(i.code)) return "roles";
  if (ACTIONS.has(i.code)) return "actions";
  if (SOURCES.has(i.code)) return "sources";
  if (WORKFLOWS.has(i.code) || i.path.startsWith("workflows")) return "workflows";
  if (SCHEMA.has(i.code) || i.path.startsWith("entities")) return "schemas";
  if (REFERENCES.has(i.code)) return "references";
  return "references";
}

export function assessReadiness(doc: WeaveSpecDocument, ctx: ReadinessContext = {}): Readiness {
  const items: ReadinessItem[] = [];
  const findings = new Map(allFindings(doc).map((f) => [`${f.issue.code}|${f.issue.path}|${f.issue.message}`, f]));
  const critical = new Set(doc.businessRules.filter((r) => r.details?.critical === true).map((r) => r.id));
  const push = (category: CategoryId, severity: ReadinessItem["severity"], code: string, message: string, path: string, resolution?: string, link?: { href: string; label: string }) => {
    const l = link ?? hrefFor(path, code);
    items.push({ id: `${category}|${code}|${path}|${message}`, category, severity, code, message, path, resolution: resolution ?? RESOLUTION[code] ?? "Open the item and correct it.", href: l.href, hrefLabel: l.label });
  };

  for (const i of preflight(doc).issues) {
    const f = findings.get(`${i.code}|${i.path}|${i.message}`);
    const link = f?.fix?.kind === "open" ? { href: `/${f.fix.page}`, label: `Open ${f.fix.page === "rules" ? "rule review" : f.fix.page === "workflow" ? "the workflow" : f.fix.page === "trace" ? "the trace" : "the schema designer"}` } : undefined;
    push(categoryOf(i, critical), i.severity, i.code, i.message, i.path, f?.suggestion ?? RESOLUTION[i.code], link);
  }
  doc.businessRules.forEach((r, k) => {
    if (r.details?.critical === true && r.status === "candidate") push("criticalRules", "warning", "CRITICAL_RULE_NOT_ACKNOWLEDGED", `the critical rule "${r.expression.slice(0, 100)}" is still a candidate, so it is not enforced`, `businessRules[${k}]`, "Review the rule and approve it, or reject it.");
  });
  if (ctx.storedRevisionIds) {
    doc.documentRevisions.forEach((r, k) => {
      if (!ctx.storedRevisionIds?.has(r.id)) {
        const file = doc.importedDocuments.find((d) => d.id === r.importedDocumentId)?.fileName ?? r.importedDocumentId;
        push("sources", "warning", "UNRESOLVED_SOURCE", `the content of ${file} is not stored in this browser, so a revision of it cannot be compared`, `documentRevisions[${k}]`, "Import the original document again (bundles leave documents out unless you choose to include them).", { href: "/import", label: "Open the documents" });
      }
    });
  }
  for (const p of ctx.pending ?? []) {
    push("migrations", "warning", "MIGRATION_BLOCKED", `${p.fileName} has a revision that has not been reviewed (${p.changes} proposed change${p.changes === 1 ? "" : "s"}${p.blocking > 0 ? `, ${p.blocking} blocking if applied` : ""})`, `importedDocuments[${p.importedDocumentId}]`, "Open the change inspector, review each change and approve or dismiss the revision.", { href: "/history", label: "Open the change inspector" });
  }
  if (ctx.previous) {
    for (const i of unsafeChanges(ctx.previous.doc, doc)) push("migrations", "error", "UNSAFE_CHANGE", `against version ${ctx.previous.versionNumber}: ${i.message}`, i.path, "Keep the element, or confirm the removal on the publishing page. Records are not deleted either way.", { href: "/history", label: "Open the change inspector" });
  }
  if (ctx.previous && ctx.data) {
    const impact = analyzeImpact(ctx.previous.doc, doc, ctx.data);
    for (const i of impact.items) {
      if (i.classification === "unsupported") push("migrations", "error", "UNSAFE_CHANGE", `against version ${ctx.previous.versionNumber}: ${i.title}. ${i.detail}`, "$", undefined, { href: "/history", label: "Open the change inspector" });
      else if (i.classification === "potentiallyBreaking") push("migrations", "warning", "UNSAFE_CHANGE", `against version ${ctx.previous.versionNumber}: ${i.title}. ${i.detail}`, "$", "Check the effect on existing records and running requests before publishing, and say so in the change summary.", { href: "/history", label: "Open the change inspector" });
    }
  }

  const order = { error: 0, warning: 1, info: 2 } as const;
  items.sort((a, b) => order[a.severity] - order[b.severity] || a.category.localeCompare(b.category) || a.path.localeCompare(b.path) || (a.id < b.id ? -1 : 1));
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
  const categories: ReadinessCategory[] = CATEGORIES.map((c) => {
    const mine = unique.filter((i) => i.category === c.id);
    return { ...c, items: mine, status: mine.some((i) => i.severity === "error") ? "fail" : mine.some((i) => i.severity === "warning") ? "warn" : "pass" };
  });
  const blocking = unique.filter((i) => i.severity === "error").length;
  return { categories, items: unique, blocking, warnings: unique.filter((i) => i.severity === "warning").length, ready: blocking === 0 };
}
