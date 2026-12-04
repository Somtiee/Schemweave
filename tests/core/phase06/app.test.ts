import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { ACTIONS, authorize, can, canViewReports, effectiveRoles, PRESET_ACTIONS } from "../../../src/core/app/access";
import { runQuery } from "../../../src/core/app/query";
import { applicableRules, autoKey, prepareRecord, referencesTo, valueToText, type RecordRow } from "../../../src/core/app/records";
import { completeConfig, navPages, orderedColumns, orderedInputs, resolveApp } from "../../../src/core/app/resolve";
import { addPage, addRole, addStandardRoles, moveColumn, movePage, removePage, removeRole, setBranding, setRoleAccess, updateFormInput, updatePage, updateTable, updateColumn, generateApp, addWidget } from "../../../src/core/app/studio";
import { STANDARD_ROLES } from "../../../src/core/app/access";
import { compileFlow } from "../../../src/core/flow/compile";
import { validate } from "../../../src/core/weavespec/validate";
import { gateDocument } from "../../../src/storage/repositories/drafts";
import { emptyDocument } from "../../../src/storage/repositories/projects";
import { expectCoverage } from "../../support/coverage";
import { NOW, arbModel, row, venueDoc } from "./support";

expectCoverage("ACCESS_DENIED", "workflowRejection");
expectCoverage("REFERENCE_VIOLATION", "workflowRejection");
expectCoverage("RECORD_INVALID", "workflowRejection");

const doc = venueDoc();
const venue = doc.entities[0]!;
const booking = doc.entities[1]!;
const venues = [
  row("ent-venue", "v1", { Code: "VEN-1", Name: "Harbour Hall", Area: "Harbour", Capacity: "200", "Hourly rate": "85.5", "Next inspection": { kind: "date", iso: "2026-04-01" } }, "2026-03-01T10:00:00.000Z"),
  row("ent-venue", "v2", { Code: "VEN-2", Name: "Campus Studio", Area: "Campus", Capacity: "40", "Hourly rate": "30", "Next inspection": null }, "2026-03-02T10:00:00.000Z"),
];

describe("the venue sample is a valid model with an executable workflow", () => {
  it("passes the same gate as any draft, and its workflow compiles", () => {
    expect(validate(doc).issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(compileFlow(doc, "wf-booking").ok).toBe(true);
  });
});

describe("local role access", () => {
  it("gives each preset exactly its actions, and writing requires reading", () => {
    const d = structuredClone(doc);
    const roles = effectiveRoles(d);
    for (const r of roles.filter((x) => x.access.preset !== "custom")) {
      const allowed = PRESET_ACTIONS[r.access.preset as keyof typeof PRESET_ACTIONS];
      for (const a of ACTIONS) expect(can(d, r.name, "ent-venue", a), `${r.name} ${a}`).toBe(allowed.includes(a));
    }
    expect(can(d, "Organizer", "ent-booking", "create")).toBe(true);
    expect(can(d, "Organizer", "ent-booking", "delete")).toBe(false);
    expect(can(d, "Organizer", "ent-venue", "create")).toBe(false);
    const writeOnly = setRoleAccess(d, "role-organizer", { preset: "custom", entities: { "ent-booking": ["create"] } });
    if (!writeOnly.ok) throw new Error("set");
    expect(can(writeOnly.doc, "Organizer", "ent-booking", "create")).toBe(false);
  });

  it("denies an unknown role everything and says why; a model without roles gets one built-in administrator", () => {
    expect(can(doc, "Intruder", "ent-venue", "read")).toBe(false);
    expect(authorize(doc, "Viewer", "ent-venue", "delete")).toMatchObject({ ok: false, message: "Viewer may not delete Venue records." });
    expect(canViewReports(doc, "Viewer")).toBe(false);
    expect(canViewReports(doc, "Manager")).toBe(true);
    const bare = emptyDocument("Bare");
    bare.entities.push({ id: "e", name: "Thing", fields: [{ id: "f", name: "Id", fieldType: "string", isPrimaryKey: true, sourceReferences: [] }], sourceReferences: [] });
    expect(effectiveRoles(bare)).toMatchObject([{ name: "Administrator", builtIn: true }]);
    expect(can(bare, "Administrator", "e", "delete")).toBe(true);
  });

  it("adds standard and custom roles, and refuses to remove a role a workflow node uses", () => {
    const bare = emptyDocument("Roles");
    const std = addStandardRoles(bare, STANDARD_ROLES);
    if (!std.ok) throw new Error("std");
    expect(std.doc.roles.map((r) => r.name)).toEqual(["Administrator", "Manager", "Staff", "Reviewer", "Viewer"]);
    expect(addStandardRoles(std.doc, STANDARD_ROLES)).toMatchObject({ ok: true, doc: { roles: { length: 5 } } });
    expect(addRole(std.doc, "manager")).toMatchObject({ ok: false });
    const custom = addRole(std.doc, "Auditor", "custom");
    expect(custom).toMatchObject({ ok: true });
    expect(removeRole(doc, "role-manager")).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining("Booking approval") }] });
  });
});

