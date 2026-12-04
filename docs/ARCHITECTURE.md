# Architecture

## Runtime shape

One npm package and one Next.js 16 App Router build, deployed to Vercel with no custom server. All product logic runs in the user's browser: WeaveSpec parsing, validation, the expression language, the workflow interpreter and Dexie storage. The only server-side code is the Next.js render of the page shell and `src/proxy.ts`, which sets the Content-Security-Policy and other headers. Kiro is a development tool only. No runtime component calls it.

## Layering

```text
src/app, src/components      routes and UI (React, Next.js)
        |
src/storage                  Dexie database, repositories (browser only)
        |
src/core/*                   pure logic: weavespec, expression, workflow, registry,
                             guard, fusion, port. No React, Next.js or browser globals.
```

The dependency direction is one way. `src/core` imports only from `src/core` and `zod`. ESLint (`no-restricted-imports`, `no-restricted-globals`) and `tests/core/lint-boundary.test.ts` enforce this. `src/modules` holds one metadata file per module until that module's phase starts. Every function that can fail returns a tagged result. SHA-256 hashing uses Web Crypto and is async.

## Workflow engine decision: custom interpreter, not XState

| Criterion | Custom deterministic interpreter | XState v5 |
|---|---|---|
| Deterministic, auditable action log | The log entry shape is ours, so "no wall-clock or random value" is a direct property of the code. | Built around actors and effects, so a clean log means suppressing most of its features. |
| Rollback when an action fails | A structured clone before the actions and a try/catch gives all-or-nothing in a few lines. | Actions are fire-and-forget side effects, so the same rollback loop would still have to be written around it. |
| Workflows as plain WeaveSpec data | The interpreter reads `workflows[]` directly with no translation layer. | Machines are defined in code, so every edit needs a mapping that must be kept in sync. |
| Dependency surface | No runtime dependency. | A sizeable dependency for features (parallel states, actors, services) that are not used. |
| Property-based testing | A pure function from workflow, state and events to state and log. | Testable, but through a stateful actor API. |

**Decision:** build the custom interpreter. Rationale: determinism, rollback and plain-data workflows are the product's core promises, and XState would add translation and suppression code to deliver them. The Planned visual builder may still use React Flow or XState tooling for authoring without feeding any XState semantics into the interpreter. That question is deferred.

## Content-Security-Policy: nonce through the proxy

The CSP forbids `unsafe-inline` and `unsafe-eval` in production script sources. Next.js injects inline bootstrap scripts, so a plain static header cannot meet that rule. Options reviewed:

- Static header with `unsafe-inline`: rejected, it violates the requirement.
- Hash-based CSP with Next.js subresource integrity: would keep pages static, but Next.js still documents it as experimental (checked on the Next.js CSP guide on 2026-11-30). A security header should not rest on an experimental flag.
- **Chosen: per-request nonce minted in `src/proxy.ts`.** The proxy sets the nonce on the request (so Next.js tags its own scripts) and the CSP on the response. The root layout reads the nonce and passes it to the theme script.

Consequence: every page is rendered per request (the build output marks all routes dynamic) and cannot be served from the CDN cache as static HTML. JavaScript, CSS and other assets under `/_next/static` are still cached. The pages are small shells and all logic is client-side, so the cost is a short server render per navigation within the free tier. The root layout exports `dynamic = "force-dynamic"` as a guard, so removing the nonce read can never silently produce cached HTML with a stale nonce.

Review outcome (Foundation phase): no change to the design. Re-evaluate when Next.js marks hash-based CSP stable. Reducing dynamic rendering without weakening the CSP is not possible today.

## Manual release validation

Kiro offers no on-demand trigger for newly created hooks. The substitute is `.kiro/steering/release-validation.md` (manual inclusion) plus the npm script `validate:release` (type check, lint, tests, build in that order). No slash command is defined. Automatic hooks are limited to two: a file-save hook scoped to the WeaveSpec, expression and workflow directories, and a post-task hook that runs the quick validation.

## Dependency decisions

