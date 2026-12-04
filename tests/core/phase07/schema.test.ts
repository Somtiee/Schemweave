import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { importFile } from "../../../src/core/fusion/engine";
import { analyzeImpact, type ImpactData } from "../../../src/core/sync/impact";
import { applyMigration } from "../../../src/core/sync/migration";
import { buildProposal, evaluateProposal, type RevisionProposal, type RevisionSide } from "../../../src/core/sync/proposal";
import { assessReadiness, CATEGORIES } from "../../../src/core/sync/readiness";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { NOW, flagship, phase05Sources, type Flagship } from "../phase05/support";

const PHASE07 = path.resolve(__dirname, "..", "..", "fixtures", "phase07");
const NEW_REV = "rev-budgets-v2";

let f: Flagship;
let base: WeaveSpecDocument;
let proposal: RevisionProposal;
let data: ImpactData;
let budgetId = "";
let sides: { oldSide: RevisionSide; newSide: RevisionSide };

beforeAll(async () => {
  f = await flagship();
  const sources = await phase05Sources();
  const old = sources.find((s) => s.fileName === "budgets.csv")!;
  const bytes = new Uint8Array(readFileSync(path.join(PHASE07, "budgets.csv")));
  const imported = await importFile("budgets.csv", bytes);
  if (!imported.ok) throw new Error("budgets.csv v2 did not import");
  const docId = f.doc.importedDocuments.find((d) => d.fileName === "budgets.csv")!.id;
  base = { ...f.doc, documentRevisions: [...f.doc.documentRevisions, { id: NEW_REV, importedDocumentId: docId, contentHash: imported.document.contentHash, importedAt: NOW }] };
  sides = { oldSide: { revisionId: old.revisionId, fileName: "budgets.csv", document: old.document }, newSide: { revisionId: NEW_REV, fileName: "budgets.csv", document: imported.document } };
  proposal = buildProposal({ base, importedDocumentId: docId, ...sides, now: NOW });
  budgetId = f.budgetEntityId;
  data = {
    records: ["CC-100", "CC-200", "CC-300"].map((cc, i) => ({ id: `b${i}`, entityId: budgetId, fields: { "Cost Center": cc, Department: `Dept ${i}`, Remaining: "1000" } })),
    instances: [],
  };
}, 90_000);

