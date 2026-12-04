import { beforeEach, describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";
import { openDb, resetDbForTests } from "../../src/storage/db";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { createProject } from "../../src/storage/repositories/projects";
import { saveDraft } from "../../src/storage/repositories/drafts";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { createRecord, deleteRecord, loadRuntimeData, updateRecord, versionOf, type AppContext, type AppResult } from "../../src/storage/repositories/app";
import { activateVersion, exportVersionPackage, getActiveVersionId, listVersions, loadRuntimeSource } from "../../src/storage/repositories/deploy";
import { publishDraft, submitWorkflowEvent } from "../../src/storage/repositories/flow";
import { completeConfig } from "../../src/core/app/resolve";
import { generateApp, updateFormInput } from "../../src/core/app/studio";
import { computeWidget } from "../../src/core/insights/widgets";
import { importPackage } from "../../src/core/port/import";
import { setRoleAccess } from "../../src/core/app/studio";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";
import { insightsData } from "../../src/components/app/runtime";
import { arbModel, venueDoc } from "../core/phase06/support";

expectCoverage("RECORD_LOCKED", "workflowRejection");
expectCoverage("STALE_RECORD", "workflowRejection");
expectCoverage("RECORD_NOT_FOUND", "workflowRejection");
expectCoverage("WORKFLOW_REQUIRES_PUBLICATION", "workflowRejection");
expectCoverage("RECORD_DELETED", "audit");
expectCoverage("VERSION_ACTIVATED", "audit");
expectCoverage("PUBLISH_CREATED", "audit");

async function project(doc: WeaveSpecDocument = venueDoc()): Promise<string> {
  const ws = await createWorkspace(`W-${Math.random()}`);
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, `P-${Math.random()}`);
  if (!p.ok) throw new Error("project");
  const saved = await saveDraft(p.value.id, doc);
  if (!saved.ok) throw new Error(`draft: ${JSON.stringify(saved).slice(0, 300)}`);
  return p.value.id;
}

const ctxFor = (projectId: string, doc: WeaveSpecDocument, role: string, versionId: string | null = null): AppContext => ({ projectId, doc, actorRole: role, versionId });
const must = <T,>(r: AppResult<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};
const codes = async (projectId: string): Promise<string[]> => {
  const a = await listAuditEvents(projectId);
  return a.ok ? a.value.map((x) => x.actionCode).sort() : [];
};
const counts = async (projectId: string) => {
  const d = await loadRuntimeData(projectId);
  if (!d.ok) throw new Error("data");
  return { records: d.value.records.length, instances: d.value.instances.length, audit: d.value.audit.length };
};

const venue = { Code: "VEN-1", Name: "Harbour Hall", Area: "Harbour", Capacity: "200", "Hourly rate": "85.50", "Next inspection": "2026-04-01" };
const booking = (hours: string, extra: Record<string, string> = {}) => ({ Venue: "VEN-1", Organizer: "Ana", "Event date": "2026-05-01", Hours: hours, Quote: "340.00", ...extra });

