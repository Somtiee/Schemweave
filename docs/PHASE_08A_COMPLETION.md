# Phase 08A completion

Phase 08A closed the functional gaps recorded at the end of Phase 08 with real implementations. This document lists, for each gap, the original limitation, its status, the main files changed, the test evidence, the route where it is used, and what is still limited. Test counts and run results are in `docs/TEST_RESULTS.md`.

Status words: **PASS** means built and verified by the tests named. **PARTIAL** means built, with a stated part unverified. **BLOCKED** means it cannot be built or verified without something this project does not have. **DEFERRED** means not built in this phase.

## Summary

| # | Feature | Status | Route |
|---|---|---|---|
| 2 | WeaveLab scenario generation | PASS | /lab |
| 3 | Global document search | PASS | /explorer |
| 4 | WeaveTrace source highlighting | PASS | /trace, /explorer, /workflow |
| 5 | Drag-and-drop import | PASS | /import |
| 6 | Scanned PDF OCR | PASS | /import, /explorer |
| 7 | Legacy `.xls` and `.doc` | PASS | /import |
| 8 | Password-encrypted bundles | PASS | /port |
| 9 | Saved report layouts | PASS | /analytics |
| 10 | Composite unique keys | PASS | /schema, /runtime |
| 11 | Studio drag-and-drop page builder | PASS | /studio, /runtime |
| 12 | Rules with several comparisons | PASS | /rules |
| 13 | Local three-way merge | PASS | /history |
| 14 | Safe record restoration | PASS | /runtime |
| 15 | Semantic extension (Req 36) | DEFERRED | none |
| 16 | Requirement 24.7 | PASS | /guard |
| 17 | Optional Supabase cloud mode | BLOCKED | none |
| 18 | Scheduled checks and exports | PARTIAL: local scheduling passes, hosted scheduling is blocked | /analytics |

## Details

### 2. WeaveLab scenario generation — PASS
- **Original limitation:** scenarios could only be written by hand.
- **Built:** `src/core/lab/generate.ts` generates record, boundary, missing-value, invalid-value, budget and decision scenarios from stored records or the example rows of a document table. Sampling is deterministic, with at most 60 scenarios. Each scenario runs on the real engine (`driveRequest`). UI: `src/components/lab/ScenarioGenerator.tsx`.
- **Evidence:** `tests/core/phase08a/generate.test.ts` (10 tests). This includes routing of a compound auditor approval.
- **Remaining:** the generated values come from the patterns of the model. Nothing is invented beyond them.

### 3. Global document search — PASS
- **Original limitation:** there was no search across document contents.
- **Built:** `src/core/search/docsearch.ts` is an in-memory index of every unit (cell, paragraph, step, page, line, JSON value). It is synced by revision, handles quoted phrases, and highlights match ranges. It searches contents, not file names. UI: `src/components/explorer/DocumentExplorer.tsx`.
- **Evidence:** `tests/core/phase08a/search-highlight.test.ts` (11 tests). `tests/e2e/phase08a-documents.spec.ts` searches `ITM-104` and finds it "in 2 documents".
- **Remaining:** the index is rebuilt in memory for each open explorer.

### 4. WeaveTrace source highlighting — PASS
- **Original limitation:** a source could not be shown inside the document.
- **Built:** `src/core/trace/highlight.ts` resolves a reference to `exact`, `excerpt` (shown as "Approximate") or `missing`. There are links from the trace inspector and from workflow nodes, and OCR boxes are drawn on the page image.
- **Evidence:** `tests/core/phase08a/search-highlight.test.ts`. The e2e test highlights the cell "Synthetic lamp".
- **Remaining:** no generated screen links back to its rules.

### 5. Drag-and-drop import — PASS
- **Built:** the drop zone in `src/components/fusion/FusionLibrary.tsx` uses an enter/leave depth counter and per-file cancel and retry. A drop that holds no files gets a notice.
- **Evidence:** `tests/e2e/phase08a-documents.spec.ts`, which dispatches real drag events.

### 6. Scanned PDF OCR — PASS
- **Built:**
  - Engine: tesseract.js 7.0.0 with the English `best_int` model, self-hosted in `public/ocr` (copied by `npm run gen:ocr` and `prebuild`). OCR assets have their own worker CSP; the page CSP is unchanged.
  - Pipeline: PDF.js renders the page at 150, 200 or 300 dpi, and Tesseract runs in its own worker. Progress and cancellation are shown. Lines below confidence 60 are held back until a person keeps or corrects them.
  - Code: `src/core/fusion/ocr.ts`, `src/lib/ocr/client.ts`, `src/components/fusion/OcrPanel.tsx`.
