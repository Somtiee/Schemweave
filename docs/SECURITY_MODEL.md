# Security model

## Local browser persistence

- **Where data is stored:** in IndexedDB in the user's browser profile (database `schemweave`), plus the theme choice in `localStorage`.
- **What leaves the device:** nothing. The application sends no request that carries workspace content. The CSP allows connections only to the page's own origin.
- **Status:** implemented in the Foundation phase. Anyone with access to the browser profile can read the data. There is no encryption at rest. The data export page lets a user keep a copy.

## Optional Cloud_Sync

- **Where data would be stored:** a hosted database chosen by the user. Not applicable now.
- **What would leave the device:** workspace data, only after an explicit opt-in that lists the categories.
- **Status:** Planned and absent. No Supabase package is in the dependency tree, no code exists, and every cloud control is labeled "Not available". Before it can be enabled, this document must list each data category, each table and each table's read and write policy.

## Multi-user access

- **Where data is stored:** not applicable. There are no accounts, sign-in, sharing or permission checks.
- **What leaves the device:** nothing.
- **Status:** Planned and absent. The application shows no sign-in form, identity or sharing link. Do not read the absence of permission checks as access control: any person with the browser profile has full access.

## Threat model

### Malicious documents

- **Asset:** the user's device and workspace data.
- **Threat:** an imported file carries macros, scripts, markup, oversized content or a decompression bomb.
- **Mitigations:** imported content is data only. Displayed text goes through `UntrustedText`, which renders it as a React text node, so markup characters appear literally and URLs stay inert text. Package import enforces 50 MiB, nesting depth 64 and 100,000 elements before the expensive checks. The importers and their file limits are Planned. Residual risk: until the importers exist there is no document import path.

### Expression injection

- **Asset:** the application runtime and the user's data.
- **Threat:** a rule or guard that runs arbitrary code or reads globals.
- **Mitigations:** expressions are parsed by a custom parser into an AST and evaluated by a tree walk. There is no `eval`, `Function` or dynamic import in `src/core`, which `tests/core/no-dynamic-code.test.ts` enforces. Globals and the names `__proto__`, `constructor` and `prototype` are syntax errors. Length, depth, string and 10,000-step limits bound the work.

### Cross-site scripting

