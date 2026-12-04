"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ListChecks } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Tabs, panelId, useTabGroup } from "@/components/ui/tabs";
import { parseExpression } from "@/core/expression/parser";
import { allFindings, type GuardFinding } from "@/core/guard/findings";
import { explainRule } from "@/core/rules/compile";
import { EXCERPT_LIMIT, clip } from "@/core/trace/resolve";
import { confidenceLabel, extractRules, proposeRoles, type ReviewQueueItem } from "@/core/rules/extract";
import { addCandidates, addRoles, approveRule, correctRule, createManualRule, pendingQueue, rejectRule, reopenRule, type ReviewResult } from "@/core/rules/review";
import type { BusinessRule, RuleDetails, WeaveSpecDocument } from "@/core/weavespec/schema";
import { checkConditions, conditionFields, fromExpression, stringFieldKeys, toExpression, type Group as ConditionTree } from "@/core/rules/conditions";
import { ConditionGroup } from "./ConditionBuilder";
import { FindingList } from "./IssueList";
import { RuleTester } from "./RuleTester";
import { useModeling, type Modeling } from "./useModeling";

const STATUS_TONE = { candidate: "warning", approved: "success", rejected: "danger" } as const;
const CONFLICT_CODES = new Set(["POLICY_CONFLICT", "CANDIDATE_POLICY_CONFLICT", "CONFLICTING_THRESHOLD"]);
const COMPARISONS: Array<NonNullable<RuleDetails["operator"]>> = [">", ">=", "<", "<=", "==", "!="];

type Outcome = Awaited<ReturnType<Modeling["apply"]>>;
const reasons = (out: Exclude<Outcome, { ok: true }>): string[] => (out.reason === "REFUSED" || out.reason === "VALIDATION" ? out.issues.map((i) => i.message) : [out.message]);

/** Runs a review operation as one transaction: the new draft and, when the operation has one, its audit event. */
async function review(m: Modeling, fn: (doc: WeaveSpecDocument) => ReviewResult, done: string, what = "change"): Promise<string[] | null> {
  const out = await m.apply(
    (doc) => {
      const r = fn(doc);
      if (!r.ok) return { ok: false, issues: r.issues.map((i) => ({ code: i.code, message: i.message, path: i.path })) };
      return { ok: true, doc: r.doc, audit: r.audit.actionCode ? { actionCode: r.audit.actionCode, subjectId: r.audit.subjectId } : null };
    },
    { done },
  );
  if (out.ok) return null;
  // Requirements 16.3 and 16.4: a failed approval or rejection says so, and the rule keeps its status.
  if (out.reason === "STORAGE") return [`The ${what} was not saved. The rule keeps its earlier status.`];
  return reasons(out);
}

// ---------- editing ----------

