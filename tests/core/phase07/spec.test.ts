import { beforeAll, describe, expect, it } from "vitest";
import type { FusionBlock, FusionDocument } from "../../../src/core/fusion/types";
import { FUSION_SCHEMA } from "../../../src/core/fusion/types";
import { diffDocuments } from "../../../src/core/sync/docdiff";
import { matchRevision } from "../../../src/core/sync/match";
import { tryBuildProposal } from "../../../src/core/sync/proposal";
import { buildTimeline } from "../../../src/core/sync/timeline";
import { unsafeChanges } from "../../../src/core/sync/unsafe";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { isValidId, newId } from "../../../src/core/weavespec/ids";
import { flagship, type Flagship } from "../phase05/support";

function textDoc(sentences: string[], name = "policy.md", hash = "h"): FusionDocument {
  const blocks: FusionBlock[] = sentences.map((text, i) => ({ kind: "paragraph", id: `b${i}`, text, source: { kind: "lines", start: i + 1, end: i + 1 } }));
  return { schema: FUSION_SCHEMA, fileName: name, fileType: "md", byteSize: 10, contentHash: hash, structureFingerprint: "s", blocks, issues: [], stats: { blocks: blocks.length, tables: 0, rows: 0, statements: 0, fields: 0, procedures: 0 }, truncated: false };
}

describe("comparing large revisions (Requirement 20.1)", () => {
  it("computes the same difference for the same pair, and does it in well under ten seconds for a very long document", () => {
    const a = Array.from({ length: 25_000 }, (_, i) => `Statement number ${i} says that item ${i % 97} needs approval above ${i * 10} units.`);
    const b = a.map((s, i) => (i % 500 === 0 ? s.replace("approval", "review") : s)).filter((_, i) => i % 1000 !== 7);
    const x = textDoc(a, "p.md", "one");
    const y = textDoc(b, "p.md", "two");
    const started = performance.now();
    const first = diffDocuments(x, y);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(10_000);
    expect(first.counts.changed).toBe(50);
    expect(first.counts.removed).toBe(25);
    expect(diffDocuments(x, y)).toEqual(first);
  });

  it("lists a renamed column as one removed and one added item, each with its source reference", () => {
    const table = (title: string, cols: string[], rows: string[][]): FusionBlock => ({
      kind: "table",
      id: "t",
      source: { kind: "csv", row: 1, column: 1 },
      table: {
        id: "t1",
        title,
        source: { kind: "csv", row: 1, column: 1 },
        headerRow: 1,
        columns: cols.map((name) => ({ name, type: "string" as const, missing: 0, mixed: 0, ambiguous: 0 })),
        rows: rows.map((r, ri) => r.map((raw, ci) => ({ raw, value: raw, ref: `R${ri + 2}C${ci + 1}` }))),
        sourceRows: rows.map((_, i) => i + 2),
        skippedEmptyRows: 0,
        duplicateRows: [],
        truncated: false,
      },
    });
    const a = { ...textDoc([]), blocks: [table("Budgets", ["Code", "Dept", "Left"], [["A", "x", "1"], ["B", "y", "2"]])] };
    const b = { ...textDoc([], "policy.md", "h2"), blocks: [table("Budgets", ["Code", "Division", "Left"], [["A", "x", "1"], ["B", "z", "2"]])] };
    const d = diffDocuments(a, b);
    const t = d.tables[0]!;
    expect(t.columnsRemoved).toEqual(["Dept"]);
    expect(t.columnsAdded).toEqual(["Division"]);
    expect(t.columnRefs.Dept?.oldRef).toBe("csv:R2C2:R3C2");
    expect(t.columnRefs.Division?.newRef).toBe("csv:R2C2:R3C2");
    expect(t.oldLocation).toBeDefined();
    expect(t.newLocation).toBeDefined();
    expect(t.rowsChanged).toBe(0);
  });

  it("reports REVISION_DIFF_FAILED, with the reason and no proposal, when two revisions cannot be compared", async () => {
    const f = await flagship();
    const broken = { ...textDoc(["a"]), blocks: null as unknown as FusionBlock[] };
    const out = tryBuildProposal({ base: f.doc, importedDocumentId: "d", oldSide: { revisionId: "r1", fileName: "p.md", document: broken }, newSide: { revisionId: "r2", fileName: "p.md", document: textDoc(["b"]) }, now: "2026-03-10T09:00:00.000Z" });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.issue.code).toBe("REVISION_DIFF_FAILED");
      expect(out.issue.severity).toBe("error");
      expect(out.issue.message).toContain("could not be computed");
    }
  }, 60_000);

  it("answers a file with the same content as a stored revision with an info issue REVISION_UNCHANGED", () => {
    const stored = textDoc(["One."], "policy.md", "same-hash");
    const m = matchRevision({ ...stored, fileName: "other name.md" }, [{ importedDocumentId: "d1", fileName: "policy.md", fileType: "md", revisions: [{ id: "r1", contentHash: "same-hash", structureFingerprint: "s" }], latest: stored }]);
    expect(m.kind).toBe("duplicate");
    if (m.kind === "duplicate") expect(m.issue).toMatchObject({ code: "REVISION_UNCHANGED", severity: "info" });
  });
});

