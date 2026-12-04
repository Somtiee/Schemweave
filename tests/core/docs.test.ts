import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODE_REGISTRY } from "../../src/core/registry/codes";
import { STATUS_REGISTRY } from "../../src/lib/status-registry.generated";

const root = path.resolve(__dirname, "..", "..");
const DOCS = [
  "PRODUCT_VISION", "PRODUCT_REQUIREMENTS", "ARCHITECTURE", "DATA_MODEL", "WEAVESPEC", "DESIGN_SYSTEM", "SECURITY_MODEL",
  "TESTING_STRATEGY", "DEPLOYMENT", "RESEARCH_REFERENCES", "IMPLEMENTATION_ROADMAP", "KIRO_USAGE", "FEATURE_MATRIX", "HANDOFF",
];
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

/** Level-1 headings outside fenced code blocks, and the body text after the first heading. */
function structure(markdown: string): { h1: string[]; body: string } {
  let fenced = false;
  const h1: string[] = [];
  const body: string[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (line.trim().startsWith("```")) {
      fenced = !fenced;
      body.push(line);
      continue;
    }
    if (!fenced && /^# /.test(line)) h1.push(line);
    else body.push(line);
  }
  return { h1, body: body.join("\n") };
}

const foundationTokens = (md: string) => {
  const out = new Map<string, string>();
  for (const m of md.matchAll(/`(--[a-z0-9-]+)`[\s|]*`([^`]+)`/g)) out.set(m[1] as string, m[2] as string);
  return out;
};

describe("planning documents", () => {
  it("has all 14 files in docs/", () => {
    for (const name of DOCS) expect(existsSync(path.join(root, "docs", `${name}.md`)), name).toBe(true);
  });

  it.each(DOCS)("%s has exactly one level-1 heading and at least 200 non-whitespace body characters", (name) => {
    const { h1, body } = structure(read(`docs/${name}.md`));
    expect(h1, name).toHaveLength(1);
    expect(body.replace(/\s/g, "").length, name).toBeGreaterThanOrEqual(200);
  });

  it("lists a research entry for every pinned dependency with an https URL and a valid date", () => {
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    const doc = read("docs/RESEARCH_REFERENCES.md");
    for (const [name, version] of Object.entries(all)) {
      const row = doc.split(/\r?\n/).find((l) => l.startsWith(`| ${name} |`));
      expect(row, name).toBeDefined();
      const cells = (row as string).split("|").map((c) => c.trim());
      expect(cells[2], name).toBe(version);
      expect(cells[3], name).toMatch(/^https:\/\//);
      expect(cells[4], name).toMatch(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
    }
    for (const url of doc.matchAll(/\|\s*(\S+)\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|/g)) expect(url[1]).toMatch(/^https:\/\//);
  });

  it("lists every Code_Registry code in WEAVESPEC.md", () => {
    const doc = read("docs/WEAVESPEC.md");
    for (const e of CODE_REGISTRY) expect(doc.includes(`\`${e.code}\``), e.code).toBe(true);
    for (const heading of ["Validation_Issue codes", "Syntax_Error codes", "Evaluation_Error codes", "Storage_Error codes", "Audit_Event action codes"]) {
      expect(doc, heading).toContain(heading);
    }
    expect(doc).toContain("1.0.0");
    expect(doc).toContain("0.9.0");
    expect(doc).toMatch(/or_expr\s+=/);
    // Phase 04: the grammar is implemented, so the heading no longer says Planned. It is generated from the pattern catalog.
    expect(doc).toMatch(/## Rule-pattern grammar\n/);
    expect(doc).not.toMatch(/Rule-pattern grammar \(Planned\)/);
  });

  it("keeps the design tokens identical in DESIGN_SYSTEM.md, the steering document and globals.css", () => {
    const a = foundationTokens(read("docs/DESIGN_SYSTEM.md"));
    const b = foundationTokens(read(".kiro/steering/design-system.md"));
    expect(a.size).toBeGreaterThan(30);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
    const css = read("src/app/globals.css");
    for (const [token, value] of a) {
      const m = new RegExp(`${token}:\\s*([^;]+);`).exec(css);
      expect(m?.[1]?.trim(), token).toBe(value);
    }
    const dark = (a.size > 0 ? [...a.keys()] : []).filter((t) => t.endsWith("-dark"));
    expect(dark.length).toBeGreaterThanOrEqual(9);
  });

  it("makes no claim of competition registration, eligibility or endorsement", () => {
    const claim = /\b(is|are|was|were|been|officially)\s+(officially\s+)?(registered|eligible|endorsed)\b|\bendorsed by\b|\bregistered (for|in|with) (the )?(kiroween|competition|contest)\b/i;
    for (const rel of ["docs/PRODUCT_VISION.md", "README.md"]) {
      expect(claim.test(read(rel)), rel).toBe(false);
    }
    expect(read("docs/PRODUCT_VISION.md")).toMatch(/no claim of registration, eligibility or endorsement/);
    expect(read("README.md")).toMatch(/independently of any competition/);
  });

  it("compares XState with the custom interpreter on at least three criteria and records decisions", () => {
    const doc = read("docs/ARCHITECTURE.md");
    expect(doc).toContain("XState");
    const rows = doc.split(/\r?\n/).filter((l) => /^\| .+ \| .+ \| .+ \|$/.test(l) && !l.includes("---") && !l.includes("Criterion"));
    expect(rows.filter((l) => /XState|custom|interpreter|Deterministic|Rollback|plain data|Dependency|Property/i.test(l)).length).toBeGreaterThanOrEqual(3);
    expect(doc).toMatch(/\*\*Decision:\*\*/);
    expect(doc).toMatch(/Content-Security-Policy/);
    expect(doc).toMatch(/release-validation\.md/);
  });

  it("covers persistence, cloud sync, multi-user and five threats in SECURITY_MODEL.md", () => {
    const doc = read("docs/SECURITY_MODEL.md");
    for (const h of ["Local browser persistence", "Optional Cloud_Sync", "Multi-user access", "Malicious documents", "Expression injection", "Cross-site scripting", "Local data tampering", "Loss of local data"]) {
      expect(doc, h).toContain(`## ${h}`.replace("## Malicious", "### Malicious").replace("## Expression", "### Expression").replace("## Cross", "### Cross").replace("## Local data", "### Local data").replace("## Loss", "### Loss"));
    }
    for (const w of ["Asset:", "Mitigations:"]) expect(doc).toContain(w);
  });

  it("describes the Vercel deployment as numbered steps with the owner and the live URL", () => {
    const doc = read("docs/DEPLOYMENT.md");
    expect(doc).toMatch(/^1\. /m);
    expect(doc).toMatch(/^6\. /m);
    expect(doc).toContain("https://schemweave.vercel.app/");
    expect(doc).toContain("next build");
    expect(doc).toMatch(/owner performs the deployment/);
  });

  it("starts KIRO_USAGE.md with the development-agent statement", () => {
    const first = read("docs/KIRO_USAGE.md").split(/\n## /)[1] ?? "";
    expect(first).toMatch(/Kiro is the development agent/);
    expect(first).toMatch(/No Platform runtime component calls Kiro or depends on it/);
  });

  it("labels every Foundation acceptance criterion in TESTING_STRATEGY.md", () => {
    const requirements = read(".kiro/specs/schemweave-platform/requirements.md").split(/\r?\n/);
    const expected: string[] = [];
    let req = 0;
    for (const line of requirements) {
      const h = /^### Requirement (\d+):/.exec(line);
      if (h) req = Number(h[1]);
      const c = /^(\d+)\. .*\[Foundation\]\s*$/.exec(line);
      if (c) expected.push(`${req}.${c[1]}`);
    }
    const doc = read("docs/TESTING_STRATEGY.md");
    const labels = new Map<string, { label: string; note: string }>();
    for (const line of doc.split(/\r?\n/)) {
      const cells = line.split("|").map((c) => c.trim());
      if (/^\d+\.\d+$/.test(cells[1] ?? "")) labels.set(cells[1] as string, { label: cells[3] as string, note: cells[4] as string });
    }
    expect(expected.length).toBeGreaterThan(150);
    for (const key of expected) {
      const entry = labels.get(key);
      expect(entry, key).toBeDefined();
      expect(["property test", "unit test", "integration test", "end-to-end test", "none"]).toContain(entry!.label);
      if (entry!.label === "none") {
        expect(entry!.note.length, key).toBeGreaterThanOrEqual(1);
        expect(entry!.note.length, key).toBeLessThanOrEqual(300);
      }
    }
    expect(doc).toMatch(/Operating system/);
    expect(doc).toMatch(/CPU class/);
    expect(doc).toMatch(/Browser/);
    expect(doc).toMatch(/Node\.js \| v\d+/);
  });

  it("keeps README module statuses equal to the Feature_Matrix", () => {
    const readme = read("README.md");
    for (const name of ["WeaveFusion", "WeaveSchema", "WeaveFlow", "WeaveStudio", "WeaveLab", "WeaveSync", "WeaveInsights", "WeaveDeploy"]) {
      const m = new RegExp(`^- ${name}: (\\S+)$`, "m").exec(readme);
      expect(m?.[1], name).toBe(STATUS_REGISTRY.byModule[name]?.[0]?.status);
    }
  });

  it("does not describe planned or in-progress modules as working in README or the vision", () => {
    for (const rel of ["README.md", "docs/PRODUCT_VISION.md"]) {
      const text = read(rel);
      for (const row of STATUS_REGISTRY.rows.filter((r) => r.status === "planned")) {
        const line = text.split(/\r?\n/).find((l) => l.includes(`${row.module} is working`) || l.includes(`${row.module} works`));
        expect(line, `${rel} ${row.module}`).toBeUndefined();
      }
    }
  });
});
