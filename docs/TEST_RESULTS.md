# Phase 09 test results — 2026-12-04

| Check | Command | Actual result |
| --- | --- | --- |
| Typecheck | npm run typecheck | PASS, exit 0 |
| Lint | npm run lint | PASS, exit 0, zero warnings |
| Full unit, integration, storage and property suite | npm test -- --reporter=dot | 145 files; 1,172 of 1,174 passed; two docs.test.ts failures caused by the interim README rewrite |
| Affected file after correction | npx vitest run tests/core/docs.test.ts | PASS, 26 of 26; resolves both failures above and a heading issue introduced during the correction |
| Focused Chromium browser tests | npx playwright test tests/e2e/phase08-demo.spec.ts tests/e2e/phase08-own.spec.ts tests/e2e/phase08b-responsive.spec.ts | PASS, 10 of 10 in 6.4 min; production build included in Playwright webServer |
| Standalone production build | npm run build | PASS; Next.js 16.4.6, 23 app routes and Proxy; copied five OCR assets |
| Secrets | npm run check:secrets | PASS, 685 files, 0 matches |
| Synthetic fixtures | npm run check:fixtures | PASS, no unallowed real-data patterns |
| Feature matrix | npm run check:matrix | PASS |
| Kiro evidence | npm run check:kiro-usage | PASS |
| Production dependency audit | npm audit --omit=dev --audit-level=high --json | Exit 0; 0 high/critical, 2 moderate (exceljs/uuid) |

The first sandboxed Vitest and secret-scan attempts failed to start esbuild workers with spawn EPERM. They were rerun with authorized process access; the results above come from those runs. The full browser suite, live Vercel runtime, non-Chromium browsers and real devices were not checked in Phase 09. Previous phase results remain below as historical evidence.

---
# Test results

The results of the Phase 08A regression run on 2026-11-30, copied from the real output on the reference machine (Windows, Node.js 25.3.0, Chromium from Playwright). Earlier phases record their runs in `docs/HANDOFF.md` and `.kiro/specs/schemweave-platform/execution-log.md`.

## Commands and results

| Check | Command | Result |
|---|---|---|
| Unit, property and storage tests | `npx vitest run` | First run: 145 files, 1172 tests, 1167 passed, 5 failed in 4 files. All 5 were fixed (see below). Rerun of the 4 files: 55 of 55 passed. Rerun of `tests/ui`, `tests/scripts`, `tests/core/phase08` and the claims test after later UI changes: 41 files, 251 of 251 passed. |
| Type check | `npx tsc --noEmit` | exit 0 |
| Lint | `npx eslint . --max-warnings 0` | exit 0, after `public/ocr/**` (copied third-party OCR files) was added to the ignores |
| Production build | `npm run build` (runs `prebuild`, the OCR asset copy) | succeeded; it is the first step of every Playwright run |
| Feature matrix | `npm run check:matrix` | passed |
| Secret scan | `npm run check:secrets` | 600 files, 0 matches |
| Fixture scan | `npm run check:fixtures` | passed |
| Kiro usage log | `npm run check:kiro-usage` | passed |
| End-to-end, full suite | `npx playwright test` | 201 tests: 197 passed, 4 failed (43.1 min). The failures and their fixes are below. |
| End-to-end, reruns of the failed specs | `npx playwright test <specs>` | Phase 04, 05, 08A builder and landing specs: 17 of 18 passed, and Phase 07 failed at a later step (an accessibility finding). After the fix, Phase 07 and the 08A builder spec were run again (result below). |

## Failures found and how they were fixed

1. **`tests/core/fusion/security.test.ts`**: it expected a compound file named `.doc` to be refused. Phase 08A reads legacy files, so the test now checks that such a file is accepted under a legacy name and refused under a modern name.
2. **`tests/core/lint-boundary.test.ts`**: two comments in `src/core/search/docsearch.ts` used the word that names the browser global. The comments were reworded; no code changed.
3. **`tests/core/docs.test.ts`**:
   - The four new dependencies had no entry in `docs/RESEARCH_REFERENCES.md`; they were added.
   - `docs/WEAVESPEC.md` lacked the new codes; meanings were added to the generator and the file was regenerated.
4. **`tests/scripts/feature-matrix.test.ts`**: the status registry was out of date after the matrix rows gained Phase 08A tests. It was regenerated with `npm run gen:status`.
5. **E2E Phase 04 and Phase 05**:
   - The rule dialog now has a condition builder, and the journeys now open the expression view before typing.
   - A real regression was found and fixed in the product: the dialog had scoped every new rule to the first entity by default, so a workflow rule that reads a field of another entity (`amount`) was refused at approval. The default is again "no entity", as before Phase 08A.
6. **E2E Phase 07 bundle import**: the preview did not appear within the default five seconds. The four original documents are read again in workers, and the worker now also holds the `.xls` and `.doc` readers. The import screen now shows a progress line while it checks, and the step waits up to the per-file limit of 60 seconds.
7. **E2E Phase 07 accessibility**: axe found the WCAG 2.2 target-size problem on the scenario generator checkboxes. The checkboxes and radio buttons in the new Phase 08A panels are now 24 by 24 pixels.
8. **E2E Phase 08A builder**: Playwright's `dragTo` did not deliver the drop to the canvas. The test now dispatches `dragstart`, `dragenter`, `dragover`, `drop` and `dragend` with one shared `DataTransfer` to the real elements, so the component's own handlers run. The pointer-driven drag of a real person was not automated.

## Last rerun
See the section "Final rerun" at the end of this file.

## Final rerun

`npx playwright test tests/e2e/phase07-journey.spec.ts tests/e2e/phase08a-builder.spec.ts`: 3 tests, **2 passed, 1 failed** (21.4 min).

- `phase08a-builder.spec.ts` passed. The layout was built by drag and drop, changed version 2's runtime after publication, left the active version 1 unchanged, and the merge was cancelled.
- The Phase 07 accessibility test passed.
- The Phase 07 journey now passes the bundle import and the accessibility checks that failed before. It then failed later, at "publishing version 2 is a separate step": the Activate button of the newest version stayed disabled until the 15-minute test timeout. The page snapshot shows version 2 published and version 1 active. The cause was **not identified**. No Phase 08A change touches the publishing panel or the activation code. This step passed in the last full run before Phase 08A (198 of 198). It was not reached in the earlier 08A reruns, because the test stopped at an earlier step. **This failure is open.**

The full end-to-end suite was not run again after the last fixes. The last full run was 197 of 201; the 4 failures are listed above, 3 of them are fixed and verified, and the Phase 07 journey is the open one.

