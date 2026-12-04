# Release checklist — 2026-12-04

| Gate | Result |
| --- | --- |
| Phase 08B finished | Completion note reviewed |
| Typecheck | PASS |
| Lint | PASS |
| Unit, integration and property tests | Initial full run 1,172/1,174; README-only failures fixed and affected 26/26 rerun passed |
| Focused local browser journeys | PASS, 10/10 |
| Full browser regression | Not freshly rerun; prior Phase 08B evidence applies |
| Production build | PASS |
| Secret scan | PASS: 685 files, 0 matches |
| Production dependency audit | 0 high/critical, 2 moderate |
| Source staging review | PASS; document fixtures marked binary; video assets excluded |
| GitHub push | PASS, main; remote hash and public files verified |
| Vercel production deployment | PASS: target URL HTTP 200 with expected title and CSP |
| Hosted production smoke | PASS for landing, gallery, procurement build, publication, reload persistence and 750,000 revision comparison; broader routes not checked |
| Video handoff | Prepared and queued to the existing Claude video conversation |

GO for the demonstrated local-first MVP. Remaining hosted coverage is recorded in docs/DEPLOYMENT_EVIDENCE.md.
