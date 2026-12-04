## Current release note (Phase 09)

The Phase 08 section below is historical and intentionally preserves what was unbuilt then. Phase 08A later closed most listed gaps; use the Phase 08A status section and docs/PHASE_08A_COMPLETION.md for current capability. Optional semantic assistance, hosted cloud sync, true multi-user authentication and server-side scheduling remain unavailable. Local scheduling works only while the browser is open. The Phase 08B completion note records remaining interface and performance limits. Deployment-specific verification is in docs/DEPLOYMENT_EVIDENCE.md.
# Known limitations

What the product does not do yet, found while building and testing Phase 08. Each item says what you will see.

## Not built

- **The tour is a list of links, not a highlighted walk-through.** It does not point at buttons on the page or block the page. It tells you what each step is for and takes you to the page. It has not been tested with a screen reader beyond the automated accessibility scan.
- **No per-demo sample workflow instances.** A built demo has starting records for master data (products, suppliers, employees, budgets, assets) but no purchase request, leave application, transcript request or work order already moving through its workflow. The example rows printed inside the Word forms are not loaded. Records of a workflow entity can only be started through the workflow engine in the published application.
- **Analytics on a fresh demo were not checked.** Workflow entities start with no records, so request-based charts have little to show until requests are made. The analytics page was not opened on a freshly built demo in any test, so what it shows there is unverified.

## Behaviour to know about

- **Rules are approved by the factory.** A demo is labelled "Preloaded configuration" because the factory approves every rule it extracts, with the critical-rule acknowledgement given for you. You can review, change or reject each one on the rule review page. A project you build from your own documents does not do this.
- **Statements that no pattern reads stay in the review queue, and nothing is guessed.** Two demos show it. Inventory queues "Products must be reordered when the quantity is below the reorder level", because it compares two fields of one record, which the patterns do not read. Transcripts queues "Transcript requests of at least 3 copies require registrar approval", so the transcript workflow does **not** route a large request to a registrar. A person can write either rule from the review queue (the leave and procurement demos do this for their balance and budget rules through the same editor), but the demos do not do it for these two.
- **Inventory approves one rule twice.** `documents.supplierQuote == true` appears as two approved rules, one from the policy sentence and one from the form's procedure. They agree, so behaviour is unchanged, but the rule list shows both. Nothing merges rules read from different documents.
- **Relationships are inferred from data tables only, plus document tables when the factory asks.** Inference needs at least five distinct referencing values to count a column as a reference. A document table can hold the referencing column; it cannot be the key owner. Transcripts therefore has no relationship.
- **Procurement is built from policy version 1.** Importing both versions at once makes two conflicting director rules. Version 2 is imported on the history page.
- **Date-dependent rules and old rows.** The 90-day inspection rule in Assets is judged against today's date. Rows already past it when the demo is built are loaded and counted as outside the rule, not dropped. The longer a demo project exists, the more of its history will be outside such a rule.
- **Decimal amounts are stored in canonical form.** `800000.00` in a CSV is stored as `800000`.
- **Building reads each file in this browser.** On a slow machine a build can take up to half a minute. The page says so while it works.
- **Demo reset removes projects, not documents you downloaded.** It deletes only projects with a demo marker. If a marker is lost (for example by clearing site data in part), that project is treated as your own and kept.

## Not tested

- **The five demos were run to completion in a browser only for Procurement** (build, publish, revision, review, two-policy comparison). Inventory, Leave, Transcripts and Assets are covered by engine tests that build them from the real files and check their entities, rules, workflows and records, and by browser tests that build Assets (for the reset) and check the gallery with an accessibility scan in light and dark and on a phone. They were not clicked through to a finished request in a browser.
- **No test on a real device or in browsers other than Chromium.**
- **Screenshots are of the gallery, the procurement workflow, the revision review and the 750,000 comparison**, at 1440 by 1000 and 390 by 844. They are not a complete tour of every page.
- **The 25 MB import limit and the 25,000-statement difference** were measured on synthetic data in Phase 07, not with a real file.

## Building from your own documents

- **The engine proposes, it does not understand.** Rules come from 16 sentence and table patterns. A statement outside them waits in the review queue and nothing is guessed. Check the rule review page before you rely on a generated application.
- **A link between two tables needs evidence.** Relationships are proposed only when at least five distinct values in one table match another table's key. In the loan test (two loan rows), `Equipment Code` stayed a text field and not a pick list, because two rows are not enough evidence. You can add the relationship by hand on the schema page.
- **The engine drafts one workflow, for the entity you choose.** Other entities get records and screens but no approval steps until you add them on the workflow page.
- **Roles in the generated application are chosen by you.** A request is refused when it is submitted by the wrong role, and the message names the role it expects (in the loan test, the generated app starts as Librarian and a loan must be submitted by Requester). This is a local simulation, not sign-in.

## Everything the product still lists as unbuilt

Taken from the "Planned" lists on each page. Nothing here is claimed as working.

**Needs a server, credentials or a hosting decision (by design not built in a local-first product)**
- Hosted multi-user publishing with sign-in, server-side authorization and separate data per customer (publishing, studio, workflow pages).
- Sign-in and multi-user authorization (workflow page); hosted collaboration on a review (history page).
- Checks and exports that run on a schedule (guard and analytics pages).

