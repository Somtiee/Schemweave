# Demo video handoff

SCHEMWEAVE — **Weave your documents into software.**

Repository: https://github.com/Somtiee/Schemweave

Verified production URL: https://schemweave.vercel.app/ (HTTP 200; procurement build, publication, reload persistence and 750,000 policy comparison passed in a hosted Chromium smoke test on 2026-12-04).

Local startup: npm ci (first time), then npm run dev; open http://localhost:3000. For the verified production build, npm run build and npm run start.

## Routes and assets

Landing /; gallery and project creation /projects/new; workspace /workspace; documents /import and /explorer; model /schema; rules /rules; workflow /workflow; simulator /lab; builder /studio; publish /publish; generated runtime /runtime; revision comparison /history; analytics /analytics; trace /trace; validation /guard; export /port.

Brand: public/brand/logo.svg, logo-dark.svg, mark.svg, mark-mono.svg, og.png. Marketing captures: public/marketing/. Final interface screenshots: docs/screenshots/phase08b/after/. The procurement comparison capture is docs/screenshots/phase08/procurement-750k-desktop.png. These are screenshots of the application, not mockups.

Synthetic procurement files: public/demo/procurement/Suppliers.xlsx, DepartmentBudgets.csv, ProcurementPolicy-v1.pdf, PurchaseRequestForm.docx, and ProcurementPolicy-v2.pdf for the revision. Other demos are in public/demo/{inventory,leave,transcripts,assets}/. An unseen loan example for the engine test is in tests/fixtures/phase08/unseen/.

## 30–45 second organizational tutorial

Show a fictional procurement team creating its application, using the on-screen controls:

1. At /projects/new, build the Procurement management preloaded example using data-testid demo-build-procurement. For a manual creation shot, use the same synthetic files in the own-document builder: own-name, own-files, own-read, then preview and create. This route lets the viewer see extraction before saving.
2. Open /import and /explorer to show stored documents and extracted content; /schema for the generated entities and fields.
3. Open /rules, inspect source references and the eight approved demo rules. Explain that the demo factory pre-approves extracted rules; an ordinary own-document project leaves approval to the person. The budget comparison is a manually authored rule.
4. Open /workflow and /lab. The factory drafts the primary PurchaseRequest workflow; more complex workflows need manual editing.
5. Open /studio, then /publish. Fill publish-summary, click publish, and activate the first version in version-row. This publishes into the current browser's storage.
6. Open /runtime to show the generated application and create a synthetic purchase request. Select the acting role required by the workflow. The published application is local to this browser, not a server-hosted multi-user deployment.

For a reliable policy-change shot, use the already tested comparison: after building and publishing the procurement demo, open /history, upload public/demo/procurement/ProcurementPolicy-v2.pdf with revision-file, match version 1, click store-revision and review-revision, select the changed rule and acknowledge its critical change. Fill xv-field-Description with Synthetic purchase, xv-field-Cost Center with CC-100, xv-field-Amount with 750000, then click xv-run. The real engine reports three approvals under the 500,000 threshold and two under the 1,000,000 threshold. The comparison is isolated and writes no operational record. An actual runtime request is a separate action.

## Recording and reset

Suggested sequence: landing brand, project creation and import, schema and rule provenance, workflow, simulation, Studio, local publication and runtime, revision comparison, analytics, then closing brand frame. Record the 30–45 second tutorial as a clear segment of the video. Use a fresh browser profile for a clean take. To reset demo data, /projects/new has Remove the demo projects; it removes only demo-marked projects. Do not clear all site data if a browser contains other projects.

## Evidence and limits

The core five-demo factory and sixth unseen case are covered by tests/core/phase08/demos.test.ts and unseen.test.ts. The procurement comparison and own-document runtime journey are covered by tests/e2e/phase08-demo.spec.ts and phase08-own.spec.ts. Current release check results are in docs/TEST_RESULTS.md. Phase 08A evidence is in docs/PHASE_08A_COMPLETION.md; Kiro's actual contributions and unobserved hooks are documented in docs/KIRO_USAGE.md. Local role selection is simulation, not authentication. The extraction engine leaves unsupported statements for human review; hosted cloud collaboration and server scheduling are unavailable. See docs/KNOWN_LIMITATIONS.md.

This handoff is for the separate video-production agent. No video assets or pipeline were modified here.
