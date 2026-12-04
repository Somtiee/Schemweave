# Implementation roadmap

## Foundation (delivered, see Feature_Matrix for evidence)

WeaveSpec schema, validator, canonical serializer, migrator, content hashing; the Expression Language parser, printer and evaluator; the deterministic workflow interpreter; the Code_Registry; Dexie storage with immutable published versions; WeavePort package export and import; the data export and workspace deletion page; the application shell with themes, 22 routes and honest placeholders; the CSP; steering documents and two hooks; check scripts; tests; planning documents.

## Later phases (all Planned)

| Phase | Scope | Main requirements |
|---|---|---|
| 2 | WeaveFusion importers (XLSX, PDF, DOCX, CSV, JSON, TXT, Markdown), untrusted-content limits, document explorer | 7, 14 |
| 3 | WeaveSchema inference and schema designer | 15 |
| 4 | Business rule extraction and review | 16 |
| 5 | WeaveFlow visual builder on React Flow, using the existing interpreter | 17 |
| 6 | WeaveStudio generated forms, tables, dashboards and runtime | 18 |
| 7 | WeaveLab simulation and WeaveSync diffing and history | 19, 20 |
| 8 | WeaveInsights analytics, WeaveDeploy publication UI, WeaveTrace provenance UI, WeaveGuard analyzers | 21 to 24 |
| 9 | Public experiences, five example applications, optional semantic extension and cloud sync only if ever built | 13, 26, 36, 9 |

Each phase starts from `docs/HANDOFF.md`, adds its feature behind the existing interfaces, updates `docs/FEATURE_MATRIX.md` only from recorded test evidence, and keeps `npm run validate:release` green.

## Example applications (planned, none built)

- Inventory management: sources `xlsx` and `csv`.
- Employee leave management: sources `docx` and `csv`.
- University transcript processing: sources `pdf` and `csv`.
- Procurement approvals: sources `xlsx` and `docx`.
- IT asset maintenance: sources `csv` and `md`.

All five will contain Synthetic_Records only. The scanner `npm run check:fixtures` guards that.

## Known follow-ups

- ESLint 9 is deprecated upstream. Move to a supported ESLint after checking `eslint-config-next` compatibility.
- Re-evaluate hash-based CSP when Next.js marks it stable, to allow static rendering.
- Property tests for related properties share files (for example Properties 4, 5 and 6). Split them if one file per property is wanted.
