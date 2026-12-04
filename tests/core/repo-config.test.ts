import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..", "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
};

function isIgnored(p: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", p], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

describe("repository configuration", () => {
  const all = { ...pkg.dependencies, ...pkg.devDependencies };

  it("pins every dependency to an exact version", () => {
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it("declares the required dependencies", () => {
    const required = [
      "next", "react", "react-dom", "tailwindcss", "@tailwindcss/postcss", "postcss", "lucide-react", "motion",
      "zod", "dexie", "@xyflow/react", "recharts", "next-themes", "class-variance-authority", "clsx", "tailwind-merge",
      "typescript", "@types/node", "@types/react", "@types/react-dom", "eslint", "eslint-config-next", "vitest",
      "@vitejs/plugin-react", "jsdom", "@testing-library/react", "@testing-library/dom", "fake-indexeddb",
      "fast-check", "@playwright/test", "@axe-core/playwright", "tsx", "shadcn",
    ];
    for (const name of required) expect(all[name], name).toBeDefined();
  });

  it("declares no Supabase package", () => {
    expect(Object.keys(all).filter((n) => n.startsWith("@supabase/"))).toEqual([]);
  });

  it("defines the required scripts", () => {
    for (const s of ["dev", "typecheck", "lint", "test", "test:e2e", "build", "start", "validate:quick", "validate:release"]) {
      expect(pkg.scripts[s], s).toBeTruthy();
    }
  });

  it("enables TypeScript strict mode", () => {
    const tsconfig = JSON.parse(readFileSync(path.join(root, "tsconfig.json"), "utf8")) as { compilerOptions: { strict: boolean } };
    expect(tsconfig.compilerOptions.strict).toBe(true);
  });

  it("ignores secrets and build output but not .env.example or .kiro", () => {
    for (const p of [".env", ".env.local", "node_modules", ".next", "coverage", "playwright-report", "test-results"]) {
      expect(isIgnored(p), p).toBe(true);
    }
    for (const p of [".env.example", ".kiro", ".kiro/steering/product.md", ".kiro/specs/x.md", ".kiro/hooks/x.json"]) {
      expect(isIgnored(p), p).toBe(false);
    }
  });

  it("documents every environment variable read by src exactly once", () => {
    const names = new Set<string>();
    for (const file of walk(path.join(root, "src")).filter((f) => /\.(ts|tsx)$/.test(f))) {
      for (const m of readFileSync(file, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1] as string);
    }
    const lines = readFileSync(path.join(root, ".env.example"), "utf8").split(/\r?\n/);
    for (const name of names) {
      const hits = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.startsWith(`${name}=`));
      expect(hits, name).toHaveLength(1);
      const above = lines[(hits[0] as { i: number }).i - 1] ?? "";
      expect(above.startsWith("#"), `${name} needs a comment line above it`).toBe(true);
    }
    const declared = lines.filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => l.split("=")[0] as string);
    expect(new Set(declared)).toEqual(names);
  });
});