function EditDialog({ rule, doc, m, onClose }: { rule: BusinessRule; doc: WeaveSpecDocument; m: Modeling; onClose: () => void }) {
  const d = rule.details;
  const structured = d !== undefined && d.kind !== "manual";
  const [mode, setMode] = useState<"structured" | "expression">(structured ? "structured" : "expression");
  const [value, setValue] = useState(d?.value ?? "");
  const [operator, setOperator] = useState<NonNullable<RuleDetails["operator"]>>(d?.operator && d.operator !== "required" ? d.operator : ">");
  const [role, setRole] = useState(d?.requiredRole ?? "");
  const [fieldChoice, setFieldChoice] = useState("");
  const [expression, setExpression] = useState(rule.expression);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const parsed = parseExpression(expression);
  const fields = doc.entities.flatMap((e) => e.fields.map((f) => ({ key: `${e.id}|${f.id}`, label: `${e.name}.${f.name}`, e, f })));
  const showsOperator = d !== undefined && ["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-bound", "date-window"].includes(d.kind);
  const showsValue = d !== undefined && ["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-bound", "date-window", "enumeration", "status-change"].includes(d.kind);
  const showsField = d !== undefined && ["threshold-approval", "limit", "inventory-limit", "budget-limit", "date-bound", "date-window", "enumeration", "required-field", "status-change"].includes(d.kind);

  const save = async () => {
    const chosen = fields.find((x) => x.key === fieldChoice);
    const out = await review(
      m,
      (document) =>
        mode === "expression"
          ? correctRule(document, rule.id, { expression, ...(note ? { note } : {}) }, { actor: "user", now: new Date().toISOString() })
          : correctRule(
              document,
              rule.id,
              { structured: { ...(showsValue ? { value } : {}), ...(showsOperator ? { operator } : {}), role, ...(chosen ? { field: chosen.f.name, targetField: `${chosen.e.name}.${chosen.f.name}`, entityId: chosen.e.id, fieldId: chosen.f.id, fieldType: chosen.f.fieldType } : {}) }, ...(note ? { note } : {}) },
              { actor: "user", now: new Date().toISOString() },
            ),
      "Corrected the rule. Its source and earlier wording are kept in its history. Approve it again to use it.",
    );
    if (out) setErrors(out);
    else onClose();
  };

  return (
    <Modal open onClose={onClose} label="Correct the rule" className="sm:max-w-xl">
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Correct the rule</h2>
        <p className="text-sm text-muted">
          The original sentence, its source and the earlier wording stay in the rule&apos;s history. A corrected rule returns to candidate status.
        </p>
        <blockquote className="rounded-md border-l-2 border-primary bg-surface-2 px-3 py-2 text-sm">
          <UntrustedText value={d?.sourceText ?? "(written by hand)"} />
        </blockquote>
        {structured ? (
          <div role="radiogroup" aria-label="How to correct" className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" checked={mode === "structured"} onChange={() => setMode("structured")} /> Change its parts
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" checked={mode === "expression"} onChange={() => setMode("expression")} /> Edit the expression
            </label>
          </div>
        ) : null}
        {mode === "structured" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {showsField ? (
              <FormField label="Target field" className="sm:col-span-2">
                <Select value={fieldChoice} onChange={(e) => setFieldChoice(e.target.value)} data-testid="edit-field">
                  <option value="">keep: {d?.targetField}</option>
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            {showsOperator ? (
              <FormField label="Comparison">
                <Select value={operator} onChange={(e) => setOperator(e.target.value as NonNullable<RuleDetails["operator"]>)}>
                  {COMPARISONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </FormField>
            ) : null}
            {showsValue ? (
              <FormField label="Value" hint={d?.kind === "enumeration" ? "Values separated by |" : "An exact number with at most 15 digits"}>
                <Input value={value} onChange={(e) => setValue(e.target.value)} data-testid="edit-value" />
              </FormField>
            ) : null}
            <FormField label="Required role">
              <Input value={role} onChange={(e) => setRole(e.target.value)} data-testid="edit-role" />
            </FormField>
          </div>
        ) : (
          <FormField label="Expression" hint="Only the safe expression language is accepted. Nothing typed here is run as code.">
            <textarea className="block min-h-24 w-full rounded-md border border-border-strong bg-surface p-2 font-mono text-sm" value={expression} onChange={(e) => setExpression(e.target.value)} data-testid="edit-expression" aria-describedby="expr-feedback" />
          </FormField>
        )}
        {mode === "expression" ? (
          <p id="expr-feedback" className={`text-sm ${parsed.ok ? "text-success" : "text-danger"}`} data-testid="expression-feedback">
            {parsed.ok ? "This expression is valid." : `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`}
          </p>
        ) : null}
        <FormField label="Why (optional)">
          <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        {errors.length > 0 ? (
          <ul role="alert" className="text-sm text-danger" data-testid="edit-errors">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} data-testid="edit-save">
            Save correction
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- a candidate rule ----------

function RuleCard({ rule, doc, m, findings, focused }: { rule: BusinessRule; doc: WeaveSpecDocument; m: Modeling; findings: GuardFinding[]; focused: boolean }) {
  const d = rule.details;
  const [ack, setAck] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const critical = d?.critical === true;
  const source = rule.sourceReferences[0];
  const revision = source ? doc.documentRevisions.find((r) => r.id === source.documentRevisionId) : undefined;
  const fileName = revision ? doc.importedDocuments.find((x) => x.id === revision.importedDocumentId)?.fileName : undefined;
  const mine = findings.filter((f) => f.subjectIds.includes(rule.id));
  const roleMissing = d?.requiredRole !== undefined && !doc.roles.some((r) => r.name.toLowerCase() === d.requiredRole?.toLowerCase());
  const score = d?.confidence?.score;
  const ctx = { actor: "user" } as const;
  const act = async (fn: (document: WeaveSpecDocument, now: string) => ReviewResult, done: string, what: string) => setErrors((await review(m, (document) => fn(document, new Date().toISOString()), done, what)) ?? []);
  const excerpt = clip(d?.sourceText || "(no source text recorded)");

  useEffect(() => {
    if (focused) document.getElementById(`rule-${rule.id}`)?.scrollIntoView({ block: "center" });
  }, [focused, rule.id]);

  return (
    <li id={`rule-${rule.id}`} className={`space-y-3 rounded-lg border bg-surface p-4 ${focused ? "border-primary ring-2 ring-primary" : "border-border"}`} data-testid="rule" data-status={rule.status} data-rule-id={rule.id}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[rule.status]} data-testid="rule-status">{rule.status}</Badge>
        {critical ? <Badge tone="danger">critical</Badge> : null}
        {d ? <Badge>{d.kind}</Badge> : null}
        {score !== undefined ? <Badge tone={confidenceLabel(score) === "high" ? "success" : confidenceLabel(score) === "medium" ? "info" : "warning"}>confidence {confidenceLabel(score)} ({score.toFixed(2)})</Badge> : null}
        <code className="ml-auto font-mono text-xs text-muted">{rule.id}</code>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Original text</p>
        <blockquote className="mt-1 border-l-2 border-primary pl-3 text-sm" data-testid="rule-source-text">
          <UntrustedText value={excerpt.text} />
          {excerpt.truncated ? <span className="ml-1 text-xs text-muted" data-testid="rule-truncated">(truncated to {EXCERPT_LIMIT} characters)</span> : null}
        </blockquote>
        <p className="mt-1 text-xs text-muted">
          {source ? (
            <>
              <UntrustedText value={fileName ?? "unknown document"} />, <code className="font-mono"><UntrustedText value={source.location} /></code>
            </>
          ) : (
            "no source recorded"
          )}{" "}
          <Link href={`/trace?id=${encodeURIComponent(rule.id)}`} className="text-primary underline underline-offset-2">
            Open in the source inspector
          </Link>
        </p>
      </div>

      {d ? (
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3" data-testid="rule-fields">
          <Pair label="Target field" value={d.targetField} />
          <Pair label="Comparison" value={d.operator ?? "none"} />
          <Pair label="Value" value={d.value ?? "none"} />
          <Pair label="Action" value={d.action.replace(/-/g, " ") + (d.actionValue ? ` (${d.actionValue})` : "")} />
          <Pair label="Required role" value={d.requiredRole ?? "none"} />
          <Pair label="Applies as" value={d.mode === "trigger" ? "trigger: acts when true" : "constraint: must be true"} />
          <Pair label="Method" value={d.extractionMethod} />
          <Pair label="Field found by" value={d.fieldResolution === "schema" ? "the schema" : d.fieldResolution === "default" ? "default name (no schema field matched)" : "the sentence"} />
        </dl>
      ) : null}

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Expression</p>
        <code className="mt-1 block overflow-x-auto rounded-sm bg-surface-2 px-3 py-2 font-mono text-sm" data-testid="rule-expression">
          <UntrustedText value={rule.expression} />
        </code>
        <p className="mt-1 text-sm" data-testid="rule-explanation">
          <UntrustedText value={explainRule(rule)} />
        </p>
      </div>

      {d?.confidence ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Why this confidence</summary>
          <ul className="mt-2 space-y-1 text-sm" data-testid="rule-evidence">
            {d.confidence.evidence.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-2">
                <span className={`w-12 shrink-0 text-right font-mono text-xs ${e.weight < 0 ? "text-danger" : "text-success"}`}>{e.weight >= 0 ? "+" : ""}{e.weight.toFixed(2)}</span>
                <span className="font-medium">{e.signal}</span>
                <span className="text-muted">
                  <UntrustedText value={e.matched} />
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {mine.length > 0 ? <FindingList findings={mine} label={`Problems with ${rule.id}`} /> : null}
      {roleMissing && d?.requiredRole ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            The role <strong>{d.requiredRole}</strong> is not defined in this project.
          </span>
          <Button size="sm" variant="secondary" onClick={() => void m.apply((document) => ({ ok: true, doc: addRoles(document, [d.requiredRole as string]).doc }), { done: `Added the role ${d.requiredRole}.` })} data-testid="add-role">
            Add role {d.requiredRole}
          </Button>
        </div>
      ) : null}

      {rule.status === "candidate" && critical ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="ack-critical" />
          <span>This is a critical rule: it decides who must approve or what status a record gets. I have read the original text and the expression, and I want it enforced.</span>
        </label>
      ) : null}

      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-danger" data-testid="rule-errors">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {rule.status === "candidate" ? (
          <>
            <Button size="sm" onClick={() => void act((document, now) => approveRule(document, rule.id, { ...ctx, now }, { acknowledgeCritical: ack }), "Approved. The rule is now enforced.", "approval")} data-testid="approve-rule" disabled={critical && !ack}>
              Approve
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void act((document, now) => rejectRule(document, rule.id, { ...ctx, now }), "Rejected.", "rejection")} data-testid="reject-rule">
              Reject
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => void act((document, now) => reopenRule(document, rule.id, { ...ctx, now }), "Returned to candidate.", "change")}>
            Return to candidate
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} data-testid="edit-rule">
          Correct
        </Button>
      </div>

      <details>
        <summary className="cursor-pointer text-sm font-medium">Try it with exact values</summary>
        <div className="mt-2">
          <RuleTester rule={rule} />
        </div>
      </details>

      {rule.history && rule.history.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">History ({rule.history.length})</summary>
          <ol className="mt-2 space-y-1 text-sm" data-testid="rule-history">
            {rule.history.map((h, i) => (
              <li key={i}>
                <span className="font-mono text-xs text-muted">{h.at.slice(0, 19).replace("T", " ")}</span> <strong>{h.change}</strong> by {h.actor}
                {h.previousExpression ? (
                  <>
                    {" "}
                    (was <code className="font-mono text-xs">{h.previousExpression}</code>)
                  </>
                ) : null}
                {h.note ? <span className="text-muted">: <UntrustedText value={h.note} /></span> : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {editing ? <EditDialog key={rule.expression} rule={rule} doc={doc} m={m} onClose={() => setEditing(false)} /> : null}
    </li>
  );
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="inline text-muted">{label}: </dt>
      <dd className="inline font-medium">
        <UntrustedText value={value} />
      </dd>
    </div>
  );
}

// ---------- the review queue ----------

function ManualRuleDialog({ item, m, onClose }: { item: ReviewQueueItem | null; m: Modeling; onClose: () => void }) {
  const entities = useMemo(() => m.doc?.entities ?? [], [m.doc]);
  // No entity by default: the rule then reads fields of any entity, as a workflow-scoped rule always has. Choosing an
  // entity scopes the rule to it, enforces it on its records, and enables the condition builder over its fields.
  const [entityId, setEntityId] = useState("");
  const entity = entities.find((e) => e.id === entityId);
  const fields = useMemo(() => (entity ? conditionFields(entity, entities) : []), [entity, entities]);
  const [view, setView] = useState<"builder" | "text">("text");
  const [tree, setTree] = useState<ConditionTree>({ kind: "group", op: "and", items: [] });
  const [typed, setTyped] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [mode, setMode] = useState<RuleDetails["mode"]>("constraint");
  const [action, setAction] = useState<RuleDetails["action"]>("validate");
  const [role, setRole] = useState(item?.hints.role ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const built = toExpression(tree, stringFieldKeys(fields));
  const expression = view === "builder" ? built : typed;
  const problems = view === "builder" ? checkConditions(tree, fields) : [];
  const parsed = parseExpression(expression);
  const switchTo = (next: "builder" | "text") => {
    if (next === "text") setTyped(built);
    else {
      const read = fromExpression(typed);
      if (typed.trim() !== "" && !read) return setErrors(["This expression uses something the builder cannot show (a function or arithmetic). Keep editing it as text."]);
      if (read) setTree(read);
    }
    setErrors([]);
    setView(next);
  };
  const save = async () => {
    const out = await review(
      m,
      (doc) => createManualRule(doc, { expression, mode, action, ...(role ? { requiredRole: role } : {}), ...(item ? { fromQueue: item } : { sourceText }), ...(entityId ? { entityId } : {}) }, { actor: "user", now: new Date().toISOString() }),
      item ? "Created a candidate rule from the queue item." : "Created a candidate rule.",
    );
    if (out) setErrors(out);
    else onClose();
  };
  return (
    <Modal open onClose={onClose} label="Write a rule" className="sm:max-w-3xl">
      <div className="space-y-3" data-testid="manual-dialog">
        <h2 className="text-lg font-semibold">{item ? "Write a rule for this statement" : "Write a rule"}</h2>
        {item ? (
          <>
            <blockquote className="rounded-md border-l-2 border-primary bg-surface-2 px-3 py-2 text-sm">
              <UntrustedText value={item.sourceText} />
            </blockquote>
            <p className="text-sm text-muted">
              <UntrustedText value={item.reason} />. The rule keeps this statement&apos;s source and starts as a candidate.
            </p>
          </>
        ) : (
          <FormField label="What the rule says, in words (optional)" hint="Kept with the rule for reviewers. The rule has no document source and is marked as written by hand.">
            <Input value={sourceText} maxLength={1000} onChange={(e) => setSourceText(e.target.value)} data-testid="manual-source-text" />
          </FormField>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="The rule is about" hint="Constraint rules about an entity are checked on every record of it in the generated application.">
            <Select value={entityId} onChange={(e) => setEntityId(e.target.value)} data-testid="manual-entity">
              <option value="">(no entity: only where a workflow names the rule)</option>
              {entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </FormField>
          <div role="group" aria-label="How to write the condition" className="flex items-end gap-2">
            <Button size="sm" variant={view === "builder" ? "primary" : "secondary"} aria-pressed={view === "builder"} onClick={() => switchTo("builder")} disabled={!entity} title={entity ? undefined : "Choose the entity the rule is about to build conditions from its fields"} data-testid="manual-view-builder">Build conditions</Button>
            <Button size="sm" variant={view === "text" ? "primary" : "secondary"} aria-pressed={view === "text"} onClick={() => switchTo("text")} data-testid="manual-view-text">Write the expression</Button>
          </div>
        </div>
        {view === "builder" ? (
          <ConditionGroup group={tree} fields={fields} onChange={(g) => setTree(g)} />
        ) : (
          <FormField label="Expression" hint="Safe expression language only, for example orderTotal > 100 or approvals.legal == true">
            <textarea className="block min-h-20 w-full rounded-md border border-border-strong bg-surface p-2 font-mono text-sm" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="manual-expression" />
          </FormField>
        )}
        <div className="rounded-md bg-surface-2 p-2 text-sm" data-testid="manual-preview">
          <p className="text-xs font-semibold uppercase text-muted">Expression that will be saved</p>
          <p className="break-words font-mono text-xs"><UntrustedText value={expression || "(empty)"} /></p>
        </div>
        {problems.length > 0 ? (
          <ul className="text-sm text-danger" data-testid="manual-problems">
            {problems.slice(0, 6).map((p, i) => <li key={i}>{p.message}</li>)}
          </ul>
        ) : expression.trim() !== "" ? (
          <p className={`text-sm ${parsed.ok ? "text-success" : "text-danger"}`} data-testid="manual-validity">{parsed.ok ? "This expression is valid." : `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`}</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Applies as">
            <Select value={mode} onChange={(e) => setMode(e.target.value as RuleDetails["mode"])}>
              <option value="constraint">constraint: must be true</option>
              <option value="trigger">trigger: acts when true</option>
            </Select>
          </FormField>
          <FormField label="Action">
            <Select value={action} onChange={(e) => setAction(e.target.value as RuleDetails["action"])}>
              {(["validate", "require-approval", "require-document", "reject", "set-status", "perform", "complete-first"] as const).map((a) => (
                <option key={a} value={a}>
                  {a.replace(/-/g, " ")}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Required role">
            <Input value={role} onChange={(e) => setRole(e.target.value)} />
          </FormField>
        </div>
        {errors.length > 0 ? (
          <ul role="alert" className="text-sm text-danger">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!parsed.ok || problems.length > 0} data-testid="manual-save">
            Create candidate rule
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function QueueView({ items, m, dismissedItems }: { items: ReviewQueueItem[]; m: Modeling; dismissedItems: ReviewQueueItem[] }) {
  const [writing, setWriting] = useState<ReviewQueueItem | null>(null);
  return (
    <div className="space-y-4" data-testid="review-queue">
      <p className="text-sm text-muted">
        These statements look like rules but matched no supported pattern, or have a second reading. Nothing is guessed: write the rule yourself, or dismiss the statement.
      </p>
      {items.length === 0 ? <p className="text-sm text-muted">The queue is empty.</p> : null}
      <ul className="space-y-3">
        {items.map((q) => (
          <li key={q.key} className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid="queue-item" data-code={q.code}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={q.code === "AMBIGUOUS_STATEMENT" ? "warning" : "neutral"}>{q.code === "AMBIGUOUS_STATEMENT" ? "ambiguous" : "unsupported"}</Badge>
              <span className="text-xs text-muted">
                <UntrustedText value={q.fileName} />, <code className="font-mono"><UntrustedText value={q.location} /></code>
              </span>
            </div>
            <blockquote className="border-l-2 border-primary pl-3 text-sm">
              <UntrustedText value={q.sourceText} />
            </blockquote>
            <p className="text-sm text-muted">
              <UntrustedText value={q.reason} />
            </p>
            {Object.keys(q.hints).length > 0 ? (
              <p className="text-xs text-muted">
                Understood so far: {[q.hints.patternId && `pattern ${q.hints.patternId}`, q.hints.operator && `comparison ${q.hints.operator}`, q.hints.value && `value ${q.hints.value}`, q.hints.role && `role ${q.hints.role}`, q.hints.fieldCandidates && `fields ${q.hints.fieldCandidates.join(", ")}`].filter(Boolean).join("; ")}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setWriting(q)} data-testid="write-rule">
                Write a rule
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void m.decide("dismissedQueue", q.key, true)}>
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {dismissedItems.length > 0 ? (
        <details className="rounded-lg border border-border bg-surface p-3">
          <summary className="cursor-pointer text-sm font-medium">Dismissed ({dismissedItems.length})</summary>
          <ul className="mt-2 space-y-2">
            {dismissedItems.map((q) => (
              <li key={q.key} className="flex flex-wrap items-center gap-2 text-sm">
                <UntrustedText value={q.sourceText} />
                <Button size="sm" variant="ghost" onClick={() => void m.decide("dismissedQueue", q.key, false)}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {writing ? <ManualRuleDialog item={writing} m={m} onClose={() => setWriting(null)} /> : null}
    </div>
  );
}

// ---------- the page body ----------

export function RuleReview() {
  const m = useModeling();
  const [writingNew, setWritingNew] = useState(false);
  const group = useTabGroup();
  const params = useSearchParams();
  const focus = params.get("focus");
  const [tab, setTab] = useState<string | null>(null);
  const doc = m.doc;

  const preview = useMemo(() => (doc ? extractRules(m.latest, doc, { now: "1970-01-01T00:00:00.000Z", existing: doc.businessRules }) : null), [m.latest, doc]);
  const findings = useMemo(() => (doc ? allFindings(doc) : []), [doc]);

  if (m.loading || !doc || !preview) return <LoadingState />;

  const rules = doc.businessRules;
  const focusedRule = focus ? rules.find((r) => r.id === focus) : undefined;
  const activeTab = tab ?? (focusedRule ? focusedRule.status : "candidate");
  const queue = pendingQueue(preview.queue, rules, m.dismissed);
  const dismissedItems = preview.queue.filter((q) => m.dismissed.has(q.key));
  const missingRoles = proposeRoles(rules.filter((r) => r.status !== "rejected"), doc);
  const conflicts = findings.filter((f) => CONFLICT_CODES.has(f.issue.code));
  const counts = { candidate: rules.filter((r) => r.status === "candidate").length, approved: rules.filter((r) => r.status === "approved").length, rejected: rules.filter((r) => r.status === "rejected").length };
  const shown = rules.filter((r) => r.status === activeTab);

  const extract = async () => {
    const now = new Date().toISOString();
    let added = 0;
    const out = await m.apply(
      (document) => {
        const result = extractRules(m.latest, document, { now, existing: document.businessRules });
        const merged = addCandidates(document, result.candidates);
        added = merged.added;
        return { ok: true, doc: merged.doc };
      },
      { done: "Extraction finished." },
    );
    if (out.ok) m.setMessage(`Added ${added} candidate rule${added === 1 ? "" : "s"}. ${queue.length} statement${queue.length === 1 ? " needs" : "s need"} manual review. Rules already in the project were not added again.`);
  };

  if (m.latest.length === 0 && rules.length === 0) {
    return (
      <EmptyState title="No rules and no documents" icon={<ListChecks className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>Import a policy document, a Word procedure or a PDF on the Document library page. Rules in it are proposed here for your approval.</p>
        <Link href="/import" className="text-primary underline underline-offset-2">
          Go to the document library
        </Link>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5" data-testid="rule-review">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={extract} disabled={m.latest.length === 0} data-testid="extract-rules">
          Extract rules from documents
        </Button>
        <span className="text-sm text-muted">
          {preview.candidates.length} new candidate{preview.candidates.length === 1 ? "" : "s"} can be extracted from {m.latest.length} document{m.latest.length === 1 ? "" : "s"}.
        </span>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted" data-testid="rule-message">
        {m.message}
      </p>

      {conflicts.length > 0 ? (
        <section aria-labelledby="conflicts-h" className="space-y-2 rounded-lg border border-warning p-4" data-testid="conflicts">
          <h3 id="conflicts-h" className="text-base font-semibold">Conflicts to resolve ({conflicts.length})</h3>
          <p className="text-sm text-muted">Reject or correct one rule of each pair. An approval that would create an unresolved conflict is refused.</p>
          <FindingList findings={conflicts} label="Conflicts between rules" />
        </section>
      ) : null}

      {missingRoles.length > 0 ? (
        <section className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-4 text-sm" data-testid="missing-roles">
          <span>
            Roles named by rules but not defined: <strong>{missingRoles.map((r) => r.name).join(", ")}</strong>.
          </span>
          <Button size="sm" variant="secondary" onClick={() => void m.apply((document) => ({ ok: true, doc: addRoles(document, missingRoles.map((r) => r.name)).doc }), { done: `Added ${missingRoles.length} role${missingRoles.length === 1 ? "" : "s"}.` })} data-testid="add-all-roles">
            Add all {missingRoles.length} roles
          </Button>
        </section>
      ) : null}

      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => setWritingNew(true)} disabled={!m.doc} data-testid="write-rule">
          Write a rule
        </Button>
      </div>
      {writingNew ? <ManualRuleDialog item={null} m={m} onClose={() => setWritingNew(false)} /> : null}

      <Tabs
        group={group}
        label="Rule review views"
        value={activeTab}
        onChange={setTab}
        tabs={[
          { id: "candidate", label: "Candidates", badge: counts.candidate },
          { id: "approved", label: "Approved", badge: counts.approved },
          { id: "rejected", label: "Rejected", badge: counts.rejected },
          { id: "queue", label: "Review queue", badge: queue.length },
        ]}
      />
      <div role="tabpanel" id={panelId(group, activeTab)} aria-labelledby={`${group}-tab-${activeTab}`}>
        {activeTab === "queue" ? (
          <QueueView items={queue} m={m} dismissedItems={dismissedItems} />
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted" data-testid="no-rules">No rule has the status {activeTab}.</p>
        ) : (
          <ul className="space-y-4" data-testid="rule-list">
            {shown.map((r) => (
              <RuleCard key={r.id} rule={r} doc={doc} m={m} findings={findings} focused={focus === r.id} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