- **Evidence:**
  - `tests/core/phase08a/ocr.test.ts` (6 tests) runs real Tesseract on rasterized fixtures. Mean confidence is above 80, and the finance-approval rule is extracted.
  - The e2e test runs OCR in the browser with zero requests to other origins.
- **Remaining:** English printed text only. Handwriting is not claimed.

### 7. Legacy `.xls` and `.doc` — PASS
- **Built:**
  - `.xls` is read through `@e965/xlsx` 0.20.3 (SheetJS CE, Apache-2.0).
  - `.doc` is read by our own [MS-DOC] FIB and piece-table reader on `cfb` 1.2.2.
  - A compound file is accepted only under a legacy name.
  - The fixtures `tests/fixtures/phase08a/legacy/Inventory97.xls` and `Requests97.doc` were saved by Excel and Word (`scripts/build-legacy-fixtures.ps1`). They are not renamed modern files.
- **Evidence:** `tests/core/phase08a/legacy.test.ts` (5 tests), the e2e import, and `tests/core/fusion/security.test.ts` (updated: a compound file under a modern name is still refused).
- **Remaining:** `.doc` headings, lists and images are not interpreted. A table whose header row has an empty cell may be split wrongly.

### 8. Password-encrypted bundles — PASS
- **Built:** `src/core/port/encrypt.ts`:
  - Encryption: AES-256-GCM with a key from PBKDF2-SHA-256 (600,000 rounds), a 16-byte salt and a 12-byte IV. The header is authenticated as additional data.
  - Passwords: at least 12 characters.
  - Errors: a wrong password and a changed file give the same error, `BUNDLE_DECRYPTION_FAILED`.
  - The UI says that a lost password cannot be recovered.
- **Evidence:** `tests/core/phase08a/encrypt.test.ts` (7 tests). The e2e test does a round trip in a clean browser context and checks the wrong-password refusal.

### 9. Saved report layouts — PASS
- **Built:** `reportLayouts` in WeaveSpec. Sections are metrics, record tables (columns, filters, grouping, sorting) and text, with a date range. Layouts can be reordered, duplicated, exported to CSV and printed. Every demo gets two starter layouts. Code: `src/core/insights/reports.ts`, `src/components/insights/ReportsWorkbench.tsx`.
- **Evidence:** `tests/core/phase08a/reports.test.ts` (6 tests). The Phase 08 demo tests still pass.

### 10. Composite unique keys — PASS
- **Built:** `Entity.uniqueConstraints` (2 to 8 fields, nulls distinct or equal). It is enforced when records are saved, when bundles are imported, in impact analysis (`COMBINATION_NEWLY_UNIQUE`) and by the validator. Code: `src/core/schema/composite.ts`, `src/components/modeling/UniqueCombinations.tsx`.
- **Evidence:** `tests/core/phase08a/composite.test.ts` (9 tests, with fast-check properties).

### 11. Studio drag-and-drop page builder — PASS
- **Original limitation:** page content was fixed by the page kind.
- **Built:**
  - Model: `AppPage.blocks` (optional, so older documents serialize unchanged) and a `custom` page kind.
  - Blocks: heading, text, metric, records, approval queue and activity, each with full, two-thirds, half or one-third width.
  - Runtime: `src/components/app/Blocks.tsx` renders the blocks in the generated application in place of the built-in view.
  - Builder (`src/components/studio/PageBuilder.tsx`):
    - drag from the palette, and drag blocks to reorder them;
    - keyboard reordering (arrow keys on the handle, plus move buttons);
    - undo and redo (Ctrl+Z, Ctrl+Y), duplicate and delete;
    - an inspector for each block;
    - desktop, tablet and phone canvases, and a frame showing the saved draft in the real application.
  - Saving: `saveLayout` refuses a layout with a problem, and the whole draft is validated before it is stored.
  - Schema edits: removing a field or an entity also removes the blocks that used it.
  - Core: `src/core/app/layout.ts`.
- **Evidence:**
  - `tests/core/phase08a/layout.test.ts` (10 tests). This includes a fast-check property: any sequence of drops, moves, duplicates, deletes and width changes keeps ids unique and validates.
  - `tests/e2e/phase08a-builder.spec.ts` drags a block in, edits it, reorders it with the keyboard, then undoes and redoes, and saves.
    - The active version 1 does not change.
    - The draft shows the text.
    - After publishing, version 2 shows the built layout.
- **Remaining:** blocks stack in rows of a twelve-column grid. There is no free positioning.