Versions are pinned exactly. The newest majors were not assumed compatible. TypeScript 5.9, ESLint 9, Vitest 4, Vite 7, jsdom 27 and Plugin React 5 were chosen after checking peer ranges and Node support (the reference machine runs Node 25, which several newest majors do not list). The reasons are in the execution log. `shadcn` is a dev dependency, and the UI components are hand-written in its conventions with class-variance-authority, clsx and tailwind-merge. ESLint 9 is flagged deprecated upstream, which is a recorded follow-up.

## Deviations from the design

- Zod 4 API (`z.record(z.string(), z.unknown())`).
- `tsconfig` uses `jsx: react-jsx`, which Next.js 16 requires.
- Published_Version canonical JSON and its SHA-256 are computed immediately before the transaction opens, because awaiting Web Crypto inside an IndexedDB transaction lets the transaction auto-commit. The transaction reads the highest number and inserts atomically.
- Requirement 10 is assigned the area code STORE (SW-STORE-010), because the design's area list omits it.
- Expression evaluation does not short-circuit `and` and `or`, so type errors in either operand are always reported.
- Parser nesting is capped at 256 levels to protect the stack.
- The audit event schema has optional `sourceSpecVersion` and `targetSpecVersion` fields.
- A confirmed workspace deletion is the only code path allowed to remove Published_Version rows. The storage hook otherwise rejects every update and delete.

## Build environment pitfall found during testing

Playwright sets `NODE_ENV=test` for its own process and its children. A production build made under `NODE_ENV=test` made the bundled proxy see a non-production environment, and the response CSP gained `'unsafe-eval'` in `script-src`. The end-to-end header test caught this. `playwright.config.ts` now sets `NODE_ENV=production` for the web server it starts. Vercel always builds with `NODE_ENV=production`. Never build for release with another `NODE_ENV` value, and keep the header test.

## Phase 02: public site and workspace shell

- **Route groups.** `src/app/(site)` holds the public pages (`/`, `/demo`, `/features`, `/docs`) with a marketing header and footer. `src/app/(app)` holds the 18 workspace routes inside `WorkspaceProvider` and `AppShell`. The URL set is unchanged: still exactly 22 routes, so the not-found rule of Requirement 11.4 holds. Both groups have their own error boundary under their layout, so navigation stays visible when a page fails.
- **No per-project URLs.** Project overview, rename, duplicate, delete and switching work through an active project held in context and persisted in the Dexie `settings` table (`activeProjectId`, `pref:sidebarCollapsed`). A route such as `/projects/[id]` would add a 23rd route, so it was not used.
- **Read-only module views.** Schema, rules, workflow, studio, lab, history, publishing, trace and validation pages render real data from the active project's draft through `useDraft`. They sit inside a page frame with the module's real Feature_Matrix status and a development-state panel. This replaces the pure placeholder page of Requirement 11.3 for modules that have partial code, and the status label still reads "Planned" for modules with no code.
- **Fonts and motion.** Geist is bundled by the `geist` package through `next/font/local`, so no request leaves the origin. Animation is CSS keyframes only, because the CSP forbids inline style attributes.
- **Brand assets** are generated from one geometry module by `npm run gen:brand`.

## Phase 05: WeaveFlow runtime and WeaveLab

The custom interpreter stays. Phase 05 found no defect that would justify XState. It extended the interpreter in one additive way: `step` and `run` take an optional `evaluateGuard`, so WeaveFlow can evaluate guards and named rules with exact decimals against the record. Without the option, every Foundation property (P23 to P27) runs unchanged.

Layers, from pure to effectful:

- `src/core/flow/kinds.ts`: node kinds. Automatic kinds move on with the reserved event `auto`; waiting kinds wait for a person; final kinds end the instance.
- `src/core/flow/analyze.ts`: the workflow analyzer, registered with WeaveGuard. Its errors block compilation, publication and running.
- `src/core/flow/compile.ts`: a workflow plus the executable rules it names, checked and parsed once.
- `src/core/flow/engine.ts`: instances, roles, approvals, data submission, visit limits, idempotent events and the transition history. One call runs the person's event and every automatic step after it, through `step`, or changes nothing. The engine reads no clock and no storage.
- `src/core/flow/generate.ts` and `edit.ts`: proposals from approved rules and procedures, and the designer's pure edits.
- `src/core/lab/simulate.ts`: WeaveLab. It runs the same engine against the draft, in memory.
- `src/storage/repositories/flow.ts`: publication (gated by the validator and every analyzer), the runtime transaction (instance, processed event, operational records and audit events together), reference records, designer layout and simulation results.
- `src/components/flow` and `src/components/lab`: the React Flow canvas, the list and inspector, the run view and the laboratory.

