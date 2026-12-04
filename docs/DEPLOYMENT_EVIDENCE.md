# Deployment evidence — 2026-12-04

Target repository: https://github.com/Somtiee/Schemweave
Target application: https://schemweave.vercel.app/

## GitHub: verified

The local repository began with no commits and no origin. The reviewed source was committed to main as e75b718cd7b12b196735385b536a99ebe2609e5c and pushed to origin/main without force. A subsequent git ls-remote returned the same hash for refs/heads/main; the local tree was clean. The public raw GitHub URLs for README.md, .kiro/specs/schemweave-platform/requirements.md and src/app/layout.tsx each returned HTTP 200. The repository is publicly readable at those paths. No video-production assets were staged.

## Vercel: blocked

Vercel CLI 50.12.3, including a retry outside the sandbox, reported "No existing credentials found. Please run vercel login or pass --token." No authorized Vercel project association could be inspected or changed. A read-only GET to https://schemweave.vercel.app/ returned HTTP 404 on 2026-12-04. No production deployment or smoke-test success is claimed. No paid service or cloud credentials were provisioned.

The local npm run build passed for Next.js 16.4.6 and copied five self-hosted OCR files into ignored public/ocr. The focused Playwright suite also built a production server and passed 10 browser tests. These checks do not prove hosted Vercel behavior.

**Required owner action:** sign in with the intended Vercel account using vercel login, or connect the GitHub repository in Vercel's dashboard. Associate the existing project (if any) with Somtiee/Schemweave on main and the repository root, or create the requested project if the name and domain are available. Use Next.js with npm ci and npm run build; no application environment variables are required. Then redeploy and run the production smoke checklist. Do not enable paid resources or optional cloud mode.
