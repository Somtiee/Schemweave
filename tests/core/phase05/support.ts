import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { importFile } from "../../../src/core/fusion/engine";
import { compileFlow, type CompiledFlow } from "../../../src/core/flow/compile";
import { addProposal } from "../../../src/core/flow/edit";
import { proposeWorkflow } from "../../../src/core/flow/generate";
import { extractRules, type ReviewQueueItem } from "../../../src/core/rules/extract";
import { addCandidates, approveRule, createManualRule } from "../../../src/core/rules/review";
import { inferSchema, type SchemaSource } from "../../../src/core/schema/infer";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { gateDocument } from "../../../src/storage/repositories/drafts";
import { acceptAll, draftWithRevisions } from "../phase04/support";

export const NOW = "2026-03-10T09:00:00.000Z";
export const PHASE05 = path.resolve(__dirname, "..", "..", "fixtures", "phase05");
export const REVIEW = { actor: "tester", now: NOW };

export async function phase05Sources(): Promise<SchemaSource[]> {
  const out: SchemaSource[] = [];
  for (const name of readdirSync(PHASE05).sort()) {
    const r = await importFile(name, new Uint8Array(readFileSync(path.join(PHASE05, name))));
    if (!r.ok) throw new Error(`${name} did not import`);
    out.push({ revisionId: `rev-${name}`, fileName: name, document: r.document });
  }
  return out;
}

export interface Flagship {
  doc: WeaveSpecDocument;
  queue: ReviewQueueItem[];
  ids: { supervisor: string; finance: string; director: string; positive: string; budget: string };
  entityId: string;
  budgetEntityId: string;
  workflowId: string;
}

function must<T extends { ok: boolean }>(r: T, what: string): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`${what}: ${JSON.stringify(r).slice(0, 400)}`);
  return r as Extract<T, { ok: true }>;
}

/**
 * The flagship procurement project, built the way a person builds it: import the synthetic documents, accept the
 * schema, extract rules, approve the approval and limit rules (acknowledging the critical ones), write the budget rule
 * by hand from its review-queue item, then generate the workflow from the approved rules and the procedure.
 */
export async function flagship(options: { approveBudget?: boolean } = {}): Promise<Flagship> {
  const sources = await phase05Sources();
  let doc = acceptAll(draftWithRevisions(sources, "Procurement 05"), inferSchema(sources));
  const extraction = extractRules(sources, doc, { now: NOW });
  doc = addCandidates(doc, extraction.candidates).doc;
  const find = (text: string) => {
    const r = doc.businessRules.find((x) => x.details?.sourceText.includes(text));
    if (!r) throw new Error(`no rule for ${text}`);
    return r.id;
  };
  const ids = {
    supervisor: find("All purchase requests require supervisor approval"),
    finance: find("at least 50,000 require finance"),
    director: find("above 500,000 require director"),
    positive: find("The amount must be greater than 0"),
    budget: "",
  };
  const budgetItem = extraction.queue.find((q) => q.sourceText.includes("remaining budget of its cost center"));
  if (!budgetItem) throw new Error("the budget statement is not in the review queue");
  const manual = must(createManualRule(doc, { expression: "amount <= budget.remaining", mode: "constraint", action: "reject", fromQueue: budgetItem }, REVIEW), "manual budget rule");
  doc = manual.doc;
  ids.budget = manual.ruleId;
  for (const id of [ids.supervisor, ids.finance, ids.director, ids.positive, ...(options.approveBudget === false ? [] : [ids.budget])]) {
    doc = must(approveRule(doc, id, REVIEW, { acknowledgeCritical: true }), `approve ${id}`).doc;
  }
  for (const r of doc.businessRules.filter((x) => x.details?.kind === "sequence")) doc = must(approveRule(doc, r.id, REVIEW, { acknowledgeCritical: true }), "approve step").doc;
  const entity = doc.entities.find((e) => e.name === "PurchaseRequest");
  const budget = doc.entities.find((e) => e.name === "Budget");
  if (!entity || !budget) throw new Error("entities missing");
  const proposal = must(proposeWorkflow(doc, { entityId: entity.id }), "proposal").proposal;
  doc = must(addProposal(doc, proposal), "add proposal").doc;
  const gate = gateDocument(doc);
  if (!gate.ok) throw new Error(`draft invalid: ${gate.issues.map((i) => `${i.code} ${i.path} ${i.message}`).join("; ")}`);
  return { doc: gate.document, queue: extraction.queue, ids, entityId: entity.id, budgetEntityId: budget.id, workflowId: proposal.workflow.id };
}

export function compiled(doc: WeaveSpecDocument, workflowId: string): CompiledFlow {
  const r = compileFlow(doc, workflowId);
  if (!r.ok) throw new Error(`not executable: ${r.issues.map((i) => `${i.code} ${i.path} ${i.message}`).join("; ")}`);
  return r.flow;
}

/** Synthetic cost centers, the same as tests/fixtures/phase05/budgets.csv. */
export function budgets(budgetEntityId: string, remaining: Record<string, string> = {}): Record<string, Array<Record<string, string>>> {
  const base: Record<string, string> = { "CC-100": "800000.00", "CC-200": "600000.00", "CC-300": "120000.00", "CC-400": "45000.00", "CC-500": "1000.00", "CC-600": "250000.00", ...remaining };
  return { [budgetEntityId]: Object.entries(base).map(([cc, rem], i) => ({ id: `budget-${i + 1}`, "Cost Center": cc, Department: "Synthetic", Remaining: rem })) };
}
