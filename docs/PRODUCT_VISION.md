# Product vision

## Purpose

SCHEMWEAVE turns the business documents a team already has (spreadsheets, PDFs, Word files, CSV exports) into a working internal application. A person imports files, reviews a proposed data model and business rules, designs a workflow, simulates it, and publishes a stable version. The result is deterministic, explainable and stored on the user's own device.

## Principles

- **Local first.** Everything runs in the browser and is stored in IndexedDB. There is no account and no server in this version.
- **Deterministic.** The same inputs always give the same outputs. Rules are written in a small safe expression language, not in generated code.
- **Honest.** The Feature_Matrix states what exists. A page for an unbuilt feature says "Planned". Nothing is shown as working unless a test shows it.
- **Reviewable.** Every generated element is meant to trace back to a source in an imported document, and a person approves rules before they take effect.
- **Free to run.** No paid service is required. Cloud sync and any semantic or AI extension are optional, off by default, and not part of this version.

## Eight modules

WeaveFusion (import), WeaveSchema (data model), WeaveFlow (workflows), WeaveStudio (generated application), WeaveLab (simulation), WeaveSync (change tracking), WeaveInsights (analytics) and WeaveDeploy (publishing). WeaveTrace, WeaveGuard and WeavePort support them. Their individual status is in `docs/FEATURE_MATRIX.md`.

## State of the project

The Foundation phase is built: the WeaveSpec model, the expression language, the workflow interpreter, local persistence, the application shell and a minimal export and import page. The importers, schema inference, visual workflow builder, application generation, simulation, analytics, publishing screens and example applications are Planned.

## Competition statement

SCHEMWEAVE is a Frankenstein-category Kiroween 2026 entry. Competition registration and eligibility are not established by this repository, and the project makes no claim of registration, eligibility or endorsement. The project operates independently of any competition. Its license and use do not depend on competition registration or eligibility.
