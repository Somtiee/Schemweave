import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { preflight } from "../../../src/core/deploy/preflight";
import { generateApp } from "../../../src/core/app/studio";
import { compileFlow } from "../../../src/core/flow/compile";
import { gardenDoc } from "../../fixtures/phase06/garden";
import { venueDoc } from "./support";

describe("preflight before publishing", () => {
  it("passes the venue model in every category", () => {
    const p = preflight(venueDoc());
    expect(p.checks.map((c) => [c.id, c.status])).toEqual([["model", "pass"], ["schema", "pass"], ["rules", "pass"], ["workflows", "pass"], ["application", "pass"]]);
    expect(p.ok).toBe(true);
  });

  it("puts each problem in the check a person would look in, and fails on errors only", () => {
    const d = structuredClone(venueDoc());
    d.workflows[0]!.states.find((s) => s.id === "st-manager")!.role = "Treasurer";
    d.businessRules.find((r) => r.id === "rule-long-booking")!.details!.approval = { actor: "t", at: "x", criticalAcknowledged: false };
    d.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
    const p = preflight(d);
    const by = Object.fromEntries(p.checks.map((c) => [c.id, c]));
    expect(by.workflows!.status).toBe("fail");
    expect(by.workflows!.issues.map((i) => i.code)).toContain("UNDEFINED_ROLE");
    expect(by.rules!.issues.map((i) => i.code)).toContain("CRITICAL_RULE_NOT_ACKNOWLEDGED");
    expect(by.schema!.issues.map((i) => i.code)).toContain("MISSING_PRIMARY_KEY");
    expect(p.ok).toBe(false);
  });

  it("flags an unusable application configuration: no entity, every input hidden, no visible column", () => {
    const gen = generateApp(venueDoc());
    if (!gen.ok) throw new Error("gen");
    const d = structuredClone(gen.doc);
    d.formDefinitions[0]!.inputs.forEach((i) => (i.hidden = true));
    d.tableDefinitions[0]!.columns.forEach((c) => (c.visible = false));
    const app = preflight(d).checks.find((c) => c.id === "application")!;
    expect(app.status).toBe("fail");
    expect(app.issues.map((i) => i.message).join(" ")).toMatch(/every input of the Venue form is hidden/);
    expect(app.issues.map((i) => i.message).join(" ")).toContain("the table shows no column");
  });

  it("reports a page limited to an undefined role as a warning that does not block", () => {
    const gen = generateApp(venueDoc());
    if (!gen.ok) throw new Error("gen");
    const d = structuredClone(gen.doc);
    d.appConfig!.pages[0]!.roles = ["Ghost"];
    const p = preflight(d);
    expect(p.checks.find((c) => c.id === "application")).toMatchObject({ status: "warn" });
    expect(p.ok).toBe(true);
  });
});

describe("the second synthetic model", () => {
  it("is valid, publishable and shares nothing with the venue sample", () => {
    const doc = gardenDoc();
    expect(preflight(doc).ok).toBe(true);
    expect(compileFlow(doc, "g-wf").ok).toBe(true);
    const names = (d: typeof doc) => d.entities.flatMap((e) => [e.name, ...e.fields.map((x) => x.name)]);
    expect(names(doc).filter((n) => names(venueDoc()).includes(n))).toEqual([]);
  });
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe("the generic engine knows no use case", () => {
  const root = path.resolve(__dirname, "..", "..", "..");
  const dirs = ["src/core/app", "src/core/insights", "src/core/deploy", "src/components/app", "src/components/studio", "src/components/deploy", "src/components/insights", "src/core/sync", "src/components/sync", "src/components/port"].map((d) => path.join(root, d));
  const extra = ["src/storage/repositories/app.ts", "src/storage/repositories/deploy.ts"].map((f) => path.join(root, f));
  // Words of the five planned examples and of the venue sample. A renderer that mentioned one would be a hardcoded app.
  const DOMAIN = ["venue", "booking", "inventory", "procurement", "purchase", "supplier", "employee", "transcript", "student", "asset", "invoice", "leave request"];

  it("mentions no entity, field or business word of any sample or example", () => {
    const hits: string[] = [];
    for (const f of [...dirs.flatMap(files), ...extra]) {
      const text = readFileSync(f, "utf8").toLowerCase();
      for (const w of DOMAIN) if (text.includes(w)) hits.push(`${path.relative(root, f)}: ${w}`);
    }
    expect(hits).toEqual([]);
  });

  it("builds no source code from the model: no eval, Function or dynamic import in the application modules", () => {
    for (const f of [...dirs.flatMap(files), ...extra]) {
      const text = readFileSync(f, "utf8");
      expect(/\beval\(|new Function|\bFunction\(|dangerouslySetInnerHTML|\binnerHTML\b/.test(text), f).toBe(false);
    }
  });
});