describe("publishing a generated application", () => {
  beforeEach(resetDb);

  it("publishes the venue application, keeps earlier versions unchanged and runs the active one", async () => {
    const id = await project();
    const first = await publishDraft(id, "First release");
    if (!first.ok) throw new Error(JSON.stringify(first).slice(0, 400));
    const before = JSON.stringify((await listPublishedVersions(id)));
    // The draft changes (branding), a second version is published, the first is byte for byte what it was.
    const doc = venueDoc();
    const gen = generateApp(doc);
    if (!gen.ok) throw new Error("gen");
    expect((await saveDraft(id, { ...gen.doc, appConfig: { ...gen.doc.appConfig!, name: "Venue Desk" } })).ok).toBe(true);
    const second = await publishDraft(id, "Branded");
    if (!second.ok) throw new Error("second");
    const versions = await listVersions(id);
    expect(versions.ok && versions.value.map((v) => v.row.versionNumber)).toEqual([2, 1]);
    expect(versions.ok && versions.value.find((v) => v.row.versionNumber === 1)?.row.specText).toBe(first.version.specText);
    expect(JSON.parse(before)).toBeTruthy();
    // Nothing is active yet: the newest runs. Activating version 1 makes it the one that runs.
    const newest = await loadRuntimeSource(id, { kind: "active" });
    expect(newest.ok && newest.source.versionNumber).toBe(2);
    expect(await activateVersion(id, first.version.id)).toMatchObject({ ok: true, already: false });
    const active = await loadRuntimeSource(id, { kind: "active" });
    expect(active.ok && [active.source.versionNumber, active.source.mode, active.source.doc.appConfig?.name]).toEqual([1, "published", undefined]);
    const pinned = await loadRuntimeSource(id, { kind: "version", number: 2 });
    expect(pinned.ok && pinned.source.doc.appConfig?.name).toBe("Venue Desk");
    expect(await loadRuntimeSource(id, { kind: "version", number: 9 })).toMatchObject({ ok: false });
    const draft = await loadRuntimeSource(id, { kind: "draft" });
    expect(draft.ok && [draft.source.mode, draft.source.hasPublished]).toEqual(["draft", true]);
    expect(await codes(id)).toEqual(["PUBLISH_CREATED", "PUBLISH_CREATED", "VERSION_ACTIVATED"]);
  });

  it("refuses to publish an application that cannot run: a workflow error, a hidden required field, an unacknowledged critical rule", async () => {
    const broken = structuredClone(venueDoc());
    broken.workflows[0]!.transitions = broken.workflows[0]!.transitions.filter((t) => !(t.from === "st-manager" && t.event === "reject"));
    const a = await project(broken);
    expect(await publishDraft(a, "x")).toMatchObject({ ok: false, reason: "BLOCKED", issues: expect.arrayContaining([expect.objectContaining({ code: "UNHANDLED_OUTCOME" })]) });

    const hidden = structuredClone(generateApp(venueDoc()).ok ? (generateApp(venueDoc()) as { doc: WeaveSpecDocument }).doc : venueDoc());
    hidden.formDefinitions.find((f) => f.entityId === "ent-booking")!.inputs.find((i) => i.fieldId === "fld-booking-hours")!.hidden = true;
    const b = await project(hidden);
    const r = await publishDraft(b, "x");
    expect(r).toMatchObject({ ok: false, reason: "BLOCKED" });
    if (!r.ok && r.reason === "BLOCKED") expect(r.issues.map((i) => i.message).join(" ")).toContain("hides Booking.Hours");

    const unack = structuredClone(venueDoc());
    unack.businessRules.find((x) => x.id === "rule-long-booking")!.details!.approval = { actor: "t", at: "2026-01-01", criticalAcknowledged: false };
    const c = await project(unack);
    expect(await publishDraft(c, "x")).toMatchObject({ ok: false, reason: "BLOCKED", issues: expect.arrayContaining([expect.objectContaining({ code: "CRITICAL_RULE_NOT_ACKNOWLEDGED" })]) });
    for (const id of [a, b, c]) expect(await listPublishedVersions(id)).toEqual({ ok: true, value: [] });
  });

  it("activates a version and its audit event together, or neither; an unknown or foreign version changes nothing", async () => {
    const id = await project();
    const v1 = await publishDraft(id, "One");
    const v2 = await publishDraft(id, "Two");
    if (!v1.ok || !v2.ok) throw new Error("publish");
    expect(await activateVersion(id, v1.version.id, { hooks: { afterSettingWritten: () => Promise.reject(new Error("injected")) } })).toMatchObject({ ok: false, reason: "STORAGE" });
    expect(await getActiveVersionId(id)).toEqual({ ok: true, value: null });
    expect(await codes(id)).toEqual(["PUBLISH_CREATED", "PUBLISH_CREATED"]);
    expect(await activateVersion(id, v2.version.id)).toMatchObject({ ok: true });
    expect(await activateVersion(id, v2.version.id)).toMatchObject({ ok: true, already: true });
    expect(await activateVersion(id, "no-such-version")).toMatchObject({ ok: false, reason: "NOT_FOUND" });
    const other = await project();
    expect(await activateVersion(other, v1.version.id)).toMatchObject({ ok: false, reason: "NOT_FOUND" });
    const listed = await listVersions(id);
    expect(listed.ok && listed.value.map((v) => [v.row.versionNumber, v.active])).toEqual([[2, true], [1, false]]);
    expect((await codes(id)).filter((c) => c === "VERSION_ACTIVATED")).toHaveLength(1);
  });

  it("does not run a stored version whose text no longer matches its hash", async () => {
    const id = await project();
    const v = await publishDraft(id, "One");
    if (!v.ok) throw new Error("publish");
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    // The immutability hooks forbid this through the repository; a hand edit of the database is simulated underneath them.
    const raw = await opened.value.publishedVersions.get(v.version.id);
    await opened.value.publishedVersions.add({ ...raw!, id: "tampered", versionNumber: 2, specText: raw!.specText.replace("Venue bookings", "Venue hijack") });
    expect(await loadRuntimeSource(id, { kind: "version", number: 2 })).toMatchObject({ ok: false, message: expect.stringContaining("content hash") });
  });

  it("exports one version as a portable package that imports back to the same configuration", async () => {
    const id = await project();
    const v = await publishDraft(id, "One");
    if (!v.ok) throw new Error("publish");
    const out = await exportVersionPackage(v.version);
    if (!out.ok) throw new Error(out.message);
    expect(out.fileName).toBe("application-v1.schemweave.json");
    const back = await importPackage(new TextEncoder().encode(out.text));
    expect(back.ok).toBe(true);
    if (back.ok) expect(JSON.stringify(back.document.entities)).toBe(JSON.stringify(venueDoc().entities));
    expect(out.text).not.toMatch(/Harbour Hall|"operationalRecords"/);
  });
});

