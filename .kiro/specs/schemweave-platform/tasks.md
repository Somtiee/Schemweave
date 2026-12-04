# Implementation Plan: SCHEMWEAVE Platform (Foundation Phase)

## Overview

This plan converts the approved design (TypeScript, Next.js App Router, Zod, Dexie, Vitest, fast-check, Playwright) into incremental coding tasks. It has two parts:

- **Part A** contains every Foundation task. It is executed in full in Prompt 01, in the order given, and ends with an evidence-based handoff.
- **Part B** contains one placeholder task per Later-phase module or capability. Part B tasks are NOT executed in Prompt 01.

Implementation language: **TypeScript** (the design uses TypeScript throughout, so no language question is needed).

## Execution Rules (apply to every Part A task)

- Workspace root is `D:\SCHEMWEAVE`. Create files only inside it. `D:\SCHEMWEAVE` currently contains only `.kiro`. Do not overwrite or modify any existing file that was not created by the current task. If a path to be written already exists and was not created by this work, leave it unchanged and record it under known blockers (Requirement 38.7).
- Do NOT implement any Later feature (WeaveFusion importers, schema inference, rule extraction, visual workflow builder, studio generation, simulation lab, diffing, analytics, publication UI, trace viewer, concrete guard analyzers, Cloud_Sync, Semantic_Extension, example applications). Where a Foundation task needs a Later capability, build only the interface or placeholder the design names.
- Keep an execution log at `.kiro/specs/schemweave-platform/execution-log.md`. After every command that a task runs for verification, append the command, the exit code and the pass/fail/skipped counts copied from the real output. Task 23 builds `docs/HANDOFF.md` from this log. Never invent or estimate results.
- Never run dev servers or watchers in the foreground (`npm run dev`, `vitest` in watch mode). Use `vitest run` and `npm run build`. Playwright starts its own production server through its `webServer` setting.
- Do not use `--force`, `--legacy-peer-deps` or `latest`. Do not run destructive git commands. Do not change git config.
- Property tests: each property from the design's Correctness Properties is its own sub-task, lives in its own file named `tests/<project>/<area>/pNN-<slug>.prop.test.ts`, imports `tests/support/fc-config.ts` (100 or more runs), and carries a comment line `// Feature: schemweave-platform, Property N: <text>`.
- Per-code unit tests: every test that exercises a Code_Registry code calls the `expectCoverage('<CODE>', '<kind>')` marker from `tests/support/coverage.ts` so task 18.7 can verify coverage.
- Everything under `src/core/**` must stay free of imports from `react`, `react-dom`, `next`, `next/*` and of the globals `window`, `document`, `navigator`, `localStorage`, `indexedDB`.

## Tasks

The task list is split into Part A (Foundation, tasks 1 to 23) and Part B (Later phases, tasks 24 to 39).

### Part A: Foundation Tasks (executed in Prompt 01)

