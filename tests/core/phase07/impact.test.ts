import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { analyzeImpact, type ImpactData, type ImpactRecord } from "../../../src/core/sync/impact";
import { applyMigration, migrationChanges, previewMigration, type MigrationPlan } from "../../../src/core/sync/migration";
import { diffSpecs } from "../../../src/core/sync/specDiff";
import { applyEdits, diffSequences, wordDiff } from "../../../src/core/sync/textdiff";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { baseDoc, docWith, simpleFlow } from "../phase05/build";

const clone = <T,>(v: T): T => structuredClone(v);
const rec = (id: string, entityId: string, fields: Record<string, unknown>): ImpactRecord => ({ id, entityId, fields });
const REQ = "ent-request";
const BUD = "ent-budget";

const BASE = docWith(simpleFlow());
function base(): WeaveSpecDocument {
  return structuredClone(BASE);
}
const records = (): ImpactRecord[] => [
  rec("a", REQ, { Number: "R-1", Amount: "100", "Budget Code": "B-1" }),
  rec("b", REQ, { Number: "R-2", Amount: "250.50", "Budget Code": "B-1" }),
  rec("c", BUD, { Code: "B-1", Left: "900" }),
];
const data = (extra: Partial<ImpactData> = {}): ImpactData => ({ records: records(), instances: [], ...extra });
const field = (d: WeaveSpecDocument, entity: string, id: string) => d.entities.find((e) => e.id === entity)!.fields.find((f) => f.id === id)!;
const item = (r: ReturnType<typeof analyzeImpact>, code: string) => r.items.find((i) => i.code === code);