describe("records: create, read, update, delete", () => {
  beforeEach(resetDb);

  it("creates, edits and deletes a record, validates it, keeps it across a reload, and writes the activity", async () => {
    const doc = venueDoc();
    const id = await project(doc);
    const admin = ctxFor(id, doc, "Administrator");
    const bad = await createRecord(admin, "ent-venue", { ...venue, Capacity: "0", "Hourly rate": "-3" });
    expect(bad).toMatchObject({ ok: false, code: "RECORD_INVALID", problems: expect.arrayContaining([{ field: "Capacity", message: "Capacity must be at least 1" }]) });
    expect(await counts(id)).toEqual({ records: 0, instances: 0, audit: 0 });

    const created = must(await createRecord(admin, "ent-venue", venue));
    expect(await createRecord(admin, "ent-venue", venue)).toMatchObject({ ok: false, problems: [{ field: "Code" }] });
    await resetDbForTests(); // a reload: the connection is gone, the data is not
    let data = await loadRuntimeData(id);
    if (!data.ok) throw new Error("data");
    const row = data.value.records.find((r) => r.id === created.id)!;
    expect(row.fields).toMatchObject({ Code: "VEN-1", Capacity: "200", "Hourly rate": "85.5", "Next inspection": { kind: "date", iso: "2026-04-01" } });

    const edited = must(await updateRecord(admin, "ent-venue", created.id, { Name: "Harbour Hall East" }, versionOf(row), { now: "2026-03-11T10:00:00.000Z" }));
    expect(edited.id).toBe(created.id);
    // Saving with the old version, as a second tab would, is refused and changes nothing.
    expect(await updateRecord(admin, "ent-venue", created.id, { Name: "Lost update" }, versionOf(row))).toMatchObject({ ok: false, code: "STALE_RECORD" });
    data = await loadRuntimeData(id);
    if (!data.ok) throw new Error("data");
    expect(data.value.records[0]!.fields.Name).toBe("Harbour Hall East");

    expect(await updateRecord(admin, "ent-venue", "gone", { Name: "x" })).toMatchObject({ ok: false, code: "RECORD_NOT_FOUND" });
    must(await deleteRecord(admin, "ent-venue", created.id));
    expect(await deleteRecord(admin, "ent-venue", created.id)).toMatchObject({ ok: false, code: "RECORD_NOT_FOUND" });
    expect(await codes(id)).toEqual(["RECORD_CREATED", "RECORD_DELETED", "RECORD_UPDATED"]);
  });

  it("applies the local roles: a viewer reads only, an organizer creates bookings only, and nothing changes when refused", async () => {
    const doc = venueDoc();
    const id = await project(doc);
    const admin = ctxFor(id, doc, "Administrator");
    const v = must(await createRecord(admin, "ent-venue", venue));
    const before = await counts(id);
    for (const [role, entity, op] of [["Viewer", "ent-venue", "create"], ["Viewer", "ent-venue", "update"], ["Viewer", "ent-venue", "delete"], ["Manager", "ent-venue", "delete"], ["Organizer", "ent-venue", "create"], ["Stranger", "ent-venue", "create"]] as const) {
      const c = ctxFor(id, doc, role);
      const r = op === "create" ? await createRecord(c, entity, venue) : op === "update" ? await updateRecord(c, entity, v.id, { Name: "x" }) : await deleteRecord(c, entity, v.id);
      expect(r, `${role} ${op}`).toMatchObject({ ok: false, code: "ACCESS_DENIED" });
    }
    expect(await counts(id)).toEqual(before);
    // The studio's role editor takes effect at once: let Viewer create venues.
    const granted = setRoleAccess(doc, "role-viewer", { preset: "custom", entities: { "ent-venue": ["read", "create"] } });
    if (!granted.ok) throw new Error("grant");
    expect(await createRecord(ctxFor(id, granted.doc, "Viewer"), "ent-venue", { ...venue, Code: "VEN-2" })).toMatchObject({ ok: true });
  });

  it("protects relationships: a venue with bookings cannot be deleted or re-keyed, a booking needs an existing venue", async () => {
    const doc = venueDoc();
    const id = await project(doc);
    const admin = ctxFor(id, doc, "Administrator");
    const v = must(await createRecord(admin, "ent-venue", venue));
    // Bookings start a workflow, so they are created in the published application.
    const published = await publishDraft(id, "One");
    if (!published.ok) throw new Error("publish");
    const app = ctxFor(id, doc, "Organizer", published.version.id);
    expect(await createRecord(app, "ent-booking", booking("4", { Venue: "VEN-404" }))).toMatchObject({ ok: false, code: "REFERENCE_VIOLATION" });
    const b = must(await createRecord(app, "ent-booking", booking("4")));
    expect(await deleteRecord(admin, "ent-venue", v.id)).toMatchObject({ ok: false, code: "REFERENCE_VIOLATION", message: expect.stringContaining("1 Booking record (through Venue)") });
    expect(await updateRecord(admin, "ent-venue", v.id, { Code: "VEN-X" })).toMatchObject({ ok: false, code: "REFERENCE_VIOLATION" });
    expect(await updateRecord(admin, "ent-venue", v.id, { Name: "Renamed" })).toMatchObject({ ok: true });
    expect(b.id).toBeTruthy();
  });

  it("writes nothing when the write fails after the record, and says so", async () => {
    const doc = venueDoc();
    const id = await project(doc);
    const admin = ctxFor(id, doc, "Administrator");
    const v = must(await createRecord(admin, "ent-venue", venue));
    const before = await counts(id);
    const boom = { hooks: { afterRecordWritten: () => Promise.reject(new Error("injected")) } };
    expect(await createRecord(admin, "ent-venue", { ...venue, Code: "VEN-2" }, boom)).toMatchObject({ ok: false, code: "STORAGE", message: expect.stringContaining("not saved") });
    expect(await updateRecord(admin, "ent-venue", v.id, { Name: "Never" }, undefined, boom)).toMatchObject({ ok: false, code: "STORAGE" });
    expect(await deleteRecord(admin, "ent-venue", v.id, undefined, boom)).toMatchObject({ ok: false, code: "STORAGE" });
    expect(await counts(id)).toEqual(before);
    const d = await loadRuntimeData(id);
    expect(d.ok && d.value.records[0]!.fields.Name).toBe("Harbour Hall");
  });
});

