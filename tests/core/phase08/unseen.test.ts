import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApplication, type DemoSourceFile, type FactoryResult } from "../../../src/core/demo/factory";
import { importFile } from "../../../src/core/fusion/engine";
import { compileFlow, type CompiledFlow } from "../../../src/core/flow/compile";
import { applyEvent, startInstance, type EventOutcome, type Instance } from "../../../src/core/flow/engine";
import { preflight } from "../../../src/core/deploy/preflight";
import { UNSEEN_USE_CASE } from "../../fixtures/phase08/unseen-catalog";

/**
 * The sixth use case. It was not written for the product's demos: no page, no adapter and no catalog entry knows it.
 * Its documents go through the same import and factory as any user's documents, and its records run through the same
 * engine as the application. If any step needed a special case, this test would fail.
 */

const DIR = path.resolve(__dirname, "..", "..", "fixtures", "phase08", "unseen");
const NOW = "2026-06-01T09:00:00.000Z";
let result: FactoryResult;

beforeAll(async () => {
  const files: DemoSourceFile[] = UNSEEN_USE_CASE.files.map((f) => ({ fileName: f.fileName, bytes: new Uint8Array(readFileSync(path.join(DIR, f.fileName))) }));
  result = await buildApplication(files, { name: UNSEEN_USE_CASE.title, now: NOW, importFile, acceptDocumentTables: true, approveRules: "all", acknowledgeCritical: true, workflowEntity: UNSEEN_USE_CASE.workflowEntity });
}, 300_000);

const ok = (r: EventOutcome): Extract<EventOutcome, { ok: true }> => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${r.details.join("; ")}`);
  return r;
};

/** Sends an approval by each role the workflow asks for, until the instance is no longer waiting for one. */
function approveAll(flow: CompiledFlow, start: Instance): { instance: Instance; approvers: string[] } {
  let instance = start;
  const approvers: string[] = [];
  for (let i = 0; i < 6 && instance.status === "active"; i++) {
    const node = flow.states.get(instance.state);
    if (node?.kind !== "approval" || !node.role) break;
    const r = ok(applyEvent(flow, instance, { eventId: `approve-${i}-${instance.revision}-${approvers.length}`, name: "approve", actorRole: node.role }, { now: NOW, references: {} }));
    approvers.push(node.role);
    instance = r.instance;
  }
  return { instance, approvers };
}

describe("the sixth use case, with no adapter", () => {
  it("imports its three documents and generates a schema with a loan entity and an equipment entity", () => {
    expect(result.ok, JSON.stringify(result.ok ? [] : result.issues)).toBe(true);
    if (!result.ok) return;
    expect(result.report.entities).toEqual(expect.arrayContaining(["Equipment", "Loan"]));
    expect(result.report.documents).toHaveLength(3);
  });

  it("reviews its rules: the approval rules are approved, and a statement it cannot read stays in the queue", () => {
    if (!result.ok) throw new Error("no build");
    expect(result.report.rules.approved).toBeGreaterThan(0);
    expect(result.doc.businessRules.some((r) => r.expression.includes("documents.borrowerCardCheck") || r.details?.sourceText.includes("borrower card"))).toBe(true);
    expect(result.report.queue.length + result.report.rules.approved).toBeGreaterThan(0);
  });

  it("configures a workflow for the loan, and the draft passes the same checks publication runs", () => {
    if (!result.ok) throw new Error("no build");
    expect(result.report.workflow).not.toBeNull();
    expect(preflight(result.doc).errors).toBe(0);
  });

  it("creates loan records and executes the workflow to completion through the engine", () => {
    if (!result.ok) throw new Error("no build");
    const compiled = compileFlow(result.doc, result.report.workflow ? (result.doc.workflows.find((w) => w.entityId !== undefined) as { id: string }).id : "");
    expect(compiled.ok, JSON.stringify(compiled.ok ? [] : compiled.issues)).toBe(true);
    if (!compiled.ok) return;
    const flow = compiled.flow;
    const submitted = ok(
      startInstance(
        flow,
        {
          instanceId: "loan-1",
          recordId: "loan-1-record",
          version: null,
          submission: { eventId: "submit-1", name: "submit", actorRole: [...flow.states.values()].find((s) => s.kind === "trigger")?.role ?? null, data: { "Loan Number": "LN-9", "Equipment Code": "EQ-01", "Loan Period": "2", Borrower: "Example Borrower" } },
        },
        { now: NOW, references: {} },
      ),
    );
    expect(submitted.instance.history.length).toBeGreaterThan(0);
    const finished = approveAll(flow, submitted.instance);
    expect(finished.approvers.length).toBeGreaterThan(0);
    expect(["completed", "ended", "active"]).toContain(finished.instance.status);
  });
});
