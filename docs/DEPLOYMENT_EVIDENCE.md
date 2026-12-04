# Deployment evidence — 2026-12-04

Target repository: https://github.com/Somtiee/Schemweave

Target application: https://schemweave.vercel.app/

The local repository began on master with no commits and no origin. A network-enabled git ls-remote against the target returned no refs (consistent with an empty repository). The first sandboxed attempt could not reach GitHub; the authorized network retry succeeded. Push status and commit hash will be recorded after publication.

Vercel CLI 50.12.3 reported: No existing credentials found. An unauthenticated deploy cannot verify project ownership, domain association or production deployment. No deployment is claimed. No paid resources or cloud credentials were provisioned. Production smoke checks remain unverified until an authenticated deployment exists.

Local npm run build succeeded for Next.js 16.4.6. The build emitted the expected dynamic routes and Proxy (Middleware). It copied five self-hosted OCR files to ignored public/ocr. This is build evidence, not hosted runtime evidence.