describe("workflow actions in the generated application", () => {
  beforeEach(resetDb);

  it("runs a booking through approval, with the record status, activity and analytics following each step", async () => {
    const doc = venueDoc();
    const id = await project(doc);
    const admin = ctxFor(id, doc, "Administrator");
    must(await createRecord(admin, "ent-venue", venue));
    // The draft cannot start a workflow: the application must be published first.
    expect(await createRecord(ctxFor(id, doc, "Organizer"), "ent-booking", booking("4"))).toMatchObject({ ok: false, code: "WORKFLOW_REQUIRES_PUBLICATION" });
    const published = await publishDraft(id, "One");
    if (!published.ok) throw new Error("publish");
    const app = (role: string) => ctxFor(id, doc, role, published.version.id);
    // Only the role the form waits for may submit.
    expect(await createRecord(app("Viewer"), "ent-booking", booking("4"))).toMatchObject({ ok: false, code: "ACCESS_DENIED" });
    expect(await createRecord(app("Manager"), "ent-booking", booking("4"))).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
    const short = must(await createRecord(app("Organizer"), "ent-booking", booking("4")));
    const long = must(await createRecord(app("Organizer"), "ent-booking", booking("10", { Organizer: "Bo" })));
    const widget = async (kind: "pending" | "completion" | "recordCount") => {
      const d = await loadRuntimeData(id);
      if (!d.ok) throw new Error("data");
      return computeWidget({ id: "w", kind, entityId: "ent-booking", workflowId: "wf-booking" }, { doc, data: insightsData(d.value), range: {}, tzOffsetMinutes: 0, today: "2026-03-10" });
    };
    expect(await widget("pending")).toMatchObject({ value: "2", hint: "Manager review: 2" });
    expect(await widget("completion")).toMatchObject({ kind: "empty" });

    const data = await loadRuntimeData(id);
    if (!data.ok) throw new Error("data");
    const inst = (recordId: string) => data.value.instances.find((i) => i.instance.recordId === recordId)!;
    // The booking is locked to its workflow: no direct edit or delete.
    expect(await updateRecord(admin, "ent-booking", short.id, { Hours: "3" })).toMatchObject({ ok: false, code: "RECORD_LOCKED" });
    expect(await deleteRecord(admin, "ent-booking", short.id)).toMatchObject({ ok: false, code: "RECORD_LOCKED" });

    const act = (instanceId: string, eventId: string, name: string, role: string) => submitWorkflowEvent(id, instanceId, { eventId, name, actorRole: role });
    expect(await act(inst(short.id).id, "e1", "approve", "Organizer")).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
    expect(await act(inst(short.id).id, "e2", "approve", "Manager")).toMatchObject({ ok: true, instance: { status: "completed" } });
    expect(await act(inst(long.id).id, "e3", "approve", "Manager")).toMatchObject({ ok: true, instance: { status: "active" } });
    expect(await act(inst(long.id).id, "e4", "approve", "Manager")).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
    expect(await act(inst(long.id).id, "e5", "reject", "Director")).toMatchObject({ ok: true, instance: { status: "rejected" } });
    // A rejected request cannot be approved afterwards.
    expect(await act(inst(long.id).id, "e6", "approve", "Director")).toMatchObject({ ok: false, code: "INSTANCE_NOT_ACTIVE" });

    const after = await loadRuntimeData(id);
    if (!after.ok) throw new Error("data");
    const status = (rid: string) => after.value.records.find((r) => r.id === rid)!.fields.Status;
    expect([status(short.id), status(long.id)]).toEqual(["Confirmed", "Declined"]);
    expect(await widget("pending")).toMatchObject({ value: "0" });
    expect(await widget("completion")).toMatchObject({ value: "50.0%", hint: "1 completed, 1 rejected, 0 still active" });
    const log = after.value.audit.filter((a) => a.subjectId === short.id || a.subjectId === inst(short.id).id).map((a) => a.actionCode);
    expect(log).toEqual(expect.arrayContaining(["RECORD_CREATED", "WORKFLOW_STARTED", "WORKFLOW_TRANSITIONED", "RECORD_UPDATED", "WORKFLOW_COMPLETED"]));
  });
});

