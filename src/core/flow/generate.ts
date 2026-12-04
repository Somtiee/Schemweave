import type { Expr } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import { executableRules, fieldIdentifier, referencedFields, roleKey } from "../rules/compile";
import { stableId, titleCase, words } from "../schema/ids";
import type { BusinessRule, Entity, FlowProvenance, SourceReference, Transition, WeaveSpecDocument, Workflow, WorkflowState } from "../weavespec/schema";
import { linksOf, type FlowLink } from "./analyze";
import { atomsOnly } from "./conditions";
import { AUTO_EVENT, sameRole } from "./kinds";

/**
 * Generates an editable workflow proposal from approved rules and procedures. Nothing is invented: every approval,
 * check and route comes from an executable rule, and every node says where it came from. Scaffolding the process
 * needs (start, submission, correction, the final nodes) is marked as structure. The proposal is only a draft change
 * that a person reviews; amounts and roles stay in the rules, never in this code.
 */

export interface ProposalNote {
  kind: "used" | "skipped";
  ruleId?: string;
  message: string;
}

export interface WorkflowProposal {
  workflow: Workflow;
  /** Roles the workflow uses that the model does not define yet. They are added with the proposal. */
  newRoles: string[];
  notes: ProposalNote[];
}

export interface ProposeOptions {
  entityId?: string;
  name?: string;
  requesterRole?: string;
}

const NAMESPACES = new Set(["approvals", "documents", "steps", "actor", "event", "rec"]);

interface ApprovalStep {
  role: string;
  conditional: BusinessRule | null;
  rules: BusinessRule[];
  threshold: number;
  index: number;
  rank: number;
}

function astOf(rule: BusinessRule): Expr | null {
  const p = parseExpression(rule.expression);
  return p.ok ? p.ast : null;
}

const mergeRefs = (rules: BusinessRule[]): SourceReference[] => {
  const out: SourceReference[] = [];
  for (const r of rules) for (const s of r.sourceReferences) if (!out.some((x) => x.documentRevisionId === s.documentRevisionId && x.location === s.location)) out.push(s);
  return out.slice(0, 20);
};
const fromRules = (rules: BusinessRule[], note?: string): FlowProvenance => ({
  origin: "rule",
  ruleIds: rules.map((r) => r.id).slice(0, 50),
  ...(mergeRefs(rules).length > 0 ? { sourceReferences: mergeRefs(rules) } : {}),
  ...(note ? { note: note.slice(0, 300) } : {}),
});
const structure = (note: string): FlowProvenance => ({ origin: "structure", note });

/** Numbered procedure steps found in approved sequence rules: step number to text. */
function procedureSteps(rules: BusinessRule[]): Map<number, { text: string; rule: BusinessRule }> {
  const out = new Map<number, { text: string; rule: BusinessRule }>();
  for (const r of rules) {
    for (const part of (r.details?.sourceText ?? "").split(/\s+then\s+/)) {
      const m = /^\s*(\d{1,3})[.)]\s+(.{2,300})$/.exec(part.trim());
      if (m && !out.has(Number(m[1]))) out.set(Number(m[1]), { text: (m[2] as string).trim(), rule: r });
    }
  }
  return out;
}

function mentions(text: string, role: string): boolean {
  const t = ` ${words(text).join(" ")} `;
  const w = words(role).join(" ");
  return w !== "" && t.includes(` ${w} `);
}