### 12. Rules with several comparisons — PASS
- **Built:** a condition tree (`src/core/rules/conditions.ts`) that prints only to the safe expression language, with and, or, not, groups and up to 30 conditions. UI: `ConditionBuilder.tsx` and "Write a rule". Manual constraint rules now name their entity and are enforced on records.
- **Evidence:** `tests/core/phase08a/conditions.test.ts` (10 tests, with fast-check properties).
- **Remaining:** the expression language evaluates both sides of and/or (Req 6.1). This is unchanged.

### 13. Local three-way merge — PASS
- **Built:**
  - Core (`src/core/sync/merge.ts`):
    - it merges by element id, and merges entities field by field;
    - a change on only one side is taken;
    - an element changed on both sides, or changed against deleted, is a conflict, and nothing is decided automatically;
    - provenance is united;
    - the result is schema-checked and validated.
  - UI (`src/components/sync/MergePanel.tsx`, the "Merge" tab on /history):
    - base: a published version;
    - incoming side: another version, or a `.json`, `.zip` or `.swenc` file;
    - each conflict offers keep current, accept incoming, or a manual JSON value, and the whole merge can be cancelled;
    - saving writes the audit event `REVISION_MERGED`.
  - The screen says it is a local merge, not real-time editing by several people.
- **Evidence:** `tests/core/phase08a/merge.test.ts` (6 tests). `tests/e2e/phase08a-builder.spec.ts` (merge of version 2 against base version 1, then cancel).
- **Remaining:** no real-time collaboration.

### 14. Safe record restoration — PASS
- **Built:**
  - Storage: the append-only Dexie table `recordRevisions` (schema version 4), written by every write path.
  - Restore is refused for a record locked by a workflow, values the current model rejects, key changes that would orphan references, and stale versions.
  - Code: `src/storage/repositories/recordHistory.ts`, `src/components/app/RecordHistory.tsx`.
- **Evidence:** `tests/storage/record-history.test.ts` (7 tests).
- **Remaining:** the screen lists the history of existing records only.

### 15. Semantic extension (Requirement 36) — DEFERRED
- **Original limitation:** `SW-SEMANTIC-036` is `planned`.
- **This phase:** Transformers.js 4.3.2 was installed to evaluate a self-hosted embedding model (`Xenova/all-MiniLM-L6-v2`, about 23 MB). Both the package and the model files were reachable. The settings toggle, consent, badge, audit events and 10-second timeout were not built, and no inference was verified, so the package was removed again. The row stays `planned`, and no screen shows a semantic output.
- **Remaining:** everything in Requirement 36.

### 16. Requirement 24.7 — PASS
- **Built:** `conflictFindings` decides conjunctions of `field op number`. When two constraint rules on one field cannot be compared (or, not, functions, two fields), it reports the warning `ANALYSIS_INCOMPLETE` and names both rules. The warning does not block publishing.
- **Evidence:** `tests/core/phase08a/analysis-incomplete.test.ts` (6 tests).

### 17. Optional Supabase cloud mode — BLOCKED
- There are no Supabase credentials and no project to verify against. Requirement 33.7 forbids a Supabase package while cloud sync is not implemented. Nothing was built and nothing is claimed. The settings page still says cloud sync does not exist.

### 18. Scheduled checks and exports — PARTIAL
- **Built (PASS):**
  - What a schedule does: a draft check (validation and policy findings) or the CSV export of a saved report, every hour, every day at a local time, or every week.
  - Controls: run now, enable and disable, and a run history with status and the exported file.
  - Storage: `src/core/schedule/schedule.ts` and `src/storage/repositories/schedules.ts`. Schedules are kept in project settings, so they are exported and deleted with the project.
  - Runner: `src/components/schedule/ScheduleAgent.tsx` runs while the application is open, with one catch-up run after it was closed.
  - Duplicate protection: a claim in one IndexedDB transaction, with an expiring lock.
  - UI: `src/components/schedule/SchedulesPanel.tsx` on /analytics.
  - Audit event: `SCHEDULE_RAN`.
- **Evidence:** `tests/core/phase08a/schedule.test.ts` (9 tests, with a fast-check property on slots) and `tests/storage/schedules.test.ts` (6 tests). These include two tabs running the same slot (exactly one runs), lock expiry, catch-up and the project deletion.
- **BLOCKED:** running while the browser is closed needs a hosted scheduler.

## Tests changed for legitimate reasons
- `tests/core/fusion/security.test.ts`: a compound file named `.doc` is now accepted by detection, because Phase 08A reads legacy files. Under a modern name it is still refused as unsupported.
- `tests/storage/store.test.ts`, `tests/storage/codes/storage-schema-newer.test.ts`, `tests/storage/projects.test.ts`: the new `recordRevisions` table (14 tables, schema version 4).
- `src/core/search/docsearch.ts` comments were reworded so the browser-global boundary test does not read the word as a global.
