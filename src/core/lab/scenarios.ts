import { CODES } from "../registry/codes";
import { SimulationScenarioSchema, type SimulationScenario, type WeaveSpecDocument } from "../weavespec/schema";

export type ScenarioResult = { ok: true; doc: WeaveSpecDocument; index: number } | { ok: false; issues: Array<{ code: string; message: string; path: string }> };

/**
 * Adds or replaces a simulation scenario in the draft (Requirement 19.1, 19.9). A scenario with 0 or more than 1,000
 * events is refused with INVALID_EVENT_COUNT and the saved scenario stays as it was.
 */
export function saveScenario(doc: WeaveSpecDocument, scenario: SimulationScenario): ScenarioResult {
  const existing = doc.simulationScenarios.findIndex((s) => s.id === scenario.id);
  const index = existing >= 0 ? existing : doc.simulationScenarios.length;
  const path = `simulationScenarios[${index}]`;
  if (scenario.events.length < 1 || scenario.events.length > 1000) {
    return { ok: false, issues: [{ code: CODES.INVALID_EVENT_COUNT, path: `${path}.events`, message: `a scenario needs 1 to 1,000 events; this one has ${scenario.events.length}` }] };
  }
  if (scenario.assertions.length > 100) return { ok: false, issues: [{ code: CODES.SCHEMA_VIOLATION, path: `${path}.assertions`, message: "a scenario has at most 100 assertions" }] };
  if (!doc.workflows.some((w) => w.id === scenario.workflowId)) return { ok: false, issues: [{ code: CODES.DANGLING_REFERENCE, path: `${path}.workflowId`, message: "the workflow does not exist" }] };
  const parsed = SimulationScenarioSchema.safeParse(scenario);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((i) => ({ code: CODES.SCHEMA_VIOLATION, path: `${path}.${i.path.join(".")}`, message: i.message })) };
  const list = [...doc.simulationScenarios];
  if (existing >= 0) list[existing] = parsed.data;
  else list.push(parsed.data);
  return { ok: true, doc: { ...doc, simulationScenarios: list }, index };
}

export function removeScenario(doc: WeaveSpecDocument, scenarioId: string): ScenarioResult {
  const index = doc.simulationScenarios.findIndex((s) => s.id === scenarioId);
  if (index < 0) return { ok: false, issues: [{ code: CODES.DANGLING_REFERENCE, path: "$.simulationScenarios", message: "the scenario no longer exists" }] };
  return { ok: true, doc: { ...doc, simulationScenarios: doc.simulationScenarios.filter((s) => s.id !== scenarioId) }, index };
}
