import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(__dirname, "..");

type Label = "property test" | "unit test" | "integration test" | "end-to-end test" | "none";

interface Entry {
  label: Label;
  evidence: string;
  reason?: string;
}

const P = (label: Label, evidence: string, reason?: string): Entry => ({ label, evidence, ...(reason ? { reason } : {}) });

// Per-requirement default (used when a criterion has no override).
const DEFAULTS: Record<number, Entry> = {
  1: P("unit test", "tests/core/weavespec/schema.test.ts"),
  2: P("unit test", "tests/core/registry/codes/*.test.ts"),
  3: P("unit test", "tests/core/weavespec/serialize.test.ts, tests/core/weavespec/parse.test.ts"),
  4: P("unit test", "tests/core/registry/codes/migration-failed.test.ts, spec-migrated.test.ts"),
  5: P("unit test", "tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts"),
  6: P("unit test", "tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts"),
  7: P("unit test", "tests/ui/untrusted-text.test.tsx"),
  8: P("integration test", "tests/storage/store.test.ts, tests/storage/codes/*.test.ts"),
  9: P("unit test", "tests/ui/not-available.test.tsx, tests/ui/storage-indicator.test.tsx"),
  10: P("integration test", "tests/storage/store.test.ts"),
  11: P("unit test", "tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx"),
  12: P("unit test", "tests/ui/theme-toggle.test.tsx, tests/ui/contrast.test.ts"),
  13: P("unit test", "tests/ui/landing.test.tsx"),
  14: P("property test", "tests/core/fusion/p22-importer-contract.prop.test.ts"),
  15: P("unit test", "tests/core/weavespec/schema.test.ts"),
  16: P("unit test", "tests/core/docs.test.ts"),
  17: P("unit test", "tests/core/workflow/interpreter.test.ts, tests/core/registry/codes/*.test.ts"),
  18: P("unit test", "tests/core/weavespec/schema.test.ts"),
  19: P("unit test", "tests/core/weavespec/schema.test.ts"),
  21: P("unit test", "tests/ui/landing.test.tsx"),
  22: P("integration test", "tests/storage/store.test.ts"),
  36: P("none", "n/a", "No Foundation behavior is built for the optional semantic extension. Only the boundary statement is documented."),
  20: P("property test", "tests/core/weavespec/p28-content-hash.prop.test.ts"),
  23: P("unit test", "tests/core/weavespec/schema.test.ts"),
  24: P("property test", "tests/core/guard/p29-analyzer-contract.prop.test.ts"),
  25: P("unit test", "tests/core/port/port.test.ts, tests/storage/store.test.ts"),
  26: P("unit test", "tests/scripts/codes/unallowed-real-data-pattern.test.ts"),
  27: P("unit test", "tests/core/repo-config.test.ts"),
  28: P("unit test", "tests/core/repo-config.test.ts"),
  29: P("unit test", "tests/core/registry/coverage.test.ts"),
  30: P("unit test", "tests/core/kiro-config.test.ts"),
  31: P("unit test", "tests/core/kiro-config.test.ts"),
  32: P("unit test", "tests/scripts/codes/kiro-usage-unverified-entry.test.ts"),
  33: P("unit test", "tests/core/docs.test.ts"),
  34: P("unit test", "tests/scripts/feature-matrix.test.ts"),
  35: P("unit test", "tests/scripts/secret-scan.test.ts"),
  37: P("unit test", "tests/core/docs.test.ts"),
  38: P("none", "docs/HANDOFF.md", "A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code."),
};

