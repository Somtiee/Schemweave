# Feature evidence: Phase 08 demo applications

Each claim names the test that shows it. Numbers are from the last runs on this machine, listed at the end.

## One generic engine builds all five demos

| Claim | Evidence |
|---|---|
| The factory has no per-demo code. It takes files and options and returns a model. | `src/core/demo/factory.ts` takes a list of files and a set of options. The per-demo input is the description in `src/lib/demos/catalog.ts`. |
| Each of the five builds with no error, a valid model, at least 2 entities, approved rules and a workflow of more than 3 states. | `tests/core/phase08/demos.test.ts`, one test per demo. Each model also passes the schema check and the publication preflight with 0 errors. |
| A sixth case that is in no demo, no gallery and no page builds and runs through the same entry points. | `tests/core/phase08/unseen.test.ts`. A loan is submitted by role and approved by role to completion. |
| The demo files are the files the tests import. | `public/demo/` is written by `npm run gen:demo`; `demos.test.ts` reads those same paths. |

## The flagship: the same 750,000 request under two policies

| Claim | Evidence |
|---|---|
| Version 2 changes exactly one rule, the director threshold from 500000 to 1000000. | `demos.test.ts`, "the revision changes exactly the director threshold". |
| Under v1 a 750,000 request needs supervisor, finance and director. Under v2 only supervisor and finance. Both complete. | `demos.test.ts` through `crossSimulate`, the engine the workflow runs on. |
| It is not hard-coded animation. | The two routes come from two configurations of the stored model. `tests/e2e/phase08-demo.spec.ts` shows 3 and 2 in the browser after building the demo, importing `ProcurementPolicy-v2.pdf` as a revision and accepting the change. |
| The same request stops at the budget when no budget row exists. | `tests/core/phase08/seed.test.ts`, last test. This is the defect the browser run found: before records were seeded, the 750,000 request showed 0 approvals. |
| A request over the remaining budget is refused under both versions. | `demos.test.ts`, 1500 against 1000 remaining for CC-500. |

## Starting data, documents and reset

| Claim | Evidence |
|---|---|
| A demo project has its documents, revisions and original files stored, so the library, history page and revision upload work on it. | Found by the browser run (history page said "No document yet"), fixed in `createDemoProject`, shown by the spec reaching "Stored as revision 2". |
| Starting records come from the data tables and pass the application's own record checks. | `seed.test.ts`: counts per demo, no row skipped, no workflow entity seeded. |
| Rows already outside a date-dependent rule are kept and counted, not hidden. | `seed.test.ts`, the Assets test (IT-0102 and IT-0103). |
| The reset removes only demo projects. | `phase08-demo.spec.ts`, "removing the demo projects leaves a project the person created". |
| The demo files are synthetic. | `tests/core/phase08/synthetic.test.ts`, all 21 files. |
| The only network request in `src` reads the app's own `/demo/` files. | `tests/core/no-logging.test.ts`. |

## Interface

| Claim | Evidence |
|---|---|
| Five cards, each labelled "Preloaded configuration", each with download links. | `phase08-demo.spec.ts`, first test. |
| No accessibility violations in light or dark; no horizontal scroll at 390 px. | `phase08-demo.spec.ts`, last test, using axe with WCAG 2.0 to 2.2 A and AA tags. The scan found download links under 24 px, which are fixed. |
| The page no longer says the examples are planned. | `project-management.spec.ts` updated from "5 Planned" to "5 preloaded labels and no Planned". |

## The guided tour and building from your own documents

