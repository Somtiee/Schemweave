/**
 * The guided tour: a fixed list of steps and the pure rules for moving through them. Nothing here reads the browser, so
 * the order, the skip and the restart are tested without one. The saved state is a small JSON text the caller stores.
 */

export interface TourStep {
  id: string;
  title: string;
  /** The page this step is about. */
  path: string;
  linkLabel: string;
  body: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "explore",
    title: "Look around without signing in",
    path: "/projects/new",
    linkLabel: "Open the new-project page",
    body: "There is no account. Everything you make is kept in this browser. Start from a demo, from the small samples, or from your own documents.",
  },
  {
    id: "demo",
    title: "Pick a demo application",
    path: "/projects/new",
    linkLabel: "Open the demo gallery",
    body: "Each demo is built from its own documents by the same engine you use. Choose Build the application on a card. The Procurement demo shows the most.",
  },
  {
    id: "sources",
    title: "Inspect the source documents",
    path: "/import",
    linkLabel: "Open the document library",
    body: "Every document the application came from is stored here with the original file. Open one to see the tables and statements that were read from it.",
  },
  {
    id: "upload",
    title: "Upload your own documents",
    path: "/import",
    linkLabel: "Open the document library",
    body: "Add spreadsheets, CSV, Word, PDF, text or JSON files. They are read in this browser and nothing is sent anywhere. On the new-project page, Build from your own documents does the whole chain in one go.",
  },
  {
    id: "schema",
    title: "Review the schema",
    path: "/schema",
    linkLabel: "Open the schema",
    body: "Entities, fields, keys and relationships were proposed from the tables. Rename, retype or remove any of them. Nothing is final until you accept it.",
  },
  {
    id: "rules",
    title: "Review the rules",
    path: "/rules",
    linkLabel: "Open rule review",
    body: "Each rule shows the sentence it came from. Approve, reject or correct it. A sentence that no pattern reads waits in the review queue, and you can write the rule yourself.",
  },
  {
    id: "workflow",
    title: "Edit the workflow",
    path: "/workflow",
    linkLabel: "Open the workflows",
    body: "The approval steps are drawn as a diagram. Add a step, change who approves it, or change a condition. The checks run as you edit.",
  },
  {
    id: "simulate",
    title: "Simulate before you publish",
    path: "/lab",
    linkLabel: "Open the simulation lab",
    body: "Run a request through the workflow with the real engine. Nothing is saved and no record changes. The result is labelled as simulated.",
  },
  {
    id: "app",
    title: "Publish and use the generated application",
    path: "/publish",
    linkLabel: "Open publishing",
    body: "Publishing freezes a version. Activate it, then open the runtime to create records, send requests through the workflow and see the analytics. Running requests keep the version they started with.",
  },
  {
    id: "revisions",
    title: "Compare revisions",
    path: "/history",
    linkLabel: "Open the version history",
    body: "Upload a revised document to see what changed, which rule and which approval steps it reaches. Approve the changes you want, publish a new version, and roll back if you need to.",
  },
  {
    id: "export",
    title: "Export your work",
    path: "/port",
    linkLabel: "Open export and import",
    body: "Export a package of the configuration, with records and original documents only if you confirm. You can import it into a clean browser. You can also export records as CSV or JSON.",
  },
];

export type TourStatus = "active" | "skipped" | "finished";

export interface TourState {
  status: TourStatus;
  step: number;
}

/** The key the state is saved under. Versioned, so a later change to the steps cannot read an old shape wrongly. */
export const TOUR_KEY = "schemweave:tour:v1";

const LAST = TOUR_STEPS.length - 1;

/** Reads a saved state. Anything that is not a valid state is treated as never started, never as an error. */
export function parseTourState(text: string | null): TourState | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (raw === null || typeof raw !== "object") return null;
    const { status, step } = raw as { status?: unknown; step?: unknown };
    if (status !== "active" && status !== "skipped" && status !== "finished") return null;
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > LAST) return null;
    return { status, step };
  } catch {
    return null;
  }
}

export const serializeTourState = (state: TourState): string => JSON.stringify(state);

/** Starting and restarting are the same move: the tour is active again at its first step. */
export const startTour = (): TourState => ({ status: "active", step: 0 });

/** Next moves one step on. On the last step it finishes the tour. A tour that is not active does not move. */
export function nextStep(state: TourState): TourState {
  if (state.status !== "active") return state;
  return state.step >= LAST ? { status: "finished", step: LAST } : { status: "active", step: state.step + 1 };
}

export function previousStep(state: TourState): TourState {
  if (state.status !== "active") return state;
  return { status: "active", step: Math.max(0, state.step - 1) };
}

/** Skipping keeps the place, so a restart is the only way back in, and it begins again at the first step. */
export function skipTour(state: TourState | null): TourState {
  return { status: "skipped", step: state?.step ?? 0 };
}
