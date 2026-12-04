# Testing strategy

## Approach

Pure logic is tested with unit tests and fast-check property tests. Storage is tested with Vitest against fake-indexeddb. The UI is tested with Vitest and jsdom plus Playwright against the production build. Repository checks (feature matrix, fixtures, secrets, Kiro usage) are tested through their library functions and by running the scripts.

Vitest has three projects: `core` (node, `tests/core` and `tests/scripts`), `storage` (node with fake-indexeddb, `tests/storage`) and `ui` (jsdom, `tests/ui`). Playwright runs `tests/e2e` in Chromium. Property tests import `tests/support/fc-config.ts`, which sets at least 100 runs. Every Foundation Code_Registry entry is exercised by a test that calls `expectCoverage`, and `tests/core/registry/coverage.test.ts` fails with the list of uncovered pairs.

Commands: `npm run test` (all Vitest projects, one run), `npm run test:core`, `npm run test:e2e`, `npm run bench` (reports timings, never gates).

## Reference environment

The environment used for the recorded runs and for the Performance_Targets:

| Item | Value |
|---|---|
| Operating system | Windows_NT 10.0.22000 (win32, x64) |
| CPU class | Intel(R) Core(TM) i7-6600U CPU @ 2.60GHz, 4 logical cores |
| Browser | Chromium installed by `npx playwright install chromium` (Playwright 1.65.1) |
| Node.js | v25.3.0 |
| npm | 11.4.1 |

Performance targets are reported by `npm run bench` into `docs/bench-results.json`. They are measurements on this machine, not gates.

## Foundation criteria and how each is checked

One row for each acceptance criterion tagged [Foundation], by requirement and criterion number. A label of `none` carries the reason. Other labels name the test files that check it. Some criteria are labeled with the strongest check that applies; a criterion with a property test also has unit tests.

