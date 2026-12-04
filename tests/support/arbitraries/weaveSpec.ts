import fc from "fast-check";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";

const FIELD_TYPES = ["string", "integer", "decimal", "boolean", "date", "datetime", "enum", "reference", "currency"] as const;
const GOOD_EXPRESSIONS = [
  "amount > 10",
  "a + b * 2 >= 5",
  'status == "open" and not (b == 2)',
  "event.amount <= 100 or a in [1, 2, 3]",
  "round(amount / 3) < max(a, b)",
  "len(trim(status)) > 0",
  "now >= @2026-01-01",
];
const CALENDAR = ["draft", "submitted", "approved", "rejected", "archived"];

/** Deterministic picker over a seed array. */
class Picker {
  private i = 0;
  constructor(private readonly seeds: number[]) {}
  next(n: number): number {
    const v = this.seeds[this.i % this.seeds.length] as number;
    this.i++;
    return n <= 0 ? 0 : v % n;
  }
  bool(): boolean {
    return this.next(2) === 1;
  }
}

class Ids {
  private n = 0;
  next(prefix: string): string {
    return `${prefix}-${++this.n}`;
  }
}

export function buildValidDocument(seeds: number[]): WeaveSpecDocument {
  const p = new Picker(seeds);
  const ids = new Ids();
  const doc: WeaveSpecDocument = {
    specVersion: "1.0.0",
    workspaceMeta: { id: ids.next("ws"), name: `Workspace ${p.next(100)}` },
    importedDocuments: [],
    documentRevisions: [],
    entities: [],
    relationships: [],
    businessRules: [],
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  };

  const entityCount = p.next(4);
  for (let e = 0; e < entityCount; e++) {
    const fieldCount = 1 + p.next(4);
    const fields: WeaveSpecDocument["entities"][number]["fields"] = [];
    for (let f = 0; f < fieldCount; f++) {
      const fieldType = FIELD_TYPES[p.next(FIELD_TYPES.length)] as (typeof FIELD_TYPES)[number];
      const field: WeaveSpecDocument["entities"][number]["fields"][number] = {
        id: ids.next("fld"),
        name: `field${f}`,
        fieldType,
        isPrimaryKey: f === 0,
        sourceReferences: [],
      };
      if (fieldType === "reference" && doc.entities.length > 0) {
        field.foreignKey = { entityId: (doc.entities[p.next(doc.entities.length)] as { id: string }).id };
      }
      if (fieldType === "enum") field.enumValues = ["x", "y"];
      fields.push(field);
    }
    doc.entities.push({ id: ids.next("ent"), name: `Entity${e}`, fields, sourceReferences: [] });
  }
  if (doc.entities.length >= 2) {
    doc.relationships.push({
      id: ids.next("rel"),
      fromEntityId: (doc.entities[0] as { id: string }).id,
      toEntityId: (doc.entities[1] as { id: string }).id,
      cardinality: (["one-to-one", "one-to-many", "many-to-many"] as const)[p.next(3)] as "one-to-one",
      sourceReferences: [],
    });
  }

  const ruleCount = p.next(4);
  for (let r = 0; r < ruleCount; r++) {
    const status = (["candidate", "approved", "rejected"] as const)[p.next(3)] as "candidate" | "approved" | "rejected";
    const approved = status === "approved";
    doc.businessRules.push({
      id: ids.next("rule"),
      status,
      expression: GOOD_EXPRESSIONS[p.next(GOOD_EXPRESSIONS.length)] as string,
      sourceReferences: [],
      manualAuthorship: approved ? true : p.bool(),
    });
  }

  for (let r = 0; r < p.next(3); r++) doc.roles.push({ id: ids.next("role"), name: `Role${r}` });

  const workflowCount = p.next(3);
  for (let w = 0; w < workflowCount; w++) {
    const stateCount = 1 + p.next(4);
    const states = Array.from({ length: stateCount }, (_, s) => ({
      id: ids.next("st"),
      label: CALENDAR[s % CALENDAR.length] as string,
      isInitial: s === 0,
      isFinal: s === stateCount - 1 && stateCount > 1,
    }));
    const transitionCount = p.next(6);
    const transitions: WeaveSpecDocument["workflows"][number]["transitions"] = [];
    for (let t = 0; t < transitionCount; t++) {
      const actions: { name: string; params: Record<string, unknown> }[] = [];
      if (p.bool()) {
        actions.push({ name: "appendAuditEvent", params: { actionCode: "TEST_EVENT", subjectId: `subject-${p.next(10)}` } });
      }
      if (p.next(4) === 0) {
        actions.push({ name: "createRecord", params: { entityId: "ent-x", recordId: ids.next("rec"), initialFields: { n: p.next(10) } } });
      }
      const tr: WeaveSpecDocument["workflows"][number]["transitions"][number] = {
        id: ids.next("tr"),
        event: ["submit", "approve", "reject"][p.next(3)] as string,
        from: (states[p.next(stateCount)] as { id: string }).id,
        to: (states[p.next(stateCount)] as { id: string }).id,
        priority: p.next(4),
        actions,
      };
      if (p.bool()) tr.guard = GOOD_EXPRESSIONS[p.next(GOOD_EXPRESSIONS.length)] as string;
      transitions.push(tr);
    }
    doc.workflows.push({ id: ids.next("wf"), name: `Workflow${w}`, states, transitions });
  }

  for (const entity of doc.entities) {
    if (p.bool()) {
      doc.formDefinitions.push({
        id: ids.next("form"),
        entityId: entity.id,
        inputs: entity.fields.map((f, order) => ({ fieldId: f.id, order })),
      });
    }
    if (p.bool()) {
      doc.tableDefinitions.push({
        id: ids.next("table"),
        entityId: entity.id,
        columns: entity.fields.map((f, order) => ({ fieldId: f.id, visible: p.bool(), order })),
      });
    }
    if (p.bool()) {
      doc.dashboardDefinitions.push({
        id: ids.next("dash"),
        entityId: entity.id,
        widgets: [{ id: ids.next("widget"), kind: p.bool() ? "recordCount" : "chart", entityId: entity.id }],
      });
    }
  }

  for (const wf of doc.workflows) {
    if (p.bool()) {
      doc.simulationScenarios.push({
        id: ids.next("scn"),
        workflowId: wf.id,
        initialRecords: {},
        events: [{ name: "submit" }, { name: "approve" }].slice(0, 1 + p.next(2)),
        assertions: [{ id: ids.next("asr"), kind: "finalState", expected: (wf.states[0] as { id: string }).id }],
      });
    }
  }

  for (let a = 0; a < p.next(3); a++) {
    doc.auditEvents.push({
      id: ids.next("audit"),
      timestamp: `2026-01-0${1 + p.next(9)}T00:00:00.000Z`,
      actor: "tester",
      actionCode: "TEST_EVENT",
      subjectId: doc.workspaceMeta.id,
    });
  }
  return doc;
}

