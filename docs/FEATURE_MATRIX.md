# Feature Matrix

Single source of truth for what is built. One row per numbered requirement. The status column is set strictly from recorded evidence (see `docs/HANDOFF.md` and `.kiro/specs/schemweave-platform/execution-log.md`). The generated Status_Registry (`src/lib/status-registry.generated.ts`) is built from this table by `npm run gen:status` and checked by `npm run check:matrix`.

Status values: `planned` (no code), `in-progress` (code exists, not every acceptance criterion is met), `implemented` (criteria met, no passing automated test recorded), `verified` (criteria met and at least one passing automated test recorded). For rows whose Phase is `Mixed`, the status describes the Foundation-tagged criteria and never claims the Later-tagged criteria.

| Requirement_ID | Module | Priority | Status | Route | Test Reference | Phase |
|---|---|---|---|---|---|---|
| SW-SPEC-001 | WeaveSpec Model | must | verified |  | tests/core/weavespec/schema.test.ts; tests/core/weavespec/p01-spec-version.prop.test.ts; tests/core/weavespec/p02-id-stability.prop.test.ts | Foundation |
| SW-SPEC-002 | WeaveSpec Validation | must | verified |  | tests/core/registry/codes/duplicate-id.test.ts; tests/core/weavespec/p03-validator-determinism.prop.test.ts | Foundation |
| SW-SPEC-003 | WeaveSpec Serialization | must | verified |  | tests/core/weavespec/serialize.test.ts; tests/core/weavespec/p04-p05-p06-serialization.prop.test.ts | Foundation |
| SW-SPEC-004 | WeaveSpec Migration | must | verified |  | tests/core/registry/codes/spec-migrated.test.ts; tests/core/weavespec/p07-p08-migration.prop.test.ts | Foundation |
| SW-EXPR-005 | Expression Parsing | must | verified |  | tests/core/registry/codes/syntax-error.test.ts; tests/core/expression/p09-p10-parser.prop.test.ts | Foundation |
| SW-EXPR-006 | Expression Evaluation | must | verified |  | tests/core/registry/codes/type-mismatch.test.ts; tests/core/expression/p11-p14-evaluator.prop.test.ts | Foundation |
| SW-UNTRUST-007 | Untrusted Content Handling | must | in-progress |  | tests/ui/untrusted-text.test.tsx; tests/e2e/headers.spec.ts | Mixed |
| SW-STORE-008 | Local-First Storage | must | verified |  | tests/storage/store.test.ts; tests/storage/p15-atomic-batch.prop.test.ts; tests/storage/p16-p17-draft.prop.test.ts | Foundation |
| SW-SHELL-009 | Storage Mode Transparency | must | in-progress | /settings | tests/ui/not-available.test.tsx; tests/ui/storage-indicator.test.tsx; tests/e2e/landing-theme-planned.spec.ts | Mixed |
| SW-STORE-010 | Draft and Published Separation | must | verified |  | tests/storage/store.test.ts; tests/storage/projects.test.ts; tests/storage/p18-version-numbering.prop.test.ts; tests/storage/p19-p20-separation.prop.test.ts | Foundation |
| SW-SHELL-011 | Application Shell | must | verified | /, /workspace, /projects/new | tests/ui/workspace-shell.test.tsx; tests/ui/error-boundary.test.tsx; tests/e2e/viewport-overflow.spec.ts; tests/e2e/shell-behavior.spec.ts; tests/e2e/project-management.spec.ts | Foundation |
| SW-SHELL-012 | Themes and Responsive Layout | must | verified |  | tests/ui/contrast.test.ts; tests/ui/theme-toggle.test.tsx; tests/e2e/shell-behavior.spec.ts; tests/e2e/accessibility.spec.ts | Foundation |
| SW-PUB-013 | Public Experiences | should | in-progress | /, /demo, /features, /docs | tests/ui/landing.test.tsx; tests/ui/marketing-interactive.test.tsx; tests/scripts/p21-displayed-status.prop.test.ts; tests/e2e/landing-theme-planned.spec.ts; tests/e2e/accessibility.spec.ts; tests/e2e/phase08b-responsive.spec.ts | Mixed |
| SW-FUSE-014 | WeaveFusion | must | in-progress | /import, /explorer | tests/core/fusion/p22-importer-contract.prop.test.ts; tests/core/fusion/spreadsheet.test.ts; tests/core/fusion/csv.test.ts; tests/core/fusion/text-json.test.ts; tests/core/fusion/pdf-docx.test.ts; tests/core/fusion/security.test.ts; tests/core/fusion/provenance.test.ts; tests/core/fusion/weavespec-mapping.test.ts; tests/core/fusion/engine.test.ts; tests/storage/documents.test.ts; tests/e2e/fusion-upload.spec.ts; tests/core/phase08a/legacy.test.ts; tests/core/phase08a/ocr.test.ts; tests/core/phase08a/search-highlight.test.ts; tests/e2e/phase08a-documents.spec.ts | Mixed |
| SW-SCHEMA-015 | WeaveSchema | must | verified | /schema | tests/e2e/project-management.spec.ts; tests/core/phase04/schema.test.ts; tests/core/phase04/edit.prop.test.ts; tests/core/phase04/performance.test.ts; tests/storage/modeling.test.ts; tests/e2e/phase04-journey.spec.ts; tests/core/phase08a/composite.test.ts | Later |
| SW-RULE-016 | Business Rules | must | in-progress | /rules | tests/e2e/project-management.spec.ts; tests/ui/marketing-interactive.test.tsx; tests/core/phase04/rules.test.ts; tests/core/phase04/exact.prop.test.ts; tests/core/phase04/safety.prop.test.ts; tests/core/phase04/guard-review-trace.test.ts; tests/storage/modeling.test.ts; tests/e2e/phase04-journey.spec.ts; tests/core/phase05/engine.prop.test.ts; tests/core/phase08a/conditions.test.ts | Mixed |
| SW-FLOW-017 | WeaveFlow | must | verified | /workflow | tests/core/workflow/p23-p27-interpreter.prop.test.ts; tests/core/workflow/interpreter.test.ts; tests/e2e/project-management.spec.ts; tests/core/phase05/flagship.test.ts; tests/core/phase05/analyze.test.ts; tests/core/phase05/engine.prop.test.ts; tests/core/phase05/edit-actions.test.ts; tests/storage/flow.test.ts; tests/e2e/phase05-journey.spec.ts | Mixed |
| SW-STUDIO-018 | WeaveStudio | must | verified | /studio, /runtime | tests/core/phase06/app.test.ts; tests/core/phase06/themes.test.ts; tests/storage/app.test.ts; tests/e2e/phase06-journey.spec.ts; tests/core/phase08a/layout.test.ts; tests/storage/record-history.test.ts; tests/e2e/phase08a-builder.spec.ts | Later |
| SW-LAB-019 | WeaveLab | should | verified | /lab | tests/core/phase05/lab.test.ts; tests/storage/flow.test.ts; tests/e2e/phase05-journey.spec.ts; tests/core/phase07/revision.test.ts; tests/e2e/phase07-journey.spec.ts; tests/core/phase08a/generate.test.ts | Later |
| SW-SYNC-020 | WeaveSync | should | verified | /history | tests/core/weavespec/p28-content-hash.prop.test.ts; tests/core/phase07/revision.test.ts; tests/core/phase07/impact.test.ts; tests/core/phase07/schema.test.ts; tests/core/phase07/spec.test.ts; tests/storage/sync.test.ts; tests/e2e/phase07-journey.spec.ts; tests/core/phase08a/merge.test.ts | Mixed |
| SW-INSIGHTS-021 | WeaveInsights | should | verified | /analytics | tests/core/phase06/insights.test.ts; tests/storage/app.test.ts; tests/e2e/phase06-journey.spec.ts; tests/core/phase08a/reports.test.ts; tests/core/phase08a/schedule.test.ts; tests/storage/schedules.test.ts | Later |
| SW-DEPLOY-022 | WeaveDeploy | must | in-progress | /publish | tests/storage/store.test.ts; tests/storage/codes/published-version-immutable.test.ts; tests/storage/flow.test.ts; tests/core/phase06/deploy.test.ts; tests/e2e/phase06-journey.spec.ts; tests/storage/sync.test.ts; tests/e2e/phase07-journey.spec.ts | Mixed |
| SW-TRACE-023 | WeaveTrace | should | in-progress | /trace | tests/core/weavespec/schema.test.ts; tests/e2e/project-management.spec.ts; tests/core/phase04/guard-review-trace.test.ts; tests/e2e/phase04-journey.spec.ts; tests/core/phase08a/search-highlight.test.ts | Mixed |
| SW-GUARD-024 | WeaveGuard | should | in-progress | /guard | tests/core/guard/p29-analyzer-contract.prop.test.ts; tests/e2e/project-management.spec.ts; tests/core/phase04/guard-review-trace.test.ts; tests/core/phase04/safety.prop.test.ts; tests/e2e/phase04-journey.spec.ts; tests/core/phase05/analyze.test.ts; tests/core/phase07/schema.test.ts; tests/core/phase07/spec.test.ts; tests/e2e/phase07-journey.spec.ts; tests/core/phase08a/analysis-incomplete.test.ts | Mixed |
| SW-PORT-025 | WeavePort | must | verified | /port, /data | tests/core/port/port.test.ts; tests/core/port/p30-p32-port.prop.test.ts; tests/e2e/persistence.spec.ts; tests/core/phase07/bundle.test.ts; tests/storage/sync.test.ts; tests/e2e/phase07-journey.spec.ts; tests/core/phase08a/encrypt.test.ts | Foundation |
| SW-EXAMPLE-026 | Example Applications | should | implemented | /projects/new, /settings | tests/scripts/codes/unallowed-real-data-pattern.test.ts; tests/scripts/p33-fixture-scanner.prop.test.ts; tests/core/phase08/demos.test.ts; tests/core/phase08/seed.test.ts; tests/core/phase08/unseen.test.ts; tests/core/phase08/synthetic.test.ts; tests/core/phase08/tour.test.ts; tests/e2e/phase08-demo.spec.ts; tests/e2e/phase08-tour.spec.ts; tests/e2e/phase08-own.spec.ts | Mixed |
| SW-STACK-027 | Technology Stack | must | verified |  | tests/core/repo-config.test.ts; tests/core/docs.test.ts | Foundation |
| SW-TOOL-028 | Project Tooling | must | verified |  | tests/core/repo-config.test.ts; tests/core/lint-boundary.test.ts; tests/core/no-throw-boundary.test.ts | Foundation |
| SW-TEST-029 | Testing Infrastructure | must | verified |  | tests/core/registry/coverage.test.ts; tests/core/property-coverage.test.ts | Foundation |
| SW-STEER-030 | Kiro Steering | must | verified |  | tests/core/kiro-config.test.ts | Foundation |
| SW-HOOK-031 | Kiro Hooks | should | in-progress |  | tests/core/kiro-config.test.ts | Foundation |
| SW-KIRO-032 | Kiro Usage Record | should | verified |  | tests/scripts/codes/kiro-usage-unverified-entry.test.ts; tests/core/docs.test.ts | Foundation |
| SW-DOCS-033 | Planning Documents | must | verified |  | tests/core/docs.test.ts | Foundation |
| SW-MATRIX-034 | Feature Matrix | must | verified |  | tests/scripts/feature-matrix.test.ts; tests/scripts/p34-matrix-checker.prop.test.ts | Foundation |
| SW-SEC-035 | Security and Privacy | must | verified |  | tests/e2e/headers.spec.ts; tests/scripts/secret-scan.test.ts; tests/core/no-logging.test.ts; tests/ui/csp.test.ts | Foundation |
| SW-SEMANTIC-036 | Semantic Extension | could | planned |  |  | Later |
| SW-LICENSE-037 | Licensing | must | verified |  | tests/core/docs.test.ts; tests/core/repo-config.test.ts | Foundation |
| SW-HANDOFF-038 | Execution Integrity | must | implemented |  | docs/HANDOFF.md; .kiro/specs/schemweave-platform/execution-log.md (manual review, no automated test) | Foundation |

## Example application plan

These five synthetic applications are implemented through one generic demo factory. See docs/FEATURE_EVIDENCE.md and docs/DEMO_GUIDE.md for verified behavior and remaining limits.

- Inventory management: business domain inventory and purchasing; source files `xlsx` and `csv`; status `planned`.
- Employee leave management: business domain human resources; source files `docx` and `csv`; status `planned`.
- University transcript processing: business domain academic records; source files `pdf` and `csv`; status `planned`.
- Procurement approvals: business domain purchasing workflow; source files `xlsx` and `docx`; status `planned`.
- IT asset maintenance: business domain IT operations; source files `csv` and `md`; status `planned`.