- [ ] 1. Project scaffold, tooling and repository hygiene
  - Build the empty but verifiable project skeleton. Nothing in this task implements product logic.
  - _Requirements: 27.1, 27.2, 27.3, 27.4, 27.6, 27.7, 27.8, 27.10, 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.9, 28.12, 37.1, 37.2, 37.4_

  - [ ] 1.1 Initialize git, create package.json, install exact-pinned dependencies
    - Confirm `D:\SCHEMWEAVE` contains only `.kiro`. Do not overwrite existing files not created by this task. Run `git init` if no repository exists. Do not change git config.
    - Create `package.json` by hand: `name` `schemweave`, `private: true`, and these scripts: `dev` (`next dev`), `build` (`next build`), `start` (`next start`), `typecheck` (`tsc --noEmit`), `lint` (`eslint . --max-warnings 0`), `test` (`vitest run`), `test:core` (`tsc --noEmit && vitest run --project core`), `test:e2e` (`playwright test`), `validate:quick` (`npm run typecheck && npm run lint`), `validate:release` (`npm run typecheck && npm run lint && npm run test && npm run build`), `check:matrix`, `check:kiro-usage`, `check:fixtures`, `check:secrets` (each `tsx scripts/<name>.ts`), `gen:status` (`tsx scripts/gen-status-registry.ts`), `bench` (`tsx scripts/bench.ts`).
    - For each dependency run `npm view <pkg> version peerDependencies` and choose the newest non-prerelease version whose peer ranges are satisfied by the others. Install with `npm install --save-exact` (and `--save-dev --save-exact` for dev tools). Dependencies: `next`, `react`, `react-dom`, `tailwindcss`, `@tailwindcss/postcss`, `postcss`, `lucide-react`, `motion`, `zod`, `dexie`, `@xyflow/react` (React Flow), `recharts`, `next-themes`, `class-variance-authority`, `clsx`, `tailwind-merge`. Dev dependencies: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `eslint`, `eslint-config-next`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/dom`, `fake-indexeddb`, `fast-check`, `@playwright/test`, `@axe-core/playwright`, `tsx`, and the `shadcn` package. shadcn/ui is distributed as copied source rather than a runtime library, so the `shadcn` package plus `class-variance-authority`, `clsx` and `tailwind-merge` is the declared interpretation of Requirement 27.2. Record that interpretation for the handoff.
    - After installing, open every resulting `package.json` entry and confirm no `^`, `~`, `>`, `<`, `*` or `latest` remains (rewrite to the exact installed version if npm added one). Run `npm ls` and confirm no unresolved peer conflict. Do not add any `@supabase/*` package.
    - Create `docs/RESEARCH_REFERENCES.md` with one level-1 heading and one entry per pinned dependency: name, pinned version, official documentation URL beginning `https://`, and the date consulted (`YYYY-MM-DD`). List only pages actually fetched or searched during this work. Task 20.4 completes this file.
    - Create the execution log file and record the commands from this task.
    - _Requirements: 27.2, 27.3, 27.4, 27.6, 27.7, 28.1, 33.4_

  - [ ] 1.2 Configure TypeScript, Next.js, ESLint flat config and Tailwind v4
    - Create `tsconfig.json` with `"strict": true`, bundler module resolution, `jsx: preserve`, path alias `@/*` to `src/*`, and `incremental` output ignored by git.
    - Create `next.config.ts` (no custom server, no experimental flags) and `postcss.config.mjs` using `@tailwindcss/postcss`.
    - Create `eslint.config.mjs` (flat config) extending `eslint-config-next`, with ignores for `.next`, `coverage`, `playwright-report`, `test-results`, `node_modules`. Add an override scoped to `src/core/**/*.ts` with `no-restricted-imports` patterns `react`, `react-dom`, `next`, `next/*` and `no-restricted-globals` for `window`, `document`, `navigator`, `localStorage`, `indexedDB`.
    - Create `src/app/globals.css` containing `@import "tailwindcss";` and nothing else yet. Create minimal temporary `src/app/layout.tsx` and `src/app/page.tsx` so type checking and build have an entry point. Task 16 replaces both.
    - Create empty directory markers only where a file is required by git. Do not create module folders that later tasks own.
    - _Requirements: 11.1, 27.2, 28.2, 28.3, 28.9, 28.12_

  - [ ] 1.3 Configure Vitest projects, shared test support and Playwright
    - Create `vitest.config.ts` with three projects: `core` (node environment, includes `tests/core/**` and `tests/scripts/**`), `storage` (node environment, setup file importing `fake-indexeddb/auto`, includes `tests/storage/**`), `ui` (jsdom environment, `@vitejs/plugin-react`, includes `tests/ui/**`). Exclude `tests/e2e/**`.
    - Create `tests/support/fc-config.ts` calling `fc.configureGlobal({ numRuns: 100 })`, and `tests/support/coverage.ts` exporting `expectCoverage(code, kind)` as a no-op marker with a typed signature (task 18.7 scans for it).
    - Create `playwright.config.ts`: Chromium only, `testDir: tests/e2e`, `webServer: { command: 'npm run build && npm run start', port: 3000, reuseExistingServer: !process.env.CI, timeout: 300000 }`.
    - Run `npx playwright install chromium`. If the download fails, record the failure as a blocker in the execution log. Do not fake e2e results.
    - _Requirements: 27.4, 28.1, 29.1, 29.4_

  - [ ] 1.4 Create repository hygiene files
    - `.gitignore` ignoring `.env`, `.env.local`, `node_modules`, `.next`, `coverage`, `playwright-report`, `test-results`, `*.tsbuildinfo`, and NOT ignoring `.env.example` or any path under `.kiro`.
    - `.env.example`: every environment variable read by `src` appears exactly once, with an empty value or the literal `your-value-here`, and a comment line immediately above it. The only variable the design reads is `NODE_ENV` (in `src/proxy.ts`). Document it with a comment saying it is set by Next.js and must not be set manually. Add no other variables.
    - `LICENSE`: complete, unmodified MIT license text, copyright holder `SCHEMWEAVE contributors`, year 2026. The license is pending owner confirmation, which task 23.2 records in the handoff.
    - `README.md`: project purpose in 1 to 3 sentences, a statement that core features run in the browser without a server while Cloud_Sync is disabled, setup commands (`npm install`, and the `dev`, `typecheck`, `lint`, `test`, `test:e2e`, `build` scripts), a statement that the project operates independently of any competition and its license and use do not depend on competition registration or eligibility (no claim of registration, eligibility or endorsement), and the list of the eight modules each with status `planned`. Task 23.1 sets the module statuses from the Feature_Matrix.
    - _Requirements: 28.5, 28.6, 37.1, 37.2, 37.4, 37.5, 37.6, 30.4_

  - [ ] 1.5 Write repository configuration tests and verify the scaffold
    - Create `tests/core/repo-config.test.ts` (REQUIRED) asserting: every `dependencies` and `devDependencies` entry is an exact version; required dependencies from Requirements 27.2 to 27.4 are declared; no `@supabase/*` package; the scripts `dev`, `typecheck`, `lint`, `test`, `test:e2e`, `build` exist; `tsconfig.json` has `strict: true`; `git check-ignore` (run with `execFileSync` and an argument array) reports ignored for `.env`, `.env.local`, `node_modules`, `.next`, `coverage`, `playwright-report`, `test-results` and not ignored for `.env.example` and `.kiro`; every `process.env.X` read in `src` is documented exactly once in `.env.example` with a comment line above it.
    - Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`. Fix real failures at their cause. Append each command and result to the execution log.
    - _Requirements: 27.6, 27.7, 27.10, 28.2, 28.3, 28.4, 28.5, 28.6_

- [ ] 2. Code_Registry
  - Single source of truth for every code. No other module defines a code string.
  - _Requirements: 29.9, 29.10, 29.11_

  - [ ] 2.1 Implement the Code_Registry module
    - Create `src/core/registry/codes.ts` exporting `CodeKind`, `CodeEntry`, and `CODE_REGISTRY` containing every row of the design's full code table (Foundation and Later), each with `code`, `kind`, optional `severity`, `phase`, `owner`. Include `UNKNOWN_ACTION` twice: kind `validation` (owner Req 2.8) and kind `workflowRejection` (owner Req 17.7). Add the `SPEC_MIGRATED` audit code with phase Foundation. List all Later codes with phase `Later`.
    - Create `src/core/registry/covers.ts` exporting `findCode(code, kind)` and `foundationEntries()`. The coverage check itself is a static scan implemented in task 18.7, because Vitest isolates modules per test file. Do not add `markCovered` runtime state.
    - Export typed constants or helper functions for code strings so later modules reference codes by name from this module rather than by raw string.
    - _Requirements: 29.9, 29.10, 29.11_

  - [ ] 2.2 Write registry unit tests
    - Create `tests/core/registry/registry.test.ts` (REQUIRED) asserting: `(code, kind)` pairs are unique; every code named in Requirement 29.10 is present with phase Foundation; `UNKNOWN_ACTION` exists once as `validation` and once as `workflowRejection`; the example Later codes in Requirement 29.11 (`RULE_APPROVED`, `RULE_REJECTED`, `FILE_TOO_LARGE`, `ARCHIVE_LIMIT_EXCEEDED`, `REVISION_UNCHANGED`, `POLICY_CONFLICT`, all `SEMANTIC_*`) exist with phase Later.
    - _Requirements: 29.9, 29.10, 29.11_

- [ ] 3. WeaveSpec schemas and synthetic fixture
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 23.1, 26.2_

  - [ ] 3.1 Implement the Zod schemas and identifier rules
    - Create `src/core/weavespec/schema.ts` with the schemas from the design's Data Models section, exporting each schema and its inferred type via `z.infer`. Declare no separate hand-written type for any schema. Use the installed Zod version's API (for example `z.record(z.string(), z.unknown())` if the pinned Zod requires two arguments) while keeping the same shapes.
    - `specVersion` must match `^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$` (no leading zeros, as Requirement 1.2 states). Export the regex from one place for the loader to reuse.
    - Extend `AuditEventSchema` with optional `sourceSpecVersion` and `targetSpecVersion` string fields so the `SPEC_MIGRATED` event can record both versions (Requirement 4.3). Note this additive deviation in the execution log for `docs/WEAVESPEC.md`.
    - Create `src/core/weavespec/ids.ts` exporting `isValidId` (non-empty, 1 to 128 characters) and `newId()` using `crypto.randomUUID()`.
    - Create `src/core/weavespec/index.ts` re-exporting the public API (grows as later tasks add modules).
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 23.1_

  - [ ] 3.2 Create the synthetic fixtures
    - Create `fixtures/inventory-sample.json` exactly as the design describes: Entities `Item` (`sku` primary key, `name`, `quantityOnHand` integer, `supplierId` reference) and `Supplier` (`id` primary key, `name`), one one-to-many Relationship, one Workflow `PurchaseOrderStatus` with states `draft` (initial), `submitted`, `approved`, `rejected` (final) and transitions `submit`, `approve`, `reject`, a form, table and dashboard definition, and one simulation scenario. All values clearly invented (for example supplier "Northwind Synthetic Supply Co."), no real email, phone or personal data. Write it in canonical serializer format once task 4.1 exists; until then ensure it parses against the schema.
    - Create `fixtures/synthetic-allowlist.json` as a flat JSON array (initially empty).
    - _Requirements: 26.2, 26.5_

  - [ ] 3.3 Write schema unit tests
    - Create `tests/core/weavespec/schema.test.ts` (REQUIRED): the fixture parses; `specVersion` values such as `1.0`, `01.0.0`, `1.0.0-beta` and non-strings are rejected; ids of length 0 and 129 are rejected and length 1 and 128 accepted; a Field accepts exactly one of the nine Field_Types; a Business_Rule status outside the three values is rejected; 21 `sourceReferences` on an Entity, Field, Relationship or Business_Rule are rejected and 20 accepted.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 23.1_

- [ ] 4. Canonical serializer and content hashing
  - _Requirements: 3.3, 3.5, 3.7, 10.2, 20.5_

  - [ ] 4.1 Implement hashing and canonical serialization
    - Create `src/core/weavespec/hash.ts` exporting `toHex(buffer)` (lowercase, zero-padded) and `async sha256Hex(bytes: Uint8Array | string)` using `globalThis.crypto.subtle.digest('SHA-256', ...)`. Output is 64 lowercase hexadecimal characters.
    - Create `src/core/weavespec/serialize.ts` exporting `serializeWeaveSpec(doc)` implementing the design's canonical algorithm: recursively sort object keys by UTF-16 code-unit order, drop `undefined` values, keep array order, `JSON.stringify(tree, null, 2)`, exactly one trailing `\n`, no BOM. Export `async hashWeaveSpec(doc)` returning `sha256Hex(serializeWeaveSpec(doc))`.
    - Re-serialize `fixtures/inventory-sample.json` through the serializer so the fixture is stored in canonical form.
    - Do not write parse-based tests here. Properties that need the parser are written in task 6.
    - _Requirements: 3.3, 10.2, 20.5_

  - [ ] 4.2 Write serializer and hash unit tests
    - Create `tests/core/weavespec/serialize.test.ts` (REQUIRED): keys sorted at every depth, array order preserved, optional `undefined` omitted, two-space indent, `\n` endings, exactly one trailing newline, no BOM. Create `tests/core/weavespec/hash.test.ts` (REQUIRED) with known SHA-256 vectors (empty input, `abc`) and the 64-lowercase-hex shape.
    - _Requirements: 3.3, 20.5_

  - [ ] 4.3 Write property test for content hashing
    - **Property 28: Content hashing is deterministic**
    - **Validates: Requirements 20.5**

- [ ] 5. WeaveSpec validator
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.9_

  - [ ] 5.1 Implement the referential and semantic validator
    - Create `src/core/workflow/catalog.ts` exporting only `APPROVED_ACTION_NAMES = ['setField','createRecord','appendAuditEvent'] as const`. Task 9.1 builds the action implementations against this same constant.
    - Create `src/core/weavespec/validate.ts` exporting `ValidationIssue`, `ValidationResult` and `validate(doc)`. Implement `DUPLICATE_ID` (one per occurrence after the first, across all element types), `DANGLING_REFERENCE` (foreign keys, relationships, transitions, forms, tables, simulation scenarios, dashboards), `MISSING_PRIMARY_KEY`, `INVALID_INITIAL_STATE`, `MISSING_PROVENANCE` (warning, only for `approved` rules with zero source references and `manualAuthorship` false) and `UNKNOWN_ACTION` (path points at the action name). Use codes from the registry module. Final result is sorted by path (UTF-16 code-unit ascending), then code, then message. `valid` is true iff zero `error` issues.
    - Do NOT implement `INVALID_EXPRESSION` here (task 7.4 wires it after the parser exists). Do NOT implement `UNRESOLVED_SOURCE` (Later, Requirement 23.7).
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 2.9_

  - [ ] 5.2 Write per-code validator unit tests
    - Create one file per code under `tests/core/registry/codes/` named `duplicate-id.test.ts`, `dangling-reference.test.ts`, `missing-primary-key.test.ts`, `invalid-initial-state.test.ts`, `missing-provenance.test.ts`, `unknown-action.test.ts` (REQUIRED). Each calls `expectCoverage('<CODE>', 'validation')`, asserts the triggering document yields the exact code, severity and JSON path, and the valid fixture yields no such code. `MISSING_PROVENANCE` also asserts the validity result stays `true`. Cover both zero and two initial states for `INVALID_INITIAL_STATE`, and one test that `valid` is false iff an `error` exists.
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.7, 2.8, 29.3_

  - [ ] 5.3 Create document arbitraries and write the validator determinism property
    - Create `tests/support/arbitraries/weaveSpec.ts` exporting `arbitraryValidDocument()` (built by construction: unique ids from a counter, resolved references, a primary key per entity, exactly one initial state per workflow, only catalog actions, only approved rules with sources or manual authorship; no expression fields yet unless they parse) and `arbitraryAnyDocument()` (may contain duplicates, dangling references and so on). Include a test that `validate(arbitraryValidDocument())` has zero `error` issues.
    - **Property 3: Validator determinism and stable ordering**
    - **Validates: Requirements 2.9**
    - Write it in `tests/core/weavespec/p03-validator-determinism.prop.test.ts`.

- [ ] 6. WeaveSpec parser, load pipeline and migrator
  - _Requirements: 1.8, 1.9, 2.10, 3.1, 3.2, 3.4, 3.5, 3.6, 3.7, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [ ] 6.1 Implement semver helpers and the load/parse pipeline
    - Create `src/core/weavespec/semver.ts` (strict parse using the regex from 3.1, and `compare`). Create `src/core/weavespec/load.ts` and `parse.ts` exporting `parseWeaveSpec(text, opts?: { now?: string })` and `ParseResult`. Follow the design flowchart exactly: `INVALID_JSON` (path `$`, message with line and column of the first syntax error, including empty input), `INVALID_SPEC_VERSION`, `UNSUPPORTED_OLDER_VERSION`, `UNSUPPORTED_NEWER_VERSION`, migrate, then Zod (`SCHEMA_VIOLATION`, one issue per failure, referential checks skipped), then `validate`. Return a document only when there are zero `error` issues, together with warnings and info.
    - Re-export `parseWeaveSpec`, `serializeWeaveSpec`, `hashWeaveSpec`, `validate` from `index.ts`.
    - _Requirements: 1.8, 1.9, 2.10, 3.1, 3.2, 3.6, 4.2, 4.6, 4.7_

  - [ ] 6.2 Implement the migrator and the 0.9.0 fixture
    - Create `src/core/weavespec/migrate.ts` with the ordered step registry, lowest supported version `0.9.0`, current `1.0.0`, and the single step `0.9.0 to 1.0.0` (rules: `enabled` true to `approved`, false to `rejected`; transitions missing `priority` get 0; bump `specVersion`). The migrator never mutates its input (work on `structuredClone`), appends exactly one `SPEC_MIGRATED` Audit_Event (timestamp from the injected `now`, actor `system`, subject the workspace id, `sourceSpecVersion`, `targetSpecVersion`) only when at least one step ran, wraps step exceptions and post-migration validator errors as `MIGRATION_FAILED` naming the failing step's source version, and returns no document on failure.
    - Create `fixtures/weavespec-0.9.0-sample.json`: a synthetic `0.9.0` document with rules using `enabled` and transitions without `priority`.
    - _Requirements: 4.1, 4.3, 4.4, 4.5_

  - [ ] 6.3 Write per-code load and migration unit tests
    - Create under `tests/core/registry/codes/` (REQUIRED, each with `expectCoverage`): `invalid-json.test.ts` (empty text and malformed text; exactly one issue, path `$`, line and column in message), `schema-violation.test.ts` (non-object, missing `specVersion`, wrong field type; one issue per failure; referential checks not run), `invalid-spec-version.test.ts`, `unsupported-newer-version.test.ts`, `unsupported-older-version.test.ts`, `migration-failed.test.ts` (inject a failing step and a step producing an invalid document; input unchanged; no Audit_Event), `spec-migrated.test.ts` (kind `audit`; exactly one event with both versions; input not mutated; second run on the result applies zero steps).
    - Also write `tests/core/weavespec/parse.test.ts`: valid fixture parses with warnings preserved; a document with validator errors returns no document and the same issues in the same order on a second call.
    - _Requirements: 2.10, 3.1, 3.2, 3.6, 4.1, 4.2, 4.3, 4.5, 4.6, 4.7, 29.3_

  - [ ] 6.4 Write property test for specVersion format handling
    - **Property 1: specVersion format is preserved and checked, never invented**
    - **Validates: Requirements 1.2**

  - [ ] 6.5 Write property test for identifier stability
    - **Property 2: Element identifiers survive round-trips unchanged**
    - **Validates: Requirements 1.3**

  - [ ] 6.6 Write property test for serialization round-trip
    - **Property 4: Serialization round-trip**
    - **Validates: Requirements 3.4**

  - [ ] 6.7 Write property test for serialization idempotence
    - **Property 5: Serialization idempotence**
    - **Validates: Requirements 3.5**

  - [ ] 6.8 Write property test for canonical form independence
    - **Property 6: Canonical form is independent of source whitespace and key order**
    - **Validates: Requirements 3.7**

  - [ ] 6.9 Write property test for migration idempotence at the current version
    - **Property 7: Migration is idempotent at the current version**
    - **Validates: Requirements 4.4**

  - [ ] 6.10 Write property test for the 0.9.0 to 1.0.0 migration
    - **Property 8: The 0.9.0 → 1.0.0 migration always produces a schema-valid shape**
    - **Validates: Requirements 4.1, 4.3**
    - Add `arbitraryV090Document()` to `tests/support/arbitraries/weaveSpec.ts` for this test.

- [ ] 7. Expression Language lexer, parser and printer
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10_

  - [ ] 7.1 Implement the AST and lexer
    - Create `src/core/expression/ast.ts` (the discriminated `Expr` union and `BinOp` from the design) and `src/core/expression/lexer.ts` producing tokens with 1-based `line` and `column`. Recognize string literals (escapes, unterminated string error), non-negative number literals, `true`, `false`, `null`, `@YYYY-MM-DD` date literals (reject invalid calendar dates), identifiers (1 to 64 characters), operators and punctuation, and the keywords `and`, `or`, `not`, `in`. Check input length over 2,000 characters before lexing (`LIMIT_EXCEEDED`) and string literals over 1,000 characters while lexing. Never call `eval`, `Function` or dynamic `import`.
    - _Requirements: 5.1, 5.3, 5.4, 5.6_

  - [ ] 7.2 Implement the parser
    - Create `src/core/expression/parser.ts` exporting `parseExpression(text)` returning an AST or a `SyntaxError`-shaped result (`SYNTAX_ERROR` or `LIMIT_EXCEEDED`, `line`, `column`, `message`), never both. Implement the precedence table from Requirement 5.10 (parentheses; unary `-`; `* / %`; `+ -`; `< <= > >= in`; `== !=`; `not`; `and`; `or`), left-associative binary operators, non-chaining comparison operators, the closed built-in catalog names (arity and types are checked by the evaluator, unknown names are `SYNTAX_ERROR`), and the rejections listed in Requirement 5.4 (unknown function, assignment, statement separators, property chains longer than two identifiers, global names such as `globalThis`, `window`, `this`, and the names `__proto__`, `constructor`, `prototype`, trailing tokens). Empty or whitespace-only input yields `SYNTAX_ERROR` at line 1, column 1. AST depth over 32 (root depth 1) yields `LIMIT_EXCEEDED` naming the depth limit. Allow repeated unary `-` and `not` so printed ASTs always re-parse.
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.9, 5.10_

  - [ ] 7.3 Implement the printer
    - Create `src/core/expression/printer.ts` exporting `printExpression(ast)`: one space around binary operators, one space after `not`, double-quoted strings with `"`, `\` and control characters escaped, parentheses only where precedence requires them. Because comparisons do not chain, parenthesize an operand of equal precedence on either side of `==`, `!=`, `<`, `<=`, `>`, `>=`, `in`. For left-associative operators parenthesize an equal-precedence right operand only. Add `not` operands that are lower-precedence expressions in parentheses. No leading or trailing whitespace. Equal ASTs print to identical text.
    - _Requirements: 5.7, 5.8_

  - [ ] 7.4 Wire INVALID_EXPRESSION into the validator and write per-code unit tests
    - In `src/core/weavespec/validate.ts` parse every Guard (`transitions[].guard`) and Business_Rule `expression`; on a syntax or limit error emit `INVALID_EXPRESSION` (error) with the JSON path of that expression.
    - Create `tests/core/registry/codes/invalid-expression.test.ts`, `syntax-error.test.ts`, `limit-exceeded.test.ts` (REQUIRED, each with `expectCoverage`). Cover every rejection in Requirement 5.4 with the exact line and column, empty input at 1:1, length 2,001, string literal 1,001, depth 33 versus depth 32, and the precedence and associativity cases of Requirement 5.10. Add a test that the valid-document arbitraries from 5.3 still validate.
    - _Requirements: 2.6, 5.2, 5.4, 5.5, 5.6, 5.9, 5.10, 29.3_

  - [ ] 7.5 Create the expression arbitrary and write the parser result property
    - Create `tests/support/arbitraries/expr.ts` exporting `arbitraryExpr(maxDepth)` (`fc.letrec`, biased toward small shapes, hard cap at depth 32, only ASTs the parser can produce: non-negative number literals, string values from an alphabet excluding `"`, `\` and control characters, valid date literals, builtin call names with any argument count) and `arbitraryBoolExpr()`. Add a separate printer unit test for escaping `"`, `\` and control characters.
    - **Property 9: The expression parser returns exactly one of an AST or a syntax error**
    - **Validates: Requirements 5.2**

  - [ ] 7.6 Write property test for print and parse round-trip
    - **Property 10: Expression print/parse round-trip**
    - **Validates: Requirements 5.8, 5.10**

- [ ] 8. Expression evaluator and built-ins
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9_

  - [ ] 8.1 Implement values and the built-in function catalog
    - Create `src/core/expression/builtins.ts` with the closed catalog from the design (`abs`, `round` half away from zero, `floor`, `ceil`, `min`, `max`, `len`, `lower`, `upper`, `trim`, `contains`, `startsWith`, `endsWith`, `isEmpty`, `coalesce`, `daysBetween`, `addDays`, `year`, `month`, `day`), each with arity, argument types, return type and a pure implementation. Dates are tagged values `{ kind: 'date', iso }`, never native `Date`. Wrong arity or argument type returns `TYPE_MISMATCH`.
    - _Requirements: 5.1, 6.5_

  - [ ] 8.2 Implement the evaluator
    - Create `src/core/expression/evaluator.ts` exporting `Value`, `DataContext`, `EvalOutcome`, `evaluate(ast, ctx)`. Depth-first, left-to-right walk with a step counter incremented once per visited node; more than 10,000 steps aborts with `STEP_LIMIT_EXCEEDED` and no partial value. Return the first error found. `now` is read only from `ctx.now`. Field lookup uses `Object.prototype.hasOwnProperty.call` so a present `null` is not absent. `UNKNOWN_FIELD` for absent fields including `now`. No coercion: `TYPE_MISMATCH` for arithmetic on non-numbers, boolean operators on non-booleans, ordering comparisons not between two numbers, two strings or two dates, and builtin argument errors. `DIVISION_BY_ZERO` for `/` and `%` with zero divisor. Never mutate `ctx`, and never reference `Date`, `Math.random`, `fetch`, `localStorage` or `indexedDB`. Export from `src/core/expression/index.ts`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.9_

  - [ ] 8.3 Write per-code evaluator unit tests
    - Create `tests/core/registry/codes/step-limit-exceeded.test.ts`, `type-mismatch.test.ts`, `unknown-field.test.ts`, `division-by-zero.test.ts` (REQUIRED, each with `expectCoverage` kind `evaluation`). Include: exactly 10,000 steps succeeds and 10,001 fails with no value; `now` taken from the context and absent `now` gives `UNKNOWN_FIELD`; a present `null` field is not `UNKNOWN_FIELD`; first-error ordering for `a + b` when both fail; each builtin happy path and one mismatch.
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 6.9, 29.3_

  - [ ] 8.4 Write property test for evaluation determinism
    - **Property 11: Expression evaluation is deterministic**
    - **Validates: Requirements 6.7**

  - [ ] 8.5 Write property test for double negation
    - **Property 12: Double negation is metamorphic**
    - **Validates: Requirements 6.8**

  - [ ] 8.6 Write property test for context immutability
    - **Property 13: Evaluation never mutates its data context**
    - **Validates: Requirements 6.2**

  - [ ] 8.7 Write property test for no silent coercion
    - **Property 14: Type mismatches are never silently coerced**
    - **Validates: Requirements 6.5**

- [ ] 9. Workflow interpreter and Approved_Actions
  - _Requirements: 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12_

  - [ ] 9.1 Implement workflow types and the Approved_Action catalog
    - Create `src/core/workflow/types.ts` (`RecordStore`, `WorkflowEvent`, `ActionLogEntry`, `StepResult`) and `src/core/workflow/actions.ts` implementing `setField`, `createRecord`, `appendAuditEvent` as pure functions over a working store, each validating its parameters with a small Zod schema and throwing an `ActionError` on failure (missing record, duplicate record id, bad parameters). A name outside `APPROVED_ACTION_NAMES` is `UNKNOWN_ACTION`; a known action with bad parameters is `ACTION_FAILED`. Document that distinction in code comments.
    - _Requirements: 17.7, 17.12_

  - [ ] 9.2 Implement the interpreter
    - Create `src/core/workflow/interpreter.ts` exporting `step(workflow, state, store, event, now)` and `run(workflow, initialState, store, events, now)`. Follow the design flowchart: find transitions by source and event, evaluate each Guard through the expression module with a context that includes `now` (a Guard evaluation error records `{ transitionId, code }` in `guardErrors` and marks the transition not enabled), pick the lowest `priority` then declaration order, reject `NO_ENABLED_TRANSITION` with state and store unchanged, reject `UNKNOWN_ACTION` before invoking any action, snapshot the store with `structuredClone`, run actions in declared order on a working copy, restore the snapshot and reject `ACTION_FAILED` naming the failed action if one throws, otherwise commit and set the target state. Every step appends one log entry with the fields from the design; the log holds no wall-clock timestamp or random value (an `appendAuditEvent` timestamp comes from the supplied `now`). Export from `src/core/workflow/index.ts`.
    - _Requirements: 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12_

  - [ ] 9.3 Write per-code and behavior unit tests for the interpreter
    - Create `tests/core/registry/codes/no-enabled-transition.test.ts`, `unknown-action-workflow.test.ts` (kind `workflowRejection`), `action-failed.test.ts` (REQUIRED, each with `expectCoverage`). Also `tests/core/workflow/interpreter.test.ts`: guard-less transition fires, guard error recorded and transition skipped, priority and tie-break selection with all enabled ids logged, ordered action invocation, log entry content, rejected step leaves store deep equal and invokes nothing, a failing second action rolls back the first.
    - _Requirements: 17.4, 17.5, 17.6, 17.7, 17.10, 17.11, 17.12, 29.10_

  - [ ] 9.4 Create workflow arbitraries
    - Create `tests/support/arbitraries/workflow.ts` exporting `arbitraryWorkflow()` (valid by construction: one initial state, transitions referencing declared states, priorities, guards from `arbitraryBoolExpr` over a small field set, actions drawn mostly from the catalog with some unknown names and some failing parameters), `arbitraryEventSequence(workflow)` and `arbitraryRecordStore()`.
    - _Requirements: 17.3, 17.8, 17.9_

  - [ ] 9.5 Write property test for interpreter determinism
    - **Property 23: The Workflow_Interpreter is deterministic**
    - **Validates: Requirements 17.3**

  - [ ] 9.6 Write property test for declared-state invariant
    - **Property 24: The interpreter always ends in a declared state**
    - **Validates: Requirements 17.8**

  - [ ] 9.7 Write property test for rejected events
    - **Property 25: A rejected event changes nothing**
    - **Validates: Requirements 17.9**

  - [ ] 9.8 Write property test for transition selection
    - **Property 26: Transition selection honors priority and declaration order**
    - **Validates: Requirements 17.6**

  - [ ] 9.9 Write property test for action rollback
    - **Property 27: A failed action rolls back the whole transition**
    - **Validates: Requirements 17.12**

- [ ] 10. WeaveGuard and WeaveFusion interfaces, and core boundary tests
  - Build only the interfaces named in the design. Do not implement any concrete analyzer or importer.
  - _Requirements: 14.8, 24.1, 28.9, 28.12, 5.3_

  - [ ] 10.1 Implement the WeaveGuard analyzer interface
    - Create `src/core/guard/types.ts` and `src/core/guard/analyzers.ts` exporting `Analyzer`, an empty `analyzers` array, and `runAnalyzers(doc, registered = analyzers)` which concatenates each analyzer's output in registration order without modification. No concrete analyzer is written.
    - _Requirements: 24.1_

  - [ ] 10.2 Implement the WeaveFusion importer interface and fake importer
    - Create `src/core/fusion/importer.ts` exporting `SupportedFileType`, `ExtractedItem`, `ImportResult`, `Importer` (`parse` never throws; failures become `error` issues). Create the test-only `tests/core/fusion/fakeImporter.ts` (outside `src`) returning a fixed deterministic result and an `error` issue for a designated failing input. Do not create `src/core/fusion/fakeImporter.ts`.
    - _Requirements: 14.8_

  - [ ] 10.3 Write property test for the importer contract
    - **Property 22: The WeaveFusion importer contract is deterministic and never throws**
    - **Validates: Requirements 14.8**

  - [ ] 10.4 Write property test for the analyzer contract
    - **Property 29: WeaveGuard analyzers honor their shared contract**
    - **Validates: Requirements 24.1**
    - Include a unit contract test with a fake analyzer asserting `runAnalyzers` returns its output untouched and in order, and that the default registry is empty.

  - [ ] 10.5 Write core boundary tests
    - REQUIRED: `tests/core/lint-boundary.test.ts` greps `src/core/**/*.ts` for the five forbidden globals and four forbidden import roots; `tests/core/no-dynamic-code.test.ts` asserts `eval(`, `new Function` and `Function(` do not appear in `src/core/expression/**` and that no `import(` with a non-literal argument appears in `src/core/**`; `tests/core/no-throw-boundary.test.ts` calls every exported public function of `src/core/**` that exists at this point (weavespec, expression, workflow, guard, fusion) with crafted bad input and asserts it returns a tagged result instead of throwing (task 13.3 extends this test to `src/core/port`). Also confirm `npm run lint` reports a violation for a deliberately bad temporary file in `src/core` (create it, run lint, delete it, record the output in the execution log).
    - _Requirements: 5.3, 28.9, 28.12_

- [ ] 11. Checkpoint - core logic complete
  - Run `npm run typecheck`, `npm run lint` and `npm run test` (core project). Record results in the execution log. Fix real failures at their cause.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Local_Store (Dexie) and repositories
  - All storage code lives in `src/storage/**`, is client-only, and returns tagged results. It never throws across its public boundary.
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 25.5, 25.6, 25.7, 25.10_

  - [ ] 12.1 Implement the database and error mapping
    - Create `src/storage/errors.ts` (`StorageError`, `Result<T>`, `mapDexieError` with the design's mapping table). Create `src/storage/db.ts`: Dexie 4 database `schemweave`, schema version 1 with the ten tables and indexes from the design (`workspaces`, `projects`, `drafts` keyed by `projectId`, `importedDocuments`, `documentRevisions`, `simulationRecords`, `operationalRecords`, `publishedVersions` with unique `[projectId+versionNumber]`, `auditEvents`, `settings`), a lazily constructed singleton guarded by `typeof indexedDB !== 'undefined'`, `hook('updating')` and `hook('deleting')` on `publishedVersions` that throw `PUBLISHED_VERSION_IMMUTABLE`, and an open routine that writes a `schemaVersion` setting and returns `STORAGE_SCHEMA_NEWER` (changing nothing) when the stored value is higher than the compiled-in constant. Reserve the `db.version(2)` upgrade pattern in a comment only.
    - _Requirements: 8.1, 8.4, 8.5, 8.6, 8.10, 8.11, 10.3_

  - [ ] 12.2 Implement repositories
    - Create one module per table under `src/storage/repositories/`. Key behaviors: `drafts.saveDraft(projectId, doc)` runs `validate(doc)` and returns `{ ok: false, issues }` without opening any transaction when any `error` exists, otherwise writes the canonical text in one transaction (exactly one draft row per project); `publishedVersions` exposes only `create` (takes the document and a change summary, computes canonical JSON and SHA-256 inside the transaction, assigns `max(versionNumber)+1` or 1, persists nothing on failure, leaves the draft untouched), `get` and `list`, with no update or delete exported; `simulationRecords.deleteSelected` is scoped to its own table; `auditEvents` is append-only; all multi-record writes use a single `db.transaction('rw', ...)`. Simulation, operational and draft data stay in three separate tables with three separate modules.
    - _Requirements: 8.2, 8.3, 8.7, 8.9, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_

  - [ ] 12.3 Implement data management service functions
    - Create `src/storage/dataManagement.ts`: `exportAll({ includeOperationalRecords, includeAuditEvents })` returning one JSON-serializable object with all workspaces, projects and published versions plus each optional category only when selected (both false by default); `countWorkspaceRecords(workspaceId)`; `deleteWorkspace(workspaceId, confirmedName)` which snapshots every scoped row first, deletes in one transaction, returns the integer count removed, and on any failure restores the snapshot and returns an error stating no data was deleted; `projectsRepository.createFromImport(document)` creating a new Project with a new unique id in the active workspace and leaving existing projects unchanged.
    - _Requirements: 25.5, 25.6, 25.7, 25.8, 25.10_

  - [ ] 12.4 Write storage unit tests
    - Create `tests/storage/support/resetDb.ts` (delete and recreate the database between tests). Create per-code tests under `tests/storage/codes/` (REQUIRED, each with `expectCoverage` kind `storage`): `storage-access-denied.test.ts`, `storage-quota-exceeded.test.ts`, `storage-schema-newer.test.ts` (stored data untouched), `storage-write-failed.test.ts` (inject faults through `mapDexieError` inputs and a failing transaction), `published-version-immutable.test.ts` (direct Dexie update and delete both fail, row unchanged). Also `tests/storage/store.test.ts`: all ten tables round-trip a record; an upgrade test that opens a version-0 style database and preserves records; `saveDraft` rejects `error` issues and keeps the prior draft; `saveDraft` accepts a document that only has warnings; `deleteWorkspace` count, no removal before confirmation, restore on injected failure; `exportAll` category selection.
    - _Requirements: 8.2, 8.4, 8.5, 8.6, 8.9, 8.10, 8.11, 10.3, 25.5, 25.6, 25.7, 25.10, 29.10_

  - [ ] 12.5 Write property test for atomic batch writes
    - **Property 15: Local_Store batch writes are all-or-nothing**
    - **Validates: Requirements 8.3**

  - [ ] 12.6 Write property test for the draft-save gate
    - **Property 16: The draft-save validator gate is exact**
    - **Validates: Requirements 1.9, 8.2, 8.9**

  - [ ] 12.7 Write property test for Local_Store round-trip
    - **Property 17: Local_Store round-trip**
    - **Validates: Requirements 8.8**

  - [ ] 12.8 Write property test for version numbering
    - **Property 18: Published_Version numbering has no gaps or repeats**
    - **Validates: Requirements 10.6**

  - [ ] 12.9 Write property test for table separation
    - **Property 19: Simulation and Operational records never cross tables**
    - **Validates: Requirements 10.4, 10.5**

  - [ ] 12.10 Write property test for published-version stability
    - **Property 20: Draft edits never alter an existing Published_Version**
    - **Validates: Requirements 10.7**

- [ ] 13. WeavePort package logic
  - Service functions only. The pages are built in task 16.
  - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.9, 25.11_

  - [ ] 13.1 Implement the package envelope and export
    - Create `src/core/port/envelope.ts` (`WeavePortPackage`: `packageFormat` `schemweave-package`, `packageVersion`, `contentHash`, `spec`) and `src/core/port/export.ts` exporting `async exportProject(doc)`: run `validate`, return `{ ok: false, issues }` with no package when any `error` exists, otherwise serialize, hash the UTF-8 bytes of the spec text and return the package. Serialize the package text with the same canonical algorithm.
    - _Requirements: 25.1, 25.9_

  - [ ] 13.2 Implement package import
    - Create `src/core/port/import.ts` exporting `async importPackage(bytes)` with the checks in this strict order, stopping at the first failure: byte length at most 50 MiB (`PACKAGE_TOO_LARGE`); JSON parse and a single walk computing nesting depth (root depth 1) and WeaveSpec_Element count, rejecting depth over 64 or more than 100,000 elements (`PACKAGE_RESOURCE_LIMIT_EXCEEDED` naming the limit); recompute SHA-256 over the UTF-8 bytes of `spec` and compare (`PACKAGE_HASH_MISMATCH`); run `parseWeaveSpec(spec)` (which applies the migrator when the package version is older and validates); return the document. It writes nothing to the Local_Store.
    - _Requirements: 25.2, 25.3, 25.11_

  - [ ] 13.3 Write package unit tests
    - Create per-code tests under `tests/core/registry/codes/` (REQUIRED, each with `expectCoverage` kind `package`): `package-too-large.test.ts` (50 MiB plus one byte), `package-hash-mismatch.test.ts`, `package-resource-limit-exceeded.test.ts` (depth 65 and 100,001 elements, each naming its limit). Also `tests/core/port/port.test.ts`: not-JSON text rejected with issues; a package carrying a `0.9.0` spec imports and is migrated; a spec with validator errors is rejected with those issues; export of the fixture succeeds and export of an invalid document returns issues and no package. Extend `tests/core/no-throw-boundary.test.ts` to call `exportProject` and `importPackage` with crafted bad input and assert they return tagged results.
    - _Requirements: 25.1, 25.2, 25.3, 25.9, 25.11, 29.10_

  - [ ] 13.4 Write property test for export and import round-trip
    - **Property 30: WeavePort export/import round-trip**
    - **Validates: Requirements 25.4**

  - [ ] 13.5 Write property test for hash mismatch handling
    - **Property 31: A content-hash mismatch always and only fails import with PACKAGE_HASH_MISMATCH**
    - **Validates: Requirements 25.3**

  - [ ] 13.6 Write property test for export gating
    - **Property 32: Export is gated exactly by validator errors**
    - **Validates: Requirements 25.1, 25.9**

- [ ] 14. Checkpoint - core, storage and port complete
  - Run `npm run typecheck`, `npm run lint`, `npm run test` (all three Vitest projects). Record results in the execution log. Fix real failures at their cause.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 15. Route registry, Feature_Matrix and Status_Registry
  - _Requirements: 11.2, 11.3, 11.6, 11.8, 13.7, 13.8, 26.1, 34.1, 34.2, 34.3, 34.4, 34.5, 34.6, 34.7, 34.8, 34.9_

  - [ ] 15.1 Implement the route registry
    - Create `src/lib/routes.ts` exporting `ROUTES` with exactly the 22 routes from the design table (`path`, `title`, `module`, `primaryRequirementId`) and `PRIMARY_NAV` (the 11 entries, each linking to one of those routes: `/import`, `/schema`, `/workflow`, `/studio`, `/lab`, `/history`, `/analytics`, `/publish`, `/trace`, `/guard`, `/port`). `primaryRequirementId` is the Feature_Matrix row whose Status decides whether the route shows its feature page or the placeholder.
    - _Requirements: 11.2, 11.6_

  - [ ] 15.2 Create the initial Feature_Matrix
    - Create `docs/FEATURE_MATRIX.md`: one H1, then a single Markdown table with the columns `Requirement_ID | Module | Priority | Status | Route | Test Reference | Phase` and exactly 38 rows, one per requirement, using the `SW-<AREA>-<NNN>` codes defined in the design (`SW-SPEC-001` to `SW-HANDOFF-038`, where NNN is the requirement number; Requirements 1 to 4 use area `SPEC`, 5 and 6 `EXPR`, 9, 11 and 12 `SHELL`, and so on exactly as the design lists). `Route` holds a comma-separated list of route paths (empty for non-UI rows), `Phase` is `Foundation`, `Later` or `Mixed`. Set every `Status` to `planned` and `Test Reference` empty for now. Task 23.1 updates statuses strictly from evidence. Below the table add a bullet list (not a second table) giving the plan for the five Example_Applications: business domain, source file types and status `planned`.
    - _Requirements: 26.1, 34.1, 34.9_

  - [ ] 15.3 Implement the generator, checker and status helpers
    - Create `scripts/lib/featureMatrix.ts` with pure functions `parseMatrix(markdown)` (reads only the table with the header `Requirement_ID`), `checkMatrix(rows)` returning `ValidationIssue`s (`DUPLICATE_REQUIREMENT_ID`, `MISSING_TEST_REFERENCE` for `verified` rows with empty references and for `implemented` rows with empty references, `INVALID_MATRIX_ROW` for missing column, bad id format `SW-<2 to 10 uppercase letters>-<001..999>`, priority outside `must|should|could`, status outside the four values, module not 1 to 80 characters), and `buildRegistry(rows)` producing `byRequirementId`, `byModule`, `byRoute`. Create `scripts/gen-status-registry.ts` writing `src/lib/status-registry.generated.ts` (committed). Create `scripts/check-feature-matrix.ts`: report `FEATURE_MATRIX_UNREADABLE` first if the file is missing, otherwise run the checks plus a byte-for-byte comparison of the freshly generated registry against the committed file (mismatch is `INVALID_MATRIX_ROW`, "generated Status_Registry is out of date"), print every issue, exit 1 on any issue and 0 otherwise, and never modify `docs/FEATURE_MATRIX.md`. Create `src/lib/status.ts` with `resolveDisplayStatus(registry, moduleOrCapability)` returning the matching row's status or the literal `Status unavailable`, and `isPlaceholderRoute(path)` which is true only when the route's primary row status is `planned`. Run `npm run gen:status` and `npm run check:matrix` and record exit codes.
    - _Requirements: 11.3, 11.8, 13.7, 13.8, 34.4, 34.5, 34.6, 34.7, 34.8, 34.9_

  - [ ] 15.4 Write per-code matrix tests
    - Create `tests/scripts/codes/duplicate-requirement-id.test.ts`, `missing-test-reference.test.ts`, `feature-matrix-unreadable.test.ts`, `invalid-matrix-row.test.ts` (REQUIRED, each with `expectCoverage`; the unreadable case runs the script function against a missing path and asserts exit code 1 and an unmodified file). Also assert the real `docs/FEATURE_MATRIX.md` has 38 rows with unique ids, that the 22 routes of `ROUTES` each appear in the matrix Route column or are public, and that a stale generated file is reported.
    - _Requirements: 34.5, 34.6, 34.7, 34.8, 34.9, 29.10_

  - [ ] 15.5 Write property test for the matrix checker
    - **Property 34: The Feature_Matrix checker flags exactly the malformed rows**
    - **Validates: Requirements 34.6, 34.8**

  - [ ] 15.6 Write property test for displayed status
    - **Property 21: Displayed status never outpaces the Feature_Matrix, and absence means "Status unavailable"**
    - **Validates: Requirements 13.7, 13.8**

- [ ] 16. App_Shell
  - Next.js App Router, server components for static markup, client components only where needed. Do not create pages or logic for Later features. Every Later route renders the honest placeholder.
  - _Requirements: 7.2, 7.7, 8.4, 8.5, 8.10, 9.1, 9.3, 9.4, 9.5, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 13.1, 13.7, 13.8, 25.12_

  - [ ] 16.1 Create design tokens and UI primitives
    - Replace `src/app/globals.css` with the Tailwind v4 `@theme` token block from the design (colors for light and dark, radii, spacing, font sizes), a `.dark` override block, `:focus-visible` outline of 2px with offset, `overflow-x: clip` on `body`, and the `prefers-reduced-motion: reduce` rule setting animation and transition durations to 0 ms with an exempt class for loading and progress indicators. Create `src/lib/utils.ts` (`cn`), and `src/components/ui/` with `Button`, `Card`, `Badge`, `Dialog` (focus trap, `Esc` closes, `aria-modal`). Use `class-variance-authority` for variants. Import no Motion animation that ignores reduced motion.
    - _Requirements: 12.4, 12.6, 12.7, 12.8, 12.9_

  - [ ] 16.2 Create the root layout, theme control, navigation and storage indicator
    - Rewrite `src/app/layout.tsx` (server component, `export const dynamic = 'force-dynamic'`): read the nonce from `headers().get('x-nonce')`, mount `next-themes` with `light`, `dark`, `system` and the nonce, render the header with `PrimaryNav` (built from `PRIMARY_NAV`; below 768 px it is hidden and opened through a `MobileNavToggle` button with `aria-expanded`, keyboard operable), `ThemeToggle` (three options with the selected one indicated; if writing the selection to storage fails it still applies the theme for the session and shows "could not be saved"; an invalid or missing stored value resolves to system before first paint), `StorageIndicator` (always the literal text "Local browser storage" while the compile-time constant `CLOUD_SYNC_ENABLED` is `false`) and `StorageErrorBanner` plus a tiny client storage-error store that renders the Requirement 8.4, 8.5 and 8.10 messages synchronously with a link to `/data`. Put components under `src/components/shell/`.
    - _Requirements: 8.4, 8.5, 8.10, 9.1, 11.6, 12.1, 12.2, 12.3, 12.5, 12.10, 12.11, 12.12_

  - [ ] 16.3 Create shared components, placeholder pages, not-found and error boundaries
    - Create `src/components/shared/` with `StatusBadge` (four status colors plus "Status unavailable"), `NotAvailableControl` (renders "Not available", has no click handler and sends no request), `EmptyState`, and `UntrustedText` (renders text as a React text node so `<`, `>`, `&`, `"`, `'` display literally, and shows URLs as inert text, never as links or loaded resources). Create `src/components/shell/PlaceholderPage.tsx` showing the module name, the label "Planned" in the heading region, and the Requirement_IDs the Feature_Matrix maps to the route. Create a thin `page.tsx` for each of the 16 routes that are placeholders in the foundation phase (`/demo`, `/features`, `/docs`, `/import`, `/explorer`, `/schema`, `/rules`, `/workflow`, `/studio`, `/lab`, `/history`, `/analytics`, `/publish`, `/runtime`, `/trace`, `/guard`), each rendering the placeholder when `isPlaceholderRoute` is true and a clearly empty "feature not built" fallback otherwise (never invent features). Create `src/app/not-found.tsx` (states the page was not found and links to `/`), `src/app/error.tsx` (error summary limited to the first 200 characters, no stack, retry button calling `reset()`, nav stays visible because it is in the root layout) and `src/app/global-error.tsx`.
    - _Requirements: 7.2, 7.7, 9.3, 9.4, 9.5, 11.3, 11.4, 11.5, 11.7, 11.8_

  - [ ] 16.4 Create the landing page
    - Rewrite `src/app/page.tsx`: heading text "SCHEMWEAVE", the exact tagline "Weave your documents into software", eight module cards (WeaveFusion, WeaveSchema, WeaveFlow, WeaveStudio, WeaveLab, WeaveSync, WeaveInsights, WeaveDeploy) each with a `StatusBadge` from the Status_Registry (or "Status unavailable"), a "What works today" list built only from rows whose status is `implemented` or `verified`, and a statement that SCHEMWEAVE is a Frankenstein-category Kiroween 2026 entry that links to `docs/PRODUCT_VISION.md` and makes no claim of registration, eligibility or endorsement.
    - _Requirements: 13.1, 13.7, 13.8_

  - [ ] 16.5 Create the minimal workspace, project creation and settings pages
    - `src/app/workspace/page.tsx` (client): lists workspaces and projects from the Local_Store and offers to create the default workspace, `src/app/projects/new/page.tsx` (client): creates a Project with a minimal valid empty WeaveSpec_Document draft through the repositories, `src/app/settings/page.tsx`: theme control, the storage-mode statement, and a `NotAvailableControl` labeled "Cloud sync". Surface any `StorageError` through the storage-error store. No sign-in form, no sharing control.
    - _Requirements: 9.2, 9.3, 9.4, 11.8_

  - [ ] 16.6 Create the working data export and deletion page
    - `src/app/data/page.tsx` (client): the full-export section with the two unchecked checkboxes and a download built from `exportAll`; the delete section with a workspace selector, a live record count, a typed-name confirmation input that enables the delete button only when it matches the workspace name, cancel leaves the store unchanged, success displays the integer count removed, failure displays that no data was deleted. Do not render the placeholder for this route.
    - _Requirements: 25.5, 25.6, 25.7, 25.10, 25.12_

  - [ ] 16.7 Create the working WeavePort page
    - `src/app/port/page.tsx` (client): "Export current project" (calls `exportProject` on the selected project's draft, downloads the package JSON through a Blob link, or lists the returned issues with code, severity, path and message) and "Import package" (file input, calls `importPackage`, then `createFromImport`, and shows "Imported as project <name>" or the issue list). No drag-and-drop, batch or progress UI.
    - _Requirements: 25.1, 25.2, 25.3, 25.8, 25.9, 25.11, 25.12_

  - [ ] 16.8 Write UI unit tests
    - Create under `tests/ui/` (REQUIRED): `contrast.test.ts` (pure WCAG luminance function; body text pairs at least 4.5:1 and primary or focus pair at least 3:1 in both themes, reading the token values from `globals.css`); `placeholder.test.tsx` (names the module, shows "Planned", lists Requirement_IDs); `storage-indicator.test.tsx` (always the literal "Local browser storage"); `not-available.test.tsx` (no handler, no fetch call when clicked); `untrusted-text.test.tsx` (angle brackets, ampersands and quotes displayed literally, no element created, URL stays inert text); `mobile-nav.test.tsx` (toggle opens and closes with keyboard and pointer, `aria-expanded` updates); `error-boundary.test.tsx` (200-character cap, no stack, retry re-attempts and shows the boundary again on a second failure); `theme-toggle.test.tsx` (storage write failure message while the theme still applies); `landing.test.tsx` (name, tagline, eight modules each with a status, "Status unavailable" when a row is missing).
    - _Requirements: 7.2, 7.7, 9.1, 9.3, 11.5, 11.7, 12.5, 12.7, 12.8, 12.10, 13.1, 13.8_

  - [ ] 16.9* Write additional component tests
    - Cover `cn` and `cva` variant outputs and the `Dialog` focus trap and `Esc` behavior.
    - _Requirements: 12.8_

- [ ] 17. Security headers and CSP
  - _Requirements: 7.6, 35.3, 35.4_

  - [ ] 17.1 Implement the CSP builder and proxy
    - Check the pinned Next.js documentation for the proxy convention. If the pinned version uses `proxy.ts`, create `src/proxy.ts`; otherwise create `src/middleware.ts` with the same logic and record the choice. Create `src/lib/csp.ts` exporting a pure `buildCsp(nonce, isDev)` producing `default-src 'self'`; `script-src 'self' 'nonce-<nonce>' 'strict-dynamic'` (plus `'unsafe-eval'` only when `isDev`); `style-src 'self' 'nonce-<nonce>'`; `img-src 'self' data:`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`; `connect-src 'self'`. The proxy generates a 16-byte base64 nonce per request with Web Crypto, sets request header `x-nonce` for the root layout, and response headers `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Matcher excludes `_next/static`, `_next/image`, `favicon.ico`. Load no script, image or frame from another origin anywhere in the code.
    - _Requirements: 7.6, 35.3, 35.4_

  - [ ] 17.2 Write CSP unit tests
    - `tests/ui/csp.test.ts` (REQUIRED): production `script-src` contains neither `'unsafe-inline'` nor `'unsafe-eval'` and contains the nonce; `default-src 'self'` and `frame-ancestors 'none'` present; dev adds only `'unsafe-eval'`; two calls with different nonces differ only in the nonce.
    - _Requirements: 7.6, 35.3_

- [ ] 18. Check scripts and benchmark
  - _Requirements: 26.5, 26.6, 26.7, 32.5, 32.6, 35.2, 29.12, 17.4_

  - [ ] 18.1 Implement the fixture scanner
    - Create `scripts/lib/fixtureScan.ts` with a pure `scanContent(text, allowlist)` returning matches `{ line, category }` for email, phone (7 to 15 digits with optional separators) and national-id shapes that are not in the allow-list, never exposing the matched value. Create `scripts/check-fixtures.ts` walking `fixtures/`, loading `fixtures/synthetic-allowlist.json`, reporting `UNALLOWED_REAL_DATA_PATTERN` (path, line, category) and `FIXTURE_UNREADABLE` per file, exiting non-zero on any issue and 0 otherwise. Run `npm run check:fixtures` and record the exit code.
    - _Requirements: 26.5, 26.6, 26.7_

  - [ ] 18.2 Write fixture scanner unit tests
    - Create `tests/scripts/codes/unallowed-real-data-pattern.test.ts` and `tests/scripts/codes/fixture-unreadable.test.ts` (REQUIRED, with `expectCoverage`): each category matched, allow-listed value skipped, reported output never contains the matched text, unreadable file reports its path.
    - _Requirements: 26.5, 26.6, 26.7_

  - [ ] 18.3 Write property test for the fixture scanner
    - **Property 33: The fixture scanner's pattern detection is exact and deterministic**
    - **Validates: Requirements 26.5, 26.6**

  - [ ] 18.4 Implement the secret scanner
    - Create `scripts/lib/secretScan.ts` and `scripts/check-secrets.ts` scanning tracked files (`git ls-files`), the production client bundle under `.next/static` when it exists, and any log files the executor saved under the workspace, using the design's regex set. Print file path and line number only, never the matched value, exit non-zero on a match. Add `tests/scripts/secret-scan.test.ts` (REQUIRED) covering each pattern and the no-value-printed rule.
    - _Requirements: 35.2_

  - [ ] 18.5 Implement the Kiro usage checker
    - Create `scripts/lib/kiroUsage.ts` and `scripts/check-kiro-usage.ts`: for every entry in `docs/KIRO_USAGE.md` (entry format: `- **<feature>** | <YYYY-MM-DD> | <repo-relative path>[, <path>]`) report `KIRO_USAGE_UNVERIFIED_ENTRY` with the line number when the artifact path is absent, the date is not a valid calendar date, or the path does not exist; exit non-zero on any error and never modify the file. Add `tests/scripts/codes/kiro-usage-unverified-entry.test.ts` (REQUIRED, with `expectCoverage`) using temporary files.
    - _Requirements: 32.5, 32.6_

  - [ ] 18.6 Implement the benchmark report
    - Create `scripts/bench.ts`: steps a 100-state, 500-transition synthetic workflow for N events, times a Dexie-free validate of a 1,000-element document, prints timings and the environment (OS, CPU model, Node version), writes them to `docs/bench-results.json`, and always exits 0. It reports, never gates (Performance_Targets).
    - _Requirements: 17.4, 29.12_

  - [ ] 18.7 Write the Code_Registry coverage meta-test
    - Create `tests/core/registry/coverage.test.ts` (REQUIRED): statically scan `tests/**/*.ts` and `tests/**/*.tsx` for `expectCoverage('<CODE>', '<kind>')` markers and assert every registry entry with phase `Foundation` is referenced at least once, failing with the exact list of uncovered `(code, kind)` pairs. The audit code `SPEC_MIGRATED` and the `workflowRejection` `UNKNOWN_ACTION` must each be covered.
    - _Requirements: 29.9, 29.10_

- [ ] 19. Kiro steering documents and hooks
  - _Requirements: 30.1, 30.2, 30.3, 30.4, 30.5, 31.1, 31.2, 31.3, 31.4, 31.5, 31.6, 31.7_

  - [ ] 19.1 Create the seven always-included steering documents
    - Create `.kiro/steering/product.md`, `structure.md`, `tech.md`, `security.md`, `design-system.md`, `testing.md`, `workflow-invariants.md`. Each starts with YAML front matter `inclusion: always` (no `fileMatch`), has at least one heading and at least 200 characters of body text, and is written from the real repository, not boilerplate.
    - `structure.md`: list exactly one existing top-level source directory for each area: WeaveSpec core `src/core/weavespec`, expression language `src/core/expression`, workflow interpreter `src/core/workflow`, storage `src/storage`, module code `src/modules`, user interface `src/components`. No directory under more than one area. Because `src/modules` must exist, create one `src/modules/<module>/metadata.ts` per design module folder (`weave-fusion`, `weave-schema`, `weave-flow`, `weave-studio`, `weave-lab`, `weave-sync`, `weave-insights`, `weave-deploy`, `weave-trace`, `weave-guard`, `weave-port`), each exporting only the module name, its routes and its requirement ids as constants. No Later logic.
    - `workflow-invariants.md`: numbered entries for Requirements 6, 10, 16 and 17 (at least one each), each citing `Req X.Y`, stating one true-or-false rule, and naming the constrained component (for example Req 17.9 constrains `src/core/workflow/interpreter.ts`).
    - `security.md`: explicit prohibitions for dynamic code execution (`eval`, `Function`, dynamic `import` of user text), secret exposure (committed secrets or `.env`, logged secrets, bundled secrets) and automatic enabling of paid services (Cloud_Sync and any paid runtime AI service only by explicit user action).
    - `design-system.md`: the token names and values from `src/app/globals.css`, light and dark listed separately.
    - _Requirements: 30.1, 30.2, 30.3, 30.5, 28.8, 12.6_

  - [ ] 19.2 Create the manual release-validation steering document
    - Create `.kiro/steering/release-validation.md` with front matter `inclusion: manual` instructing the agent to run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` in that order, report each step passed or failed with its exit code, name the failing step and never report success if any step fails. Record the substitution (manual steering instead of an unsupported manual hook trigger) in `docs/ARCHITECTURE.md` later (task 20.1).
    - _Requirements: 31.3, 31.4_

  - [ ] 19.3 Create the Kiro hooks
    - Create exactly two files in `.kiro/hooks/`, using the v1 JSON format `{"version":"v1","hooks":[{...}]}`: `workflow-core-validation.json` (`trigger: "PostFileSave"`, `matcher` a regex matching only `src/core/weavespec`, `src/core/expression` and `src/core/workflow` TypeScript files with either path separator, action `command` `npm run test:core`, `timeout: 120`) and `spec-task-validation.json` (`trigger: "PostTaskExec"`, action `command` `npm run validate:quick`, `timeout: 120`). Both are read-only checks. Define no third hook and no hook that fires on every file save or prompt submission. If the `createHook` tool is available use it; otherwise write the JSON directly and record that in the execution log.
    - _Requirements: 31.1, 31.2, 31.5, 31.6, 31.7_

  - [ ] 19.4 Write Kiro configuration tests
    - Create `tests/core/kiro-config.test.ts` (REQUIRED): seven steering files exist with `inclusion: always`, a heading and at least 200 body characters; `release-validation.md` has `inclusion: manual`; `workflow-invariants.md` has at least one numbered entry citing each of Requirements 6, 10, 16 and 17; `security.md` mentions all three prohibitions; `structure.md` lists the six directories, each exists, none repeated; hooks directory has at most 3 hook files, each parses as JSON with the v1 shape, the matcher regex matches `src/core/workflow/interpreter.ts` and `src\core\expression\parser.ts` and does not match `src/storage/db.ts`; `.gitignore` does not ignore `.kiro/steering`, `.kiro/specs` or `.kiro/hooks`.
    - _Requirements: 28.8, 30.1, 30.2, 30.3, 30.4, 30.5, 31.5, 31.7_

- [ ] 20. Planning documents (except HANDOFF.md)
  - Write documents from the real repository state. Label any capability whose Feature_Matrix status is `planned` or `in-progress` as "Planned" or "In progress" and never describe it as working (Requirement 33.9). Each document has one level-1 heading and at least 200 non-whitespace body characters.
  - _Requirements: 33.1, 33.2, 33.3, 33.4, 33.5, 33.6, 33.7, 33.8, 33.9, 33.10, 27.5, 16.6, 35.6, 37.3, 29.5, 29.12, 32.2, 32.3, 32.4_

  - [ ] 20.1 Write product and architecture documents
    - `docs/PRODUCT_VISION.md` (including the statement that competition registration and eligibility are not established and no claim of registration, eligibility or endorsement), `docs/PRODUCT_REQUIREMENTS.md`, `docs/ARCHITECTURE.md` (runtime shape, layering, the XState versus custom interpreter comparison on at least three named criteria with a decision and a one-sentence rationale each, the CSP trade-off, the manual-steering substitution for a manual hook), `docs/DATA_MODEL.md`.
    - _Requirements: 27.5, 33.1, 33.9, 37.3_

  - [ ] 20.2 Write the WeaveSpec and design system documents
    - `docs/WEAVESPEC.md`: every top-level element type with fields; current `specVersion` 1.0.0, lowest supported 0.9.0 and the bump rule; migrator behavior including the `0.9.0 to 1.0.0` mapping and its rationale and the additive `sourceSpecVersion`/`targetSpecVersion` audit fields; the Expression_Language EBNF and precedence table; the Approved_Action catalog (name, parameters, effect); the rule-pattern grammar section (Later patterns documented with at least one example each and labeled Planned); every Validation_Issue code with severity, phase and condition; separately every Syntax_Error, Evaluation_Error, Storage_Error and Audit_Event action code with meaning and phase. Generate the code tables from `CODE_REGISTRY` by script or copy them exactly. `docs/DESIGN_SYSTEM.md`: tokens identical to `.kiro/steering/design-system.md`, theme behavior, component inventory by name, accessibility rules (4.5:1, keyboard operability, visible focus, reduced motion).
    - _Requirements: 4.1, 12.6, 16.6, 33.2, 33.6, 33.7, 33.8, 33.10_

  - [ ] 20.3 Write security, testing and deployment documents
    - `docs/SECURITY_MODEL.md`: separate sections for local browser persistence, optional Cloud_Sync and multi-user access (each stating where data is stored, what leaves the device and its status), and a threat model with sections for malicious documents, expression injection, cross-site scripting, local data tampering and loss of local data (affected asset and at least one mitigation or recorded accepted residual risk each). `docs/TESTING_STRATEGY.md`: the reference environment (OS, CPU class, browser, Node version taken from the real machine), and one label (property test, unit test, integration test, end-to-end test or none) for every `[Foundation]` acceptance criterion by requirement and criterion number, with a 1 to 300 character reason for each `none`. `docs/DEPLOYMENT.md`: numbered Vercel steps (connect repository, `next build`, verify `https://schemweave.vercel.app/` loads the landing page) and a statement that deployment is performed by the owner.
    - _Requirements: 29.5, 29.12, 33.3, 33.5, 35.6_

  - [ ] 20.4 Write references, roadmap and Kiro usage documents
    - Complete `docs/RESEARCH_REFERENCES.md` (only sources actually consulted, each with title, `https://` URL and `YYYY-MM-DD` date, one entry per pinned dependency version). `docs/IMPLEMENTATION_ROADMAP.md` (Foundation delivered versus Later phases and the five Example_Applications plan). `docs/KIRO_USAGE.md`: the first section states that Kiro is the development agent and no Platform runtime component calls or depends on Kiro; then one entry per real use in the entry format of task 18.5 (specs, steering, hooks, property-based testing), each with a valid date and repository-relative artifact paths that exist. Run `npm run check:kiro-usage` and record its exit code.
    - _Requirements: 27.6, 32.2, 32.3, 32.4, 33.4_

- [ ] 21. End-to-end tests
  - Playwright against the production build and start sequence from the config.
  - _Requirements: 7.6, 11.9, 12.2, 12.3, 12.4, 12.8, 12.9, 12.12, 29.4, 35.3_

  - [ ] 21.1 Write the landing, theme and planned-route flow
    - `tests/e2e/landing-theme-planned.spec.ts` (REQUIRED): load `/`, assert "SCHEMWEAVE" and the exact tagline are visible; select dark and assert it applies without a full page reload (use a window marker) and persists after reload; open a route whose status is `planned` (for example `/schema`) and assert "Planned" is displayed. Must complete within 60 seconds.
    - _Requirements: 9.5, 11.3, 12.2, 12.3, 13.1, 29.4_

  - [ ] 21.2 Write the security header test
    - `tests/e2e/headers.spec.ts` (REQUIRED): request a route and assert the CSP has `default-src 'self'`, `frame-ancestors 'none'`, a `script-src` containing neither `'unsafe-inline'` nor `'unsafe-eval'`, and the `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` headers. Also assert no request to a foreign origin is made while loading the landing page.
    - _Requirements: 7.6, 35.1, 35.3, 35.4_

  - [ ] 21.3 Write the viewport overflow test
    - `tests/e2e/viewport-overflow.spec.ts` (REQUIRED): for every one of the 22 routes at widths 320 and 1920, assert `document.documentElement.scrollWidth` equals `clientWidth`; assert an unknown path shows the not-found page with a link to `/`.
    - _Requirements: 11.2, 11.4, 12.4_

  - [ ] 21.4 Write the keyboard, preference and navigation tests
    - `tests/e2e/shell-behavior.spec.ts` (REQUIRED): at width 400 the primary nav is hidden and opens through the keyboard-operable toggle; every nav link is reachable with Tab and shows a visible focus outline of at least 2px; activating a nav entry shows the target route within 1,000 ms without a full page reload; with `reducedMotion: 'reduce'` emulated, animated elements report a 0 ms duration; with the theme set to system, emulating a color-scheme change switches the theme within 1 second.
    - _Requirements: 11.9, 12.5, 12.8, 12.9, 12.12_

  - [ ] 21.5* Write the automated accessibility scan
    - `tests/e2e/accessibility.spec.ts`: run `@axe-core/playwright` with the `wcag2a` and `wcag2aa` tags on `/` and one placeholder route and assert zero violations.
    - _Requirements: 12.7, 12.8_

- [ ] 22. Checkpoint - full validation run
  - Run the complete validation sequence, capture real output, fix verified failures at their cause (never weaken or delete a test to pass), and rerun until green or until a genuine blocker is recorded.
  - Ensure all tests pass, ask the user if questions arise.

  - [ ] 22.1 Run every foundation check and record results
    - Run, in this order, recording command, exit code and pass/fail/skipped counts in the execution log: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run gen:status`, `npm run check:matrix`, `npm run check:fixtures`, `npm run check:secrets` (after the build so the bundle is scanned), `npm run check:kiro-usage`, `npm run build`, `npm run test:e2e`, `npm run bench`, `npm audit`. Also run `git check-ignore -v` for the ignore expectations, and stage every foundation file that is not ignored with `git add` using explicit paths (do not commit unless the owner asks; do not stage ignored files). Record any `high` or `critical` audit finding with package, advisory id and severity.
    - _Requirements: 28.2, 28.3, 28.4, 28.7, 28.10, 28.11, 29.7, 35.2, 35.5, 38.2, 38.3, 38.6_

  - [ ] 22.2 Fix verified failures and rerun
    - For each failing check, diagnose the root cause, fix the code, and rerun the failing check and every check that could be affected. Record each failure, fix and rerun. If a failure cannot be fixed, record it as a known blocker with command, exit code and an output summary of at most 20 lines, and do not mark features that depend on it `implemented` or `verified`. For each `high` or `critical` audit finding record a decision of `upgrade`, `replace` or `accept-risk` with a written justification.
    - _Requirements: 28.11, 29.6, 29.8, 35.5, 38.3_

- [ ] 23. Evidence-based status update, handoff and verdict
  - _Requirements: 34.2, 34.3, 34.4, 37.5, 37.6, 38.1, 38.2, 38.3, 38.5, 38.6, 38.8_

  - [ ] 23.1 Update the Feature_Matrix and README strictly from evidence
    - For each of the 38 rows set the status from the execution log only: `verified` only when every `[Foundation]` criterion is met and at least one passing automated test file or name is recorded in `Test Reference`; `implemented` when criteria are met but no passing test exists; `in-progress` when code exists but criteria are not all met or a dependent check failed; `planned` for rows with no code. Rows with Later criteria remain at most `in-progress` unless the matrix row is explicitly the Foundation subset (state that in `Phase`). Never raise a status because a run was skipped (Requirement 38.5). Run `npm run gen:status` then `npm run check:matrix` and record exit codes. Update the module statuses in `README.md` to equal the matrix.
    - _Requirements: 34.2, 34.3, 34.4, 37.6, 38.5_

  - [ ] 23.2 Write docs/HANDOFF.md from the execution log
    - Sections, each with its own heading: completed work; architecture decisions (including the `shadcn` dependency interpretation, the `src/proxy.ts` versus middleware choice, the additive audit fields, the manual-steering release validation, and every deviation from the design); files created (one workspace-relative path per entry, taken from `git status`); commands executed (each with exit code); actual test results (command, exit code, pass/fail/skipped counts copied from real output; list every failed or skipped test by name with a 1 to 500 character reason); known blockers (including any path left unchanged because it pre-existed, failing checks with at most 20 lines of output each, and any checks marked `not run` with the reason and no result recorded); unimplemented features (every matrix entry whose status is `planned` or `in-progress`, and none that is `implemented` or `verified`); next-phase instructions as numbered steps each naming a command or file. Record the license: MIT, copyright holder `SCHEMWEAVE contributors`, status "pending owner confirmation". Record the `npm audit` decisions.
    - _Requirements: 29.6, 35.5, 37.5, 38.1, 38.2, 38.3, 38.6, 38.8_

  - [ ] 23.3 Write the documentation structure test and rerun affected checks
    - Create `tests/core/docs.test.ts` (REQUIRED): all 14 files exist in `docs/`, each with exactly one level-1 heading and at least 200 non-whitespace body characters; `docs/RESEARCH_REFERENCES.md` entries have `https://` URLs and valid dates; `docs/WEAVESPEC.md` mentions every code in `CODE_REGISTRY`; `docs/DESIGN_SYSTEM.md` and `.kiro/steering/design-system.md` contain the same token names and values; `docs/PRODUCT_VISION.md` and `README.md` contain no claim of registration, eligibility or endorsement. Rerun `npm run test`, `npm run check:matrix`, `npm run check:kiro-usage`, `npm run lint`, `npm run typecheck`, and, because the Feature_Matrix changed, `npm run build` and `npm run test:e2e`, and append the results to the execution log and the matching section of `docs/HANDOFF.md`.
    - _Requirements: 33.1, 33.2, 33.4, 33.8, 12.6, 37.3, 37.4_

  - [ ] 23.4 Issue the GO or NO-GO verdict
    - Add a final "Verdict" section to `docs/HANDOFF.md`. GO only if typecheck, lint, test, test:e2e, build and all check scripts exited 0 in their latest recorded run and no failing or skipped required test remains. Otherwise NO-GO, listing each blocker. Summarize the verdict to the user. Do not start any Part B task.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 38.1, 38.3, 38.5_

### Part B: Later-Phase Tasks (NOT executed in Prompt 01; handled by Prompts 02-09)

These entries are placeholders that record scope and requirement numbers only. They have no executable sub-steps. A "run all tasks" action must skip them: every entry is tagged "(LATER PHASE - do not execute in Prompt 01)". Each is planned in the Feature_Matrix and stays `planned` until its owning prompt delivers working, tested behavior.

- [ ] 24. WeaveFusion importers and document explorer (LATER PHASE - do not execute in Prompt 01)
  - Real XLSX, PDF, DOCX, CSV, JSON, TXT and Markdown importers behind the Foundation importer interface, untrusted-content limits, duplicate detection and the document explorer.
  - _Requirements: 7.4, 7.5, 7.8, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.9, 14.10, 14.11, 14.12_

- [ ] 25. WeaveSchema inference and schema designer (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10_

- [ ] 26. Business rule extraction and rule review (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.7, 16.8_

- [ ] 27. WeaveFlow visual workflow builder (LATER PHASE - do not execute in Prompt 01)
  - React Flow canvas wired to the Draft_Configuration. The Foundation interpreter is already built.
  - _Requirements: 17.1, 17.2_

- [ ] 28. WeaveStudio application generation and runtime (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9_

- [ ] 29. WeaveLab simulation and validation (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9_

- [ ] 30. WeaveSync diffing, candidate changes and version history (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.6, 20.7, 20.8_

- [ ] 31. WeaveInsights analytics (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5, 21.6, 21.7, 21.8_

- [ ] 32. WeaveDeploy publication UI and version activation (LATER PHASE - do not execute in Prompt 01)
  - Reuses the Foundation Published_Version storage primitives.
  - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9, 22.10_

- [ ] 33. WeaveTrace provenance UI (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 23.2, 23.3, 23.4, 23.5, 23.6, 23.7_

- [ ] 34. WeaveGuard concrete analyzers and publish-flow wiring (LATER PHASE - do not execute in Prompt 01)
  - Analyzers plug into the Foundation analyzer interface.
  - _Requirements: 24.2, 24.3, 24.4, 24.5, 24.6, 24.7_

- [ ] 35. WeavePort full user experience (LATER PHASE - do not execute in Prompt 01)
  - Richer UX beyond the minimal Foundation `/port` and `/data` pages, including Published_Version export from WeaveDeploy.
  - _Requirements: 22.10, 25.12_

- [ ] 36. Public experiences: demo, features and documentation viewer (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6_

- [ ] 37. Five Example Applications (LATER PHASE - do not execute in Prompt 01)
  - Inventory management, employee leave management, university transcript processing, procurement approvals, IT asset maintenance, all with Synthetic_Records.
  - _Requirements: 26.3, 26.4_

- [ ] 38. Optional Semantic_Extension (LATER PHASE - do not execute in Prompt 01)
  - _Requirements: 36.1, 36.2, 36.3, 36.4, 36.5, 36.6, 36.7, 36.8_

- [ ] 39. Cloud_Sync, only if ever built (LATER PHASE - do not execute in Prompt 01)
  - Not part of the dependency tree or running code in the Foundation phase.
  - _Requirements: 9.6, 9.7, 9.8, 9.9_

## Notes

- Part A is the only part executed in Prompt 01. Part B entries are placeholders and must be skipped by any "run all tasks" action.
- Tasks marked with `*` are optional (16.9, 21.5). All other test sub-tasks, all per-code unit tests and every property test are REQUIRED because the owner requires real evidence.
- Each property test references its Property number from the design and the requirement clause it validates, and lives in its own file.
- Checkpoints (11, 14, 22) run the real commands and fail the run on real failures. Never weaken or delete a test to make it pass.
- Status labels in `docs/FEATURE_MATRIX.md`, `README.md` and the landing page may never exceed what the execution log proves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "1.4"] },
    { "id": 3, "tasks": ["1.5"] },
    { "id": 4, "tasks": ["2.1"] },
    { "id": 5, "tasks": ["2.2", "3.1"] },
    { "id": 6, "tasks": ["3.2", "4.1"] },
    { "id": 7, "tasks": ["3.3", "4.2", "4.3", "5.1"] },
    { "id": 8, "tasks": ["5.2", "5.3"] },
    { "id": 9, "tasks": ["6.1", "7.1"] },
    { "id": 10, "tasks": ["6.2", "7.2"] },
    { "id": 11, "tasks": ["6.3", "7.3"] },
    { "id": 12, "tasks": ["6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "6.10", "7.4", "7.5"] },
    { "id": 13, "tasks": ["7.6", "8.1"] },
    { "id": 14, "tasks": ["8.2", "9.1"] },
    { "id": 15, "tasks": ["8.3", "8.4", "8.5", "8.6", "8.7", "9.2"] },
    { "id": 16, "tasks": ["9.3", "9.4", "10.1", "10.2"] },
    { "id": 17, "tasks": ["9.5", "9.6", "9.7", "9.8", "9.9", "10.3", "10.4", "10.5"] },
    { "id": 18, "tasks": ["12.1", "13.1"] },
    { "id": 19, "tasks": ["12.2", "13.2"] },
    { "id": 20, "tasks": ["12.3", "13.3"] },
    { "id": 21, "tasks": ["12.4", "13.4", "13.5", "13.6"] },
    { "id": 22, "tasks": ["12.5", "12.6", "12.7", "12.8", "12.9", "12.10"] },
    { "id": 23, "tasks": ["15.1", "15.2", "16.1", "17.1"] },
    { "id": 24, "tasks": ["15.3", "17.2", "18.1"] },
    { "id": 25, "tasks": ["15.4", "15.5", "15.6", "16.2", "18.2", "18.3", "18.4", "18.5", "18.6"] },
    { "id": 26, "tasks": ["16.3"] },
    { "id": 27, "tasks": ["16.4", "16.5", "16.6", "16.7"] },
    { "id": 28, "tasks": ["16.8", "16.9", "19.1", "19.2", "19.3"] },
    { "id": 29, "tasks": ["19.4", "20.1", "20.2", "20.3", "20.4", "21.1", "21.2", "21.3", "21.4", "21.5"] },
    { "id": 30, "tasks": ["18.7"] },
    { "id": 31, "tasks": ["22.1"] },
    { "id": 32, "tasks": ["22.2"] },
    { "id": 33, "tasks": ["23.1"] },
    { "id": 34, "tasks": ["23.2"] },
    { "id": 35, "tasks": ["23.3"] },
    { "id": 36, "tasks": ["23.4"] }
  ]
}
```
