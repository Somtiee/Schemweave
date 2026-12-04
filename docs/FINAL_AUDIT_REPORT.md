# Final audit report — 2026-12-04

**Application decision: GO for the reviewed local-first MVP. Public release status: GO for the demonstrated local-first MVP after hosted smoke verification.** No critical security finding or failed production build was found in this audit.

## Evidence

- Typecheck, lint and production build passed.
- Full Vitest run: 145 files, 1,174 tests; 1,172 passed and 2 failed because the README rewrite omitted existing documentation markers. The README was corrected and the affected 26-test file passed in full. No application assertion failed in the full run.
- Focused Chromium run: 10 of 10 passed. It covered the procurement demo and 750,000 two-policy route, an unseen three-document application through publication and operational approval, gallery accessibility, demo reset, invalid input and 320/390 px responsive checks. The earlier Phase 08B report covers other widths and routes; those measurements were not freshly repeated here.
- Secret scanner: 685 files, zero matches. Synthetic fixture scanner, feature-matrix checker and Kiro-usage checker passed.
- Production dependency audit: zero high or critical findings; two moderate findings in the exceljs/uuid dependency chain.
- The complete 204-test browser suite was not rerun. Prior Phase 08B evidence reports its own coverage and intermittent history; this audit makes no claim that it freshly passed.
- GitHub publication is verified at source commit e75b718 on main. The target production URL returned HTTP 200; the hosted procurement build, publication, reload persistence and policy comparison passed in a fresh Chromium profile at 390 px.

## Product overview

The inspiration is the gap between a team's spreadsheet data, policy text and actual working software. SCHEMWEAVE combines browser document parsers and OCR, source-linked deterministic rule extraction, a schema and workflow engine, IndexedDB persistence, version comparison, local publication and optional encrypted package export. This unusual combination lets a fictional procurement team turn synthetic files into an operational application without a mandatory server.

The eight primary modules and three supporting capabilities are listed in README.md. The five built-in fictional applications share one factory. Their engine builds and the sixth unseen case are evidenced in docs/FEATURE_EVIDENCE.md. The full procurement journey and the unseen loan journey passed the focused browser tests above. The automatic extraction remains pattern-based; the person must approve rules and configure business details the patterns cannot infer.

Kiro produced the preserved specifications, steering and hook configurations and contributed earlier implementation work; its hook execution is not claimed as observed. This final audit, documentation revision and release engineering used Codex. See docs/KIRO_USAGE.md for exact evidence. Engineering challenges included bounded parsing of untrusted files, provenance through revisions, deterministic workflow routing, browser isolation, CSP-compatible workers and repeatable demonstration data. Future work includes hosted authentication and tenant isolation, server scheduling, stronger document understanding and wider browser/device testing.

## Decision boundaries

The local-first MVP is live at the target URL. The hosted smoke covered the key procurement path, with broader hosted coverage still open. See docs/DEPLOYMENT_EVIDENCE.md for Git and Vercel state, docs/SECURITY_AUDIT.md for security scope, docs/KNOWN_LIMITATIONS.md for remaining product limits, and docs/DEMO_VIDEO_HANDOFF.md for recording instructions.