const OVERRIDES: Record<string, Entry> = {
  "1.2": P("property test", "tests/core/weavespec/p01-spec-version.prop.test.ts"),
  "1.3": P("property test", "tests/core/weavespec/p02-id-stability.prop.test.ts"),
  "1.7": P("none", "n/a", "An architectural rule (all modules go through WeaveSpec). It is a code-review constraint with no single observable behavior."),
  "1.9": P("property test", "tests/storage/p16-p17-draft.prop.test.ts"),
  "2.9": P("property test", "tests/core/weavespec/p03-validator-determinism.prop.test.ts"),
  "3.4": P("property test", "tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts"),
  "3.5": P("property test", "tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts"),
  "3.7": P("property test", "tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts"),
  "4.1": P("property test", "tests/core/weavespec/p07-p08-migration.prop.test.ts"),
  "4.3": P("property test", "tests/core/weavespec/p07-p08-migration.prop.test.ts"),
  "4.4": P("property test", "tests/core/weavespec/p07-p08-migration.prop.test.ts"),
  "5.2": P("property test", "tests/core/expression/p09-p10-parser.prop.test.ts"),
  "5.3": P("unit test", "tests/core/no-dynamic-code.test.ts"),
  "5.8": P("property test", "tests/core/expression/p09-p10-parser.prop.test.ts"),
  "5.10": P("property test", "tests/core/expression/p09-p10-parser.prop.test.ts"),
  "6.2": P("property test", "tests/core/expression/p11-p14-evaluator.prop.test.ts"),
  "6.5": P("property test", "tests/core/expression/p11-p14-evaluator.prop.test.ts"),
  "6.7": P("property test", "tests/core/expression/p11-p14-evaluator.prop.test.ts"),
  "6.8": P("property test", "tests/core/expression/p11-p14-evaluator.prop.test.ts"),
  "7.1": P("none", "n/a", "No importer exists in the Foundation phase, so there is no macro-capable content path to test yet. The rule is enforced later when importers are built."),
  "7.3": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "7.6": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "7.7": P("unit test", "tests/ui/untrusted-text.test.tsx"),
  "8.3": P("property test", "tests/storage/p15-atomic-batch.prop.test.ts"),
  "8.8": P("property test", "tests/storage/p16-p17-draft.prop.test.ts"),
  "8.9": P("property test", "tests/storage/p16-p17-draft.prop.test.ts"),
  "9.4": P("none", "n/a", "An absence rule. No sign-in form, identity display or sharing link exists in src/app, which a reviewer confirms by inspection."),
  "9.5": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "10.4": P("property test", "tests/storage/p19-p20-separation.prop.test.ts"),
  "10.5": P("property test", "tests/storage/p19-p20-separation.prop.test.ts"),
  "10.6": P("property test", "tests/storage/p18-version-numbering.prop.test.ts"),
  "10.7": P("property test", "tests/storage/p19-p20-separation.prop.test.ts"),
  "11.1": P("unit test", "tests/core/repo-config.test.ts"),
  "11.2": P("end-to-end test", "tests/e2e/viewport-overflow.spec.ts"),
  "11.4": P("end-to-end test", "tests/e2e/viewport-overflow.spec.ts"),
  "11.9": P("end-to-end test", "tests/e2e/shell-behavior.spec.ts"),
  "12.2": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "12.3": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "12.4": P("end-to-end test", "tests/e2e/viewport-overflow.spec.ts"),
  "12.5": P("end-to-end test", "tests/e2e/shell-behavior.spec.ts"),
  "12.6": P("unit test", "tests/core/docs.test.ts"),
  "12.7": P("unit test", "tests/ui/contrast.test.ts"),
  "12.8": P("end-to-end test", "tests/e2e/shell-behavior.spec.ts"),
  "12.9": P("end-to-end test", "tests/e2e/shell-behavior.spec.ts"),
  "12.11": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "12.12": P("end-to-end test", "tests/e2e/shell-behavior.spec.ts"),
  "13.1": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "13.7": P("property test", "tests/scripts/p21-displayed-status.prop.test.ts"),
  "13.8": P("property test", "tests/scripts/p21-displayed-status.prop.test.ts"),
  "17.3": P("property test", "tests/core/workflow/p23-p27-interpreter.prop.test.ts"),
  "17.6": P("property test", "tests/core/workflow/p23-p27-interpreter.prop.test.ts"),
  "17.8": P("property test", "tests/core/workflow/p23-p27-interpreter.prop.test.ts"),
  "17.9": P("property test", "tests/core/workflow/p23-p27-interpreter.prop.test.ts"),
  "17.12": P("property test", "tests/core/workflow/p23-p27-interpreter.prop.test.ts"),
  "17.4": P("unit test", "scripts/bench.ts (reported timing, not gated) and tests/core/workflow/interpreter.test.ts"),
  "25.1": P("property test", "tests/core/port/p30-p32-port.prop.test.ts"),
  "25.3": P("property test", "tests/core/port/p30-p32-port.prop.test.ts"),
  "25.4": P("property test", "tests/core/port/p30-p32-port.prop.test.ts"),
  "25.9": P("property test", "tests/core/port/p30-p32-port.prop.test.ts"),
  "26.1": P("unit test", "tests/core/docs.test.ts"),
  "26.2": P("unit test", "tests/scripts/codes/unallowed-real-data-pattern.test.ts"),
  "26.5": P("property test", "tests/scripts/p33-fixture-scanner.prop.test.ts"),
  "26.6": P("property test", "tests/scripts/p33-fixture-scanner.prop.test.ts"),
  "27.1": P("none", "npm run build", "A packaging rule. It is met by the single package.json and one successful `next build`, which the validation run records."),
  "27.5": P("unit test", "tests/core/docs.test.ts"),
  "27.8": P("none", "npm run build", "Checked by running `npm run build` with no environment variable set, recorded in the execution log, not by a test."),
  "27.9": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "27.10": P("none", "npm ci", "Checked by running `npm ci` on the lockfile, recorded in the execution log. It is a command, not a test."),
  "28.2": P("none", "npm run typecheck", "Checked by running the command, recorded in the execution log."),
  "28.3": P("none", "npm run lint", "Checked by running the command, recorded in the execution log."),
  "28.4": P("none", "npm run build", "Checked by running the command, recorded in the execution log."),
  "28.7": P("none", "git status", "A repository-state rule. It is checked with git commands whose output is recorded in docs/HANDOFF.md."),
  "28.8": P("unit test", "tests/core/kiro-config.test.ts"),
  "28.9": P("unit test", "tests/core/lint-boundary.test.ts"),
  "28.10": P("none", "npm run test, npm run test:e2e", "Checked by running the commands, recorded in the execution log."),
  "28.11": P("none", "execution log", "A reporting rule for failed commands. It is met by the execution log and the handoff, not by a test."),
  "28.12": P("unit test", "tests/core/lint-boundary.test.ts"),
  "29.1": P("unit test", "tests/core/property-coverage.test.ts"),
  "29.2": P("unit test", "tests/core/property-coverage.test.ts"),
  "29.4": P("end-to-end test", "tests/e2e/landing-theme-planned.spec.ts"),
  "29.5": P("unit test", "tests/core/docs.test.ts"),
  "29.6": P("none", "docs/HANDOFF.md", "A reporting rule for the handoff document, met by reading it against the execution log."),
  "29.7": P("none", "npm run test", "Checked by running the command, recorded in the execution log."),
  "29.8": P("none", "npm run test", "Vitest's own exit code behavior. Not re-tested here."),
  "29.12": P("unit test", "tests/core/docs.test.ts"),
  "31.2": P("none", "n/a", "Hook timeout and failure reporting are Kiro IDE behavior. They cannot be exercised from the repository."),
  "31.3": P("none", "n/a", "Kiro offers no on-demand trigger for new hooks. The substitute is the manual steering file and `npm run validate:release`."),
  "31.4": P("none", "n/a", "Reporting behavior of the manual steering instruction. It is part of the Kiro agent, not repository code."),
  "32.1": P("unit test", "tests/core/docs.test.ts"),
  "35.1": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "35.3": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "35.4": P("end-to-end test", "tests/e2e/headers.spec.ts"),
  "35.5": P("none", "npm audit", "Checked by running `npm audit` at phase completion, recorded in the execution log."),
  "35.6": P("unit test", "tests/core/docs.test.ts"),
  "35.7": P("unit test", "tests/core/no-logging.test.ts"),
  "38.4": P("none", "git status", "Checked by listing created files from git status in docs/HANDOFF.md."),
};

