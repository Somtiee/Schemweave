import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

function idMap(doc: WeaveSpecDocument): Array<[string, string]> {
  const out: Array<[string, string]> = [["workspaceMeta", doc.workspaceMeta.id]];
  doc.entities.forEach((e, i) => {
    out.push([`entities[${i}]`, e.id]);
    e.fields.forEach((f, j) => out.push([`entities[${i}].fields[${j}]`, f.id]));
  });
  doc.relationships.forEach((e, i) => out.push([`relationships[${i}]`, e.id]));
  doc.businessRules.forEach((e, i) => out.push([`businessRules[${i}]`, e.id]));
  doc.roles.forEach((e, i) => out.push([`roles[${i}]`, e.id]));
  doc.workflows.forEach((w, i) => {
    out.push([`workflows[${i}]`, w.id]);
    w.states.forEach((s, j) => out.push([`workflows[${i}].states[${j}]`, s.id]));
    w.transitions.forEach((t, j) => out.push([`workflows[${i}].transitions[${j}]`, t.id]));
  });
  doc.formDefinitions.forEach((e, i) => out.push([`formDefinitions[${i}]`, e.id]));
  doc.tableDefinitions.forEach((e, i) => out.push([`tableDefinitions[${i}]`, e.id]));
  doc.dashboardDefinitions.forEach((d, i) => {
    out.push([`dashboardDefinitions[${i}]`, d.id]);
    d.widgets.forEach((w, j) => out.push([`dashboardDefinitions[${i}].widgets[${j}]`, w.id]));
  });
  doc.simulationScenarios.forEach((s, i) => {
    out.push([`simulationScenarios[${i}]`, s.id]);
    s.assertions.forEach((a, j) => out.push([`simulationScenarios[${i}].assertions[${j}]`, a.id]));
  });
  doc.auditEvents.forEach((e, i) => out.push([`auditEvents[${i}]`, e.id]));
  return out;
}

// Feature: schemweave-platform, Property 2: Element identifiers survive round-trips unchanged
describe("Property 2: element identifiers survive round-trips unchanged", () => {
  it("keeps every id attached to its element and keeps ids unique", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        const parsed = parseWeaveSpec(serializeWeaveSpec(doc)).document;
        expect(parsed).not.toBeNull();
        const before = idMap(doc);
        const after = idMap(parsed as WeaveSpecDocument);
        expect(after).toEqual(before);
        expect(new Set(after.map(([, id]) => id)).size).toBe(after.length);
      }),
    );
  });
});