describe("any model resolves to an application", () => {
  it("derives pages, forms, tables and a dashboard for the venue model, with no stored configuration", () => {
    const app = resolveApp(doc);
    expect(app.derived).toBe(true);
    expect(app.pages.map((p) => `${p.page.kind}:${p.page.title}`)).toEqual(["dashboard:Overview", "records:Venue", "records:Booking", "approvals:Approvals", "activity:Activity", "reports:Reports"]);
    const bookings = app.pages.find((p) => p.entity?.id === "ent-booking")!;
    expect(orderedInputs(booking, bookings.form!).map((i) => i.field.name)).toEqual(booking.fields.map((f) => f.name));
    expect(orderedColumns(booking, bookings.table!).length).toBe(6);
    expect(app.pages[0]!.dashboard!.widgets.map((w) => w.kind)).toEqual(expect.arrayContaining(["recordCount", "statusDistribution", "groupedTotal", "pending", "completion", "turnaround"]));
  });

  it("completeConfig is idempotent and its result is a valid document", () => {
    const once = completeConfig(doc);
    expect(completeConfig(once)).toEqual(once);
    expect(gateDocument(once).ok).toBe(true);
    expect(resolveApp(once).derived).toBe(false);
  });

  it("resolves for any generated model, with a records page, a form input and a column for every field", () => {
    fc.assert(
      fc.property(arbModel, ({ doc: d }) => {
        const app = resolveApp(d);
        for (const e of d.entities) {
          const p = app.pages.find((x) => x.entity?.id === e.id);
          expect(p, e.name).toBeDefined();
          expect(orderedInputs(e, p!.form!).map((i) => i.field.id)).toEqual(e.fields.map((f) => f.id));
          expect(orderedColumns(e, p!.table!, false).map((c) => c.field.id)).toEqual(e.fields.map((f) => f.id));
        }
        expect(gateDocument(completeConfig(d)).ok).toBe(true);
      }),
    );
  });
});

