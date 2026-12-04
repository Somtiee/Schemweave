---
inclusion: always
---

# Technology and commands

## Stack (all versions pinned exactly in package.json)

Next.js 16 App Router with React 19, TypeScript 5.9 in strict mode, Tailwind CSS v4, Zod 4, Dexie 4, Vitest 4 with fast-check, Playwright, ESLint 9 with the Next.js flat config. Geist Sans and Geist Mono come from the `geist` package (bundled, no network). Shadcn-style components are hand-written with class-variance-authority, clsx and tailwind-merge. next-themes handles the theme control.

Versions were chosen by checking peer ranges and Node support, not by taking the newest major. The reasons are in `.kiro/specs/schemweave-platform/execution-log.md`. Re-check peer ranges before upgrading any of them. Do not use `latest`, caret or tilde ranges, `--force` or `--legacy-peer-deps`.

## Commands

| Command | Purpose |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint with zero warnings allowed |
| `npm run test` | every Vitest project once (never watch mode) |
| `npm run test:core` | type check plus the core Vitest project |
| `npm run test:e2e` | Playwright against the production build |
| `npm run build` | production build |
| `npm run validate:quick` | type check and lint |
| `npm run validate:release` | type check, lint, tests, build in that order |
| `npm run gen:status` | regenerate the Status_Registry from the Feature_Matrix |
| `npm run check:matrix`, `check:fixtures`, `check:secrets`, `check:kiro-usage` | repository checks |

Never run `npm run dev` or any watcher in a background agent process. Tell the user the command instead.

## Conventions

- Every function that can fail returns a tagged result instead of throwing across its public boundary.
- Hashing uses Web Crypto SHA-256 and is async.
- The CSP nonce comes from `src/proxy.ts`. Pages therefore render per request. Do not add inline scripts or style attributes.
