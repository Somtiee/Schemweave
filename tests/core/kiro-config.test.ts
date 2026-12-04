import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../../src/lib/routes";

const root = path.resolve(__dirname, "..", "..");
const steeringDir = path.join(root, ".kiro", "steering");
const hooksDir = path.join(root, ".kiro", "hooks");
const ALWAYS = ["product", "structure", "tech", "security", "design-system", "testing", "workflow-invariants"];

function frontMatter(text: string): { fields: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!m) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  for (const line of (m[1] as string).split(/\r?\n/)) {
    const [k, ...rest] = line.split(":");
    if (k) fields[k.trim()] = rest.join(":").trim();
  }
  return { fields, body: m[2] as string };
}

const read = (name: string) => frontMatter(readFileSync(path.join(steeringDir, `${name}.md`), "utf8"));

describe("steering documents", () => {
  it.each(ALWAYS)("%s is always included, has a heading and at least 200 body characters", (name) => {
    const { fields, body } = read(name);
    expect(fields.inclusion).toBe("always");
    expect(Object.keys(fields)).not.toContain("fileMatchPattern");
    expect(body).toMatch(/^#{1,6} /m);
    expect(body.replace(/\s/g, "").length).toBeGreaterThanOrEqual(200);
  });

  it("makes release-validation a manual-inclusion document that runs the four steps in order", () => {
    const { fields, body } = read("release-validation");
    expect(fields.inclusion).toBe("manual");
    const order = ["npm run typecheck", "npm run lint", "npm run test", "npm run build"].map((c) => body.indexOf(c));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(body).toMatch(/never report overall success if any step failed/i);
  });

  it("numbers invariants citing each of Requirements 6, 10, 16 and 17", () => {
    const { body } = read("workflow-invariants");
    const entries = body.split(/\r?\n/).filter((l) => /^\d+\. /.test(l));
    for (const n of [6, 10, 16, 17]) {
      expect(entries.some((e) => new RegExp(`Req ${n}\\.\\d+`).test(e)), `Requirement ${n}`).toBe(true);
    }
    for (const e of entries) expect(e, e).toMatch(/Constrains/);
  });

  it("names all three prohibitions in security.md", () => {
    const { body } = read("security");
    expect(body).toMatch(/eval/);
    expect(body).toMatch(/new Function/);
    expect(body).toMatch(/dynamic `import\(\)`/);
    expect(body).toMatch(/secret/i);
    expect(body).toMatch(/\.env/);
    expect(body).toMatch(/paid/i);
    expect(body).toMatch(/Cloud_Sync/);
  });

  it("lists the six directories in structure.md exactly once each, and each exists", () => {
    const { body } = read("structure");
    const dirs = ["src/core/weavespec", "src/core/expression", "src/core/workflow", "src/storage", "src/modules", "src/components"];
    for (const d of dirs) {
      expect(body.split(d).length - 1, d).toBe(1);
      expect(existsSync(path.join(root, d)), d).toBe(true);
    }
  });
});

describe("module metadata", () => {
  const modules = readdirSync(path.join(root, "src", "modules"));

  it("has the eleven module folders, each holding only metadata.ts", () => {
    expect(modules).toHaveLength(11);
    for (const m of modules) expect(readdirSync(path.join(root, "src", "modules", m))).toEqual(["metadata.ts"]);
  });

  it("only names real routes", async () => {
    const paths = new Set(ROUTES.map((r) => r.path));
    for (const m of modules) {
      const meta = (await import(`../../src/modules/${m}/metadata`)) as { MODULE_NAME: string; MODULE_ROUTES: string[]; MODULE_REQUIREMENT_IDS: string[] };
      expect(meta.MODULE_NAME.length).toBeGreaterThan(0);
      for (const r of meta.MODULE_ROUTES) expect(paths.has(r), `${m} ${r}`).toBe(true);
      expect(meta.MODULE_REQUIREMENT_IDS.length).toBeGreaterThan(0);
    }
  });
});

describe("hooks", () => {
  const files = readdirSync(hooksDir).filter((f) => f.endsWith(".json"));
  const hooks = files.flatMap((f) => {
    const parsed = JSON.parse(readFileSync(path.join(hooksDir, f), "utf8")) as { version: string; hooks: Array<{ name: string; trigger: string; matcher?: string; action: { type: string; command?: string; timeout?: number } }> };
    expect(parsed.version).toBe("v1");
    return parsed.hooks;
  });

  it("defines at most 3 hook files and exactly the two planned hooks", () => {
    expect(files.length).toBeLessThanOrEqual(3);
    expect(hooks.map((h) => h.trigger).sort()).toEqual(["PostFileSave", "PostTaskExec"]);
  });

  it("restricts the file-save hook to the core directories of the workflow and application path (Phase 05 added flow and lab, Phase 06 app, insights and deploy)", () => {
    const save = hooks.find((h) => h.trigger === "PostFileSave")!;
    const re = new RegExp(save.matcher as string);
    expect(re.test("src/core/workflow/interpreter.ts")).toBe(true);
    expect(re.test("src\\core\\expression\\parser.ts")).toBe(true);
    expect(re.test("src/core/weavespec/validate.ts")).toBe(true);
    expect(re.test("D:\\SCHEMWEAVE\\src\\core\\workflow\\actions.ts")).toBe(true);
    expect(re.test("src/core/flow/engine.ts")).toBe(true);
    expect(re.test("src\\core\\lab\\simulate.ts")).toBe(true);
    expect(re.test("src/components/flow/FlowCanvas.tsx")).toBe(false);
    expect(re.test("src/core/app/resolve.ts")).toBe(true);
    expect(re.test("src\\core\\insights\\widgets.ts")).toBe(true);
    expect(re.test("src/core/deploy/preflight.ts")).toBe(true);
    // Phase 07 added WeaveSync and WeavePort.
    expect(re.test("src/core/sync/impact.ts")).toBe(true);
    expect(re.test("src\\core\\port\\bundle.ts")).toBe(true);
    expect(re.test("src/components/app/AppRuntime.tsx")).toBe(false);
    expect(re.test("src/storage/db.ts")).toBe(false);
    expect(re.test("src/core/registry/codes.ts")).toBe(false);
    expect(re.test("src/app/page.tsx")).toBe(false);
    expect(save.action).toMatchObject({ type: "command", command: "npm run test:core", timeout: 120 });
  });

  it("runs only the read-only quick validation after a task", () => {
    const task = hooks.find((h) => h.trigger === "PostTaskExec")!;
    expect(task.action).toMatchObject({ type: "command", command: "npm run validate:quick", timeout: 120 });
  });

  it("never triggers on every save or every prompt", () => {
    for (const h of hooks) {
      expect(h.trigger).not.toBe("UserPromptSubmit");
      if (h.trigger === "PostFileSave") expect(h.matcher).toBeTruthy();
    }
  });
});

describe("git ignore rules", () => {
  it("does not ignore steering, specs or hooks", () => {
    for (const p of [".kiro/steering/product.md", ".kiro/specs/schemweave-platform/tasks.md", ".kiro/hooks/workflow-core-validation.json"]) {
      let ignored = true;
      try {
        execFileSync("git", ["check-ignore", "-q", p], { cwd: root, stdio: "ignore" });
      } catch {
        ignored = false;
      }
      expect(ignored, p).toBe(false);
    }
  });
});