describe("studio edits", () => {
  const base = generateApp(doc);
  if (!base.ok) throw new Error("generate");
  const gen = base.doc;

  it("keeps the document valid through any sequence of studio operations", () => {
    const ops: Array<(d: typeof gen, n: number) => ReturnType<typeof addPage>> = [
      (d, n) => addPage(d, { kind: "records", title: `Extra ${n}`, entityId: n % 2 ? "ent-venue" : "ent-booking" }),
      (d) => movePage(d, d.appConfig!.pages[(d.appConfig!.pages.length - 1)!]!.id, -1),
      (d, n) => updatePage(d, d.appConfig!.pages[n % d.appConfig!.pages.length]!.id, { nav: n % 3 !== 0, layout: n % 2 ? "cards" : "table" }),
      (d, n) => removePage(d, d.appConfig!.pages[n % d.appConfig!.pages.length]!.id),
      (d, n) => setBranding(d, { accent: (["indigo", "teal", "rose", "amber", "slate"] as const)[n % 5]!, name: `App ${n}` }),
      (d, n) => moveColumn(d, d.tableDefinitions[n % d.tableDefinitions.length]!.id, d.tableDefinitions[n % d.tableDefinitions.length]!.columns[0]!.fieldId, 1),
      (d, n) => updateColumn(d, d.tableDefinitions[0]!.id, d.tableDefinitions[0]!.columns[n % 3]!.fieldId, { visible: n % 2 === 0 }),
      (d, n) => updateTable(d, d.tableDefinitions[0]!.id, { pageSize: 5 + (n % 5) * 5, sortFieldId: d.entities[0]!.fields[0]!.id }),
      (d, n) => updateFormInput(d, d.formDefinitions[0]!.id, d.entities[0]!.fields[n % d.entities[0]!.fields.length]!.id, { hidden: n % 2 === 0, label: `L${n}` }),
    ];
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: ops.length * 20 }), { maxLength: 12 }), (picks) => {
        let cur = gen;
        picks.forEach((p, n) => {
          const r = ops[p % ops.length]!(cur, p);
          if (r.ok) {
            cur = r.doc;
            expect(gateDocument(cur).ok, `after op ${p % ops.length}`).toBe(true);
            expect(cur.appConfig!.pages.length).toBeGreaterThan(0);
          }
          void n;
        });
      }),
    );
  });

  it("refuses edits that would make the application unusable", () => {
    const pageIds = gen.appConfig!.pages.map((p) => p.id);
    let cur = gen;
    for (const id of pageIds.slice(1)) {
      const r = removePage(cur, id);
      if (!r.ok) throw new Error("remove");
      cur = r.doc;
    }
    expect(removePage(cur, pageIds[0]!)).toMatchObject({ ok: false, issues: [{ message: "An application needs at least one page." }] });
    expect(addPage(gen, { kind: "records", title: "Venue" })).toMatchObject({ ok: false });
    expect(addPage(gen, { kind: "records", title: "Another", entityId: "ent-gone" })).toMatchObject({ ok: false });
    // A required field with no default cannot be hidden: no record could be saved.
    const hours = booking.fields.find((f) => f.name === "Hours")!;
    expect(updateFormInput(gen, gen.formDefinitions.find((f) => f.entityId === "ent-booking")!.id, hours.id, { hidden: true })).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining("required and has no default") }] });
    const status = booking.fields.find((f) => f.name === "Status")!;
    expect(updateFormInput(gen, gen.formDefinitions.find((f) => f.entityId === "ent-booking")!.id, status.id, { hidden: true }).ok).toBe(true);
    const table = gen.tableDefinitions.find((t) => t.entityId === "ent-venue")!;
    let t = gen;
    for (const c of table.columns.slice(1)) t = (updateColumn(t, table.id, c.fieldId, { visible: false }) as { doc: typeof gen }).doc ?? t;
    expect(updateColumn(t, table.id, table.columns[0]!.fieldId, { visible: false })).toMatchObject({ ok: false });
    expect(updateTable(gen, table.id, { pageSize: 3 })).toMatchObject({ ok: false });
  });

  it("refuses a metric that cannot be computed", () => {
    const dash = gen.dashboardDefinitions[0]!;
    expect(addWidget(gen, dash.id, { kind: "groupedTotal", entityId: "ent-booking", groupFieldId: "fld-booking-status", aggregate: "sum" })).toMatchObject({ ok: false, issues: [{ message: "A sum or an average needs a numeric field." }] });
    expect(addWidget(gen, dash.id, { kind: "lowStock", entityId: "ent-venue", fieldId: "fld-venue-name", threshold: "5" })).toMatchObject({ ok: false });
    expect(addWidget(gen, dash.id, { kind: "dueDates", entityId: "ent-venue", dateFieldId: "fld-venue-inspection", days: 30 }).ok).toBe(true);
    expect(addWidget(gen, dash.id, { kind: "pending", entityId: "ent-booking" })).toMatchObject({ ok: false });
  });

  it("the role editor changes who sees a page", () => {
    const page = gen.appConfig!.pages.find((p) => p.kind === "reports")!;
    const r = updatePage(gen, page.id, { roles: ["Manager"] });
    if (!r.ok) throw new Error("roles");
    const app = resolveApp(r.doc);
    expect(navPages(app, "Manager").some((p) => p.page.id === page.id)).toBe(true);
    expect(navPages(app, "Organizer").some((p) => p.page.id === page.id)).toBe(false);
  });
});