| Criterion | Summary | Label | Evidence or reason |
|---|---|---|---|
| 1.1 | THE WeaveSpec SHALL represent workspace metadata, Imported_Documents, … | unit test | tests/core/weavespec/schema.test.ts |
| 1.2 | THE WeaveSpec_Document SHALL carry exactly one specVersion field whose… | property test | tests/core/weavespec/p01-spec-version.prop.test.ts |
| 1.3 | THE WeaveSpec SHALL assign every element an identifier that is a non-e… | property test | tests/core/weavespec/p02-id-stability.prop.test.ts |
| 1.4 | THE WeaveSpec SHALL define every Field with exactly one Field_Type.… | unit test | tests/core/weavespec/schema.test.ts |
| 1.5 | THE WeaveSpec SHALL record each Business_Rule status as exactly one of… | unit test | tests/core/weavespec/schema.test.ts |
| 1.6 | THE WeaveSpec SHALL define each Zod schema in a single source module f… | unit test | tests/core/weavespec/schema.test.ts |
| 1.7 | THE Platform SHALL read and write application structure only through W… | none | An architectural rule (all modules go through WeaveSpec). It is a code-review constraint with no single observable behavior. |
| 1.8 | WHEN a WeaveSpec_Document is loaded or saved, THE Platform SHALL valid… | unit test | tests/core/weavespec/schema.test.ts |
| 1.9 | IF the WeaveSpec_Validator returns at least one error Validation_Issue… | property test | tests/storage/p16-p17-draft.prop.test.ts |
| 2.1 | WHEN a WeaveSpec_Document is submitted, THE WeaveSpec_Validator SHALL … | unit test | tests/core/registry/codes/*.test.ts |
| 2.2 | IF an element identifier appears more than once in a WeaveSpec_Documen… | unit test | tests/core/registry/codes/*.test.ts |
| 2.3 | IF a Foreign_Key, Relationship, Transition, Form_Definition, Table_Def… | unit test | tests/core/registry/codes/*.test.ts |
| 2.4 | IF an Entity has zero Primary_Key Fields, THEN THE WeaveSpec_Validator… | unit test | tests/core/registry/codes/*.test.ts |
| 2.5 | IF a Workflow has zero initial states or more than one initial state, … | unit test | tests/core/registry/codes/*.test.ts |
| 2.6 | IF the Expression_Parser returns a syntax error or a limit-exceeded er… | unit test | tests/core/registry/codes/*.test.ts |
| 2.7 | IF an Approved_Rule has zero Source_References and no recorded manual-… | unit test | tests/core/registry/codes/*.test.ts |
| 2.8 | IF a Transition names an action that is absent from the Approved_Actio… | unit test | tests/core/registry/codes/*.test.ts |
| 2.9 | THE WeaveSpec_Validator SHALL produce identical Validation_Issues in i… | property test | tests/core/weavespec/p03-validator-determinism.prop.test.ts |
| 2.10 | IF a submitted value does not satisfy the WeaveSpec Zod schemas, inclu… | unit test | tests/core/registry/codes/*.test.ts |
| 3.1 | WHEN text is provided that is valid JSON, satisfies the WeaveSpec sche… | unit test | tests/core/weavespec/serialize.test.ts, tests/core/weavespec/parse.test.ts |
| 3.2 | IF the provided text is empty or is not valid JSON, THEN THE WeaveSpec… | unit test | tests/core/weavespec/serialize.test.ts, tests/core/weavespec/parse.test.ts |
| 3.3 | THE WeaveSpec_Serializer SHALL emit canonical JSON text in which objec… | unit test | tests/core/weavespec/serialize.test.ts, tests/core/weavespec/parse.test.ts |
| 3.4 | FOR ALL valid WeaveSpec_Documents, parsing the text t, serializing the… | property test | tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts |
| 3.5 | FOR ALL valid WeaveSpec_Documents d, serializing the document that res… | property test | tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts |
| 3.6 | IF the provided text is valid JSON but does not satisfy the WeaveSpec … | unit test | tests/core/weavespec/serialize.test.ts, tests/core/weavespec/parse.test.ts |
| 3.7 | FOR ALL pairs of JSON texts that parse to valid WeaveSpec_Documents an… | property test | tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts |
| 4.1 | WHEN a WeaveSpec_Document is loaded whose specVersion is lower than th… | property test | tests/core/weavespec/p07-p08-migration.prop.test.ts |
| 4.2 | IF a WeaveSpec_Document carries a specVersion higher than the current … | unit test | tests/core/registry/codes/migration-failed.test.ts, spec-migrated.test.ts |
| 4.3 | WHEN a migration that applied at least one step completes, THE WeaveSp… | property test | tests/core/weavespec/p07-p08-migration.prop.test.ts |
| 4.4 | FOR ALL valid WeaveSpec_Documents at the current specVersion, THE Weav… | property test | tests/core/weavespec/p07-p08-migration.prop.test.ts |
| 4.5 | IF a migration step raises an error or the migrated document contains … | unit test | tests/core/registry/codes/migration-failed.test.ts, spec-migrated.test.ts |
| 4.6 | IF a WeaveSpec_Document carries a specVersion lower than the lowest su… | unit test | tests/core/registry/codes/migration-failed.test.ts, spec-migrated.test.ts |
| 4.7 | IF a WeaveSpec_Document has a missing specVersion or a specVersion tha… | unit test | tests/core/registry/codes/migration-failed.test.ts, spec-migrated.test.ts |
| 5.1 | THE Expression_Language SHALL support the following elements.… | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.2 | WHEN expression text is provided, THE Expression_Parser SHALL return e… | property test | tests/core/expression/p09-p10-parser.prop.test.ts |
| 5.3 | THE Expression_Parser SHALL accept only the Expression_Language gramma… | unit test | tests/core/no-dynamic-code.test.ts |
| 5.4 | IF expression text contains any of the following, THEN THE Expression_… | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.5 | IF expression text is empty or contains only whitespace, THEN THE Expr… | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.6 | IF expression text exceeds 2,000 characters, THEN THE Expression_Parse… | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.7 | THE Expression_Printer SHALL convert any valid AST to canonical expres… | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.8 | FOR ALL valid ASTs, parsing the printed text SHALL produce an AST equa… | property test | tests/core/expression/p09-p10-parser.prop.test.ts |
| 5.9 | IF the AST built from expression text would have a depth greater than … | unit test | tests/core/registry/codes/syntax-error.test.ts, limit-exceeded.test.ts |
| 5.10 | THE Expression_Parser SHALL apply the following operator precedence, f… | property test | tests/core/expression/p09-p10-parser.prop.test.ts |
| 6.1 | WHEN an AST and a data context are provided, THE Expression_Evaluator … | unit test | tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts |
| 6.2 | THE Expression_Evaluator SHALL produce no side effects, SHALL not modi… | property test | tests/core/expression/p11-p14-evaluator.prop.test.ts |
| 6.3 | WHEN an expression references now, THE Expression_Evaluator SHALL use … | unit test | tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts |
| 6.4 | IF an evaluation exceeds 10,000 evaluation steps, where one evaluation… | unit test | tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts |
| 6.5 | IF an arithmetic operator receives an operand that is not a number, a … | property test | tests/core/expression/p11-p14-evaluator.prop.test.ts |
| 6.6 | IF an expression references a field, including now, that is absent fro… | unit test | tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts |
| 6.7 | FOR ALL ASTs and data contexts, evaluating the same inputs twice SHALL… | property test | tests/core/expression/p11-p14-evaluator.prop.test.ts |
| 6.8 | FOR ALL Expression_Language boolean expressions e and data contexts fo… | property test | tests/core/expression/p11-p14-evaluator.prop.test.ts |
| 6.9 | IF a division or modulo operator receives a divisor equal to zero, THE… | unit test | tests/core/registry/codes/type-mismatch.test.ts, unknown-field.test.ts |
| 7.1 | THE Platform SHALL treat all content of Imported_Documents as data and… | none | No importer exists in the Foundation phase, so there is no macro-capable content path to test yet. The rule is enforced later when importers are built. |
| 7.2 | WHEN imported text is displayed, THE App_Shell SHALL show the characte… | unit test | tests/ui/untrusted-text.test.tsx |
| 7.3 | WHILE Cloud_Sync is disabled, THE Platform SHALL send no network reque… | end-to-end test | tests/e2e/headers.spec.ts |
| 7.6 | WHEN the Platform serves a production HTML response, THE Platform SHAL… | end-to-end test | tests/e2e/headers.spec.ts |
| 7.7 | THE Platform SHALL make no network request to any URL found in an Impo… | unit test | tests/ui/untrusted-text.test.tsx |
| 8.1 | THE Local_Store SHALL persist Workspaces, Projects, WeaveSpec_Document… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.2 | WHEN a WeaveSpec_Document is saved, THE Local_Store SHALL validate the… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.3 | WHEN a write of one or more records is requested, THE Local_Store SHAL… | property test | tests/storage/p15-atomic-batch.prop.test.ts |
| 8.4 | IF the browser denies IndexedDB access, THEN THE Local_Store SHALL ret… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.5 | IF the storage quota is exhausted during a write, THEN THE Local_Store… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.6 | THE Local_Store SHALL record the schema version as a positive integer … | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.7 | THE Local_Store SHALL store Simulation_Records, Operational_Records an… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.8 | FOR ALL valid WeaveSpec_Documents, saving then loading from the Local_… | property test | tests/storage/p16-p17-draft.prop.test.ts |
| 8.9 | IF a WeaveSpec_Document save is requested and the WeaveSpec_Validator … | property test | tests/storage/p16-p17-draft.prop.test.ts |
| 8.10 | IF the stored schema version is higher than the schema version the app… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 8.11 | IF a write transaction aborts for a reason other than access denial or… | integration test | tests/storage/store.test.ts, tests/storage/codes/*.test.ts |
| 9.1 | WHILE Cloud_Sync is disabled, THE App_Shell SHALL display, on every ro… | unit test | tests/ui/not-available.test.tsx, tests/ui/storage-indicator.test.tsx |
| 9.2 | THE Platform SHALL ship with Cloud_Sync disabled and not implemented.… | unit test | tests/ui/not-available.test.tsx, tests/ui/storage-indicator.test.tsx |
| 9.3 | WHILE Cloud_Sync is not implemented, THE App_Shell SHALL label every i… | unit test | tests/ui/not-available.test.tsx, tests/ui/storage-indicator.test.tsx |
| 9.4 | THE Platform SHALL not render any sign-in form, signed-in user identit… | none | An absence rule. No sign-in form, identity display or sharing link exists in src/app, which a reviewer confirms by inspection. |
| 9.5 | WHEN a route is requested for a feature whose Implementation_Status in… | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 10.1 | THE Platform SHALL store exactly one Draft_Configuration per Project, … | integration test | tests/storage/store.test.ts |
| 10.2 | WHEN a Published_Version is created, THE Local_Store SHALL store the c… | integration test | tests/storage/store.test.ts |
| 10.3 | IF an update, overwrite or delete targets an existing Published_Versio… | integration test | tests/storage/store.test.ts |
| 10.4 | WHEN Simulation_Records are written to the Local_Store, THE Local_Stor… | property test | tests/storage/p19-p20-separation.prop.test.ts |
| 10.5 | WHEN a request to delete Simulation_Records is received by the Local_S… | property test | tests/storage/p19-p20-separation.prop.test.ts |
| 10.6 | WHEN a Published_Version is created, THE Local_Store SHALL assign it a… | property test | tests/storage/p18-version-numbering.prop.test.ts |
| 10.7 | WHEN the Draft_Configuration is edited or saved after a Published_Vers… | property test | tests/storage/p19-p20-separation.prop.test.ts |
| 10.8 | IF the Local_Store fails to complete the creation of a Published_Versi… | integration test | tests/storage/store.test.ts |
| 11.1 | THE App_Shell SHALL be a Next.js App Router application written in Typ… | unit test | tests/core/repo-config.test.ts |
| 11.2 | THE App_Shell SHALL provide exactly one route for each of the followin… | end-to-end test | tests/e2e/viewport-overflow.spec.ts |
| 11.3 | WHEN a route is requested whose feature Implementation_Status in the F… | unit test | tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx |
| 11.4 | IF a requested path does not match any of the 22 routes, THEN THE App_… | end-to-end test | tests/e2e/viewport-overflow.spec.ts |
| 11.5 | IF an unhandled error is thrown while rendering a route, THEN THE App_… | unit test | tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx |
| 11.6 | THE App_Shell SHALL provide primary navigation containing 11 entries, … | unit test | tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx |
| 11.7 | WHEN a user activates the retry control of the error boundary, THE App… | unit test | tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx |
| 11.8 | WHEN a route is requested whose feature Implementation_Status in the F… | unit test | tests/ui/workspace-shell.test.tsx, tests/ui/error-boundary.test.tsx |
| 11.9 | WHEN a user activates a primary navigation entry, THE App_Shell SHALL … | end-to-end test | tests/e2e/shell-behavior.spec.ts |
| 12.1 | THE App_Shell SHALL provide a theme control with exactly three options… | unit test | tests/ui/theme-toggle.test.tsx, tests/ui/contrast.test.ts |
| 12.2 | WHEN a user selects a theme option, THE App_Shell SHALL apply the them… | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 12.3 | WHEN the page loads with a valid stored theme selection, THE App_Shell… | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 12.4 | THE App_Shell SHALL render every route listed in Requirement 11 criter… | end-to-end test | tests/e2e/viewport-overflow.spec.ts |
| 12.5 | WHILE the viewport width is below 768 px, THE App_Shell SHALL hide the… | end-to-end test | tests/e2e/shell-behavior.spec.ts |
| 12.6 | THE App_Shell SHALL define colors, spacing, typography and radii as na… | unit test | tests/core/docs.test.ts |
| 12.7 | THE App_Shell SHALL render body text with a contrast ratio of at least… | unit test | tests/ui/contrast.test.ts |
| 12.8 | THE App_Shell SHALL make every interactive control reachable with the … | end-to-end test | tests/e2e/shell-behavior.spec.ts |
| 12.9 | WHILE the operating-system reduced-motion preference is enabled, THE A… | end-to-end test | tests/e2e/shell-behavior.spec.ts |
| 12.10 | IF the theme selection cannot be written to storage, THEN THE App_Shel… | unit test | tests/ui/theme-toggle.test.tsx, tests/ui/contrast.test.ts |
| 12.11 | IF no theme selection is stored or the stored value is not one of the … | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 12.12 | WHILE the system-preference option is selected, WHEN the operating-sys… | end-to-end test | tests/e2e/shell-behavior.spec.ts |
| 13.1 | WHEN a visitor requests the landing route, THE App_Shell SHALL display… | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 13.7 | WHEN a public page renders a capability, THE App_Shell SHALL display t… | property test | tests/scripts/p21-displayed-status.prop.test.ts |
| 13.8 | IF the Feature_Matrix has no entry for a capability shown on a public … | property test | tests/scripts/p21-displayed-status.prop.test.ts |
| 14.8 | THE WeaveFusion SHALL define a common importer interface that returns … | property test | tests/core/fusion/p22-importer-contract.prop.test.ts |
| 16.6 | THE Platform SHALL document the rule-pattern grammar in docs/WEAVESPEC… | unit test | tests/core/docs.test.ts |
| 17.3 | THE Workflow_Interpreter SHALL execute a Workflow deterministically so… | property test | tests/core/workflow/p23-p27-interpreter.prop.test.ts |
| 17.4 | WHEN an event is applied, THE Workflow_Interpreter SHALL, within 100 m… | unit test | scripts/bench.ts (reported timing, not gated) and tests/core/workflow/interpreter.test.ts |
| 17.5 | IF an event matches no enabled Transition, THEN THE Workflow_Interpret… | unit test | tests/core/workflow/interpreter.test.ts, tests/core/registry/codes/*.test.ts |
| 17.6 | IF more than one Transition is enabled for an event, THEN THE Workflow… | property test | tests/core/workflow/p23-p27-interpreter.prop.test.ts |
| 17.7 | IF a selected Transition names an action that is absent from the Appro… | unit test | tests/core/workflow/interpreter.test.ts, tests/core/registry/codes/*.test.ts |
| 17.8 | FOR ALL Workflows and event sequences, THE Workflow_Interpreter SHALL … | property test | tests/core/workflow/p23-p27-interpreter.prop.test.ts |
| 17.9 | FOR ALL Workflows and event sequences, applying a rejected event SHALL… | property test | tests/core/workflow/p23-p27-interpreter.prop.test.ts |
| 17.10 | WHEN a Transition is selected, THE Workflow_Interpreter SHALL invoke t… | unit test | tests/core/workflow/interpreter.test.ts, tests/core/registry/codes/*.test.ts |
| 17.11 | IF a Guard evaluation returns an evaluation error, THEN THE Workflow_I… | unit test | tests/core/workflow/interpreter.test.ts, tests/core/registry/codes/*.test.ts |
| 17.12 | IF an Approved_Action fails while a selected Transition executes, THEN… | property test | tests/core/workflow/p23-p27-interpreter.prop.test.ts |
| 20.5 | WHEN a Document_Revision is created, THE Platform SHALL compute its co… | property test | tests/core/weavespec/p28-content-hash.prop.test.ts |
| 23.1 | THE WeaveSpec SHALL allow each Entity, Field, Relationship and Busines… | unit test | tests/core/weavespec/schema.test.ts |
| 24.1 | THE WeaveGuard SHALL define a common analyzer interface, and every ana… | property test | tests/core/guard/p29-analyzer-contract.prop.test.ts |
| 25.1 | WHEN a user requests export of a Project whose Draft_Configuration has… | property test | tests/core/port/p30-p32-port.prop.test.ts |
| 25.2 | WHEN a package of at most 50 MB is imported, THE WeavePort SHALL verif… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.3 | IF a package is larger than 50 MB, is not valid JSON, fails the WeaveS… | property test | tests/core/port/p30-p32-port.prop.test.ts |
| 25.4 | FOR ALL valid Projects, exporting then importing SHALL produce a Proje… | property test | tests/core/port/p30-p32-port.prop.test.ts |
| 25.5 | WHEN a user requests a full data export, THE WeavePort SHALL produce a… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.6 | WHEN a user confirms data deletion, THE Platform SHALL remove every re… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.7 | WHEN a user requests data deletion, THE Platform SHALL display a confi… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.8 | WHEN a package passes the checks in criterion 2, THE WeavePort SHALL c… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.9 | IF a user requests export of a Project whose Draft_Configuration has o… | property test | tests/core/port/p30-p32-port.prop.test.ts |
| 25.10 | IF removal of records fails after the user confirmed data deletion, TH… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.11 | IF a WeavePort package has a JSON nesting depth greater than 64 (the r… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 25.12 | WHEN the foundation implementation completes, THE App_Shell SHALL rend… | unit test | tests/core/port/port.test.ts, tests/storage/store.test.ts |
| 26.1 | THE Platform SHALL document in docs/FEATURE_MATRIX.md and docs/IMPLEME… | unit test | tests/core/docs.test.ts |
| 26.2 | THE Platform SHALL contain no records other than Synthetic_Records in … | unit test | tests/scripts/codes/unallowed-real-data-pattern.test.ts |
| 26.5 | THE Platform SHALL provide a script that scans every fixture file for … | property test | tests/scripts/p33-fixture-scanner.prop.test.ts |
| 26.6 | IF the fixture scan script finds one or more matches outside the docum… | property test | tests/scripts/p33-fixture-scanner.prop.test.ts |
| 26.7 | IF the fixture scan script cannot read a fixture file, THEN THE Platfo… | unit test | tests/scripts/codes/unallowed-real-data-pattern.test.ts |
| 27.1 | THE Platform SHALL consist of one npm package with one build output an… | none | A packaging rule. It is met by the single package.json and one successful `next build`, which the validation run records. |
| 27.2 | THE Platform SHALL declare Next.js, React, Tailwind CSS, shadcn/ui, Lu… | unit test | tests/core/repo-config.test.ts |
| 27.3 | THE Platform SHALL declare Zod, Dexie, React Flow and Recharts as depe… | unit test | tests/core/repo-config.test.ts |
| 27.4 | THE Platform SHALL declare Vitest, fast-check and Playwright as develo… | unit test | tests/core/repo-config.test.ts |
| 27.5 | THE Platform SHALL record in docs/ARCHITECTURE.md a section that compa… | unit test | tests/core/docs.test.ts |
| 27.6 | WHEN a dependency is added, THE Platform SHALL pin in package.json an … | unit test | tests/core/repo-config.test.ts |
| 27.7 | WHILE Cloud_Sync is not implemented, THE Platform SHALL list no Supaba… | unit test | tests/core/repo-config.test.ts |
| 27.8 | WHEN next build runs with no environment variable set, THE Platform SH… | none | Checked by running `npm run build` with no environment variable set, recorded in the execution log, not by a test. |
| 27.9 | THE Platform SHALL operate every feature other than Cloud_Sync and the… | end-to-end test | tests/e2e/headers.spec.ts |
| 27.10 | WHEN npm ci runs on a clean checkout that contains the committed lockf… | none | Checked by running `npm ci` on the lockfile, recorded in the execution log. It is a command, not a test. |
| 28.1 | THE Platform SHALL define in package.json the npm scripts dev, typeche… | unit test | tests/core/repo-config.test.ts |
| 28.2 | WHEN npm run typecheck runs on a fresh checkout of the foundation code… | none | Checked by running the command, recorded in the execution log. |
| 28.3 | WHEN npm run lint runs on a fresh checkout of the foundation code afte… | none | Checked by running the command, recorded in the execution log. |
| 28.4 | WHEN npm run build runs on a fresh checkout of the foundation code aft… | none | Checked by running the command, recorded in the execution log. |
| 28.5 | THE Platform SHALL provide a .env.example file in which every environm… | unit test | tests/core/repo-config.test.ts |
| 28.6 | THE Platform SHALL configure .gitignore so that git check-ignore repor… | unit test | tests/core/repo-config.test.ts |
| 28.7 | THE Platform SHALL contain a Git repository at D:\SCHEMWEAVE in which … | none | A repository-state rule. It is checked with git commands whose output is recorded in docs/HANDOFF.md. |
| 28.8 | THE Platform SHALL document in .kiro/steering/structure.md exactly one… | unit test | tests/core/kiro-config.test.ts |
| 28.9 | THE Platform SHALL keep the source files of the WeaveSpec core, Expres… | unit test | tests/core/lint-boundary.test.ts |
| 28.10 | WHEN npm run test or npm run test:e2e runs on the foundation code and … | none | Checked by running the commands, recorded in the execution log. |
| 28.11 | IF npm run typecheck, npm run lint, npm run test, npm run test:e2e or … | none | A reporting rule for failed commands. It is met by the execution log and the handoff, not by a test. |
| 28.12 | IF a source file in a directory covered by criterion 9 contains a proh… | unit test | tests/core/lint-boundary.test.ts |
| 29.1 | THE Platform SHALL configure Vitest with fast-check so that every prop… | unit test | tests/core/property-coverage.test.ts |
| 29.2 | THE Platform SHALL include at least one property-based test for each o… | unit test | tests/core/property-coverage.test.ts |
| 29.3 | As a subset of the Code_Registry coverage required by criteria 9 and 1… | unit test | tests/core/registry/coverage.test.ts |
| 29.4 | THE Platform SHALL configure Playwright with at least one end-to-end t… | end-to-end test | tests/e2e/landing-theme-planned.spec.ts |
| 29.5 | THE Platform SHALL document in docs/TESTING_STRATEGY.md, for every acc… | unit test | tests/core/docs.test.ts |
| 29.6 | IF a test fails or is skipped, THEN THE Handoff_Document SHALL record … | none | A reporting rule for the handoff document, met by reading it against the execution log. |
| 29.7 | WHEN npm run test runs on the foundation code, THE Platform SHALL exec… | none | Checked by running the command, recorded in the execution log. |
| 29.8 | IF a property-based test fails, THEN THE Platform SHALL complete npm r… | none | Vitest's own exit code behavior. Not re-tested here. |
| 29.9 | THE Platform SHALL define every Validation_Issue code, Syntax_Error co… | unit test | tests/core/registry/coverage.test.ts |
| 29.10 | THE Platform SHALL include at least one unit test for each Code_Regist… | unit test | tests/core/registry/coverage.test.ts |
| 29.11 | THE Platform SHALL list in the Code_Registry, with phase Later, every … | unit test | tests/core/registry/coverage.test.ts |
| 29.12 | THE Platform SHALL record in docs/TESTING_STRATEGY.md the reference en… | unit test | tests/core/docs.test.ts |
| 30.1 | THE Platform SHALL provide the Steering_Documents product.md, structur… | unit test | tests/core/kiro-config.test.ts |
| 30.2 | THE workflow-invariants.md Steering_Document SHALL list each invariant… | unit test | tests/core/kiro-config.test.ts |
| 30.3 | THE security.md Steering_Document SHALL contain an explicit prohibitio… | unit test | tests/core/kiro-config.test.ts |
| 30.4 | THE Platform SHALL track .kiro/steering/, .kiro/specs/ and .kiro/hooks… | unit test | tests/core/kiro-config.test.ts |
| 30.5 | THE Platform SHALL configure each Steering_Document with the Kiro incl… | unit test | tests/core/kiro-config.test.ts |
| 31.1 | WHEN a file under the WeaveSpec core, Expression_Language or Workflow_… | unit test | tests/core/kiro-config.test.ts |
| 31.2 | IF any check in targeted workflow-core validation fails or the 120-sec… | none | Hook timeout and failure reporting are Kiro IDE behavior. They cannot be exercised from the repository. |
| 31.3 | WHEN a maintainer manually invokes the release-validation Kiro_Hook, T… | none | Kiro offers no on-demand trigger for new hooks. The substitute is the manual steering file and `npm run validate:release`. |
| 31.4 | IF any step of release validation fails, THEN THE Kiro_Hook SHALL repo… | none | Reporting behavior of the manual steering instruction. It is part of the Kiro agent, not repository code. |
| 31.5 | THE Platform SHALL store each Kiro_Hook as a file in .kiro/hooks/ in t… | unit test | tests/core/kiro-config.test.ts |
| 31.6 | THE Platform SHALL define each Kiro_Hook action so that running the ho… | unit test | tests/core/kiro-config.test.ts |
| 31.7 | THE Platform SHALL define at most 3 Kiro_Hooks in total, SHALL restric… | unit test | tests/core/kiro-config.test.ts |
| 32.1 | THE Platform SHALL contain at least one Kiro feature spec directory un… | unit test | tests/core/docs.test.ts |
| 32.2 | THE docs/KIRO_USAGE.md document SHALL record each use of Kiro specs, s… | unit test | tests/scripts/codes/kiro-usage-unverified-entry.test.ts |
| 32.3 | THE docs/KIRO_USAGE.md document SHALL contain no entry for a Kiro feat… | unit test | tests/scripts/codes/kiro-usage-unverified-entry.test.ts |
| 32.4 | THE docs/KIRO_USAGE.md document SHALL contain, within its first sectio… | unit test | tests/scripts/codes/kiro-usage-unverified-entry.test.ts |
| 32.5 | WHEN a user runs the Kiro usage check script, THE Platform SHALL read … | unit test | tests/scripts/codes/kiro-usage-unverified-entry.test.ts |
| 32.6 | IF the Kiro usage check script returns at least one error Validation_I… | unit test | tests/scripts/codes/kiro-usage-unverified-entry.test.ts |
| 33.1 | THE Platform SHALL provide the following 14 Markdown files in docs/: P… | unit test | tests/core/docs.test.ts |
| 33.2 | THE docs/WEAVESPEC.md document SHALL specify each top-level element ty… | unit test | tests/core/docs.test.ts |
| 33.3 | THE docs/SECURITY_MODEL.md document SHALL describe local browser persi… | unit test | tests/core/docs.test.ts |
| 33.4 | THE docs/RESEARCH_REFERENCES.md document SHALL list each consulted sou… | unit test | tests/core/docs.test.ts |
| 33.5 | THE docs/DEPLOYMENT.md document SHALL describe the Vercel deployment s… | unit test | tests/core/docs.test.ts |
| 33.6 | THE docs/DESIGN_SYSTEM.md document SHALL document the color, spacing, … | unit test | tests/core/docs.test.ts |
| 33.7 | THE docs/WEAVESPEC.md document SHALL specify the Expression_Language g… | unit test | tests/core/docs.test.ts |
| 33.8 | THE docs/WEAVESPEC.md document SHALL list every Validation_Issue code … | unit test | tests/core/docs.test.ts |
| 33.9 | WHERE a document in docs/ describes a feature whose Implementation_Sta… | unit test | tests/core/docs.test.ts |
| 33.10 | THE docs/WEAVESPEC.md document SHALL list each Syntax_Error code, each… | unit test | tests/core/docs.test.ts |
| 34.1 | THE Feature_Matrix SHALL contain exactly one row for each numbered req… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.2 | THE Feature_Matrix SHALL assign the Implementation_Status planned to a… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.3 | THE Feature_Matrix SHALL assign the Implementation_Status verified onl… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.4 | THE Feature_Matrix SHALL give each feature whose Implementation_Status… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.5 | WHEN the Feature_Matrix check script runs against docs/FEATURE_MATRIX.… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.6 | IF the Feature_Matrix check script finds a Requirement_ID that appears… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.7 | IF docs/FEATURE_MATRIX.md is missing or unreadable, THEN THE Platform … | unit test | tests/scripts/feature-matrix.test.ts |
| 34.8 | IF a Feature_Matrix row has a missing column, a Requirement_ID that do… | unit test | tests/scripts/feature-matrix.test.ts |
| 34.9 | THE docs/FEATURE_MATRIX.md document SHALL be a Markdown table with the… | unit test | tests/scripts/feature-matrix.test.ts |
| 35.1 | WHILE Cloud_Sync is disabled, THE Platform SHALL send zero network req… | end-to-end test | tests/e2e/headers.spec.ts |
| 35.2 | THE Platform SHALL contain zero secrets, API keys or credentials in th… | unit test | tests/scripts/secret-scan.test.ts |
| 35.3 | WHEN the App_Shell serves a route in a production build, THE Platform … | end-to-end test | tests/e2e/headers.spec.ts |
| 35.4 | THE Platform SHALL load zero scripts, images or frames from any origin… | end-to-end test | tests/e2e/headers.spec.ts |
| 35.5 | IF npm audit run at phase completion reports one or more dependency vu… | none | Checked by running `npm audit` at phase completion, recorded in the execution log. |
| 35.6 | THE docs/SECURITY_MODEL.md document SHALL include a threat model with … | unit test | tests/core/docs.test.ts |
| 35.7 | THE Platform SHALL write zero Imported_Document content and zero extra… | unit test | tests/core/no-logging.test.ts |
| 37.1 | THE Platform SHALL include a LICENSE file in the repository root conta… | unit test | tests/core/docs.test.ts |
| 37.2 | THE Platform SHALL include a README.md that states the project purpose… | unit test | tests/core/docs.test.ts |
| 37.3 | THE Platform SHALL state in docs/PRODUCT_VISION.md that competition re… | unit test | tests/core/docs.test.ts |
| 37.4 | THE Platform SHALL state in README.md that the project operates indepe… | unit test | tests/core/docs.test.ts |
| 37.5 | WHILE the project owner has not confirmed the license, THE Handoff_Doc… | unit test | tests/core/docs.test.ts |
| 37.6 | THE README.md SHALL list each of the eight modules (WeaveFusion, Weave… | unit test | tests/core/docs.test.ts |
| 38.1 | WHEN the foundation implementation completes, THE Handoff_Document SHA… | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.2 | THE Handoff_Document SHALL record, for each test result, the command, … | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.3 | IF a foundation check exits with a non-zero code or reports at least o… | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.4 | THE Platform SHALL create files only at paths inside the D:\SCHEMWEAVE… | none | Checked by listing created files from git status in docs/HANDOFF.md. |
| 38.5 | IF a feature has no run recorded in the Handoff_Document that exercise… | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.6 | IF a foundation check was not run, THEN THE Handoff_Document SHALL lis… | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.7 | IF a path that the foundation work would write already exists and the … | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |
| 38.8 | WHEN the foundation implementation completes, THE Handoff_Document's u… | none | A reporting requirement on the handoff document. It is met by reading docs/HANDOFF.md against the execution log, not by running code. |

Totals (229 criteria): 20 end-to-end test, 12 integration test, 27 none, 40 property test, 130 unit test.