const seedsArb = fc.array(fc.nat(1000), { minLength: 80, maxLength: 80 });

/** Valid by construction: unique ids, resolved references, one primary key per entity, only catalog actions. */
export function arbitraryValidDocument(): fc.Arbitrary<WeaveSpecDocument> {
  return seedsArb.map(buildValidDocument);
}

/** May contain duplicates, dangling references, missing keys, bad expressions and unknown actions. */
export function arbitraryAnyDocument(): fc.Arbitrary<WeaveSpecDocument> {
  return fc.tuple(seedsArb, fc.array(fc.nat(1000), { minLength: 1, maxLength: 4 })).map(([seeds, mutations]) => {
    const doc = structuredClone(buildValidDocument(seeds));
    for (const m of mutations) {
      switch (m % 7) {
        case 0: {
          const e = doc.entities[0];
          if (e && doc.entities.length > 1) (doc.entities[1] as { id: string }).id = e.id;
          else doc.workspaceMeta.id = doc.entities[0]?.id ?? doc.workspaceMeta.id;
          break;
        }
        case 1: {
          const r = doc.relationships[0];
          if (r) r.toEntityId = "missing-entity";
          else if (doc.formDefinitions[0]) doc.formDefinitions[0].entityId = "missing-entity";
          break;
        }
        case 2: {
          const f = doc.entities[0]?.fields[0];
          if (f) f.isPrimaryKey = false;
          break;
        }
        case 3: {
          const wf = doc.workflows[0];
          if (wf?.states[0]) wf.states[0].isInitial = false;
          break;
        }
        case 4: {
          const wf = doc.workflows[0];
          const t = wf?.transitions[0];
          if (t) t.guard = "a +";
          else if (doc.businessRules[0]) doc.businessRules[0].expression = "((";
          break;
        }
        case 5: {
          const t = doc.workflows[0]?.transitions[0];
          if (t) t.actions.push({ name: "launchMissiles", params: {} });
          break;
        }
        default: {
          const rule = doc.businessRules[0];
          if (rule) {
            rule.status = "approved";
            rule.sourceReferences = [];
            rule.manualAuthorship = false;
          }
        }
      }
    }
    return doc;
  });
}

/** A document shaped like specVersion 0.9.0: rules carry `enabled`, transitions may lack `priority`. */
export function arbitraryV090Document(): fc.Arbitrary<Record<string, unknown>> {
  return seedsArb.map((seeds) => {
    const base = structuredClone(buildValidDocument(seeds)) as unknown as Record<string, unknown>;
    const p = new Picker(seeds.slice().reverse());
    base.specVersion = "0.9.0";
    base.auditEvents = [];
    base.businessRules = (base.businessRules as Record<string, unknown>[]).map((rule) => {
      const { status, ...rest } = rule;
      void status;
      return { ...rest, enabled: p.bool() };
    });
    base.workflows = (base.workflows as { transitions: Record<string, unknown>[] }[]).map((wf) => ({
      ...wf,
      transitions: wf.transitions.map((t) => {
        if (p.bool()) {
          const { priority, ...rest } = t;
          void priority;
          return rest;
        }
        return t;
      }),
    }));
    return base;
  });
}