describe("record validation uses the canonical validators", () => {
  const all = { "ent-venue": venues, "ent-booking": [] as RecordRow[] };
  const good = { Venue: "VEN-1", Organizer: "Ana", "Event date": "2026-05-01", Hours: "4", Quote: "340", Status: "Requested" };

  it("accepts a valid booking, fills the key and the default, and stores exact values", () => {
    const r = prepareRecord(doc, "ent-booking", { ...good, Status: "" }, { all, now: NOW });
    expect(r).toMatchObject({ ok: true, fields: { Reference: "BOO-0001", Status: "Requested", Hours: "4", Quote: "340", "Event date": { kind: "date", iso: "2026-05-01" } } });
  });

  it("names every problem next to its field", () => {
    const r = prepareRecord(doc, "ent-booking", { Venue: "", Organizer: "", "Event date": "next week", Hours: "13", Quote: "-1", Colour: "red" }, { all, now: NOW });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("RECORD_INVALID");
    const by = Object.fromEntries(r.problems.map((p) => [p.field, p.message]));
    expect(by.Venue).toBe("Venue is required");
    expect(by.Organizer).toBe("Organizer is required");
    expect(by["Event date"]).toBe("Event date must be a date written YYYY-MM-DD");
    expect(by.Hours).toBe("Hours must be at most 12");
    expect(by.Quote).toBe("Quote must be at least 0");
    expect(r.problems.some((p) => p.field === null && p.message.includes("Colour"))).toBe(true);
  });

  it("protects relationships: a booking must name a venue that exists, and a venue's key cannot change under its bookings", () => {
    const missing = prepareRecord(doc, "ent-booking", { ...good, Venue: "VEN-9" }, { all, now: NOW });
    expect(missing).toMatchObject({ ok: false, code: "REFERENCE_VIOLATION", problems: [{ field: "Venue", message: 'Venue "VEN-9" does not name an existing Venue.' }] });
    const withBooking = { ...all, "ent-booking": [row("ent-booking", "b1", { Reference: "BOO-1", Venue: "VEN-1", Organizer: "Ana", Hours: "4", Quote: "340", Status: "Requested" })] };
    const rename = prepareRecord(doc, "ent-venue", { Code: "VEN-X" }, { all: withBooking, previous: venues[0]!, now: NOW });
    expect(rename).toMatchObject({ ok: false, code: "REFERENCE_VIOLATION" });
    expect(referencesTo(doc, venue, venues[0]!, withBooking)).toEqual([{ entityId: "ent-booking", entityName: "Booking", fieldName: "Venue", count: 1 }]);
    expect(referencesTo(doc, venue, venues[1]!, withBooking)).toEqual([]);
  });

  it("keeps keys unique and enforces approved constraint rules only", () => {
    const dup = prepareRecord(doc, "ent-venue", { Code: "VEN-1", Name: "Again", Area: "Campus", Capacity: "10", "Hourly rate": "1" }, { all, now: NOW });
    expect(dup).toMatchObject({ ok: false, problems: [{ field: "Code" }] });
    // The rule "hours <= 12" is approved; with the field limit lifted it is the rule that refuses 13 hours.
    const lifted = structuredClone(doc);
    lifted.entities[1]!.fields.find((f) => f.name === "Hours")!.validation = {};
    const byRule = prepareRecord(lifted, "ent-booking", { ...good, Hours: "13" }, { all, now: NOW });
    expect(byRule).toMatchObject({ ok: false, problems: [{ field: "Hours", message: expect.stringContaining("breaks an approved rule: A booking is at most 12 hours.") }] });
    // A candidate or rejected rule never runs, and a trigger rule is not a validation.
    for (const status of ["candidate", "rejected"] as const) {
      const d = structuredClone(lifted);
      d.businessRules.find((r) => r.id === "rule-max-hours")!.status = status;
      expect(prepareRecord(d, "ent-booking", { ...good, Hours: "13" }, { all, now: NOW }).ok).toBe(true);
    }
    expect(applicableRules(doc, booking).map((x) => x.rule.id)).toEqual(["rule-max-hours"]);
  });

  it("generates keys that are free", () => {
    expect(autoKey(booking, [row("ent-booking", "x", { Reference: "BOO-0001" }), row("ent-booking", "y", { Reference: "BOO-0002" })])).toBe("BOO-0003");
    expect(autoKey(booking, [row("ent-booking", "x", { Reference: "BOO-0001" })])).toBe("BOO-0002");
    expect(autoKey(booking, [row("ent-booking", "x", { Reference: "BOO-0002" })])).toBe("BOO-0003");
    const num = structuredClone(doc);
    num.entities[0]!.fields[0]!.fieldType = "integer";
    expect(autoKey(num.entities[0]!, [row("ent-venue", "x", { Code: "7" })])).toBe("8");
  });
});

