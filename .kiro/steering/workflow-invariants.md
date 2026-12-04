---
inclusion: always
---

# Invariants that must stay true

Each entry cites a requirement, states one rule that is either true or false, and names the component it constrains. Break none of them. If a change needs one to move, update the requirement first.

## Expression evaluation (Requirement 6)

1. Req 6.2: evaluating an expression never modifies the data context and never reads the clock, random sources, network or storage. Constrains `src/core/expression/evaluator.ts`.
2. Req 6.3: the value of `now` comes only from the data context. Constrains `src/core/expression/evaluator.ts` and every caller that builds a context.
3. Req 6.4: an evaluation of more than 10,000 AST nodes returns `STEP_LIMIT_EXCEEDED` and no partial value. Constrains `src/core/expression/evaluator.ts`.
4. Req 6.5: operands of the wrong type return `TYPE_MISMATCH`. There is no silent coercion. Constrains `src/core/expression/evaluator.ts` and `src/core/expression/builtins.ts`.
5. Req 6.7: the same AST and context always give an equal result, including the same error code. Constrains `src/core/expression/evaluator.ts`.

## Draft, published and simulation separation (Requirement 10)

6. Req 10.1: each project has exactly one draft row. Constrains `src/storage/repositories/drafts.ts`.
7. Req 10.3: a stored Published_Version is never updated, overwritten or deleted outside a confirmed workspace deletion. Constrains `src/storage/repositories/publishedVersions.ts` and the hooks in `src/storage/db.ts`.
8. Req 10.4: simulation records are written only to the simulation table. Constrains `src/storage/repositories/simulationRecords.ts`.
9. Req 10.6: version numbers within a project are 1, 2, 3 and so on with no gap and no reuse. Constrains `src/storage/repositories/publishedVersions.ts`.
10. Req 10.7: editing the draft never changes the text or hash of an existing Published_Version. Constrains `src/storage/repositories/drafts.ts`.

## Business rules (Requirement 16)

11. Req 16.5: only rules with status `approved` are evaluated at application runtime. Candidate and rejected rules are never evaluated. Constrains the future runtime in `src/modules/weave-studio` (Later phase). The status values themselves are defined in `src/core/weavespec/schema.ts`.
12. Req 16.3: approving a rule changes its status and appends one audit event in a single transaction, or neither happens. Constrains the future rule-review code in `src/modules/weave-schema` (Later phase).
13. Req 2.7 as applied to Req 16: an approved rule without a source reference and without a manual-authorship marker yields the warning `MISSING_PROVENANCE`, and the warning never changes validity. Constrains `src/core/weavespec/validate.ts`.

## Workflow interpreter (Requirement 17)

14. Req 17.3: the same workflow, state, events and `now` give an equal final state and an equal action log, and the log holds no wall-clock or random value. Constrains `src/core/workflow/interpreter.ts`.
15. Req 17.6: when several transitions are enabled, the lowest priority wins and the first declared wins a tie. Constrains `src/core/workflow/interpreter.ts`.
16. Req 17.8: after every event the current state is a state declared in the workflow. Constrains `src/core/workflow/interpreter.ts`.
17. Req 17.9: a rejected event leaves the state and record store deeply equal to before and invokes no action. Constrains `src/core/workflow/interpreter.ts`.
18. Req 17.12: a failing action rolls back the whole transition and no later action runs. Constrains `src/core/workflow/interpreter.ts` and `src/core/workflow/actions.ts`.
19. Req 17.7: a name outside the Approved_Action catalog is `UNKNOWN_ACTION` and invokes nothing. A known action with bad parameters is `ACTION_FAILED`. Constrains `src/core/workflow/interpreter.ts`.

## WeaveFlow runtime and WeaveLab (Phase 05)

20. A running workflow instance reads only the published version it is pinned to, checked against that version's content hash. It never reads the draft. Constrains `src/storage/repositories/flow.ts`.
21. Only executable rules (approved, and acknowledged when critical) run inside a workflow. A workflow that names any other rule does not compile, cannot be published and cannot run. Constrains `src/core/flow/compile.ts` and `src/core/flow/analyze.ts`.
22. One event is processed completely or not at all: the person's step and every automatic step after it, and in storage the instance, the processed-event row, the operational records and the audit events in one transaction. A persisted instance is never in an automatic node. Constrains `src/core/flow/engine.ts` and `src/storage/repositories/flow.ts`.
23. An event id is applied at most once per instance; a repeat returns the first outcome and has no effect. Constrains `src/core/flow/engine.ts` and `src/storage/repositories/flow.ts`.
24. A finished instance (completed, rejected or ended) accepts no event, so a rejected request can never become approved. Constrains `src/core/flow/engine.ts`.
25. The acting role is a local selection, not authentication. Code and text must never describe it as secure multi-user authorization. Constrains `src/core/flow/engine.ts` and `src/components/flow/FlowRunner.tsx`.
26. Amounts, thresholds and roles come from rules and the model, never from the engine. `src/core/flow` contains no business number. Constrains `src/core/flow/**`.
27. A simulation has no access to storage. It changes no operational record, instance, audit event, published version or draft, and its notifications and budgets are simulated copies. Its results are written only to the simulation table. Constrains `src/core/lab/**` and `saveSimulationResult` in `src/storage/repositories/flow.ts`.
28. A WeaveFlow loop must contain a node with a visit limit, and a loop of automatic nodes is refused; the engine also stops after 100 automatic steps per event. Constrains `src/core/flow/analyze.ts` and `src/core/flow/engine.ts`.

