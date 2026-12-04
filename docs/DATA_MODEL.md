# Data model

## WeaveSpec document

The document shape is defined once, as Zod schemas in `src/core/weavespec/schema.ts`. TypeScript types are inferred from those schemas with `z.infer`, and no type is declared separately. The element tables and field rules are in `docs/WEAVESPEC.md`. All identifiers are 1 to 128 characters and unique across the whole document.

## Local_Store (IndexedDB through Dexie)

Database name `schemweave`, schema version 1, ten tables.

| Table | Primary key | Indexes | Notes |
|---|---|---|---|
| `workspaces` | `id` | `name` | top-level container |
| `projects` | `id` | `workspaceId`, `[workspaceId+name]` | |
| `drafts` | `projectId` | none | exactly one row per project, holding the canonical JSON text |
| `importedDocuments` | `id` | `projectId`, `contentHash` | filled by the Planned importers |
| `documentRevisions` | `id` | `importedDocumentId`, `contentHash`, `projectId` | filled by the Planned importers |
| `simulationRecords` | `id` | `projectId`, `scenarioId` | never mixed with operational records |
| `operationalRecords` | `id` | `projectId`, `entityId` | |
| `publishedVersions` | `id` | `projectId`, unique `[projectId+versionNumber]` | immutable once written |
| `auditEvents` | `id` | `projectId`, `timestamp` | append-only |
| `settings` | `key` | none | schema version marker and workspace-scoped settings |

Rules:

- Every repository method returns a tagged `Result` and never throws across its public boundary. Errors are mapped to the five storage codes.
- Multi-record writes use one transaction, so they commit all records or none.
- Saving a draft runs the Zod schema and the validator first. Any `error` issue rejects the save before a transaction opens and leaves the stored draft untouched. Warnings do not block.
- A Published_Version stores the canonical JSON, its SHA-256 (64 lowercase hex characters), a change summary and a version number equal to the project's highest number plus one. The repository exposes only create, get and list. Dexie hooks reject any direct update or delete.
- Opening the database writes a `schemaVersion` setting. A stored value above the compiled-in version returns `STORAGE_SCHEMA_NEWER` and changes nothing. Upgrades use Dexie's ascending `version(n).upgrade()` chain.
- Deleting a workspace snapshots every scoped row, deletes them in one transaction and restores the snapshot if anything fails.

## WeavePort package

```text
{ packageFormat: "schemweave-package",
  packageVersion: <specVersion at export>,
  contentHash: sha256(utf8(spec)),
  spec: <canonical WeaveSpec JSON text> }
```

Import checks run in order and stop at the first failure: 50 MiB size, JSON nesting depth (64) and element count (100,000) of the envelope and of the spec text, the content hash, then the full WeaveSpec load pipeline. Import writes nothing to the Local_Store. The caller then creates a new project.

## Feature_Matrix and Status_Registry

`docs/FEATURE_MATRIX.md` is a Markdown table with the columns Requirement_ID, Module, Priority, Status, Route, Test Reference and Phase, one row for each of the 38 requirements. `npm run gen:status` generates `src/lib/status-registry.generated.ts` from it, with lookups by requirement id, module and route. `npm run check:matrix` verifies the table and that the generated file is current.