describe("search, filter, sort and paginate", () => {
  const rows = Array.from({ length: 23 }, (_, i) => row("ent-venue", `r${String(i).padStart(2, "0")}`, { Code: `V-${i}`, Name: `Hall ${i % 5}`, Area: ["Downtown", "Harbour", "Campus"][i % 3]!, Capacity: String((i * 37) % 11), "Hourly rate": `${i}.50`, "Next inspection": i % 4 === 0 ? null : { kind: "date", iso: `2026-0${1 + (i % 9)}-15` } }, `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z`));

  it("pages cover every matching row exactly once, in a stable order, for any sort", () => {
    fc.assert(
      fc.property(fc.constantFrom("Code", "Name", "Area", "Capacity", "Hourly rate", "Next inspection"), fc.constantFrom("asc", "desc"), fc.integer({ min: 1, max: 12 }), fc.string({ maxLength: 3 }), (field, direction, pageSize, search) => {
        const first = runQuery(venue, rows, { search, sort: { field, direction }, pageSize, page: 1 });
        const seen: string[] = [];
        for (let p = 1; p <= first.pages; p++) seen.push(...runQuery(venue, rows, { search, sort: { field, direction }, pageSize, page: p }).rows.map((r) => r.id));
        expect(new Set(seen).size).toBe(seen.length);
        expect(seen.length).toBe(first.total);
        expect(runQuery(venue, rows, { search, sort: { field, direction }, pageSize, page: 1 })).toEqual(first);
      }),
    );
  });

  it("sorts numbers and dates by value, not by text, and keeps blanks last in both directions", () => {
    const cap = runQuery(venue, rows, { sort: { field: "Capacity", direction: "asc" }, pageSize: 100 }).rows.map((r) => Number(valueToText(r.fields.Capacity)));
    expect(cap).toEqual([...cap].sort((a, b) => a - b));
    const rate = runQuery(venue, rows, { sort: { field: "Hourly rate", direction: "desc" }, pageSize: 100 }).rows.map((r) => Number(valueToText(r.fields["Hourly rate"])));
    expect(rate).toEqual([...rate].sort((a, b) => b - a));
    for (const direction of ["asc", "desc"] as const) {
      const out = runQuery(venue, rows, { sort: { field: "Next inspection", direction }, pageSize: 100 }).rows.map((r) => valueToText(r.fields["Next inspection"]));
      const firstBlank = out.indexOf("");
      expect(out.slice(firstBlank).every((x) => x === "")).toBe(true);
    }
  });

  it("filters exactly: equals, contains, ranges and emptiness, and combines them", () => {
    const q = (filters: Parameters<typeof runQuery>[2]["filters"]) => runQuery(venue, rows, { filters, pageSize: 100 }).rows.length;
    expect(q([{ field: "Area", op: "eq", value: "Campus" }])).toBe(rows.filter((r) => r.fields.Area === "Campus").length);
    expect(q([{ field: "Name", op: "contains", value: "hall 3" }])).toBe(rows.filter((r) => r.fields.Name === "Hall 3").length);
    expect(q([{ field: "Capacity", op: "gte", value: "5" }, { field: "Capacity", op: "lte", value: "7" }])).toBe(rows.filter((r) => Number(r.fields.Capacity) >= 5 && Number(r.fields.Capacity) <= 7).length);
    expect(q([{ field: "Next inspection", op: "empty" }])).toBe(6);
    expect(q([{ field: "Next inspection", op: "gte", value: "2026-05-01" }, { field: "Area", op: "eq", value: "Harbour" }])).toBe(rows.filter((r) => valueToText(r.fields["Next inspection"]) >= "2026-05-01" && valueToText(r.fields["Next inspection"]) !== "" && r.fields.Area === "Harbour").length);
    expect(runQuery(venue, rows, { search: "zzz-nothing" }).total).toBe(0);
    expect(runQuery(venue, rows, { page: 99, pageSize: 10 }).page).toBe(3);
  });
});