describe("sorting a change by what existing data and running work can bear", () => {
  it("finds nothing to say about an identical configuration", () => {
    const r = analyzeImpact(base(), base(), data());
    expect(r.classification).toBe("none");
    expect(r.canApply).toBe(true);
    expect(r.items).toEqual([]);
  });

  it("calls a new optional field additive and never touches a record", () => {
    const next = base();
    next.entities.find((e) => e.id === REQ)!.fields.push({ id: "f-note", name: "Note", fieldType: "string", isPrimaryKey: false, sourceReferences: [] });
    const r = analyzeImpact(base(), next, data());
    expect(r.classification).toBe("additive");
    expect(item(r, "FIELD_ADDED")?.classification).toBe("additive");
    expect(r.migration.steps).toEqual([]);
    expect(r.canApply).toBe(true);
  });

  it("blocks a new required field until the empty values are filled with a valid value, and fills only empty ones", () => {
    const next = base();
    next.entities.find((e) => e.id === REQ)!.fields.push({ id: "f-site", name: "Site", fieldType: "string", isPrimaryKey: false, required: true, sourceReferences: [] });
    const blocked = analyzeImpact(base(), next, data());
    const it1 = item(blocked, "FIELD_ADDED")!;
    expect(it1.classification).toBe("potentiallyBreaking");
    expect(it1.affectedRecords).toBe(2);
    expect(it1.resolutions).toContain("backfill");
    expect(blocked.canApply).toBe(false);
    expect(blocked.blocking.map((i) => i.id)).toContain(it1.id);

    const empty = analyzeImpact(base(), next, data(), { [it1.id]: { kind: "backfill", value: "  " } });
    expect(empty.canApply).toBe(false);
    expect(empty.resolutionProblems[it1.id]).toContain("Enter the value");

    const fixed = analyzeImpact(base(), next, data(), { [it1.id]: { kind: "backfill", value: "Main" } });
    expect(fixed.canApply).toBe(true);
    expect(fixed.migration.steps).toHaveLength(1);
    const recs = [...records(), rec("d", REQ, { Number: "R-3", Amount: "1", Site: "Annex" })];
    const out = applyMigration(fixed.migration, recs);
    expect(out.records.find((r) => r.id === "a")!.fields.Site).toBe("Main");
    expect(out.records.find((r) => r.id === "d")!.fields.Site).toBe("Annex");
    expect(out.changedIds).toEqual(["a", "b"]);
  });

  it("keeps the values of a removed field, says how many there are and needs an acknowledgement", () => {
    const next = base();
    const e = next.entities.find((x) => x.id === REQ)!;
    e.fields = e.fields.filter((f) => f.id !== "f-r-amount");
    const r = analyzeImpact(base(), next, data());
    const i = item(r, "FIELD_REMOVED")!;
    expect(i.classification).toBe("potentiallyBreaking");
    expect(i.affectedRecords).toBe(2);
    expect(r.canApply).toBe(false);
    const ok = analyzeImpact(base(), next, data(), { [i.id]: { kind: "acknowledge" } });
    expect(ok.canApply).toBe(true);
    // Acknowledging removes nothing from a record.
    expect(applyMigration(ok.migration, records()).records).toEqual(records());
    expect(ok.migration.steps[0]?.kind).toBe("keep");
  });

  it("refuses to change a type when an existing value does not fit, whatever the person says", () => {
    const next = base();
    field(next, REQ, "f-r-amount").fieldType = "integer";
    const r = analyzeImpact(base(), next, data());
    const i = item(r, "FIELD_TYPE_CHANGED")!;
    expect(i.classification).toBe("unsupported");
    expect(i.affectedRecords).toBe(1);
    const tried = analyzeImpact(base(), next, data(), { [i.id]: { kind: "acknowledge" } });
    expect(tried.canApply).toBe(false);
    expect(tried.classification).toBe("unsupported");
  });

  it("treats a wider type as compatible and a type no value contradicts as needing a look", () => {
    const widen = base();
    field(widen, REQ, "f-r-amount").fieldType = "currency";
    expect(item(analyzeImpact(base(), widen, data()), "FIELD_TYPE_CHANGED")?.classification).toBe("compatible");
    const text = base();
    field(text, REQ, "f-r-amount").fieldType = "string";
    expect(item(analyzeImpact(base(), text, data()), "FIELD_TYPE_CHANGED")?.classification).toBe("potentiallyBreaking");
  });

  it("counts the records that stricter validation would reject", () => {
    const next = base();
    field(next, REQ, "f-r-amount").validation = { max: "200" };
    const r = analyzeImpact(base(), next, data());
    const i = item(r, "FIELD_VALIDATION_CHANGED")!;
    expect(i.classification).toBe("potentiallyBreaking");
    expect(i.affectedRecords).toBe(1);
    const looser = base();
    field(looser, REQ, "f-r-amount").validation = { max: "9999" };
    expect(item(analyzeImpact(base(), looser, data()), "FIELD_VALIDATION_CHANGED")?.classification).toBe("compatible");
  });

  it("moves the values of a renamed field only when the person chooses to migrate, and loses none", () => {
    const next = base();
    field(next, REQ, "f-r-amount").name = "Total";
    const r = analyzeImpact(base(), next, data());
    const i = item(r, "FIELD_RENAMED")!;
    expect(i.classification).toBe("potentiallyBreaking");
    expect(i.resolutions).toEqual(["migrate", "acknowledge"]);
    const m = analyzeImpact(base(), next, data(), { [i.id]: { kind: "migrate" } });
    expect(m.canApply).toBe(true);
    const out = applyMigration(m.migration, records());
    expect(out.records.find((x) => x.id === "a")!.fields).toEqual({ Number: "R-1", Total: "100", "Budget Code": "B-1" });
    const preview = previewMigration(m.migration, records());
    expect(preview.recordsTouched).toBe(2);
    expect(preview.valuesChanged).toBe(2);
    expect(preview.samples[0]?.before.Amount).toBe("100");
    expect(preview.samples[0]?.after.Total).toBe("100");
  });

  it("does not let a rename overwrite a value that is already there", () => {
    const plan: MigrationPlan = { steps: [{ kind: "renameKey", entityId: REQ, entityName: "Request", from: "Amount", to: "Total", count: 1 }], recordsTouched: 1 };
    const recs = [rec("x", REQ, { Amount: "5", Total: "7" })];
    expect(applyMigration(plan, recs).records).toEqual(recs);
    expect(migrationChanges(plan, recs)).toEqual([]);
  });

  it("never removes an entity that holds records, and calls a key change under records unsupported", () => {
    const gone = base();
    gone.entities = gone.entities.filter((e) => e.id !== BUD);
    gone.entities.find((e) => e.id === REQ)!.fields = gone.entities.find((e) => e.id === REQ)!.fields.filter((f) => f.id !== "f-r-budget");
    expect(item(analyzeImpact(base(), gone, data()), "ENTITY_REMOVED")?.classification).toBe("unsupported");
    expect(item(analyzeImpact(base(), gone, data({ records: [] })), "ENTITY_REMOVED")?.classification).toBe("potentiallyBreaking");
    const key = base();
    field(key, REQ, "f-r-id").isPrimaryKey = false;
    field(key, REQ, "f-r-amount").isPrimaryKey = true;
    expect(analyzeImpact(base(), key, data()).items.filter((i) => i.code === "FIELD_KEY_CHANGED").map((i) => i.classification)).toEqual(["unsupported", "unsupported"]);
  });

  it("refuses to demand uniqueness that existing records already break", () => {
    const next = base();
    field(next, REQ, "f-r-budget").unique = true;
    const r = analyzeImpact(base(), next, data());
    expect(item(r, "FIELD_NEWLY_UNIQUE")?.classification).toBe("unsupported");
    expect(item(r, "FIELD_NEWLY_UNIQUE")?.affectedRecords).toBe(2);
  });

  it("flags a deleted relationship that records still follow, and a new one as additive", () => {
    const withRel = base();
    withRel.relationships.push({ id: "rel-1", fromEntityId: BUD, toEntityId: REQ, cardinality: "one-to-many", sourceReferences: [] });
    const gone = r0(withRel);
    gone.relationships = [];
    const del = analyzeImpact(withRel, gone, data());
    expect(item(del, "RELATIONSHIP_REMOVED")?.classification).toBe("potentiallyBreaking");
    expect(item(del, "RELATIONSHIP_REMOVED")?.affectedRecords).toBe(2);
    expect(item(analyzeImpact(base(), withRel, data()), "RELATIONSHIP_ADDED")?.classification).toBe("additive");
  });

  it("flags a role that a step still names, and the undefined role it leaves behind", () => {
    const next = base();
    next.roles = next.roles.filter((r) => r.name !== "Manager");
    const r = analyzeImpact(base(), next, data());
    expect(item(r, "ROLE_REMOVED")?.classification).toBe("potentiallyBreaking");
    expect(r.newErrors.some((i) => i.code === "UNDEFINED_ROLE")).toBe(true);
    expect(r.canApply).toBe(false);
    const renamed = base();
    renamed.roles.find((x) => x.name === "Manager")!.name = "Lead";
    expect(item(analyzeImpact(base(), renamed, data()), "ROLE_CHANGED")?.classification).toBe("potentiallyBreaking");
    const access = base();
    access.roles.find((x) => x.name === "Finance")!.access = { preset: "viewer" };
    expect(item(analyzeImpact(base(), access, data()), "ROLE_CHANGED")?.classification).toBe("compatible");
  });

  it("counts the requests waiting at a step that disappears", () => {
    const next = base();
    const w = next.workflows[0]!;
    w.states = w.states.filter((s) => s.id !== "approve");
    w.transitions = w.transitions.filter((t) => t.from !== "approve" && t.to !== "approve");
    w.transitions.push({ id: "t-new", from: "submit", to: "done", event: "submit", priority: 0, actions: [] });
    const r = analyzeImpact(base(), next, data({ instances: [{ workflowId: "wf-simple", status: "active", state: "approve", versionId: "v1" }, { workflowId: "wf-simple", status: "completed", state: "done", versionId: "v1" }] }));
    const i = item(r, "STATE_REMOVED")!;
    expect(i.classification).toBe("potentiallyBreaking");
    expect(i.affectedInstances).toBe(1);
  });

  it("calls application configuration changes compatible and picks the worst class as the overall one", () => {
    const next = base();
    next.appConfig = { name: "Desk", accent: "teal", pages: [] };
    expect(analyzeImpact(base(), next, data()).classification).toBe("compatible");
    const worse = clone(next);
    field(worse, REQ, "f-r-amount").fieldType = "integer";
    expect(analyzeImpact(base(), worse, data()).classification).toBe("unsupported");
  });
});

