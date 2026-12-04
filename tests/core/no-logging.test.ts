import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = path.resolve(__dirname, "..", "..", "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(full)) out.push(full);
  }
  return out;
}

/** The only module allowed to call fetch: it reads the synthetic demo documents the application itself ships under /demo/. */
const DEMO_READER = path.join("lib", "demos", "download.ts");

describe("no application logging of imported content", () => {
  it("contains no console output or network call in src", () => {
    const hits: string[] = [];
    for (const file of walk(src)) {
      const relative = path.relative(src, file);
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, i) => {
          if (/\bconsole\.(log|info|warn|error|debug|trace)\b/.test(line)) hits.push(`${relative}:${i + 1} console`);
          if (relative === DEMO_READER && /\bfetch\s*\(/.test(line)) return;
          if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bsendBeacon\b|new\s+WebSocket\b|new\s+EventSource\b/.test(line)) hits.push(`${relative}:${i + 1} network`);
        });
    }
    expect(hits).toEqual([]);
  });

  it("allows the demo reader one request, to a relative /demo/ path of this application and to nothing else", () => {
    const text = readFileSync(path.join(src, DEMO_READER), "utf8");
    const calls = text.split(/\r?\n/).filter((line) => /\bfetch\s*\(/.test(line));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.trim()).toBe("const response = await fetch(`/demo/${demoId}/${encodeURIComponent(fileName)}`);");
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/\b(method|body|headers)\b\s*:/);
  });

  it("limits audit event subject data to identifiers (the appendAuditEvent action takes only subjectId)", () => {
    const actions = readFileSync(path.join(src, "core", "workflow", "actions.ts"), "utf8");
    expect(actions).toMatch(/AppendAuditParams = z\.object\(\{\s*actionCode: z\.string\(\)\.min\(1\),\s*subjectId: z\.string\(\),\s*\}\)/);
  });
});
