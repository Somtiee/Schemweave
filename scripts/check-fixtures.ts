import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { CODES } from "../src/core/registry/codes";
import type { ValidationIssue } from "../src/core/weavespec/validate";
import { scanContent } from "./lib/fixtureScan";

const root = path.resolve(__dirname, "..");

function listFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

export interface FixtureCheckOutcome {
  exitCode: 0 | 1;
  issues: ValidationIssue[];
}

/** Scans every file under `fixturesDir`. Never prints or returns a matched value. */
export function runFixtureCheck(fixturesDir = path.join(root, "fixtures")): FixtureCheckOutcome {
  const issues: ValidationIssue[] = [];
  let allowList: string[] = [];
  const allowPath = path.join(fixturesDir, "synthetic-allowlist.json");
  try {
    const parsed: unknown = JSON.parse(readFileSync(allowPath, "utf8"));
    if (Array.isArray(parsed)) allowList = parsed.filter((v): v is string => typeof v === "string");
  } catch {
    issues.push({ code: CODES.FIXTURE_UNREADABLE, severity: "error", path: allowPath, message: "the allow-list could not be read" });
  }
  let files: string[] = [];
  try {
    files = listFiles(fixturesDir);
  } catch {
    issues.push({ code: CODES.FIXTURE_UNREADABLE, severity: "error", path: fixturesDir, message: "the fixtures directory could not be read" });
  }
  for (const file of files) {
    if (file === allowPath) continue;
    let text: string;
    try {
      const buffer = readFileSync(file);
      if (buffer.includes(0)) throw new Error("binary");
      text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      issues.push({ code: CODES.FIXTURE_UNREADABLE, severity: "error", path: file, message: "the fixture file could not be read as UTF-8 text" });
      continue;
    }
    for (const m of scanContent(text, allowList)) {
      issues.push({
        code: CODES.UNALLOWED_REAL_DATA_PATTERN,
        severity: "error",
        path: `${path.relative(root, file)}:${m.line}`,
        message: `pattern category ${m.category}`,
      });
    }
  }
  return { exitCode: issues.length > 0 ? 1 : 0, issues };
}

function main(): number {
  const outcome = runFixtureCheck();
  for (const i of outcome.issues) console.error(`${i.code} ${i.path} ${i.message}`);
  if (outcome.exitCode === 0) console.log("Fixture scan passed: no unallowed real-data patterns.");
  return outcome.exitCode;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