describe("identifiers", () => {
  it("sort in the order they were made, stay unique and follow the identifier rule", () => {
    const ids = Array.from({ length: 5000 }, () => newId());
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(5000);
    expect(ids.every(isValidId)).toBe(true);
  });
});

describe("the version history list (Requirement 20.4)", () => {
  it("lists revisions, changes and versions oldest first, and keeps revision, change, version at one moment", () => {
    const t = buildTimeline({
      revisions: [{ id: "r2", importedAt: "2026-03-05T10:00:00.000Z", fileName: "p.md", number: 2 }, { id: "r1", importedAt: "2026-03-01T10:00:00.000Z", fileName: "p.md", number: 1 }],
      changes: [{ id: "c1", timestamp: "2026-03-05T10:00:00.000Z", actionCode: "REVISION_ADOPTED", subjectId: "r2", actor: "user" }],
      versions: [{ id: "v1", versionNumber: 1, createdAt: "2026-03-05T10:00:00.000Z", changeSummary: "First" }, { id: "v0", versionNumber: 0, createdAt: "2026-03-02T10:00:00.000Z", changeSummary: "Earlier" }],
    });
    expect(t.map((e) => `${e.kind}:${e.id}`)).toEqual(["revision:r1", "version:v0", "revision:r2", "change:c1", "version:v1"]);
    expect(t.every((e) => e.title !== "" && e.at !== "" && e.id !== "")).toBe(true);
    expect(buildTimeline({ revisions: [], changes: [], versions: [] })).toEqual([]);
  });
});

describe("unsafe changes against the newest published version (Requirement 24.5)", () => {
  let f: Flagship;
  let published: WeaveSpecDocument;
  beforeAll(async () => {
    f = await flagship();
    published = structuredClone(f.doc);
    const budget = published.entities.find((e) => e.id === f.budgetEntityId)!;
    published.formDefinitions.push({ id: "form-budget", entityId: f.budgetEntityId, inputs: budget.fields.map((x, i) => ({ fieldId: x.id, order: i })) });
  }, 60_000);

  it("names a removed field and every element of the published version that uses it", () => {
    const draft = structuredClone(published);
    const budget = draft.entities.find((e) => e.id === f.budgetEntityId)!;
    const gone = budget.fields.find((x) => x.name === "Department")!;
    budget.fields = budget.fields.filter((x) => x.id !== gone.id);
    draft.formDefinitions = draft.formDefinitions.map((fd) => ({ ...fd, inputs: fd.inputs.filter((i) => i.fieldId !== gone.id) }));
    const issues = unsafeChanges(published, draft);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "UNSAFE_CHANGE", severity: "error" });
    expect(issues[0]!.message).toContain("Budget.Department");
    expect(issues[0]!.message).toContain("the form of Budget");
  });

  it("names the rules, the workflow, the relationship and the fields that point at a removed entity", () => {
    const draft = structuredClone(published);
    draft.entities = draft.entities.filter((e) => e.id !== f.entityId);
    const issues = unsafeChanges(published, draft);
    const entity = issues.find((i) => i.message.includes("removes the entity PurchaseRequest"))!;
    expect(entity.code).toBe("UNSAFE_CHANGE");
    expect(entity.message).toContain("the workflow");
    expect(entity.message).toContain("the relationship Budget to PurchaseRequest");
    expect(entity.message).toContain("approved rule");
  });

  it("finds nothing when nothing is removed, and gives the same list for the same pair", () => {
    expect(unsafeChanges(published, structuredClone(published))).toEqual([]);
    const draft = structuredClone(published);
    draft.entities = draft.entities.filter((e) => e.id !== f.budgetEntityId);
    expect(unsafeChanges(published, draft)).toEqual(unsafeChanges(published, draft));
    expect(unsafeChanges(published, draft).length).toBeGreaterThan(0);
  });
});
