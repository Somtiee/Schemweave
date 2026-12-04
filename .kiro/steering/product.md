---
inclusion: always
---

# SCHEMWEAVE product context

SCHEMWEAVE turns business documents into working software. A user imports files, reviews a proposed data model and rules, designs a workflow, and runs a generated application. The product is deterministic and local-first: it runs in the browser, stores data in IndexedDB on the user's device, and makes no server calls in the Foundation phase.

## What exists today (Foundation phase)

- The canonical WeaveSpec model, its validator, canonical serializer, content hashing and the 0.9.0 to 1.0.0 migrator.
- A safe Expression Language (parser, printer, evaluator) with no dynamic code execution.
- A deterministic workflow interpreter with a closed catalog of three Approved_Actions.
- Local persistence with Dexie, immutable Published_Version storage, a data export and workspace deletion page, and a minimal WeavePort package export and import page.
- The application shell: landing page, 22 routes, light and dark themes, honest placeholder pages for everything not built.

## What does not exist yet

Importers for XLSX, PDF, DOCX and CSV, schema inference, rule extraction, the visual workflow builder, application generation, simulation, diffing, analytics, publishing UI, provenance UI, concrete guard analyzers, example applications, Cloud_Sync and the Semantic_Extension. These are listed as planned in `docs/FEATURE_MATRIX.md`. Never describe them as working. The Feature_Matrix is the single source of truth for status.

## Product rules

- Kiro is a development-time agent only. No runtime component calls or depends on Kiro.
- The landing page may say SCHEMWEAVE is a Frankenstein-category Kiroween 2026 entry. It must not claim competition registration, eligibility or endorsement.
- All sample data is synthetic. Never add real personal or company data to a fixture.
- The license is MIT, copyright holder "SCHEMWEAVE contributors".
