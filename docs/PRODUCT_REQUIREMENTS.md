# Product requirements

The full requirement set (38 numbered requirements, each tagged Foundation or Later per acceptance criterion) is in `.kiro/specs/schemweave-platform/requirements.md`. This document summarizes it by group and points to the live status in `docs/FEATURE_MATRIX.md`. Where this summary and the Feature_Matrix differ, the Feature_Matrix wins for status.

## Groups

| Group | Requirements | Phase |
|---|---|---|
| WeaveSpec model, validation, serialization, migration | 1 to 4 | Foundation |
| Expression language: parsing and evaluation | 5 and 6 | Foundation |
| Untrusted content handling | 7 | Mixed. Display and header rules are Foundation. File limits are Planned. |
| Local-first storage, transparency, draft and published separation | 8 to 10 | Foundation (cloud sync parts of 9 are Planned) |
| Application shell, themes, public pages | 11 to 13 | Foundation (demo, features and documentation pages are Planned) |
| WeaveFusion, WeaveSchema, business rules | 14 to 16 | Mostly Planned. Only the importer interface and the rule-pattern documentation are Foundation. |
| WeaveFlow engine | 17 | The interpreter is Foundation. The visual builder is Planned. |
| WeaveStudio, WeaveLab, WeaveSync, WeaveInsights, WeaveDeploy | 18 to 22 | Planned, apart from storage primitives and content hashing |
| WeaveTrace, WeaveGuard | 23 and 24 | Planned, apart from the schema fields and the analyzer interface |
| WeavePort export and import, data export and deletion | 25 | Foundation |
| Example applications | 26 | Planned, with the synthetic fixture and scanners in Foundation |
| Stack, tooling, testing | 27 to 29 | Foundation |
| Kiro steering, hooks, usage record | 30 to 32 | Foundation |
| Planning documents, Feature_Matrix, security, optional semantic extension, licensing, handoff | 33 to 38 | Foundation (semantic extension is Planned) |

## Success criteria for the Foundation phase

1. `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:e2e` and `npm run build` all exit with code 0.
2. Every Foundation Code_Registry entry is exercised by a test.
3. Every Foundation property of the design (Properties 1 to 34) has a property-based test.
4. `docs/HANDOFF.md` records the real commands, exit codes and counts, and lists every unimplemented feature.
5. Nothing is described as working unless the Feature_Matrix says it is.

## Out of scope for the Foundation phase

Importers, schema inference, rule extraction, the visual workflow builder, application generation, simulation, diffing, analytics, publication screens, the trace viewer, concrete guard analyzers, the example applications, Cloud_Sync and the Semantic_Extension.