**Needs an OCR engine, which was deliberately not adopted**
- Reading scanned PDFs, and extracting rules from them.

**Could be built locally, not yet built**
- Scenarios generated from imported records (lab).
- Search across documents, table, text and field views of each revision, and links from an extracted item to the schema element built from it (explorer).
- Highlighting a source inside the explorer, and tracing a generated screen back to its rules (trace).
- Drag and drop and batch import, and a progress display for large bundles (port).
- Encrypted exports and bundles, and backup reminders (data and port).
- Saved report layouts (analytics).
- Composite unique constraints, and automatic layout of large diagrams (schema).
- Drag-and-drop page layout and custom page types (studio).
- Rules that combine several comparisons in one sentence (rules).
- Merging two revisions edited at the same time (history), and rollback of records (publish).
- Legacy `.xls` and `.doc` files.
- Requirement 24.7 (a policy-conflict analyzer that reports when two rules cannot be compared), activation on publication (requirement 22.3), and the optional semantic extension `SW-SEMANTIC-036`, which is `planned` and is the only matrix row at that status.

## Phase 08A: status of the limitations listed above

The lists above are kept as they were written at the end of Phase 08. Phase 08A (2026-11-30) closed most of them. The current state of each, with the tests that show it, is in `docs/PHASE_08A_COMPLETION.md`.

**Closed in Phase 08A (PASS)**
- Scenarios generated from imported records or the example rows of a document (lab).
- Global document search over cells, paragraphs, steps, pages and lines, and highlighting the source of an extracted item (explorer, trace). An approximate match is labelled "Approximate", never shown as an exact location.
- Drag-and-drop import with per-file cancel and retry (import).
- Password-encrypted bundles: AES-256-GCM, PBKDF2-SHA-256 with 600,000 rounds. A lost password cannot be recovered by anyone (port).
- Saved report layouts, two starter layouts in every demo (analytics).
- Composite unique keys (schema).
- The drag-and-drop page layout builder and custom pages; a layout reaches the running application only after publication (studio).
- Rules that combine several comparisons with and, or and not (rules).
- Local three-way merge of the draft with another version or configuration file (history). This is not real-time editing by several people.
- Restoring earlier values of a record (generated application).
- Legacy `.xls` and `.doc` files, tested with files saved by Excel and Word.
- Scanned PDFs through OCR (Tesseract, English, printed text) in the browser, self-hosted.
- Requirement 24.7: `ANALYSIS_INCOMPLETE` when two rules on one field cannot be compared.
- Local scheduled checks and report exports while the application is open, with one catch-up run after it was closed.

**Still open**
- Optional semantic extension `SW-SEMANTIC-036`: DEFERRED, still `planned`. A self-hosted Transformers.js engine was evaluated (version 4.3.2 installs and its model is reachable), but nothing was built or verified in this phase, and the package was removed again.
- Optional Supabase cloud mode, hosted sign-in and multi-user publishing: BLOCKED. There are no credentials, so nothing can be verified against a real project. Nothing was built; cloud sync does not exist.
- Schedules that run while the browser is closed need a hosted scheduler: BLOCKED for the same reason.
- `.doc`: headings, lists and images are not interpreted, and a table whose header row has an empty cell may be split wrongly.
- OCR reads English printed text only. Handwriting is not recognized reliably.
- The record restore screen lists the history of existing records. A deleted record can be re-created only through the storage API, not from the screen.
- The document search index is kept in memory per open explorer and rebuilt from the stored revisions.
- Automatic layout of large diagrams, batch import progress for very large bundles, backup reminders, and tracing a generated screen back to its rules remain unbuilt.
- Two sentences of the demo documents are still not turned into rules by the patterns (the transcripts registrar rule and the loan "above 3 days" rule).

## Phase 08B: what the redesign did not do

The redesign covers the design system, the brand, the landing page, the workspace navigation and overview, the workflow canvas styling and the look of generated applications. These items from the brief were **not** built, and the product works without them:

- A split-view document workspace (library, preview and inspector side by side) and a list and grid toggle in WeaveFusion.
- A redesigned schema canvas with field-type icons and data previews, and a redesigned rule-review screen.
- A guided export wizard in WeavePort, and a redesigned validation center, version timeline and analytics screens. They carry the new look through the tokens only.
- A loading-state brand mark, and a Documentation mega-menu.
- A re-layout of large workflows: automatic layout still produces one wide row, so a graph of 16 nodes is unreadable at fit and needs zooming.
- 97 controls under 24 by 24 pixels (checkboxes and selects in the schema, workflow and studio panels) found by `docs/RESPONSIVE_VERIFICATION.md`.
- Performance measurement (Lighthouse, bundle size). None was run, so no figure is claimed.
- One timing test, `tests/core/phase04/performance.test.ts`, failed on a loaded machine and was not diagnosed.
- The Phase 07 end-to-end failure from Phase 08A, if it is still listed in `docs/TEST_RESULTS.md`.