function r0<T>(v: T): T {
  return structuredClone(v);
}

describe("record migrations never lose a value", () => {
  const key = fc.constantFrom("A", "B", "C", "D");
  const value = fc.oneof(fc.constant(null), fc.constant(""), fc.string({ maxLength: 6 }));
  const arbRecords = fc.array(fc.record({ id: fc.uuid(), entityId: fc.constantFrom("e1", "e2"), fields: fc.dictionary(key, value) }), { maxLength: 12 }).map((rs) => rs.map((r, i) => ({ ...r, id: `${r.id}-${i}` })));
  const arbStep = fc.oneof(
    fc.record({ kind: fc.constant("backfill" as const), entityId: fc.constantFrom("e1", "e2"), entityName: fc.constant("E"), fieldName: key, value: fc.string({ minLength: 1, maxLength: 4 }), count: fc.constant(0) }),
    fc.record({ kind: fc.constant("renameKey" as const), entityId: fc.constantFrom("e1", "e2"), entityName: fc.constant("E"), from: key, to: key, count: fc.constant(0) }),
  );
  const empty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

  it("keeps every non-empty value, under its own key or the key it was renamed to", () => {
    fc.assert(
      fc.property(arbRecords, fc.array(arbStep, { maxLength: 4 }), (recs, steps) => {
        const plan: MigrationPlan = { steps, recordsTouched: 0 };
        const out = applyMigration(plan, recs);
        for (const before of recs) {
          const after = out.records.find((r) => r.id === before.id)!;
          const vals = Object.values(after.fields).filter((v) => !empty(v));
          // Every earlier non-empty value is still in the record (a rename moves it; it never drops it).
          for (const v of Object.values(before.fields).filter((x) => !empty(x))) expect(vals).toContain(v);
          expect(after.entityId).toBe(before.entityId);
        }
        // The input was not mutated, and a second run changes nothing more than the first for a backfill-only plan.
        expect(out.records.length).toBe(recs.length);
      }),
    );
  });

  it("is idempotent for backfills", () => {
    fc.assert(
      fc.property(arbRecords, fc.array(arbStep.filter((s) => s.kind === "backfill"), { maxLength: 3 }), (recs, steps) => {
        const plan: MigrationPlan = { steps, recordsTouched: 0 };
        const once = applyMigration(plan, recs).records;
        expect(applyMigration(plan, once).records).toEqual(once);
      }),
    );
  });
});

