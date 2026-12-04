# Deployment

SCHEMWEAVE deploys to Vercel as one Next.js project with no custom server and no environment variable. The project owner performs the deployment. This repository does not deploy itself, and no deployment has been performed or verified by the Foundation work.

## Steps

1. Push the repository to a Git host that Vercel can read, and sign in to Vercel with an account of your own.
2. In Vercel choose "Add New Project" and import the repository. Keep the framework preset Next.js and the root directory at the repository root.
3. Leave the build command as `next build` and the install command as `npm ci`. Do not set any environment variable. The only variable the code reads is `NODE_ENV`, which Next.js sets.
4. Deploy. The build must finish with exit code 0. Run `npm run validate:release` locally first to confirm that type check, lint, tests and build pass.
5. Verify that `https://schemweave.vercel.app/` loads the landing page showing "SCHEMWEAVE" and the tagline "Weave your documents into software". If the project is deployed under another domain, check that domain instead.
6. In the browser developer tools open the response headers of the landing page and confirm that `Content-Security-Policy`, `X-Content-Type-Options` and `Referrer-Policy` are present.

## Notes

- Every page is rendered per request because the CSP nonce is minted in `src/proxy.ts`. Vercel runs a function for each page request. Static assets under `/_next/static` are served from the CDN. This fits the free tier for a demo-sized project. See `docs/ARCHITECTURE.md` for the trade-off.
- Cloud_Sync does not exist in this version, so no Supabase project or key is needed.
- User data stays in each visitor's browser. Deployment never contains user data.
- Roll back by redeploying an earlier Vercel deployment. There is no database to migrate.
