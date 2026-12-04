---
inclusion: always
---

# Repository structure

One npm package, one Next.js App Router build. Pure logic sits under a core directory that has no dependency on React, Next.js or browser globals. The areas below each own exactly one source directory.

| Area | Directory |
|---|---|
| WeaveSpec core (schema, validator, serializer, migrator) | `src/core/weavespec` |
| Expression language (lexer, parser, printer, evaluator) | `src/core/expression` |
| Workflow interpreter and Approved_Actions | `src/core/workflow` |
| Storage (Dexie database and repositories) | `src/storage` |
| Module code (one metadata file per module) | `src/modules` |
| User interface (primitives, shell, shared components) | `src/components` |

## Dependency direction

Everything under the core directory imports only from other core code and from `zod`. The storage layer imports core code. The user interface and the route files import core, storage and the helpers in `src/lib`. Nothing in core may import from storage, the user interface or the route files.

## Where other things live

- Route files are in `src/app`. A route that is not built renders the placeholder through one shared component.
- The route registry, the generated Status_Registry and small helpers are in `src/lib`.
- The Code_Registry, the guard and fusion interfaces and the WeavePort package logic sit next to the WeaveSpec core inside the core directory. See `docs/ARCHITECTURE.md` for the complete layout.
- Tests mirror the source layout. Vitest has three projects (core, storage, ui). Playwright specs are separate.
- Scripts that check the repository are in `scripts`. Synthetic fixtures are in `fixtures`.

## Rules

- Create a new module folder only when its phase starts. Until then it holds only the metadata file.
- Do not add a code string anywhere except the Code_Registry. Reference codes by name.
