import { readFileSync } from "node:fs";
import path from "node:path";
import { checkKiroUsage } from "./lib/kiroUsage";

const root = path.resolve(__dirname, "..");

/** Read-only: never modifies docs/KIRO_USAGE.md. Exit code 1 when any entry cannot be verified. */
function main(): number {
  const file = path.join(root, "docs", "KIRO_USAGE.md");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    console.error("KIRO_USAGE_UNVERIFIED_ENTRY docs/KIRO_USAGE.md could not be read");
    return 1;
  }
  const issues = checkKiroUsage(text, root);
  for (const i of issues) console.error(`${i.code} ${i.path} ${i.message}`);
  if (issues.length === 0) console.log("Kiro usage check passed.");
  return issues.length > 0 ? 1 : 0;
}

if (typeof require !== "undefined" && require.main === module) process.exit(main());