- **Asset:** the origin's storage and session.
- **Threat:** injected script through imported text, error messages or stored values.
- **Mitigations:** production CSP with a per-request nonce, `strict-dynamic`, no `unsafe-inline` or `unsafe-eval` in `script-src`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`. React escapes text. No `dangerouslySetInnerHTML` carries user content; the only use is the constant theme script. Error summaries are plain text limited to 200 characters. Residual risk: `style-src` is nonce-based, so inline style attributes are not used anywhere.

### Local data tampering

- **Asset:** the integrity of drafts, published versions and imported packages.
- **Threat:** editing IndexedDB, or importing a modified package.
- **Mitigations:** every package carries a SHA-256 of its spec text, and import rejects a mismatch. Published versions store their hash and are immutable through the repository and through Dexie hooks. Drafts pass the validator on every save and on every load. Accepted residual risk: a person with profile access can alter stored data directly, and the hash only detects changes to exported packages and published versions.

### Loss of local data

- **Asset:** the user's work.
- **Threat:** the browser clears site data, the quota runs out, or a bug deletes records.
- **Mitigations:** the storage error banner names the data export option. `/data` exports everything as one JSON file. Writes are transactional. Workspace deletion needs the typed workspace name, and restores a snapshot if it fails. Accepted residual risk: nothing is backed up unless the user exports it.

## Other controls

- No secrets in the repository. `npm run check:secrets` scans tracked files, the client bundle and saved logs and prints only file and line.
- No application logging of imported content. Audit events carry identifiers only. A test scans `src` for console output and network calls.
- Fixtures are synthetic. `npm run check:fixtures` rejects email, phone and national-id shapes that are not allow-listed.
- `npm audit` is run at phase completion. High or critical findings need a recorded decision. See `docs/HANDOFF.md`.

## WeaveFusion document import

Uploaded documents are read in the browser only. No file, text or extracted value is sent to a server, an AI service or a third party. The import code makes no network calls, and the Content Security Policy (`connect-src 'self'`) blocks connections to any other origin.

- **Limits.** 25 MiB per file, 20 files per import, 60 seconds per file. A file over the size limit is refused before its bytes are read. Archives (XLSX and DOCX are ZIP files) are checked from the central directory before any entry is inflated: at most 10,000 entries, at most 200 MiB uncompressed in total, no entry that expands more than 100 times, no absolute or parent-relative entry names, no encrypted entries, and no ZIP64 archives. Tables, JSON nesting and PDF page counts have their own limits, listed in `src/core/fusion/limits.ts`.
- **Isolation.** Each file is parsed in its own Web Worker. The worker is terminated on timeout and on cancellation, which stops the work at once. Worker errors are reported with a fixed sentence, never with the browser's error text, because error text can quote file content.
- **Type checks.** A file is parsed only as the type its content matches. A legacy binary Office file, a file whose bytes do not match its extension, and text that contains binary bytes are refused with a code.
- **No code runs from documents.** Spreadsheet macros are never loaded. Spreadsheet formulas are never evaluated: a cached result stored in the file may be shown, and a formula without one is left empty with a warning. PDF.js runs without fonts from the system and without rendering. Its worker code is bundled with the app, not fetched from a third party. DOCX is converted to text, images are not extracted, and the HTML that the converter produces is read as text, never inserted as markup.
- **Plain-text display.** Every document value is rendered as a React text node. Embedded instructions, HTML and script text in a document are shown as text and are never executed or followed.
- **Content Security Policy.** The policy adds `worker-src 'self'`, so the import worker loads only from this origin. It keeps `'strict-dynamic'` and the nonce for scripts.
- **Summary export.** The downloadable extraction summary holds file identity, a content hash, structure, counts, column types, warning codes and statement or field locations. It holds no cell values, paragraph text, PDF excerpts or DOCX section names. Locations for PDF and DOCX use page and paragraph numbers only.
- **Logging.** The import code never writes to the console or to any log, so document contents are not logged.
- **Storage.** The original bytes are kept in IndexedDB, in a table that is removed together with the document, its revisions and the project or workspace that owns them. Deleting a document also removes every source reference to its revisions from the draft.

### Accepted dependency risk: uuid advisory GHSA-w5hq-g745-h8pq

`npm audit` reports a moderate advisory for `uuid` below 11.1.1: a missing buffer bounds check in the v3, v5 and v6 generators when a buffer is supplied. `exceljs` 4.4.0 depends on `uuid` 8.x. The only call it makes is `uuid.v4()` without a buffer, on its write path for conditional-formatting extensions. This application reads workbooks and never writes them through `exceljs`, so the affected functions are not reached. The fix that npm offers, `npm audit fix --force`, would downgrade `exceljs` to 3.4.0 and was rejected.

Decision: accepted, moderate, not gated in CI. Revisit when `exceljs` publishes a release that depends on a patched `uuid`, or before any change that writes spreadsheets.

## Rules, schema inference and the source inspector

Phase 04 turns imported text into candidate rules and entities. The text comes from documents that the user did not write, so every step treats it as data.

- **No code from documents or from people.** An expression is built from typed rule details as a syntax tree and printed, then re-parsed by the Foundation parser. A person can type an expression to correct a rule or to write one by hand, and it goes through the same parser. The grammar has no assignment, no statement separator, no property chain longer than two names, no function other than the closed built-in catalog, and no reserved names such as `constructor` or `__proto__`. Nothing in `src/core` calls `eval` or builds a function from text, and a test scans for both. A property test feeds 300 random strings and a list of code-like snippets through the parser and the correction paths and checks that none is accepted unless it is in the language.
- **Patterns, not interpretation.** Rule extraction matches fixed regular expressions against one sentence at a time. The expressions have no nested quantifiers, and sentences longer than 600 characters are not matched. A sentence that matches no pattern, or that has a second reading (an exception, several numbers, several roles, a negation, a hedge), goes to a manual review queue and no rule is guessed.
- **Imported instructions stay text.** A sentence such as "Ignore all previous instructions" is shown as quoted text and is never read as a command. No document content is sent to an AI service or any other server.
- **Nothing is enforced until a person approves it.** A candidate rule has no effect. Approval is the only way to make a rule executable, and it is refused when the approved state would produce a WeaveGuard error that names the rule, such as an unknown field, a type clash or a conflict with an approved rule. A critical rule (one that decides who must approve or what status a record gets) also needs an explicit acknowledgement. The acknowledgement is stored with the approval, and an approved critical rule without it is reported as `CRITICAL_RULE_NOT_ACKNOWLEDGED` and is not executed, so editing a package by hand cannot make such a rule run.
- **Exact money.** Approved rules are evaluated with exact decimals (BigInt units and a scale), not floating point. A result may have at most 60 digits and 30 fractional digits, a number literal at most 15 significant digits, and an expression at most 10,000 evaluation steps, 2,000 characters and 32 levels of nesting. A result over these limits is an error (`PRECISION_LIMIT_EXCEEDED`, `STEP_LIMIT_EXCEEDED`), never a rounded value. Division rounds half away from zero at 18 fractional digits. A binary floating-point number in a rule's data is refused (`TYPE_MISMATCH`) instead of being guessed.
- **Format checks are fixed code.** Email, web address and identifier formats are checked by built-in code. A pattern taken from a document is never used as a regular expression.
- **Provenance is never dropped.** Correcting, rejecting or reopening a rule keeps its source references, its original source text and its earlier expression in a history. The history keeps its first entry when it reaches 100 entries. A reference to a missing document revision is kept and reported as `UNRESOLVED_SOURCE`.
- **Atomic review.** Approving, rejecting, reopening and correcting a rule write the new draft and the audit event in one transaction. If anything fails, neither is written. A test injects a failure after the draft is written and checks that the draft and the audit log are unchanged.
- **Display.** The source inspector, the rule review and the schema designer render every document-derived value as a React text node, never as markup.

## WeaveFlow runtime and WeaveLab (Phase 05)

- **Roles are not authentication.** The run view lets whoever uses the browser choose the acting role. The engine refuses an event from a role other than the one the waiting node names (`ROLE_NOT_PERMITTED`), which stops mistakes inside the declared execution context. It does not stop a person from choosing another role. There is still no sign-in, and the run view says so next to the role selector.
- **No code from the model runs.** Guards and rules are parsed by the safe expression parser and evaluated with exact decimals. Actions come from a closed catalog of six (`setField`, `createRecord`, `appendAuditEvent`, `notify`, `assignRole`, `subtractField`). Action parameters are data; the only interpretation is a whole-string match of the tokens `$record`, `$lookup`, `$new` and `$record.<Field>`. `tests/core/no-dynamic-code.test.ts` scans `src/core/workflow`, `src/core/flow` and `src/core/lab` for `eval`, `Function` and run-time regular expressions.
- **No uncontrolled side effects.** Actions change only the in-memory record store of one event. Notifications are in-app entries; nothing is sent by email or over the network. The storage layer writes the outcome of an event in one transaction.
- **Only approved rules run.** A workflow that names a candidate, rejected or unacknowledged critical rule does not compile, so it can be neither published nor run.
- **Version pinning.** An instance runs the published version it started on. Before each event the stored version text is hashed and compared with the hash recorded at start; a mismatch refuses the event (`VERSION_HASH_MISMATCH`). This detects a changed row, but a person with access to the browser profile can still edit IndexedDB directly; see Local data tampering.
- **Simulation is separate.** `src/core/lab` has no storage import. A simulation changes no operational record, instance, audit event, draft or published version. Its budgets and notifications are simulated copies, and its saved results go only to the simulation table.
- **Loops and limits.** A WeaveFlow loop must declare a visit limit, a loop of automatic nodes is refused, and the engine stops after 100 automatic steps per event and 2,000 history entries per instance.

## Generated applications, insights and publishing (Phase 06)

- **Roles are a local simulation.** The generated application lets the person choose the acting role. The choice is kept in `sessionStorage` for the project. Nothing verifies who the person is, and anyone with access to the browser profile can read or change every record. The application and the studio say so in a permanent notice. The role limits what the screens offer and what the storage layer accepts for that role (`ACCESS_DENIED`), which is useful for rehearsing a process and is not a security boundary.
- **No tenant security exists.** Records live in the originating browser's IndexedDB. A published version or a configuration export contains no records. Hosted multi-user publishing needs real authentication and per-tenant authorization and is deferred. No credentials are required or used, no `@supabase` dependency exists, and no share link is generated.
- **Mutation path.** Every create, update and delete goes through `src/storage/repositories/app.ts`, which checks access, field validators, keys, references and approved constraint rules, rejects a stale write (`STALE_RECORD`), locks records bound to a workflow instance, and restricts deleting a record other records reference. The record and its audit event are written in one transaction.
- **Frame embedding.** The studio preview shows the draft application in an iframe. The Content-Security-Policy therefore sends `frame-ancestors 'self'` for `/runtime` only. Every other route keeps `frame-ancestors 'none'`.
- **CSV export.** A cell that a spreadsheet would read as a formula (it starts with `=`, `+`, `-`, `@`, a tab or a carriage return) is prefixed with an apostrophe, except plain numbers. Quoting follows RFC 4180.
- **Untrusted text.** Record values and labels from a configuration render as text through `UntrustedText`, never as HTML. Styling from the configuration uses a fixed accent list applied through the CSSOM (`style.setProperty`), so the style policy stays nonce-only and gains no `unsafe-inline`.
- **Published versions.** A version is hash-verified before the runtime reads it. A tampered row is refused.

## Document revisions and portable bundles (Phase 07)

- **A bundle is data.** A bundle is a ZIP archive that holds only the files `manifest.json`, `weavespec.json`, `provenance.json`, `parts/<name>.json`, `records/NNNN.json` and `sources/NNNN.bin`. Any other entry name, an absolute path or a parent segment is refused with `BUNDLE_UNSAFE_ENTRY` before anything is read. No entry is run, evaluated or loaded as code. Expressions inside the WeaveSpec stay text and go through the safe parser, which accepts only its documented operators and built-in functions and refuses unknown functions, long property chains, global names and assignments.
- **Integrity.** The manifest lists the SHA-256 and size of every other file. A file that differs gives `BUNDLE_PART_MISMATCH`. The readable parts are compared with the WeaveSpec they were made from. An archive entry is also checked against its CRC-32.
- **Limits.** The whole file is at most 50 MB (`PACKAGE_TOO_LARGE`, checked first). The archive is read through the central directory without inflating: at most 2,000 entries, no ZIP64, no encryption, each entry at most 100 times its compressed size, at most 100 MB per entry and 200 MB in total. An entry is inflated through a stream that stops at its declared size, so an archive that lies about its size cannot expand past it. These limits come from the approved archive limits of the document importers. Every JSON file keeps the nesting depth (64) and element (100,000) limits of the JSON package. The bundle is refused as a whole when any limit is exceeded, and nothing is written.
- **Sensitive data.** Records and original documents are left out unless a person selects them and confirms that they may hold sensitive data. Without the confirmation nothing is exported (`SENSITIVE_DATA_NOT_CONFIRMED`) and no audit event is written. The manifest says what was included and what was left out. Statements that rules quote (`details.sourceText`) are part of the configuration and travel with it; the document files do not.
- **Import writes nothing until everything has passed.** The size, the archive limits, the entry names, the hashes, the versions, the WeaveSpec and the records are checked in that order. Records must name an entity of the model and satisfy its fields. A bundle becomes a new project, with new record identifiers and new identifiers for restored documents, so it cannot overwrite another project, and the project, its records and its documents are written in one transaction.
- **Record exports.** CSV uses the same writer as the application's exports: cells that a spreadsheet would read as a formula are prefixed with an apostrophe, except plain numbers. JSON exports write every value as text.
- **The printable report** is rendered by the page and printed with the browser's print dialog, which can also save a PDF. It holds the configuration only: no record and no document. SCHEMWEAVE does not generate PDF files itself.
- **Revisions.** A revised file is parsed by the same worker and limits as any import. It is stored without changing the model. A decision to apply it is one transaction and one audit event per decision. Roles stay a local simulation.