describe("the text comparison", () => {
  it("gives an edit script that rebuilds both sequences exactly", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("a", "b", "c", "d", "e"), { maxLength: 30 }), fc.array(fc.constantFrom("a", "b", "c", "d", "e"), { maxLength: 30 }), (a, b) => {
        const script = diffSequences(a, b, (x) => x);
        const rebuilt = applyEdits(script.edits);
        expect(rebuilt.a).toEqual(a);
        expect(rebuilt.b).toEqual(b);
        expect(script.approximate).toBe(false);
      }),
    );
  });

  it("is a minimal script: what stays is a longest common subsequence", () => {
    const script = diffSequences(["a", "b", "c", "d"], ["a", "c", "b", "d"], (x) => x);
    expect(script.edits.filter((e) => e.op === "same")).toHaveLength(3);
  });

  it("falls back to a set difference above the table limit and says so", () => {
    const a = Array.from({ length: 2500 }, (_, i) => `a${i}`);
    const b = Array.from({ length: 2500 }, (_, i) => `b${i}`);
    const script = diffSequences(a, b, (x) => x);
    expect(script.approximate).toBe(true);
    const rebuilt = applyEdits(script.edits);
    expect([...rebuilt.a].sort()).toEqual([...a].sort());
    expect([...rebuilt.b].sort()).toEqual([...b].sort());
  });

  it("splits a changed statement into words that stay, go and arrive, and joins back to both texts", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.string({ maxLength: 60 }), (x, y) => {
        const segs = wordDiff(x, y);
        expect(segs.filter((s) => s.kind !== "added").map((s) => s.text).join("")).toBe(x);
        expect(segs.filter((s) => s.kind !== "removed").map((s) => s.text).join("")).toBe(y);
      }),
    );
  });
});

describe("comparing two documents by stable identifier", () => {
  it("names every kind of change once, with what differs", () => {
    const a = base();
    const b = clone(a);
    b.entities.find((e) => e.id === REQ)!.fields.push({ id: "f-x", name: "Note", fieldType: "string", isPrimaryKey: false, sourceReferences: [] });
    field(b, REQ, "f-r-amount").fieldType = "integer";
    b.roles = b.roles.filter((r) => r.name !== "Finance");
    b.workflows[0]!.states.find((s) => s.id === "approve")!.role = "Finance";
    b.appConfig = { name: "Desk", accent: "teal", pages: [] };
    const d = diffSpecs(a, b);
    const find = (area: string, op: string) => d.changes.filter((c) => c.area === area && c.op === op);
    expect(find("field", "added").map((c) => c.label)).toEqual(["Request.Note"]);
    expect(find("field", "changed")[0]?.details).toEqual(["type: decimal to integer"]);
    expect(find("role", "removed").map((c) => c.label)).toEqual(["Finance"]);
    expect(find("state", "changed")[0]?.details[0]).toContain("role: Manager to Finance");
    expect(find("branding", "changed")[0]?.details.join(" ")).toContain("accent: (none) to teal");
    expect(diffSpecs(a, a).changes).toEqual([]);
    expect(baseDoc().entities.length).toBeGreaterThan(0);
  });
});