/** The subject entity: the one named, otherwise the one most executable rules are about. */
function chooseEntity(doc: WeaveSpecDocument, rules: BusinessRule[], entityId?: string): Entity | null {
  if (entityId) return doc.entities.find((e) => e.id === entityId) ?? null;
  const counts = new Map<string, number>();
  for (const r of rules) if (r.details?.entityId) counts.set(r.details.entityId, (counts.get(r.details.entityId) ?? 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best ? (doc.entities.find((e) => e.id === best[0]) ?? null) : null;
}

/** A rule of the form `<field> <= <link>.<field>` (or the mirror `>=`), whose limit an approval may consume. */
function consumable(rule: BusinessRule, entity: Entity, link: FlowLink): { recordField: string; linkField: string } | null {
  const ast = astOf(rule);
  if (!ast || ast.kind !== "binary" || (ast.op !== "<=" && ast.op !== ">=")) return null;
  const [mine, theirs] = ast.op === "<=" ? [ast.left, ast.right] : [ast.right, ast.left];
  if (mine.kind !== "field" || theirs.kind !== "field" || mine.qualifier !== undefined || theirs.qualifier !== link.key) return null;
  const recordField = entity.fields.find((f) => fieldIdentifier(f.name) === mine.name);
  const linkField = link.entity.fields.find((f) => fieldIdentifier(f.name) === theirs.name);
  const numeric = (t: string) => t === "integer" || t === "decimal" || t === "currency";
  if (!recordField || !linkField || !numeric(recordField.fieldType) || !numeric(linkField.fieldType)) return null;
  return { recordField: recordField.name, linkField: linkField.name };
}

export function proposeWorkflow(doc: WeaveSpecDocument, options: ProposeOptions = {}): { ok: true; proposal: WorkflowProposal } | { ok: false; message: string } {
  const rules = executableRules(doc);
  const entity = chooseEntity(doc, rules, options.entityId);
  if (!entity) return { ok: false, message: "Choose the entity the workflow carries. No approved rule names one." };
  const links = linksOf(doc, entity);
  const own = new Set(entity.fields.map((f) => fieldIdentifier(f.name)));
  const notes: ProposalNote[] = [];
  const requester = titleCase(options.requesterRole ?? "Requester") || "Requester";
  const title = titleCase(words(entity.name).join(" "));

  const approvals: ApprovalStep[] = [];
  const recordChecks: BusinessRule[] = [];
  const linkChecks = new Map<string, BusinessRule[]>();
  const responsibilities: BusinessRule[] = [];
  const sequence: BusinessRule[] = [];

  rules.forEach((r, index) => {
    const d = r.details;
    if (d?.entityId && d.entityId !== entity.id) return;
    const ast = astOf(r);
    if (!ast) return;
    if (d?.kind === "sequence") {
      sequence.push(r);
      return;
    }
    if (d?.kind === "role-responsibility") {
      responsibilities.push(r);
      return;
    }
    if (d?.action === "require-approval" && d.requiredRole) {
      const refs = referencedFields(ast);
      const unconditional = d.mode === "constraint" && refs.every((x) => x.qualifier === "approvals");
      if (unconditional) {
        approvals.push({ role: d.requiredRole, conditional: null, rules: [r], threshold: -Infinity, index, rank: Infinity });
        return;
      }
      if (d.mode === "trigger" && refs.every((x) => x.qualifier === undefined && own.has(x.name))) {
        const atoms = atomsOnly(ast);
        const threshold = atoms && atoms.length === 1 && atoms[0] ? Number(atoms[0].value.units) / 10 ** atoms[0].value.scale : Infinity;
        approvals.push({ role: d.requiredRole, conditional: r, rules: [r], threshold, index, rank: Infinity });
        return;
      }
      notes.push({ kind: "skipped", ruleId: r.id, message: `"${r.expression}" names fields the ${title} does not have, so it was not used for routing` });
      return;
    }
    if ((d?.mode ?? "constraint") !== "constraint") {
      notes.push({ kind: "skipped", ruleId: r.id, message: `"${r.expression}" is a trigger rule with the action ${d?.action ?? "none"}, which the generator does not route on` });
      return;
    }
    const refs = referencedFields(ast);
    if (refs.some((x) => x.qualifier !== undefined && NAMESPACES.has(x.qualifier))) {
      notes.push({ kind: "skipped", ruleId: r.id, message: `"${r.expression}" depends on ${refs.find((x) => x.qualifier && NAMESPACES.has(x.qualifier))?.qualifier}, which a record check cannot read` });
      return;
    }
    const linked = refs.filter((x) => x.qualifier !== undefined).map((x) => links.find((l) => l.key === x.qualifier));
    if (linked.some((l) => l === undefined) || refs.some((x) => x.qualifier === undefined && !own.has(x.name) && x.name !== "now")) {
      notes.push({ kind: "skipped", ruleId: r.id, message: `"${r.expression}" reads fields the ${title} cannot reach` });
      return;
    }
    const link = linked[0];
    if (link) linkChecks.set(link.key, [...(linkChecks.get(link.key) ?? []), r]);
    else recordChecks.push(r);
  });

  // One approval per role. An unconditional approval covers a conditional one for the same role.
  const byRole: ApprovalStep[] = [];
  for (const a of [...approvals].sort((x, y) => (x.conditional ? 1 : 0) - (y.conditional ? 1 : 0) || x.index - y.index)) {
    const have = byRole.find((b) => sameRole(b.role, a.role));
    if (!have) byRole.push({ ...a });
    else notes.push({ kind: "skipped", ruleId: a.rules[0]?.id, message: `${a.role} already approves ${have.conditional ? "under an earlier rule" : "every request"}, so "${a.rules[0]?.expression}" adds no step` });
  }
  const steps = procedureSteps(sequence);
  const ordered = [...steps.entries()].sort((a, b) => a[0] - b[0]);
  for (const s of byRole) {
    const hit = ordered.find(([, v]) => mentions(v.text, s.role));
    if (hit) {
      s.rank = hit[0];
      s.rules = [...s.rules, hit[1].rule];
    }
    s.rules = [...s.rules, ...responsibilities.filter((r) => sameRole(r.details?.requiredRole, s.role))];
  }
  byRole.sort((a, b) => a.rank - b.rank || (a.conditional ? 1 : 0) - (b.conditional ? 1 : 0) || a.threshold - b.threshold || a.index - b.index);
  if (byRole.length === 0) notes.push({ kind: "skipped", message: "No approved approval rule applies, so the proposal has no approval step. Add one in the designer if the process needs it." });
  if (ordered.length > 0) notes.push({ kind: "used", message: `The order of approvals follows the procedure where it names the role (${byRole.filter((s) => Number.isFinite(s.rank)).map((s) => `${s.role}: step ${s.rank}`).join(", ") || "no role named"}).` });

  // ---------- build ----------
  let wfId = stableId("wf", entity.id, "generated");
  for (let n = 1; doc.workflows.some((w) => w.id === wfId); n++) wfId = stableId("wf", entity.id, "generated", n);
  const nid = (key: string) => stableId("node", wfId, key);
  const tid = (key: string) => stableId("tr", wfId, key);
  const states: WorkflowState[] = [];
  const transitions: Transition[] = [];
  const node = (key: string, s: Omit<WorkflowState, "id" | "isInitial" | "isFinal"> & { isInitial?: boolean; isFinal?: boolean }) => {
    states.push({ id: nid(key), isInitial: s.isInitial ?? false, isFinal: s.isFinal ?? false, ...s });
    return nid(key);
  };
  const edge = (key: string, from: string, to: string, event: string, extra: Partial<Transition> = {}) => {
    transitions.push({ id: tid(key), from, to, event, priority: 0, actions: [], ...extra });
  };

  const start = node("start", { label: "Start", kind: "start", isInitial: true, provenance: structure("Added by the generator: every workflow begins here.") });
  const submit = node("submit", { label: `Submit ${title}`.slice(0, 100), kind: "trigger", role: requester, provenance: structure(`Added by the generator: the ${requester} fills in the ${title} form.`) });
  const correct = node("correct", { label: "Return for correction", kind: "return", role: requester, maxVisits: 3, provenance: structure("Added by the generator: a request that fails a check, or that an approver returns, goes back for correction at most 3 times.") });
  const withdrawn = node("withdrawn", { label: "Withdrawn", kind: "end", isFinal: true, provenance: structure("Added by the generator: the requester may withdraw a returned request.") });
  const rejected = node("rejected", {
    label: "Rejected",
    kind: "rejection",
    isFinal: true,
    entryActions: [{ name: "notify", params: { role: requester, message: `Your ${title.toLowerCase()} was rejected.` } }],
    provenance: structure("Added by the generator: where a rejection by an approver ends."),
  });
  edge("start-submit", start, submit, AUTO_EVENT, { provenance: structure("Generated scaffolding.") });
  edge("correct-withdraw", correct, withdrawn, "withdraw", { label: "Withdraw", provenance: structure("Generated scaffolding.") });

  // Each segment connects `from` to whatever comes next; `pending` holds the open ends.
  type Open = { from: string; key: string; event: string; extra: Partial<Transition> };
  let open: Open[] = [{ from: submit, key: "submit", event: "submit", extra: { label: "Submit" } }];
  let reentry = "";
  const connect = (to: string) => {
    for (const o of open) edge(`${o.key}->${to}`, o.from, to, o.event, o.extra);
    open = [];
  };

  if (recordChecks.length > 0) {
    const validate = node("validate", { label: "Check the request", kind: "validation", provenance: fromRules(recordChecks, `Checks ${recordChecks.length} approved rule${recordChecks.length === 1 ? "" : "s"} on the request.`) });
    connect(validate);
    reentry = validate;
    edge("validate-fails", validate, correct, AUTO_EVENT, { priority: 1, ruleIds: recordChecks.map((r) => r.id), ruleMode: "fails", label: "A check fails", provenance: fromRules(recordChecks) });
    open = [{ from: validate, key: "validate-holds", event: AUTO_EVENT, extra: { ruleIds: recordChecks.map((r) => r.id), ruleMode: "holds", label: "All checks pass", provenance: fromRules(recordChecks) } }];
    notes.push(...recordChecks.map((r) => ({ kind: "used" as const, ruleId: r.id, message: `Checked before approval: ${r.expression}` })));
  }

  const reserves: Array<{ rule: BusinessRule; link: FlowLink; use: { recordField: string; linkField: string } }> = [];
  for (const link of links) {
    const checks = linkChecks.get(link.key);
    if (!checks) continue;
    const label = titleCase(words(link.entity.name).join(" "));
    const check = node(`check-${link.key}`, { label: `Check ${label}`.slice(0, 100), kind: "validation", provenance: fromRules(checks, `Checks the linked ${label} record.`) });
    connect(check);
    reentry ||= check;
    const reject = node(`rejected-${link.key}`, {
      label: `Rejected: ${label}`.slice(0, 100),
      kind: "rejection",
      isFinal: true,
      entryActions: [{ name: "notify", params: { role: requester, message: `Your ${title.toLowerCase()} was rejected: ${(checks[0]?.details?.sourceText || checks[0]?.expression || "a check failed").slice(0, 200)}` } }],
      provenance: fromRules(checks, `Where a request that fails the ${label} check ends.`),
    });
    edge(`check-${link.key}-fails`, check, reject, AUTO_EVENT, { priority: 1, ruleIds: checks.map((r) => r.id), ruleMode: "fails", label: `${label} check fails`.slice(0, 100), provenance: fromRules(checks) });
    open = [{ from: check, key: `check-${link.key}-holds`, event: AUTO_EVENT, extra: { ruleIds: checks.map((r) => r.id), ruleMode: "holds", label: `${label} check passes`.slice(0, 100), provenance: fromRules(checks) } }];
    for (const r of checks) {
      notes.push({ kind: "used", ruleId: r.id, message: `Checked against the linked ${label}: ${r.expression}` });
      const use = consumable(r, entity, link);
      if (use) reserves.push({ rule: r, link, use });
    }
  }

  for (const s of byRole) {
    const key = roleKey(s.role);
    if (s.conditional) {
      const cond = s.conditional;
      const branch = node(`needs-${key}`, { label: `Needs ${s.role} approval?`.slice(0, 100), kind: "branch", provenance: fromRules([cond], "Routes on the approved rule it names; the condition is read from that rule when the workflow runs.") });
      connect(branch);
      reentry ||= branch;
      const approve = node(`approve-${key}`, { label: `${s.role} approval`.slice(0, 100), kind: "approval", role: s.role, provenance: fromRules(s.rules, Number.isFinite(s.rank) ? `Order from procedure step ${s.rank}.` : undefined) });
      edge(`needs-${key}-yes`, branch, approve, AUTO_EVENT, { ruleIds: [cond.id], ruleMode: "holds", label: `${s.role} needed`.slice(0, 100), provenance: fromRules([cond]) });
      edge(`approve-${key}-reject`, approve, rejected, "reject", { priority: 1, label: "Reject", provenance: structure("Generated: an approver may reject.") });
      edge(`approve-${key}-return`, approve, correct, "return", { priority: 2, label: "Return", provenance: structure("Generated: an approver may return the request for correction.") });
      open = [
        { from: branch, key: `needs-${key}-no`, event: AUTO_EVENT, extra: { priority: 1, ruleIds: [cond.id], ruleMode: "fails", label: `No ${s.role} needed`.slice(0, 100), provenance: fromRules([cond]) } },
        { from: approve, key: `approve-${key}-approve`, event: "approve", extra: { label: "Approve", provenance: fromRules(s.rules) } },
      ];
      notes.push({ kind: "used", ruleId: cond.id, message: `${s.role} approves when ${cond.expression}` });
    } else {
      const approve = node(`approve-${key}`, { label: `${s.role} approval`.slice(0, 100), kind: "approval", role: s.role, provenance: fromRules(s.rules, Number.isFinite(s.rank) ? `Order from procedure step ${s.rank}.` : undefined) });
      connect(approve);
      reentry ||= approve;
      edge(`approve-${key}-reject`, approve, rejected, "reject", { priority: 1, label: "Reject", provenance: structure("Generated: an approver may reject.") });
      edge(`approve-${key}-return`, approve, correct, "return", { priority: 2, label: "Return", provenance: structure("Generated: an approver may return the request for correction.") });
      open = [{ from: approve, key: `approve-${key}-approve`, event: "approve", extra: { label: "Approve", provenance: fromRules(s.rules) } }];
      notes.push({ kind: "used", ruleId: s.rules[0]?.id, message: `${s.role} approves every ${title.toLowerCase()}` });
    }
  }

  for (const r of reserves) {
    const label = titleCase(words(r.link.entity.name).join(" "));
    const reserve = node(`reserve-${r.link.key}`, {
      label: `Reserve ${label} ${r.use.linkField}`.slice(0, 100),
      kind: "update-record",
      entryActions: [{ name: "subtractField", params: { entityId: r.link.entity.id, recordId: "$lookup", field: r.use.linkField, amount: `$record.${r.use.recordField}` } }],
      provenance: fromRules([r.rule], `Proposed because the rule it names limits ${r.use.recordField} by ${label}.${r.use.linkField}: the approved ${r.use.recordField} is taken from it. Delete this node if approval does not consume it.`),
    });
    connect(reserve);
    open = [{ from: reserve, key: `reserve-${r.link.key}-next`, event: AUTO_EVENT, extra: { provenance: fromRules([r.rule]) } }];
    notes.push({ kind: "used", ruleId: r.rule.id, message: `On approval, ${r.use.recordField} is subtracted from ${label}.${r.use.linkField} (review this).` });
  }

  const told = node("notify-approved", { label: "Tell the requester", kind: "notify", role: requester, message: `Your ${title.toLowerCase()} was approved.`, provenance: structure("Added by the generator: an in-app message for the requester.") });
  connect(told);
  const completed = node("completed", { label: "Approved", kind: "completion", isFinal: true, provenance: structure("Added by the generator: where an approved request ends.") });
  edge("notify-completed", told, completed, AUTO_EVENT, { provenance: structure("Generated scaffolding.") });
  edge("correct-resubmit", correct, reentry || told, "resubmit", { label: "Resubmit", provenance: structure("Generated: a corrected request is checked again from the start.") });

  const roles = [requester, ...byRole.map((s) => s.role)];
  const newRoles = roles.filter((r, i) => roles.findIndex((x) => sameRole(x, r)) === i && !doc.roles.some((x) => sameRole(x.name, r)));
  const name = (options.name?.trim() || `${title} approval`).slice(0, 64);
  // A scaffolding node nothing leads to (for example "Rejected" when no approver can reject) is left out.
  let used = states;
  let edges = transitions;
  for (;;) {
    const keep = used.filter((s) => s.isInitial || edges.some((t) => t.to === s.id && t.from !== s.id));
    const ids = new Set(keep.map((s) => s.id));
    const nextEdges = edges.filter((t) => ids.has(t.from) && ids.has(t.to));
    if (keep.length === used.length && nextEdges.length === edges.length) break;
    used = keep;
    edges = nextEdges;
  }
  return { ok: true, proposal: { workflow: { id: wfId, name, entityId: entity.id, states: used, transitions: edges }, newRoles, notes } };
}

