# SCHEMWEAVE

**Weave your documents into software.**

[Target deployment (pending)](https://schemweave.vercel.app/) · [Source repository](https://github.com/Somtiee/Schemweave)

SCHEMWEAVE turns spreadsheets, PDF policies, and Word forms into a reviewed data model, source-linked rules, workflows, and a working browser application. The engine is deterministic and local-first. It does not require an AI service or cloud credentials. People should review the generated rules and workflow before use.

## Modules

| Primary module | Role |
| --- | --- |
| WeaveFusion | Import and extract document content |
| WeaveSchema | Model entities, fields and constraints |
| WeaveFlow | Design and run approval workflows |
| WeaveStudio | Configure generated application pages |
| WeaveLab | Simulate without changing live records |
| WeaveSync | Compare revisions and proposed changes |
| WeaveInsights | View records and reports |
| WeaveDeploy | Publish versioned applications locally |

WeaveTrace links extracted items to their sources; WeaveGuard validates models and rules; WeavePort exports and imports packages, including optional password-encrypted bundles. Verified advanced features include document search, source highlighting, OCR for printed English scans, legacy .xls and .doc import, composite unique keys, multi-comparison rules, local three-way draft merging, and audited record restoration. See [feature evidence](docs/FEATURE_EVIDENCE.md), [Phase 08A evidence](docs/PHASE_08A_COMPLETION.md), and [known limitations](docs/KNOWN_LIMITATIONS.md).

~~~mermaid
flowchart LR
 A[Documents] --> B[Browser parsers and OCR]
 B --> C[Schema and source-linked rules]
 C --> D[Workflow and application builder]
 D --> E[Simulation]
 D --> F[Versioned local publication]
 F --> G[Records and analytics]
 C --> H[Revision comparison]
 F --> I[Package export]
~~~

The stack is Next.js 16, React 19, TypeScript, Tailwind CSS, Dexie/IndexedDB, PDF.js, Tesseract.js, Vitest, fast-check and Playwright. Hosting serves the platform. Generated applications and their records live in the current browser, not on a shared server. Local role selection simulates workflow roles; it is not secure multi-user authentication.

## Examples

The five fictional applications are inventory, employee leave, university transcript, procurement, and IT asset maintenance. Build them from /projects/new with the same engine used for your own documents. Synthetic files are in [public/demo](public/demo). The [demo guide](docs/DEMO_GUIDE.md) explains the 750,000 procurement request under two policy thresholds.

![Procurement policy comparison](docs/screenshots/phase08/procurement-750k-desktop.png)

## Develop and test

Use Node.js 20 or later and npm. Run npm ci, then npm run dev, and open http://localhost:3000. No environment variables are required for local-first operation; [.env.example](.env.example) lists optional settings.

Checks: npm run typecheck; npm run lint; npm test; npm run test:e2e; npm run check:secrets; npm run build. Browser tests require Playwright Chromium (npx playwright install chromium). The prebuild step copies self-hosted OCR assets.

Kiro specs, steering and hook configuration are preserved in [.kiro](.kiro). [Kiro usage](docs/KIRO_USAGE.md) separates observed work from configured hooks. Final release verification and publication use Codex. Hosted collaboration, secure user accounts, and server schedules are outside this local-first release. See [LICENSE](LICENSE) for MIT terms.

## Current module status

The Feature Matrix tracks requirement-level status. Its primary module rows currently read:

- WeaveFusion: in-progress
- WeaveSchema: verified
- WeaveFlow: verified
- WeaveStudio: verified
- WeaveLab: verified
- WeaveSync: verified
- WeaveInsights: verified
- WeaveDeploy: in-progress

This project was developed independently of any competition. No registration, eligibility, endorsement or award is claimed.