| Claim | Evidence |
|---|---|
| The tour has 11 steps in the order the brief names, each pointing at a page that exists. | `tests/core/phase08/tour.test.ts` (checks each step's page file). |
| It never opens by itself, can be skipped at any step, restarts from step 1, finishes, and treats a damaged saved state as never started. | `tests/core/phase08/tour.test.ts` (rules) and `tests/e2e/phase08-tour.spec.ts` (start, follow across pages, reload, skip, restart from Settings, finish, damaged state). |
| The open tour has no accessibility violations in light and dark, does not scroll sideways on a phone, and sits above the bottom tabs. | `phase08-tour.spec.ts`, second test. |
| Three files the product has never seen become a published application. | `tests/e2e/phase08-own.spec.ts`: upload the loan files, review what the engine found, create with a workflow and approved rules, publish, activate, submit a loan as Requester, approve it as Librarian. |
| Nothing is saved before Create, and the demo reset cannot remove the project. | Same spec: the project list is empty after the preview; the reset reports "no demo projects to remove" and the project remains. |
| An unreadable file is named and nothing can be created from it; an empty name is refused. | Same spec, tests 2 and 3. |

Defects found while testing these: the generated app refused a loan submitted by the default role and named the role it expected (correct behaviour, test corrected); the public site, the FAQ and four pages' "Planned" lists still said features were not built when they were (fixed, see HANDOFF).
## Screenshots

Taken by the browser spec, in `docs/screenshots/phase08/`:

| File | Size | Shows |
|---|---|---|
| `gallery-desktop.png` | 1440 x 1000 | The demo gallery |
| `gallery-mobile.png` | 390 x 844 | The gallery on a phone |
| `procurement-workflow-desktop.png` | 1440 x 1000 | The generated procurement workflow |
| `procurement-revision-desktop.png` | 1440 x 1000 | The change review for policy version 2 |
| `procurement-750k-desktop.png` | 1440 x 1000 | 3 approvals against 2 for 750,000 |

I opened `procurement-750k-desktop.png` and `gallery-mobile.png` and checked what they show. I did not open the other three.

## Results of the last runs

| Check | Command | Result |
|---|---|---|
| Unit, integration and property tests | `npx vitest run` | 131 files, 1064 tests, all passed (before Phase 08: 126 files, 1031) |
| Typecheck, lint with zero warnings | `npx tsc --noEmit`, `npx eslint . --max-warnings 0` | exit 0 and exit 0 |
| Browser tests, full run | `npx playwright test` | 198 passed, 0 failed (15.8 min), against the final source |
| Fixture scan, secret scan, matrix, Kiro usage | `npm run check:*` | all passed; secrets: 622 files, 0 matches |

The production build runs inside the browser test run (`npm run build` is the first step of its server command) and succeeded. No separate `npm run build` was run, and `npm audit` was not rerun.

## Defects the checks found during this phase

1. Demo download links were too small to hit (axe `target-size`). Fixed.
2. A demo project had no stored documents, so revisions could not be matched. Fixed.
3. A demo project had no records, so the budget check stopped the 750,000 request. Fixed by seeding records.
4. Two repo guards rejected my code: a variable named `document` in `src/core`, and a `fetch` call in the gallery. Renamed, and the fetch moved to one module that a test pins.
5. `project-management.spec.ts` asserted "5 Planned" on a page this phase changed. Updated.
6. The matrix guard refused to raise `SW-EXAMPLE-026` until its phase was listed. Added, as earlier phases did.
7. I had labelled two of my own test groups "property-based" in the Kiro usage record. They are example-based, so the entries were removed.

## Phase 08A: closing the functional gaps

Each Phase 08A feature has its own section with original limitation, status, files, tests and route in `docs/PHASE_08A_COMPLETION.md`. The evidence in short:

| Feature | Status | Evidence |
|---|---|---|
| Scenario generation | PASS | `tests/core/phase08a/generate.test.ts` |
| Document search and source highlighting | PASS | `tests/core/phase08a/search-highlight.test.ts`, `tests/e2e/phase08a-documents.spec.ts` |
| Drag-and-drop import, `.xls`, `.doc`, scanned PDF OCR | PASS | `tests/core/phase08a/legacy.test.ts`, `tests/core/phase08a/ocr.test.ts` (real Tesseract), `tests/e2e/phase08a-documents.spec.ts` (browser OCR, no request to another origin) |
| Encrypted bundles | PASS | `tests/core/phase08a/encrypt.test.ts`, the e2e round trip in a clean browser context |
| Saved report layouts | PASS | `tests/core/phase08a/reports.test.ts` |
| Composite unique keys | PASS | `tests/core/phase08a/composite.test.ts` (fast-check) |
| Rules with several comparisons | PASS | `tests/core/phase08a/conditions.test.ts` (fast-check) |
| Requirement 24.7 | PASS | `tests/core/phase08a/analysis-incomplete.test.ts` |
| Studio page builder | PASS | `tests/core/phase08a/layout.test.ts` (fast-check), `tests/e2e/phase08a-builder.spec.ts`: the layout changes version 2's runtime after publication, and the active version 1 is unchanged |
| Local three-way merge | PASS | `tests/core/phase08a/merge.test.ts`, `tests/e2e/phase08a-builder.spec.ts` |
| Record restoration | PASS | `tests/storage/record-history.test.ts` |
| Local schedules | PARTIAL (hosted scheduler blocked) | `tests/core/phase08a/schedule.test.ts`, `tests/storage/schedules.test.ts` |
| Semantic extension | DEFERRED | none; `SW-SEMANTIC-036` stays `planned` |
| Supabase cloud mode | BLOCKED | none; no credentials, nothing built |

Run results are in `docs/TEST_RESULTS.md`.

## Phase 08B: product redesign

Full report: `docs/PHASE_08B_COMPLETION.md`. Evidence in short:

| Claim | Evidence |
|---|---|
| The new palette meets contrast in both themes | `tests/ui/contrast.test.ts` reads the tokens from `globals.css`; passed in the 08B full run |
| Token tables in the docs, the steering file and the stylesheet agree | `tests/core/docs.test.ts`; passed |
| Navigation regrouped with every route and label kept | `tests/ui/workspace-shell.test.tsx`, `tests/e2e/shell-behavior.spec.ts` |
| The landing page has the new headline, nine formats, six showcase tabs, eight module cards, and no invented testimonials, customers, statistics or certifications | `tests/ui/landing.test.tsx`, `tests/ui/marketing-interactive.test.tsx`, `tests/e2e/landing-theme-planned.spec.ts`, `tests/e2e/phase08b-responsive.spec.ts` |
| The route comparator follows the demo policy's thresholds (3 and 2 approvals at 750,000; 1 and 1 at 20,000) | `tests/e2e/phase08b-responsive.spec.ts` |
| The redesigned pages do not scroll sideways at 320 and 390 px | `tests/e2e/phase08b-responsive.spec.ts`; the measurement of 136 page and width combinations is in `docs/RESPONSIVE_VERIFICATION.md` |
| Generated applications inherit the new accent | `tests/core/phase06/themes.test.ts` (contrast of every accent pair) and the "after" screenshots of the five demos |
| Before and after screenshots are real | `docs/screenshots/phase08b/before` and `after`, made by `scripts/capture-screens.ts` against the production build |

Not evidenced: a visual redesign of the document library, schema canvas, rule review, lab, studio, sync, guard, port and analytics screens beyond the shared tokens, navigation and header. No Lighthouse score was measured.
