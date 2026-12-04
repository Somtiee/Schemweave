# Deployment evidence — 2026-12-04

Repository: https://github.com/Somtiee/Schemweave
Production application: https://schemweave.vercel.app/

## GitHub

The reviewed source was committed to main as e75b718cd7b12b196735385b536a99ebe2609e5c and pushed without force. The documentation update was pushed as 0b5419d97f99da1b6f7836750033e5de3dcc23dc. git ls-remote verified origin/main at that hash; public raw GitHub URLs for README.md, .kiro/specs/schemweave-platform/requirements.md and src/app/layout.tsx returned HTTP 200. No video-production assets were staged.

## Vercel and hosted smoke

The Vercel project was deployed after the initial audit. A read-only GET to https://schemweave.vercel.app/ returned HTTP 200, the expected SCHEMWEAVE page title and a Content-Security-Policy header. In a fresh Chromium browser profile at 390 px, the landing page and demo gallery loaded; the procurement demo built from its hosted synthetic files into three entities, ten starting records, eight approved rules and a 16-state workflow. Version 1 published and activated; after reload, its active state persisted. Importing ProcurementPolicy-v2.pdf into /history and simulating a 750,000 request produced three approvals under the original rule and two under the revised rule. The browser reported zero page errors.

This hosted smoke verifies the main demo path and browser storage persistence. It did not test every route, OCR import, export, analytics or an operational runtime record on Vercel. The local focused browser suite passed 10/10, including an unseen application with an operational approval. The full browser regression suite was not freshly rerun after deployment.
