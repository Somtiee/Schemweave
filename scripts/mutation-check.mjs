// Applies one deliberate defect to a source file, runs one test file, and restores the source. Used to prove that a
// test can fail. Usage: node scripts/mutation-check.mjs <config.json>
// config: { "file": "...", "find": "...", "replace": "...", "test": "...", "out": "..." }
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const config = JSON.parse(readFileSync(process.argv[2], "utf8"));
const original = readFileSync(config.file, "utf8");
if (!original.includes(config.find)) {
  writeFileSync(config.out, "TARGET NOT FOUND\n");
  process.exit(2);
}
let summary = "";
try {
  writeFileSync(config.file, original.replace(config.find, config.replace));
  const run = spawnSync("npx", ["vitest", "run", "--project", "core", config.test], { encoding: "utf8", shell: true });
  const text = `${run.stdout}\n${run.stderr}`;
  const lines = text.split("\n").filter((l) => /Tests |Test Files/.test(l)).map((l) => l.trim());
  summary = `MUTANT_EXIT=${run.status} :: ${lines.join(" | ")}`;
} finally {
  writeFileSync(config.file, original);
}
writeFileSync(config.out, `${summary}\n`);