const requirements = readFileSync(path.join(root, ".kiro", "specs", "schemweave-platform", "requirements.md"), "utf8").split(/\r?\n/);
const rows: string[] = [];
let req = 0;
let count = 0;
const tally: Record<string, number> = {};
for (const line of requirements) {
  const h = /^### Requirement (\d+):/.exec(line);
  if (h) {
    req = Number(h[1]);
    continue;
  }
  const c = /^(\d+)\. (.*)\[Foundation\]\s*$/.exec(line);
  if (!c) continue;
  const key = `${req}.${c[1]}`;
  const entry = OVERRIDES[key] ?? DEFAULTS[req];
  if (!entry) throw new Error(`no label for ${key}`);
  const summary = (c[2] as string).replace(/[|`]/g, "").replace(/\s+/g, " ").trim().slice(0, 70);
  const note = entry.label === "none" ? entry.reason : entry.evidence;
  if (entry.label === "none" && (!entry.reason || entry.reason.length < 1 || entry.reason.length > 300)) throw new Error(`bad reason for ${key}`);
  rows.push(`| ${key} | ${summary}… | ${entry.label} | ${note} |`);
  tally[entry.label] = (tally[entry.label] ?? 0) + 1;
  count++;
}

const cpu = os.cpus()[0]?.model ?? "unknown";
const doc = `# Testing strategy

## Approach

Pure logic is tested with unit tests and fast-check property tests. Storage is tested with Vitest against fake-indexeddb. The UI is tested with Vitest and jsdom plus Playwright against the production build. Repository checks (feature matrix, fixtures, secrets, Kiro usage) are tested through their library functions and by running the scripts.

Vitest has three projects: \`core\` (node, \`tests/core\` and \`tests/scripts\`), \`storage\` (node with fake-indexeddb, \`tests/storage\`) and \`ui\` (jsdom, \`tests/ui\`). Playwright runs \`tests/e2e\` in Chromium. Property tests import \`tests/support/fc-config.ts\`, which sets at least 100 runs. Every Foundation Code_Registry entry is exercised by a test that calls \`expectCoverage\`, and \`tests/core/registry/coverage.test.ts\` fails with the list of uncovered pairs.

Commands: \`npm run test\` (all Vitest projects, one run), \`npm run test:core\`, \`npm run test:e2e\`, \`npm run bench\` (reports timings, never gates).

## Reference environment

The environment used for the recorded runs and for the Performance_Targets:

| Item | Value |
|---|---|
| Operating system | ${os.type()} ${os.release()} (${os.platform()}, ${os.arch()}) |
| CPU class | ${cpu}, ${os.cpus().length} logical cores |
| Browser | Chromium installed by \`npx playwright install chromium\` (Playwright 1.65.1) |
| Node.js | ${process.version} |
| npm | 11.4.1 |

Performance targets are reported by \`npm run bench\` into \`docs/bench-results.json\`. They are measurements on this machine, not gates.

## Foundation criteria and how each is checked

One row for each acceptance criterion tagged [Foundation], by requirement and criterion number. A label of \`none\` carries the reason. Other labels name the test files that check it. Some criteria are labeled with the strongest check that applies; a criterion with a property test also has unit tests.

| Criterion | Summary | Label | Evidence or reason |
|---|---|---|---|
${rows.join("\n")}

Totals (${count} criteria): ${Object.entries(tally)
  .sort()
  .map(([k, v]) => `${v} ${k}`)
  .join(", ")}.
`;

writeFileSync(path.join(root, "docs", "TESTING_STRATEGY.md"), doc, "utf8");
console.log(`Wrote docs/TESTING_STRATEGY.md (${count} Foundation criteria)`);
