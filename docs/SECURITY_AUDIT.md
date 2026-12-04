# Focused release security audit — 2026-12-04

**Scope:** local-first application source, production build configuration, existing security tests, repository scanner, and production dependencies. Hosted multi-user authentication and tenant isolation are unavailable and remain disabled.

- Untrusted imports: src/core/fusion/limits.ts caps files at 25 MiB, batches at 20, ZIP inflation at 200 MiB, 10,000 entries and 100:1 per-entry ratio. src/core/fusion/zip.ts checks the central directory before decompression and rejects traversal names, encrypted entries and unsupported methods. Existing tests/core/fusion/security.test.ts covers adversarial files.
- Executable content: core expressions use a bounded parser and evaluator, not dynamic JavaScript evaluation. The source search found no eval() or new Function. React renders untrusted text; the only dangerouslySetInnerHTML occurrence is a fixed theme-sanitizing string in src/app/layout.tsx.
- Browser policy: src/lib/csp.ts uses a per-response nonce and same-origin worker policy. Production script policy excludes unsafe-eval. OCR assets are self-hosted under /ocr with a dedicated WebAssembly worker policy. Production headers still require a deployed smoke check.
- Workflow and storage: existing core and storage suites cover transition validity, idempotency, simulation isolation, atomic batches, export integrity, encrypted bundle authentication and record restoration. No secure server-side user authorization is claimed.
- Secrets: npm run check:secrets scanned 685 files and found 0 matches. This does not prove that every historical or binary file is free of sensitive data; publication staging is reviewed separately.
- Dependencies: npm audit --omit=dev --audit-level=high reported 0 high, 0 critical and 2 moderate findings. Both trace to exceljs -> uuid (GHSA-w5hq-g745-h8pq, missing bounds check when a supplied buffer is used). No release-blocking advisory was reported. The affected API path was not independently exercised or ruled out.
- The current browser stores project data locally. Cloud synchronization, hosted tenant isolation and true multi-user sign-in are not implemented. Keep cloud mode disabled.

**Open verification:** hosted CSP/worker behavior, production import and reload persistence await an actual deployment. No new vulnerability fix was made solely from speculation.
