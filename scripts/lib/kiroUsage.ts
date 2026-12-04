import { existsSync } from "node:fs";
import path from "node:path";
import { CODES } from "../../src/core/registry/codes";
import type { ValidationIssue } from "../../src/core/weavespec/validate";

const ENTRY = /^- \*\*(.+?)\*\* \| (\S+) \| (.+)$/;

function isCalendarDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (dim[month - 1] ?? 0);
}

/**
 * Entry format: `- **<feature>** | <YYYY-MM-DD> | <repo-relative path>[, <path>]`.
 * Any line starting with `- **` is an entry. Reports one issue per unverifiable entry.
 */
export function checkKiroUsage(markdown: string, repoRoot: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  markdown.split(/\r?\n/).forEach((line, index) => {
    if (!line.startsWith("- **")) return;
    const where = `docs/KIRO_USAGE.md:${index + 1}`;
    const bad = (message: string) =>
      issues.push({ code: CODES.KIRO_USAGE_UNVERIFIED_ENTRY, severity: "error", path: where, message });
    const m = ENTRY.exec(line);
    if (!m) {
      bad("entry does not match '- **<feature>** | <YYYY-MM-DD> | <path>[, <path>]'");
      return;
    }
    const [, , date, paths] = m as unknown as [string, string, string, string];
    if (!isCalendarDate(date)) bad(`"${date}" is not a valid calendar date`);
    const list = paths.split(",").map((p) => p.trim()).filter(Boolean);
    if (list.length === 0) bad("entry names no artifact path");
    for (const p of list) {
      const resolved = path.resolve(repoRoot, p);
      if (path.isAbsolute(p) || !resolved.startsWith(path.resolve(repoRoot)) || !existsSync(resolved)) {
        bad(`artifact path "${p}" does not exist in the repository`);
      }
    }
  });
  return issues;
}
