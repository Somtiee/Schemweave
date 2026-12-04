import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import type { Workflow, WeaveSpecDocument } from "../src/core/weavespec/schema";
import { validate } from "../src/core/weavespec/validate";
import { step } from "../src/core/workflow/interpreter";

const root = path.resolve(__dirname, "..");
const NOW = { kind: "date" as const, iso: "2026-01-15" };

function bigWorkflow(states: number, transitions: number): Workflow {
  return {
    id: "wf-bench",
    name: "Bench",
    states: Array.from({ length: states }, (_, i) => ({ id: `s${i}`, label: `S${i}`, isInitial: i === 0, isFinal: false })),
    transitions: Array.from({ length: transitions }, (_, i) => ({
      id: `t${i}`,
      event: `e${i % 5}`,
      from: `s${i % states}`,
      to: `s${(i * 7 + 1) % states}`,
      priority: i % 3,
      guard: "event.n >= 0 and now >= @2026-01-01",
      actions: [{ name: "appendAuditEvent", params: { actionCode: "BENCH", subjectId: `t${i}` } }],
    })),
  };
}

function bigDocument(elements: number): WeaveSpecDocument {
  const entities = Array.from({ length: Math.ceil(elements / 3) }, (_, i) => ({
    id: `ent-${i}`,
    name: `Entity${i}`,
    fields: [
      { id: `fld-${i}-a`, name: "a", fieldType: "string" as const, isPrimaryKey: true, sourceReferences: [] },
      { id: `fld-${i}-b`, name: "b", fieldType: "integer" as const, isPrimaryKey: false, sourceReferences: [] },
    ],
    sourceReferences: [],
  }));
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "ws-bench", name: "Bench" },
    importedDocuments: [],
    documentRevisions: [],
    entities,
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
}

function main(): number {
  const wf = bigWorkflow(100, 500);
  const events = 2000;
  let state = "s0";
  let store = {};
  const t0 = performance.now();
  let accepted = 0;
  for (let i = 0; i < events; i++) {
    const r = step(wf, state, store, { name: `e${i % 5}`, data: { n: i } }, NOW);
    if (r.accepted) {
      state = r.state;
      store = r.store;
      accepted++;
    }
  }
  const stepMs = performance.now() - t0;

  const doc = bigDocument(1000);
  const elementCount = doc.entities.length * 3; // each entity plus its two fields
  const v0 = performance.now();
  const result = validate(doc);
  const validateMs = performance.now() - v0;

  const report = {
    generatedBy: "scripts/bench.ts (reports only, never gates)",
    environment: { os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model ?? "unknown", cpuCount: os.cpus().length, node: process.version },
    workflowStep: { states: 100, transitions: 500, events, accepted, totalMs: Number(stepMs.toFixed(2)), meanMsPerEvent: Number((stepMs / events).toFixed(4)), targetMs: 100 },
    validate: { elements: elementCount, issues: result.issues.length, ms: Number(validateMs.toFixed(2)) },
  };
  writeFileSync(path.join(root, "docs", "bench-results.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  return 0;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