Storage schema version 3 adds `workflowInstances` and `workflowEvents`. Workspace and project deletion include them.

Deviation: publication creates a Published_Version and its `PUBLISH_CREATED` audit event, but marks no version active (Requirement 22.3 and 22.7 belong to WeaveDeploy). An instance instead pins the version chosen when it starts, by default the newest runnable one.

## Phase 06: generated applications, WeaveStudio, WeaveInsights and WeaveDeploy

- **One generic renderer.** `resolveApp(doc)` (`src/core/app/resolve.ts`) turns any valid WeaveSpec into pages, forms, tables and a dashboard. What the model leaves unconfigured is derived from its shape and written deterministically by `completeConfig` when the person presses Generate in the studio. There is no per-domain React code, and a source scan test enforces it. A second model that is not one of the original demo templates (allotment gardens) and the venue bookings sample both run through the same code.
- **Builder and application are separate.** `/studio` is the builder inside the workspace shell. `/runtime` renders with its own frame (`AppShell` returns only its children for that path) and runs the active published version, else the newest, else the draft. `?source=draft`, `?version=N` and `?preview=1` select other sources.
- **Records belong to the project.** All versions read and write the same records. A workflow entity creates its record by starting an instance on the pinned published version, so creating one needs a publication.
- **Insights.** `src/core/insights/widgets.ts` holds pure functions over records, instances and audit events. Sums are exact decimals, averages round to two places, and days use the browser's time zone. Charts use Recharts, hidden from assistive technology and followed by a table with the same values.
- **Deploy.** `preflight` (model, schema, rules, workflows, application) gates `publishDraft`. The active version is a project setting, because published rows are immutable. Activation and its audit event are one transaction.
- **CSP and the iframe.** `buildCsp(nonce, isDev, selfFraming)` allows self framing for `/runtime` only.

## Phase 07: document evolution, validation and portability

- **Revisions never change the model.** `commitImport` stores a revised file as a new revision and registers it in the draft's list of revisions, nothing else. The revision the model reflects ("adopted") is kept per document in the settings table, so the model and the newest revision can differ, and the difference is the review queue.
- **A proposal is computed, not stored.** `buildProposal` (`src/core/sync/proposal.ts`) compares the adopted and the newest revision, reads the new one with the same rule extraction and schema inference the first import used, and pairs old and new rules and columns. A statement that is still in the revision leaves its rule alone, so a person's correction is never overwritten by reading the text again. The person decides each change; `buildProposedDocument` builds the result; `analyzeImpact` sorts it against the records and running requests; `adoptRevision` writes it in one transaction.
- **One structural comparison.** `diffSpecs` compares two WeaveSpec documents by stable identifier. It drives the version comparison, the draft against the newest version, and the rollback preview.
- **Impact classes.** additive, compatible, potentially breaking and unsupported. Unsupported items cannot be resolved; potentially breaking ones are resolved by an acknowledgement, a backfill value or a rename migration. The same analysis gates publication and rollback.
- **Rollback is a new version.** `rollbackToVersion` publishes an earlier configuration again under the next version number, activates it and records `CONFIG_ROLLED_BACK`, in one transaction. Published rows stay immutable.
- **Cross-version simulation** (`src/core/sync/crossSim.ts`) drives one request through two configurations with the real engine, one waiting step at a time, so each configuration shows the approvals it needs. It is in memory and writes nothing.
- **Bundles** (`src/core/port/bundle.ts`, `zipio.ts`) are ZIP archives written and read with the browser's and Node's `CompressionStream` and `DecompressionStream`; no archive library was added. Output is deterministic (fixed timestamps and order).
- **Identifiers.** `newId()` now starts with the time it was made, so identifiers sort in the order they were created, and the history list can keep entries that share a timestamp in the order they were recorded. They remain opaque strings of 1 to 128 characters.
- **Readiness.** `assessReadiness` groups the validator, the analyzers, the application checks and the migration checks into ten categories, each finding with a resolution and a link.