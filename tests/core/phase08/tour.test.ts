import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nextStep, parseTourState, previousStep, serializeTourState, skipTour, startTour, TOUR_STEPS } from "../../../src/lib/tour/steps";

const APP = path.resolve(__dirname, "..", "..", "..", "src", "app", "(app)");

describe("the guided tour", () => {
  it("covers each stage the brief names, in order", () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(["explore", "demo", "sources", "upload", "schema", "rules", "workflow", "simulate", "app", "revisions", "export"]);
  });

  it("gives every step a title, a body and a unique id, and points it at a page that exists", () => {
    expect(new Set(TOUR_STEPS.map((s) => s.id)).size).toBe(TOUR_STEPS.length);
    for (const s of TOUR_STEPS) {
      expect(s.title.length, s.id).toBeGreaterThan(5);
      expect(s.body.length, s.id).toBeGreaterThan(40);
      expect(s.linkLabel.length, s.id).toBeGreaterThan(3);
      expect(s.path.startsWith("/"), s.id).toBe(true);
      expect(existsSync(path.join(APP, ...s.path.split("/").filter(Boolean), "page.tsx")), `${s.id}: ${s.path} has no page`).toBe(true);
    }
  });

  it("starts at the first step and walks to the end, which finishes it", () => {
    let state = startTour();
    expect(state).toEqual({ status: "active", step: 0 });
    for (let i = 1; i < TOUR_STEPS.length; i++) {
      state = nextStep(state);
      expect(state).toEqual({ status: "active", step: i });
    }
    state = nextStep(state);
    expect(state.status).toBe("finished");
    expect(nextStep(state)).toBe(state);
  });

  it("goes back one step at a time and never before the first", () => {
    expect(previousStep({ status: "active", step: 3 })).toEqual({ status: "active", step: 2 });
    expect(previousStep({ status: "active", step: 0 })).toEqual({ status: "active", step: 0 });
  });

  it("can be skipped at any step, does not move once skipped, and restarts from the first step", () => {
    for (let i = 0; i < TOUR_STEPS.length; i++) {
      const skipped = skipTour({ status: "active", step: i });
      expect(skipped.status).toBe("skipped");
      expect(nextStep(skipped)).toBe(skipped);
      expect(previousStep(skipped)).toBe(skipped);
      expect(startTour()).toEqual({ status: "active", step: 0 });
    }
    expect(skipTour(null).status).toBe("skipped");
  });

  it("round-trips a saved state and treats anything else as never started", () => {
    for (const state of [{ status: "active", step: 4 }, { status: "skipped", step: 2 }, { status: "finished", step: TOUR_STEPS.length - 1 }] as const) {
      expect(parseTourState(serializeTourState(state))).toEqual(state);
    }
    for (const bad of [null, "", "not json", "null", "[]", "42", '{"status":"active"}', '{"status":"active","step":-1}', `{"status":"active","step":${TOUR_STEPS.length}}`, '{"status":"active","step":1.5}', '{"status":"open","step":1}', '{"status":"active","step":"1"}']) {
      expect(parseTourState(bad), String(bad)).toBeNull();
    }
  });
});