describe("schema changes from a revised data file", () => {
  it("finds the column that arrived and the column that went, on the entity the first import made", () => {
    const kinds = proposal.schema.map((c) => `${c.kind}:${c.fieldName}`);
    expect(kinds).toEqual(["addField:Owner", "removeField:Department"]);
    expect(proposal.schema.every((c) => c.entityId === budgetId)).toBe(true);
    expect(proposal.rules.filter((r) => r.kind !== "unchanged")).toEqual([]);
  });

  it("moves the source references of the columns that stay to the new revision", () => {
    expect(proposal.rebase.some((r) => r.entityId === budgetId && r.fieldId === undefined)).toBe(true);
    const out = evaluateProposal(base, proposal, { rules: {}, schema: {} }, {}, data, { actor: "tester", now: NOW });
    const budget = out.proposed.doc.entities.find((e) => e.id === budgetId)!;
    expect(budget.sourceReferences.map((s) => s.documentRevisionId)).toEqual([NEW_REV]);
    const remaining = budget.fields.find((x) => x.name === "Remaining")!;
    expect(remaining.sourceReferences.map((s) => s.documentRevisionId)).toEqual([NEW_REV]);
    // Nothing was accepted, so the fields are the ones it had.
    expect(budget.fields.map((x) => x.name)).toEqual(base.entities.find((e) => e.id === budgetId)!.fields.map((x) => x.name));
  });

  it("adds the optional field when approved and is additive; the records are not touched", () => {
    const add = proposal.schema.find((c) => c.kind === "addField")!;
    const out = evaluateProposal(base, proposal, { rules: {}, schema: { [add.id]: true } }, {}, data, { actor: "tester", now: NOW });
    const budget = out.proposed.doc.entities.find((e) => e.id === budgetId)!;
    expect(budget.fields.map((x) => x.name)).toContain("Owner");
    expect(budget.fields.find((x) => x.name === "Owner")?.required).toBeUndefined();
    expect(out.impact.classification).toBe("additive");
    expect(out.impact.canApply).toBe(true);
    expect(applyMigration(out.impact.migration, data.records).records).toEqual(data.records);
  });

  it("removes the field from the model only after the person acknowledges that the values stay in the records", () => {
    const remove = proposal.schema.find((c) => c.kind === "removeField")!;
    const blocked = evaluateProposal(base, proposal, { rules: {}, schema: { [remove.id]: true } }, {}, data, { actor: "tester", now: NOW });
    expect(blocked.proposed.doc.entities.find((e) => e.id === budgetId)!.fields.map((x) => x.name)).not.toContain("Department");
    const item = blocked.impact.items.find((i) => i.code === "FIELD_REMOVED")!;
    expect(item.classification).toBe("potentiallyBreaking");
    expect(item.affectedRecords).toBe(3);
    expect(blocked.impact.canApply).toBe(false);
    expect(blocked.impact.blocking.map((i) => i.id)).toContain(item.id);

    const ok = evaluateProposal(base, proposal, { rules: {}, schema: { [remove.id]: true } }, { [item.id]: { kind: "acknowledge" } }, data, { actor: "tester", now: NOW });
    expect(ok.impact.canApply).toBe(true);
    // The migration writes nothing: every record keeps its Department.
    const after = applyMigration(ok.impact.migration, data.records);
    expect(after.changedIds).toEqual([]);
    expect(after.records.map((r) => r.fields.Department)).toEqual(["Dept 0", "Dept 1", "Dept 2"]);
  });

  it("does not propose a removal for a field the person already took out", () => {
    const done = structuredClone(base);
    const e = done.entities.find((x) => x.id === budgetId)!;
    e.fields = e.fields.filter((x) => x.name !== "Department");
    const again = buildProposal({ base: done, importedDocumentId: proposal.importedDocumentId, ...sides, now: NOW });
    expect(again.schema.map((c) => `${c.kind}:${c.fieldName}`)).toEqual(["addField:Owner"]);
  });

  it("leaves a column alone that the person changed by hand, and says so", () => {
    const edited = structuredClone(base);
    const e = edited.entities.find((x) => x.id === budgetId)!;
    e.fields.find((x) => x.name === "Remaining")!.fieldType = "string";
    // Pretend the revision turns the column into integers: the old reading is decimal, the new one is integer.
    const csv = readFileSync(path.join(PHASE07, "budgets.csv"), "utf8").replace(/\r?\n$/, "");
    const rows = csv.split(/\r?\n/).map((l, i) => (i === 0 ? l : l.replace(/\.00$/, "")));
    return importFile("budgets.csv", new Uint8Array(Buffer.from(`${rows.join("\n")}\n`))).then((r) => {
      if (!r.ok) throw new Error("did not import");
      const p = buildProposal({ base: edited, importedDocumentId: proposal.importedDocumentId, oldSide: sides.oldSide, newSide: { revisionId: "rev-int", fileName: "budgets.csv", document: r.document }, now: NOW });
      expect(p.schema.some((c) => c.kind === "retypeField" && c.fieldName === "Remaining")).toBe(false);
      expect(p.keptCustomisations.join(" ")).toContain("Remaining");
    });
  });
});
describe("the readiness center", () => {
  it("passes a published-quality model and lists the ten categories", () => {
    const r = assessReadiness(f.doc, {});
    expect(r.categories.map((c) => c.id)).toEqual(CATEGORIES.map((c) => c.id));
    expect(r.categories).toHaveLength(10);
    expect(r.blocking).toBe(0);
    expect(r.ready).toBe(true);
  });

  it("separates blocking errors from warnings and gives each a resolution and a link", () => {
    const broken = structuredClone(f.doc);
    broken.roles = broken.roles.filter((x) => x.name.toLowerCase() !== "director");
    broken.entities[0]!.fields = broken.entities[0]!.fields.map((x) => x);
    const rule = broken.businessRules.find((x) => x.id === f.ids.finance)!;
    rule.status = "candidate";
    const r = assessReadiness(broken, { storedRevisionIds: new Set(), pending: [{ importedDocumentId: "d", fileName: "policy.md", changes: 3, blocking: 1 }] });
    expect(r.ready).toBe(false);
    const roles = r.categories.find((c) => c.id === "roles")!;
    expect(roles.status).toBe("fail");
    expect(roles.items[0]).toMatchObject({ severity: "error", href: expect.stringMatching(/^\//) });
    expect(roles.items[0]?.resolution.length).toBeGreaterThan(10);
    expect(r.categories.find((c) => c.id === "workflows")!.items.some((i) => i.code === "RULE_NOT_EXECUTABLE")).toBe(true);
    const migrations = r.categories.find((c) => c.id === "migrations")!;
    expect(migrations.status).toBe("warn");
    expect(migrations.items[0]).toMatchObject({ severity: "warning", href: "/history" });
    const sources = r.categories.find((c) => c.id === "sources")!;
    expect(sources.items.length).toBeGreaterThan(0);
    expect(sources.items.every((i) => i.severity === "warning")).toBe(true);
    for (const item of r.items) {
      expect(item.resolution).toBeTruthy();
      expect(item.href.startsWith("/")).toBe(true);
    }
    expect(r.blocking).toBe(r.items.filter((i) => i.severity === "error").length);
    expect(r.warnings).toBe(r.items.filter((i) => i.severity === "warning").length);
  });

  it("flags a change against the published version that cannot be migrated", () => {
    const next = structuredClone(f.doc);
    const budget = next.entities.find((e) => e.id === budgetId)!;
    budget.fields.find((x) => x.name === "Remaining")!.fieldType = "integer";
    const records = [{ id: "z", entityId: budgetId, fields: { "Cost Center": "CC-9", Remaining: "10.5" } }];
    const r = assessReadiness(next, { previous: { versionNumber: 1, doc: f.doc }, data: { records, instances: [] } });
    const m = r.categories.find((c) => c.id === "migrations")!;
    expect(m.status).toBe("fail");
    expect(m.items[0]).toMatchObject({ severity: "error", code: "UNSAFE_CHANGE" });
    expect(analyzeImpact(f.doc, next, { records, instances: [] }).classification).toBe("unsupported");
  });
});