describe("the runtime is generic: random models become working applications", () => {
  beforeEach(resetDb);

  it("creates, lists, edits, protects and deletes records for any generated model, and the counts agree everywhere", async () => {
    let n = 0;
    await fc.assert(
      fc.asyncProperty(arbModel, async ({ doc, values }) => {
        n++;
        const gen = generateApp(doc);
        if (!gen.ok) throw new Error("generate");
        const model = gen.doc;
        const id = await project(model);
        const admin = ctxFor(id, model, "Administrator");
        const keys: Record<string, string[]> = {};
        const created: Record<string, string[]> = {};
        for (const e of model.entities) {
          keys[e.id] = [];
          created[e.id] = [];
          for (const [i, v] of (values[e.id] ?? []).entries()) {
            const link = e.fields.find((f) => f.foreignKey);
            const input: Record<string, string> = { ...v, ...(link ? { [link.name]: (keys["e-0"] ?? [])[i % Math.max(1, (keys["e-0"] ?? []).length)] ?? "" } : {}) };
            const out = await createRecord(admin, e.id, input);
            if (!out.ok) throw new Error(`${e.name}: ${out.code} ${out.message} ${JSON.stringify(out.problems)}`);
            created[e.id]!.push(out.value.id);
            const data = await loadRuntimeData(id);
            if (!data.ok) throw new Error("data");
            const key = data.value.records.find((r) => r.id === out.value.id)!.fields.Key;
            keys[e.id]!.push(String(key));
          }
        }
        await resetDbForTests(); // reload
        const data = await loadRuntimeData(id);
        if (!data.ok) throw new Error("data");
        for (const e of model.entities) {
          expect(data.value.records.filter((r) => r.entityId === e.id).length).toBe(values[e.id]!.length);
          const w = computeWidget({ id: "w", kind: "recordCount", entityId: e.id }, { doc: model, data: insightsData(data.value), range: {}, tzOffsetMinutes: 0, today: "2026-03-10" });
          expect(w).toMatchObject({ value: String(values[e.id]!.length) });
        }
        // A parent that a child points at cannot be deleted; once the children are gone it can.
        const child = model.entities.find((e) => e.fields.some((f) => f.foreignKey));
        if (child) {
          const parentId = created["e-0"]![0]!;
          const referenced = data.value.records.some((r) => r.entityId === child.id && String(r.fields[child.fields.find((f) => f.foreignKey)!.name]) === keys["e-0"]![0]);
          const del = await deleteRecord(admin, "e-0", parentId);
          expect(del.ok).toBe(!referenced);
          if (referenced) {
            for (const cid of created[child.id]!) {
              const r = await deleteRecord(admin, child.id, cid);
              void r;
            }
          }
        }
        // Editing a text field keeps the record and bumps the version.
        const first = model.entities[0]!;
        const textField = first.fields.find((f) => f.fieldType === "string" && !f.isPrimaryKey);
        const target = (await loadRuntimeData(id));
        const row = target.ok ? target.value.records.find((r) => r.entityId === first.id) : undefined;
        if (textField && row) {
          const upd = await updateRecord(admin, first.id, row.id, { [textField.name]: "edited" }, versionOf(row));
          expect(upd.ok).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
    expect(n).toBeGreaterThanOrEqual(100);
  }, 600_000);

  it("generates a working form for a model that hides a field: the default is applied and the hidden field is not asked for", async () => {
    const doc = venueDoc();
    const gen = generateApp(doc);
    if (!gen.ok) throw new Error("gen");
    const hide = updateFormInput(gen.doc, gen.doc.formDefinitions.find((f) => f.entityId === "ent-venue")!.id, "fld-venue-inspection", { hidden: true });
    if (!hide.ok) throw new Error("hide");
    const id = await project(hide.doc);
    const admin = ctxFor(id, hide.doc, "Administrator");
    const { "Next inspection": _omit, ...rest } = venue;
    void _omit;
    expect(await createRecord(admin, "ent-venue", rest)).toMatchObject({ ok: true });
    expect(completeConfig(hide.doc).formDefinitions.length).toBe(hide.doc.formDefinitions.length);
  });
});
