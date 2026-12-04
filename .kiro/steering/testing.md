---
inclusion: always
---

# Testing rules

## Layout

- Vitest has three projects. `core` (node) runs `tests/core` and `tests/scripts`. `storage` (node with fake-indexeddb) runs `tests/storage`. `ui` (jsdom) runs `tests/ui`. Playwright runs `tests/e2e` against the production build.
- Run `vitest run`, never watch mode. Playwright starts its own production server from its config.

## Property tests

- One property per design Correctness Property. File name `pNN-<slug>.prop.test.ts` with the comment line `// Feature: schemweave-platform, Property N: <text>`.
- Import `tests/support/fc-config.ts` so every property runs at least 100 iterations. Do not lower the run count.
- Arbitraries live in `tests/support/arbitraries`. `arbitraryValidDocument` is valid by construction. `arbitraryAnyDocument` may be invalid.
- `fc.stringMatching` patterns must be anchored with `^` and `$`, otherwise fast-check adds random characters around the match.

## Code coverage of the registry

Every Foundation entry of the Code_Registry must be exercised by a test that calls `expectCoverage('<CODE>', '<kind>')` with string literals. `tests/core/registry/coverage.test.ts` scans the test files statically and lists any uncovered pair.

## Honesty

- Never weaken, skip or delete a test to make a run pass. Fix the cause.
- Record real commands, exit codes and counts in `.kiro/specs/schemweave-platform/execution-log.md`. Never invent or estimate a result.
- A feature is `verified` only when a passing automated test is recorded in the Feature_Matrix Test Reference column.
- Performance numbers are reported by `npm run bench` and never gate a build.

## Reference environment

The reference environment is recorded in `docs/TESTING_STRATEGY.md`.
