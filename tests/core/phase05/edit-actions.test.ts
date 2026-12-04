import { describe, expect, it } from "vitest";
import { addNode, autoLayout, connect, createWorkflow, removeNode, removeTransition, replaceWorkflow, updateNode, updateTransition } from "../../../src/core/flow/edit";
import { step } from "../../../src/core/workflow/interpreter";
import { applyAction, ActionError } from "../../../src/core/workflow/actions";
import { APPROVED_ACTION_NAMES } from "../../../src/core/workflow/catalog";
import { gateDocument } from "../../../src/storage/repositories/drafts";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { baseDoc } from "./build";

const NOW = { kind: "date" as const, iso: "2026-03-10" };

function must(r: { ok: true; doc: WeaveSpecDocument; id?: string } | { ok: false; issues: Array<{ message: string }> }): { doc: WeaveSpecDocument; id: string } {
  if (!r.ok) throw new Error(r.issues.map((i) => i.message).join("; "));
  return { doc: r.doc, id: r.id ?? "" };
}

describe("designer operations", () => {
  it("creates a manual workflow that is valid to save, adds, connects, edits and deletes nodes, all marked as manual", () => {
    const created = must(createWorkflow(baseDoc(), "Manual flow", "ent-request"));
    const wf = created.id;
    let doc = created.doc;
    expect(gateDocument(doc).ok).toBe(true);
    const w0 = doc.workflows[0]!;
    expect(w0.states.map((s) => s.kind)).toEqual(["start", "end"]);
    expect(w0.states.every((s) => s.provenance?.origin === "manual")).toBe(true);
    const a = must(addNode(doc, wf, "approval", "Manager check", "Manager"));
    doc = a.doc;
    const start = doc.workflows[0]!.states[0]!.id;
    const end = doc.workflows[0]!.states[1]!.id;
    const c1 = must(connect(doc, wf, a.id, end));
    doc = c1.doc;
    const c2 = must(connect(doc, wf, a.id, end));
    doc = c2.doc;
    const t = doc.workflows[0]!.transitions;
    // A new connection takes the next unused event of its source kind, and never ties on priority.
    expect(t.filter((x) => x.from === a.id).map((x) => x.event)).toEqual(["approve", "reject"]);
    const third = must(connect(doc, wf, start, a.id));
    expect(third.doc.workflows[0]!.transitions.filter((x) => x.from === start).map((x) => x.priority)).toEqual([0, 1]);
    doc = must(updateNode(doc, wf, a.id, { label: "Manager approval", maxVisits: 2 })).doc;
    expect(doc.workflows[0]!.states.find((s) => s.id === a.id)).toMatchObject({ label: "Manager approval", maxVisits: 2, provenance: { origin: "manual" } });
    expect(updateTransition(doc, wf, c1.id, { guard: "amount >" })).toMatchObject({ ok: false, issues: [{ code: "INVALID_EXPRESSION" }] });
    doc = must(updateTransition(doc, wf, c1.id, { guard: "amount > 10", label: "Big" })).doc;
    expect(doc.workflows[0]!.transitions.find((x) => x.id === c1.id)).toMatchObject({ guard: "amount > 10", label: "Big" });
    doc = must(removeTransition(doc, wf, c2.id)).doc;
    expect(removeNode(doc, wf, start)).toMatchObject({ ok: false });
    const before = structuredClone(doc.workflows[0]!);
    doc = must(removeNode(doc, wf, a.id)).doc;
    expect(doc.workflows[0]!.transitions.some((x) => x.from === a.id || x.to === a.id)).toBe(false);
    // Undo puts back the earlier copy.
    doc = must(replaceWorkflow(doc, before)).doc;
    expect(doc.workflows[0]).toEqual(before);
    expect(gateDocument(doc).ok).toBe(true);
  });

  it("lays a workflow out deterministically, column by distance from the start", () => {
    const { doc } = must(createWorkflow(baseDoc(), "Layout"));
    const w = doc.workflows[0]!;
    expect(autoLayout(w)).toEqual(autoLayout(structuredClone(w)));
    expect(autoLayout(w)[w.states[1]!.id]!.x).toBeGreaterThan(autoLayout(w)[w.states[0]!.id]!.x);
  });
});

describe("Phase 05 catalog actions", () => {
  it("adds notify, assignRole and subtractField to the closed catalog", () => {
    expect(APPROVED_ACTION_NAMES).toEqual(["setField", "createRecord", "appendAuditEvent", "notify", "assignRole", "subtractField"]);
  });

  it("subtracts exactly and refuses to go below zero or take a negative amount", () => {
    const store = { b: [{ id: "x", left: "100.10" }] };
    applyAction(store, "subtractField", { entityId: "b", recordId: "x", field: "left", amount: "0.10" }, NOW);
    expect(store.b[0]!.left).toBe("100");
    expect(() => applyAction(store, "subtractField", { entityId: "b", recordId: "x", field: "left", amount: "100.01" }, NOW)).toThrow(ActionError);
    expect(() => applyAction(store, "subtractField", { entityId: "b", recordId: "x", field: "left", amount: "-1" }, NOW)).toThrow(ActionError);
    expect(store.b[0]!.left).toBe("100");
  });

  it("keeps notifications and assignments in the store only", () => {
    const store = {};
    applyAction(store, "notify", { role: "Finance", message: "Look" }, NOW);
    applyAction(store, "assignRole", { role: "Finance" }, NOW);
    expect(store).toEqual({ __notifications: [{ at: "2026-03-10", role: "Finance", message: "Look" }], __assignments: [{ at: "2026-03-10", role: "Finance" }] });
  });

  it("rolls the whole transition back when subtractField fails (Requirement 17.12)", () => {
    const wf = {
      id: "w",
      name: "w",
      states: [
        { id: "a", label: "a", isInitial: true, isFinal: false },
        { id: "b", label: "b", isInitial: false, isFinal: true },
      ],
      transitions: [{ id: "t", from: "a", to: "b", event: "go", priority: 0, actions: [{ name: "notify", params: { role: "R", message: "m" } }, { name: "subtractField", params: { entityId: "b", recordId: "x", field: "left", amount: "5" } }] }],
    };
    const store = { b: [{ id: "x", left: "1" }] };
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(r).toMatchObject({ accepted: false, reasonCode: "ACTION_FAILED", failedAction: "subtractField", state: "a" });
    expect(r.store).toBe(store);
  });

  it("treats a guard evaluator that throws as a guard error, never as an enabled transition", () => {
    const wf = { id: "w", name: "w", states: [{ id: "a", label: "a", isInitial: true, isFinal: false }, { id: "b", label: "b", isInitial: false, isFinal: false }], transitions: [{ id: "t", from: "a", to: "b", event: "go", priority: 0, actions: [] }] };
    const r = step(wf, "a", {}, { name: "go" }, NOW, {
      evaluateGuard: () => {
        throw new Error("boom");
      },
    });
    expect(r).toMatchObject({ accepted: false, reasonCode: "NO_ENABLED_TRANSITION", log: { guardErrors: [{ transitionId: "t", code: "TYPE_MISMATCH" }] } });
  });
});
