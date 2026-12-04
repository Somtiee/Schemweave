# Kiro usage

## Role of Kiro

Kiro is the development agent that helped build this repository. It edits files and runs local commands. No Platform runtime component calls Kiro or depends on it. The application runs without Kiro, and a user needs no Kiro account to run it.

## Entries

Each entry names a Kiro feature that was really used, the date of use and the repository artifacts it produced. `npm run check:kiro-usage` verifies that every date is a real calendar date and every path exists.

- **Specs** | 2026-11-30 | .kiro/specs/schemweave-platform/requirements.md, .kiro/specs/schemweave-platform/design.md, .kiro/specs/schemweave-platform/tasks.md
- **Execution log kept beside the spec** | 2026-11-30 | .kiro/specs/schemweave-platform/execution-log.md
- **Steering** | 2026-11-30 | .kiro/steering/product.md, .kiro/steering/structure.md, .kiro/steering/tech.md, .kiro/steering/security.md, .kiro/steering/design-system.md, .kiro/steering/testing.md, .kiro/steering/workflow-invariants.md
- **Manual-inclusion steering** | 2026-11-30 | .kiro/steering/release-validation.md
- **Hooks** | 2026-11-30 | .kiro/hooks/workflow-core-validation.json, .kiro/hooks/spec-task-validation.json
- **Property-based testing** | 2026-11-30 | tests/support/fc-config.ts, tests/core/weavespec/p01-spec-version.prop.test.ts, tests/core/workflow/p23-p27-interpreter.prop.test.ts
- **Hooks (Phase 05: file-save matcher extended to the WeaveFlow and WeaveLab core)** | 2026-12-02 | .kiro/hooks/workflow-core-validation.json, tests/core/kiro-config.test.ts
- **Steering (Phase 05: WeaveFlow runtime and WeaveLab invariants 20 to 28)** | 2026-12-02 | .kiro/steering/workflow-invariants.md
- **Property-based testing (Phase 05: runtime, rules, idempotency, persistence and simulation separation)** | 2026-12-02 | tests/core/phase05/engine.prop.test.ts, tests/core/phase05/lab.test.ts, tests/storage/flow.test.ts

- **Hooks (Phase 06: file-save matcher extended to the application, insights and deploy core)** | 2026-12-03 | .kiro/hooks/workflow-core-validation.json, tests/core/kiro-config.test.ts
- **Steering (Phase 06: generated application, insights and publishing invariants 29 to 34)** | 2026-12-03 | .kiro/steering/workflow-invariants.md
- **Property-based testing (Phase 06: random models through storage CRUD)** | 2026-12-03 | tests/core/phase06/support.ts, tests/storage/app.test.ts, tests/core/phase06/insights.test.ts
- **Hooks (Phase 07: file-save matcher extended to the WeaveSync and WeavePort core)** | 2026-12-03 | .kiro/hooks/workflow-core-validation.json, tests/core/kiro-config.test.ts
- **Steering (Phase 07: revision, migration, rollback, bundle and simulation invariants 35 to 40)** | 2026-12-03 | .kiro/steering/workflow-invariants.md
- **Property-based testing (Phase 07: text differences, record migrations, identifier order)** | 2026-12-03 | tests/core/phase07/impact.test.ts, tests/core/phase07/spec.test.ts, tests/core/phase07/bundle.test.ts
- **Steering (Phase 08: demo factory, reset, demo reader and seeding invariants 41 to 44)** | 2026-12-03 | .kiro/steering/workflow-invariants.md
- **Steering (Phase 08: guided tour and own-documents build, invariants 45 and 46)** | 2026-12-03 | .kiro/steering/workflow-invariants.md
## Honest notes

- The native Spec task runner could not mark tasks as in progress in an earlier attempt. The Foundation work was implemented with ordinary file and terminal tools instead, working from the Part A task list. The task checkboxes in `tasks.md` were not changed. Real completion and evidence are in `docs/FEATURE_MATRIX.md`, `docs/HANDOFF.md` and the execution log.
- The two hooks were created with Kiro's hook tool. They take effect on the next Kiro session start. They have not been observed firing, so their behavior is configuration only.
- Phase 05 changed the existing file-save hook by editing its JSON matcher, because the hook tool creates new hook files and the repository keeps exactly two hooks. The hook runs a command (`npm run test:core`), not an agent prompt, so it uses no agent credits. It has still not been observed firing.
- Phase 06 again changed only the matcher of the existing file-save hook, and the hook still runs `npm run test:core`. It has still not been observed firing.
- Phase 07 again changed only the matcher of the existing file-save hook, which still runs `npm run test:core`. It has still not been observed firing.
- Phase 08 did not change the file-save hook. It adds the demo factory to the same core folder the existing hook already covers, and the hook has still not been observed firing.
- Phase 08 added no property-based tests. Its tests (demo builds, seeding, synthetic-data scan, tour rules and browser journeys) are example-based, and an earlier entry in this file that called them property-based was removed as inaccurate.