## Generated applications, insights and publishing (Phase 06)
29. The application runtime, WeaveStudio and WeaveInsights contain no business domain. Every page, form, table, widget and total comes from the WeaveSpec; a source scan fails on domain words in `src/core/app`, `src/core/insights`, `src/core/deploy`, `src/components/app`, `src/components/studio`, `src/components/deploy` and `src/components/insights`. Constrains those folders.
30. A record is created, changed or deleted only through `src/storage/repositories/app.ts`, which checks access, the field validators, keys, references and approved constraint rules, and writes the record and its audit event in one transaction. A record bound to a workflow instance is locked, and a record that other records reference cannot be deleted. Constrains `src/storage/repositories/app.ts`.
31. The acting role of the application is a local simulation. Text and code must never call it sign-in, access control or data security, and the application shows a permanent notice saying so. Constrains `src/core/app/access.ts` and `src/components/app/AppRuntime.tsx`.
32. Publication runs `preflight` (`src/core/deploy/preflight.ts`) and refuses a configuration that fails it. A published version is immutable and hash-verified before it runs; activating a version is one transaction with its audit event. Hosted multi-user publishing is not implemented and no share link exists. Constrains `src/core/deploy/preflight.ts` and `src/storage/repositories/deploy.ts`.
33. Every figure in WeaveInsights is computed from real records and real workflow instances. An empty result says why, and a metric is never estimated, padded or invented. Constrains `src/core/insights/**`.
34. A CSV export neutralizes cells that a spreadsheet would read as a formula, except plain numbers. Constrains `src/core/insights/csv.ts`.

## Document evolution, validation and portability (Phase 07)
35. A revised document never changes the model by itself. Storing a revision adds the revision and nothing else; the proposed changes are worked out and shown, and only an explicit approval writes them, in one transaction with the records it migrates, the pointer to the adopted revision and one audit event per decision. Constrains `src/storage/repositories/sync.ts` and `src/core/sync/proposal.ts`.
36. A migration never overwrites and never deletes a value: it fills only empty values and moves a value to the new name of a renamed field. A field removed from the model keeps its values in the stored records. Constrains `src/core/sync/migration.ts`.
37. Every change is sorted as additive, compatible, potentially breaking or unsupported against the data that exists. An unsupported change is blocked until the change is revised, a potentially breaking one until a person resolves it, and publication applies the same check against the version before. Constrains `src/core/sync/impact.ts` and `publishDraft` in `src/storage/repositories/flow.ts`.
38. A rollback publishes an earlier configuration again as a new version and activates it. It never changes or deletes a version, a record, a running request or an audit event, and nothing may say or imply that it reverses what was decided under the later configuration. Constrains `rollbackToVersion` in `src/storage/repositories/sync.ts` and `src/components/sync/VersionsPanel.tsx`.
39. A bundle is data. Only the listed entry names are read, every entry is checked against its SHA-256, the archive is read through size, ratio and decompression limits, records and original documents are included only after an explicit confirmation, and nothing in a bundle is ever run. Constrains `src/core/port/bundle.ts` and `src/core/port/zipio.ts`.
40. A cross-version simulation reads two documents and writes nothing: no record, instance, notification, audit event or version. Constrains `src/core/sync/crossSim.ts` and `src/components/sync/CrossVersionPanel.tsx`.

## Demo applications (Phase 08)

41. A demo is built only by the generic factory in `src/core/demo/factory.ts`, from its documents and a description in `src/lib/demos/catalog.ts`. The factory contains no demo name, field name or threshold; a per-demo branch there is a defect. Constrains `src/core/demo/factory.ts`.
42. The demo reset removes only projects that carry a demo marker written by the gallery in the same transaction that created the project. An unmarked project is never read or changed by it. Constrains `resetDemoProjects` and `createDemoProject` in `src/storage/repositories/demos.ts`.
43. The only network request in `src` is the demo reader, which asks this application's own server for a static file under `/demo/` and sends nothing from the workspace. `tests/core/no-logging.test.ts` pins that one line. Constrains `src/lib/demos/download.ts`.
44. Starting records of a demo load history as it is: structure (types, unique keys, references) is enforced and a row that fails is skipped and counted, while a row that is already outside an approved rule is kept and counted. Records of an entity that has a workflow are never written directly. Constrains `src/core/demo/seed.ts`.
45. The guided tour never opens by itself. It starts only when a person chooses Start or Restart, it can be skipped at every step, and a damaged or unreadable saved state is treated as never started. Constrains `src/lib/tour/steps.ts`, `src/lib/tour/useTour.ts` and `src/components/tour`.
46. A project built from a person's own documents carries no demo marker, saves nothing until the person has seen what the engine found and chooses Create, and approves rules only when the person ticks the box that says so. Constrains `src/components/demos/OwnDocumentsBuilder.tsx` and `createBuiltProject` in `src/storage/repositories/demos.ts`.
