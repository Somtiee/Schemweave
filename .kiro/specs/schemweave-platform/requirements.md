# Requirements Document

## Introduction

SCHEMWEAVE ("Weave your documents into software") is a local-first, document-to-application compiler. A user imports business documents (XLSX, PDF, DOCX, CSV, JSON, TXT, Markdown). The platform extracts structured information with deterministic techniques, proposes entities, fields, relationships and business rules, and asks the user to confirm each proposal. The confirmed model compiles into a functional no-code business application with workflows, forms, tables and dashboards. The platform also simulates business processes, tracks document changes and publishes versioned application configurations.

SCHEMWEAVE is not a generic AI chatbot, a static dashboard generator, a spreadsheet viewer or a collection of hardcoded templates. The core product requires no paid runtime AI service, no API key and no paid infrastructure. Kiro is the development agent and is not a runtime dependency.

SCHEMWEAVE is a Frankenstein-category entry for Kiroween 2026 and also stands alone as an open-source portfolio application. Competition registration and eligibility are not established by this document.

### Scope of this specification

This specification (`schemweave-platform`) covers the platform specification and the foundation phase. It defines requirements for all eight modules and three additional capabilities at a level that later phases can implement.

Every acceptance criterion carries one phase tag at its end:

- **[Foundation]**: delivered and verified in this specification's foundation implementation.
- **[Later]**: specified here, delivered by a later phase, and recorded as `planned` in the Feature Matrix until the behavior works and is tested.

Every numeric time or size budget in this document (for example 100 ms, 1,000 ms, 2 seconds or 10,000 records) is a Performance_Target: a measurable engineering target evaluated on a documented reference environment and recorded in `docs/TESTING_STRATEGY.md`, not a guarantee on all devices. Criteria that contain such budgets stay as written. Enforced limits that cause the Platform to reject input (for example file-size, archive, nesting-depth and element-count limits) are functional requirements and are not Performance_Targets.

### Foundation-phase deliverables

1. The WeaveSpec canonical model, validation, serialization and migration framework.
2. The safe expression language (parser, evaluator, printer).
3. The local-first storage layer.
4. The application shell with themes, responsive layout and route placeholders that report honest status.
5. The planning documents under `docs/`, the Feature Matrix and `docs/HANDOFF.md`.
6. The Kiro steering documents and hooks.
7. The tooling, scripts, environment template and test infrastructure.

### Later-phase deliverables

The WeaveFusion importers, WeaveSchema inference, WeaveFlow designer and engine, WeaveStudio generation, WeaveLab simulation, WeaveSync diffing, WeaveInsights analytics, WeaveDeploy publication, WeaveTrace, WeaveGuard analyzers, the full WeavePort experience, the five example applications and the optional semantic extension.

## Glossary

- **SCHEMWEAVE**: The overall platform described by this document, delivered as a single modular TypeScript application.
- **Platform**: Synonym for SCHEMWEAVE when referring to behavior of the whole system.
- **App_Shell**: The Next.js App Router user interface frame containing navigation, layout, theming and route pages.
- **WeaveSpec**: The versioned canonical intermediate representation (IR) that all modules read and write.
- **WeaveSpec_Document**: One serialized instance of WeaveSpec in JSON form, carrying a `specVersion` field.
- **WeaveSpec_Validator**: The component that checks a WeaveSpec_Document against the Zod schemas and the referential-integrity rules.
- **WeaveSpec_Serializer**: The component that converts a WeaveSpec_Document to canonical JSON text.
- **WeaveSpec_Parser**: The component that converts JSON text to a validated WeaveSpec_Document.
- **WeaveSpec_Migrator**: The component that upgrades a WeaveSpec_Document from an older `specVersion` to the current `specVersion`.
- **Validation_Issue**: A structured record with a stable code, severity (`error`, `warning` or `info`), JSON path and human-readable message.
- **Workspace**: A top-level container of Projects, settings and audit events stored on the user's device.
- **Project**: A unit of work inside a Workspace holding one draft WeaveSpec_Document, imported documents, simulation records and published versions.
- **Imported_Document**: A file supplied by the user and recorded with a content hash and metadata.
- **Document_Revision**: One content-hash-identified version of an Imported_Document.
- **Source_Reference**: A pointer to a location inside a Document_Revision, with a location form and granularity that depend on the Supported_File_Type: XLSX = sheet name plus cell range; PDF = 1-based page number plus character offset span; DOCX = 1-based paragraph index (and table index with row and column where inside a table); CSV = 1-based row and column; JSON = RFC 6901 JSON Pointer; TXT and Markdown = 1-based line range. Every Source_Reference also names its Document_Revision by element identifier.
- **Entity**: A named business object type in WeaveSpec that has typed Fields.
- **Field**: A typed attribute of an Entity.
- **Field_Type**: One of `string`, `integer`, `decimal`, `boolean`, `date`, `datetime`, `enum`, `reference` or `currency`.
- **Primary_Key**: The Field or Field set that uniquely identifies a record of an Entity.
- **Foreign_Key**: A Field that refers to the Primary_Key of another Entity.
- **Relationship**: A declared association between two Entities with a cardinality of `one-to-one`, `one-to-many` or `many-to-many`.
- **Business_Rule**: A declarative statement of policy expressed with the Expression_Language, with a status of `candidate`, `approved` or `rejected`.
- **Candidate_Rule**: A Business_Rule proposed by deterministic extraction and awaiting human confirmation.
- **Approved_Rule**: A Business_Rule that a user has explicitly confirmed.
- **Role**: A named participant type in a business process, defined in WeaveSpec for modeling purposes.
- **Workflow**: A deterministic state machine defined by states, transitions, guards and Approved_Actions.
- **Transition**: A directed edge between two Workflow states, triggered by a named event and optionally restricted by a guard.
- **Guard**: An Expression_Language boolean expression that must evaluate to true for a Transition to fire.
- **Approved_Action**: An entry from the closed, built-in action catalog that a Transition may invoke (for example `setField`, `createRecord`, `appendAuditEvent`).
- **Workflow_Interpreter**: The component that executes a Workflow deterministically from a WeaveSpec_Document and an event sequence.
- **Expression_Language**: The safe, declarative, side-effect-free expression grammar used for Guards, Business_Rules and computed Fields.
- **Expression_Parser**: The component that converts expression text to an abstract syntax tree (AST).
- **Expression_Evaluator**: The component that evaluates an AST against a data context under resource limits.
- **Expression_Printer**: The component that converts an AST to canonical expression text.
- **Form_Definition**: A WeaveSpec element describing the input fields, layout, validation and submit behavior of a form.
- **Table_Definition**: A WeaveSpec element describing columns, sorting, filtering and row actions of a data table.
- **Dashboard_Definition**: A WeaveSpec element describing widgets, metrics and charts over Entity data.
- **Simulation_Scenario**: A WeaveSpec element describing initial records, an ordered event sequence and assertions for a Workflow.
- **Simulation_Record**: A record produced during a simulation run, stored in a namespace separate from Operational_Records.
- **Operational_Record**: A record created by a user while operating a published or draft generated application in runtime mode.
- **Draft_Configuration**: The editable, unpublished WeaveSpec_Document of a Project.
- **Published_Version**: An immutable, numbered snapshot of a WeaveSpec_Document.
- **Application_Version**: A WeaveSpec element identifying a Published_Version with number, timestamp, change summary and content hash.
- **Audit_Event**: An append-only record of a significant action, with timestamp, actor label, action code and subject identifier.
- **Local_Store**: The Dexie and IndexedDB persistence layer in the user's browser.
- **Cloud_Sync**: An optional, disabled-by-default capability that synchronizes data to a Supabase backend.
- **Feature_Matrix**: The document `docs/FEATURE_MATRIX.md` listing requirement identifiers, modules, priorities, implementation status, routes, acceptance tests and phases.
- **Requirement_ID**: A unique identifier of the form `SW-<AREA>-<NNN>` used in the Feature_Matrix.
- **Implementation_Status**: One of `planned`, `in-progress`, `implemented` or `verified`.
- **Steering_Document**: A Markdown file under `.kiro/steering/` that gives Kiro persistent project context.
- **Kiro_Hook**: A hook definition under `.kiro/hooks/` in the format that Kiro supports.
- **Handoff_Document**: The document `docs/HANDOFF.md` recording completed work, decisions, commands and results for the next phase.
- **Synthetic_Record**: A record that is invented for demonstration and contains no real personal, financial or confidential data.
- **Example_Application**: One of the five planned demonstration applications (inventory management, employee leave management, university transcript processing, procurement approvals, IT asset maintenance).
- **Supported_File_Type**: One of XLSX, PDF, DOCX, CSV, JSON, TXT or Markdown.
- **WeaveFusion**: The module for multi-document import and intelligence.
- **WeaveSchema**: The module for schema inference, field modeling and relationship suggestion.
- **WeaveFlow**: The module for the visual workflow designer and execution engine.
- **WeaveStudio**: The module for dynamic page, form and application generation.
- **WeaveLab**: The module for interactive workflow simulation and validation.
- **WeaveSync**: The module for document versioning and application evolution.
- **WeaveInsights**: The module for operational analytics.
- **WeaveDeploy**: The module for application publication and version management.
- **WeaveTrace**: The capability that records source-level provenance for generated Fields and Business_Rules.
- **WeaveGuard**: The capability that detects conflicting policies, invalid transitions and unsafe changes.
- **WeavePort**: The capability that exports and imports portable application configurations.
- **Semantic_Extension**: An optional, clearly labeled extension that offers advanced semantic interpretation of documents and that the core product does not require.
- **Final_State**: A Workflow state marked as final, from which no outgoing Transition is required.
- **Rule_Excerpt**: A text span referenced by the Source_Reference of a Business_Rule.
- **Content_Signature**: The file-header or byte-pattern check defined in Requirement 7 criterion 5.
- **Package_Version**: The `specVersion` of the WeaveSpec_Document contained in a WeavePort package.
- **Foundation_Check**: Any of `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:e2e` or `npm run build`.
- **Kiro_Usage_Check_Script**: The script that verifies the entries of `docs/KIRO_USAGE.md`.
- **Candidate_Change**: A WeaveSync proposal to add, modify or remove an Entity, Field or Business_Rule that awaits user approval.
- **Evaluation_Error**: A typed error with a code and message returned by the Expression_Evaluator or the Workflow_Interpreter, distinct from a Validation_Issue.
- **Syntax_Error**: A typed error with code `SYNTAX_ERROR` or `LIMIT_EXCEEDED`, line and column, returned by the Expression_Parser, distinct from a Validation_Issue.
- **Performance_Target**: A numeric time or size budget stated in this document, treated as a measurable engineering target that is evaluated on a documented reference environment (operating system, CPU class, browser and Node.js version) recorded in `docs/TESTING_STRATEGY.md`, and not as a guarantee on all devices.
- **Code_Registry**: The single source module that defines every Validation_Issue code, Syntax_Error code, Evaluation_Error code, Storage_Error code and Audit_Event action code, each entry carrying its code, kind, severity (where applicable) and phase (Foundation or Later).
- **Storage_Error**: A typed error with a code (`STORAGE_ACCESS_DENIED`, `STORAGE_QUOTA_EXCEEDED`, `STORAGE_SCHEMA_NEWER`, `STORAGE_WRITE_FAILED` or `PUBLISHED_VERSION_IMMUTABLE`) returned by the Local_Store, distinct from a Validation_Issue.
- **WeaveSpec_Element**: Any object in a WeaveSpec_Document that carries an identifier under Requirement 1 criterion 3.
- **Data_Context**: The mapping from field names to values, including the supplied `now` value, that is passed to the Expression_Evaluator or the Workflow_Interpreter.
- **Action_Log**: The ordered list of entries (also written "action log") that the Workflow_Interpreter returns and that records applied events, enabled and selected Transitions, invoked actions and Guard evaluation error codes.
- **Content_Hash**: A SHA-256 digest written as 64 lowercase hexadecimal characters (also written "content hash"). For a Document_Revision it is computed over the bytes of the file. For a Published_Version, an Application_Version and a WeavePort_Package it is computed over the UTF-8 bytes of the canonical JSON text that the WeaveSpec_Serializer produces.
- **WeavePort_Package**: A single JSON file (also written "package") that WeavePort produces on export of a Project and that contains the serialized WeaveSpec_Document, the Package_Version and a Content_Hash.
- **Status_Registry**: The registry generated from `docs/FEATURE_MATRIX.md` at build time and test time, from which the App_Shell reads every Implementation_Status label and every placeholder page.
- **Feature_Matrix_Check_Script**: The script that checks `docs/FEATURE_MATRIX.md` and the generated Status_Registry.

## Requirements

### Requirement 1: WeaveSpec Canonical Model

**User Story:** As a platform developer, I want a single versioned canonical representation of an application, so that all eight modules operate on the same validated data.

#### Acceptance Criteria

1. THE WeaveSpec SHALL represent workspace metadata, Imported_Documents, Document_Revisions, Source_References, Entities, Fields, Primary_Keys, Foreign_Keys, Relationships, Business_Rules, Roles, Workflows, Form_Definitions, Table_Definitions, Dashboard_Definitions, Application_Versions, Simulation_Scenarios and Audit_Events, with each element retrievable by its identifier. [Foundation]
2. THE WeaveSpec_Document SHALL carry exactly one `specVersion` field whose value is in the Semantic Versioning 2.0.0 `MAJOR.MINOR.PATCH` format, where each part is a non-negative integer without leading zeros. [Foundation]
3. THE WeaveSpec SHALL assign every element an identifier that is a non-empty string of 1 to 128 characters, is unique across all element types within its WeaveSpec_Document, and remains unchanged when the WeaveSpec_Document is saved and loaded again or when other elements are added, edited or removed. [Foundation]
4. THE WeaveSpec SHALL define every Field with exactly one Field_Type. [Foundation]
5. THE WeaveSpec SHALL record each Business_Rule status as exactly one of `candidate`, `approved` or `rejected`. [Foundation]
6. THE WeaveSpec SHALL define each Zod schema in a single source module from which the TypeScript types are inferred, with no separately declared TypeScript type for the same schema. [Foundation]
7. THE Platform SHALL read and write application structure only through WeaveSpec. [Foundation]
8. WHEN a WeaveSpec_Document is loaded or saved, THE Platform SHALL validate it against the Zod schemas before any module uses or persists it. [Foundation]
9. IF the WeaveSpec_Validator returns at least one `error` Validation_Issue for a WeaveSpec_Document being loaded or saved, THEN THE Platform SHALL reject the WeaveSpec_Document, return those Validation_Issues unchanged (with the codes defined in Requirements 2 and 3), and leave the previously stored WeaveSpec_Document unchanged. [Foundation]

### Requirement 2: WeaveSpec Validation

**User Story:** As a platform developer, I want WeaveSpec_Documents validated structurally and referentially, so that invalid models are rejected before any module uses them.

#### Acceptance Criteria

1. WHEN a WeaveSpec_Document is submitted, THE WeaveSpec_Validator SHALL return a list of every detected Validation_Issue, each with a code, a severity, a JSON path and a message, and a boolean validity result that is `true` if and only if the list contains zero Validation_Issues with severity `error`. [Foundation]
2. IF an element identifier appears more than once in a WeaveSpec_Document, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error` and code `DUPLICATE_ID` for each occurrence after the first, with the JSON path of that occurrence. [Foundation]
3. IF a Foreign_Key, Relationship, Transition, Form_Definition, Table_Definition or Simulation_Scenario refers to an identifier that does not exist in the WeaveSpec_Document, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error` and code `DANGLING_REFERENCE` for each such reference, with the JSON path of the referring property. [Foundation]
4. IF an Entity has zero Primary_Key Fields, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error`, code `MISSING_PRIMARY_KEY` and the JSON path of that Entity. [Foundation]
5. IF a Workflow has zero initial states or more than one initial state, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error`, code `INVALID_INITIAL_STATE` and the JSON path of that Workflow. [Foundation]
6. IF the Expression_Parser returns a syntax error or a limit-exceeded error for a Guard or Business_Rule expression, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error`, code `INVALID_EXPRESSION` and the JSON path of that expression. [Foundation]
7. IF an Approved_Rule has zero Source_References and no recorded manual-authorship marker, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `warning`, code `MISSING_PROVENANCE` and the JSON path of that Approved_Rule, and SHALL not change the validity result because of this Validation_Issue. [Foundation]
8. IF a Transition names an action that is absent from the Approved_Action catalog, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error`, code `UNKNOWN_ACTION` and the JSON path of the action name. [Foundation]
9. THE WeaveSpec_Validator SHALL produce identical Validation_Issues in identical order for identical input, ordered by JSON path ascending using UTF-16 code-unit comparison, then by code ascending, then by message ascending. [Foundation]
10. IF a submitted value does not satisfy the WeaveSpec Zod schemas, including a value that is not an object or that lacks a `specVersion` field, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `error`, code `SCHEMA_VIOLATION` and the JSON path of the failing property for each schema failure, SHALL return a validity result of `false` and SHALL not run the referential-integrity checks of criteria 2 to 8. This criterion is the single definition of the code `SCHEMA_VIOLATION`, and Requirements 1 and 3 reference it. [Foundation]

### Requirement 3: WeaveSpec Serialization and Round-Trip

**User Story:** As a platform developer, I want lossless parsing and printing of WeaveSpec_Documents, so that storage, export and import never alter the model.

#### Acceptance Criteria

1. WHEN text is provided that is valid JSON, satisfies the WeaveSpec schemas and yields no Validation_Issue of severity `error` from the WeaveSpec_Validator, THE WeaveSpec_Parser SHALL return a WeaveSpec_Document together with any Validation_Issues of severity `warning` or `info`. [Foundation]
2. IF the provided text is empty or is not valid JSON, THEN THE WeaveSpec_Parser SHALL return exactly one Validation_Issue with severity `error`, code `INVALID_JSON`, JSON path `$` and a message stating the line and column of the first syntax error, and SHALL return no WeaveSpec_Document. [Foundation]
3. THE WeaveSpec_Serializer SHALL emit canonical JSON text in which object keys at every nesting level are sorted in ascending UTF-16 code-unit order, array elements keep the order they have in the WeaveSpec_Document, optional properties with no value are omitted, and the text uses UTF-8 encoding without a byte-order mark, two-space indentation, `\n` line endings and exactly one trailing newline. [Foundation]
4. FOR ALL valid WeaveSpec_Documents, parsing the text `t`, serializing the parse result and parsing the serialized text SHALL produce a document deeply equal to the first parse result, where deep equality requires identical keys, identical values and identical array order (round-trip property). [Foundation]
5. FOR ALL valid WeaveSpec_Documents `d`, serializing the document that results from parsing the serialization of `d` SHALL produce text byte-identical to the serialization of `d` (idempotence property). [Foundation]
6. IF the provided text is valid JSON but does not satisfy the WeaveSpec schemas or yields at least one Validation_Issue of severity `error` from the WeaveSpec_Validator, THEN THE WeaveSpec_Parser SHALL return every such Validation_Issue and SHALL return no WeaveSpec_Document, using code `SCHEMA_VIOLATION` (defined in Requirement 2 criterion 10) with the JSON path of the offending element for each schema failure and the WeaveSpec_Validator's own code for each validator failure, in identical order for identical input. [Foundation]
7. FOR ALL pairs of JSON texts that parse to valid WeaveSpec_Documents and differ only in insignificant whitespace and object-key order, THE WeaveSpec_Serializer SHALL produce byte-identical text for the two parse results (canonical-form property). [Foundation]

### Requirement 4: WeaveSpec Version Migration

**User Story:** As a platform developer, I want older WeaveSpec_Documents upgraded automatically, so that saved projects keep working as the model evolves.

#### Acceptance Criteria

1. WHEN a WeaveSpec_Document is loaded whose `specVersion` is lower than the current `specVersion` by semantic-version precedence and is supported (the lowest supported `specVersion` is the lowest version from which an unbroken chain of migration steps to the current `specVersion` exists), THE WeaveSpec_Migrator SHALL apply each migration step in ascending order of source `specVersion` and SHALL return a new WeaveSpec_Document whose `specVersion` equals the current `specVersion` and which contains no `error` Validation_Issues when checked by the WeaveSpec_Validator, without modifying the input document. [Foundation]
2. IF a WeaveSpec_Document carries a `specVersion` higher than the current `specVersion` by semantic-version precedence, THEN THE WeaveSpec_Migrator SHALL apply no migration step, SHALL return no WeaveSpec_Document, and SHALL return a Validation_Issue with severity `error` and code `UNSUPPORTED_NEWER_VERSION`. [Foundation]
3. WHEN a migration that applied at least one step completes, THE WeaveSpec_Migrator SHALL append exactly one Audit_Event with action code `SPEC_MIGRATED` to the returned WeaveSpec_Document, recording the timestamp, the actor label, the subject identifier of the document, the source `specVersion` of the input and the target `specVersion` of the output. [Foundation]
4. FOR ALL valid WeaveSpec_Documents at the current `specVersion`, THE WeaveSpec_Migrator SHALL apply no migration step, SHALL append no Audit_Event, and SHALL return a document equal to the input (idempotence property). [Foundation]
5. IF a migration step raises an error or the migrated document contains an `error` Validation_Issue from the WeaveSpec_Validator, THEN THE WeaveSpec_Migrator SHALL return no WeaveSpec_Document, SHALL append no Audit_Event, SHALL leave the input document unchanged, and SHALL return a Validation_Issue with severity `error`, code `MIGRATION_FAILED` and the source `specVersion` of the failing step. [Foundation]
6. IF a WeaveSpec_Document carries a `specVersion` lower than the lowest supported `specVersion`, THEN THE WeaveSpec_Migrator SHALL apply no migration step, SHALL return no WeaveSpec_Document, and SHALL return a Validation_Issue with severity `error` and code `UNSUPPORTED_OLDER_VERSION`. [Foundation]
7. IF a WeaveSpec_Document has a missing `specVersion` or a `specVersion` that is not in semantic-version format, THEN THE WeaveSpec_Migrator SHALL apply no migration step, SHALL return no WeaveSpec_Document, and SHALL return a Validation_Issue with severity `error`, code `INVALID_SPEC_VERSION` and the JSON path of the `specVersion` field. [Foundation]

### Requirement 5: Safe Expression Language Parsing

**User Story:** As a business analyst, I want conditions and rules written in a safe declarative language, so that imported content can never execute code.

#### Acceptance Criteria

1. THE Expression_Language SHALL support the following elements. [Foundation]
   - String literals in double quotes, up to 1,000 characters.
   - Number literals written as non-negative decimal numbers with an optional fractional part. Negative values are written with unary `-`.
   - Boolean literals `true` and `false`.
   - The literal `null`.
   - Date literals written as `@YYYY-MM-DD` that denote a valid calendar date.
   - Field references written as one identifier or two identifiers joined by a single `.`. An identifier is 1 to 64 characters, starts with a letter or `_`, and contains only letters, digits and `_`.
   - Comparison operators `==`, `!=`, `<`, `<=`, `>`, `>=`.
   - Boolean operators `and`, `or`, `not`.
   - Arithmetic operators `+`, `-`, `*`, `/`, `%`.
   - `in` membership.
   - A closed catalog of pure built-in functions.
2. WHEN expression text is provided, THE Expression_Parser SHALL return either an AST or a syntax error, and never both. A syntax error SHALL contain the 1-based line number and 1-based column number of the first error. [Foundation]
3. THE Expression_Parser SHALL accept only the Expression_Language grammar and SHALL not pass expression text to `eval`, `Function`, `import` or any other dynamic code-execution mechanism. [Foundation]
4. IF expression text contains any of the following, THEN THE Expression_Parser SHALL return a syntax error with code `SYNTAX_ERROR` that carries the line and column of the offending token and SHALL return no AST. [Foundation]
   - An unknown function name.
   - An assignment.
   - A statement separator.
   - A property-access chain of more than two identifiers.
   - A reference to a global object.
   - One of the names `__proto__`, `constructor` or `prototype`.
   - An unterminated string.
   - An invalid date literal.
   - Unconsumed trailing tokens.
5. IF expression text is empty or contains only whitespace, THEN THE Expression_Parser SHALL return a syntax error with code `SYNTAX_ERROR` at line 1, column 1 and SHALL return no AST. [Foundation]
6. IF expression text exceeds 2,000 characters, THEN THE Expression_Parser SHALL return a limit-exceeded error with code `LIMIT_EXCEEDED` that identifies the length limit and SHALL return no AST. [Foundation]
7. THE Expression_Printer SHALL convert any valid AST to canonical expression text. Canonical text has the following properties. [Foundation]
   - One space on each side of every binary operator.
   - One space after `not`.
   - Double-quoted string literals.
   - Parentheses only where operator precedence requires them.
   - No leading or trailing whitespace.
   - Equal ASTs print to identical text.
8. FOR ALL valid ASTs, parsing the printed text SHALL produce an AST equal to the original (round-trip property). A valid AST conforms to the Expression_Language grammar and has a depth of at most 32. [Foundation]
9. IF the AST built from expression text would have a depth greater than 32, THEN THE Expression_Parser SHALL return a limit-exceeded error with code `LIMIT_EXCEEDED` that identifies the depth limit and SHALL return no AST. The root node has depth 1. [Foundation]
10. THE Expression_Parser SHALL apply the following operator precedence, from highest to lowest, and SHALL treat binary operators of equal precedence as left-associative. [Foundation]
    1. Parentheses.
    2. Unary `-`.
    3. `*`, `/`, `%`.
    4. `+`, `-`.
    5. `<`, `<=`, `>`, `>=`, `in`.
    6. `==`, `!=`.
    7. `not`.
    8. `and`.
    9. `or`.

### Requirement 6: Safe Expression Language Evaluation

**User Story:** As a business analyst, I want expression evaluation to be deterministic and bounded, so that rules behave predictably and never hang the browser.

#### Acceptance Criteria

1. WHEN an AST and a data context are provided, THE Expression_Evaluator SHALL return either a value of type string, number, boolean, null or date, or an evaluation error containing a code and a human-readable message, and SHALL return the error of the first failing AST node in left-to-right, depth-first order when more than one error would occur. [Foundation]
2. THE Expression_Evaluator SHALL produce no side effects, SHALL not modify the data context, and SHALL not read the clock, random sources, network or storage during evaluation. [Foundation]
3. WHEN an expression references `now`, THE Expression_Evaluator SHALL use the `now` value supplied in the data context as the current date and time and SHALL not read the system clock. [Foundation]
4. IF an evaluation exceeds 10,000 evaluation steps, where one evaluation step is the evaluation of one AST node, THEN THE Expression_Evaluator SHALL stop, return an evaluation error of code `STEP_LIMIT_EXCEEDED` and return no partial value. [Foundation]
5. IF an arithmetic operator receives an operand that is not a number, a boolean operator receives an operand that is not a boolean, an ordering comparison operator receives operands that are not two values of the same type among number, string and date, or a built-in function receives an argument of a type it does not accept, THEN THE Expression_Evaluator SHALL return an evaluation error of code `TYPE_MISMATCH` and SHALL not coerce the operand silently. [Foundation]
6. IF an expression references a field, including `now`, that is absent from the data context, THEN THE Expression_Evaluator SHALL return an evaluation error of code `UNKNOWN_FIELD`, and a field that is present with the value null SHALL not count as absent. [Foundation]
7. FOR ALL ASTs and data contexts, evaluating the same inputs twice SHALL return equal results, including equal evaluation error codes (determinism property). [Foundation]
8. FOR ALL Expression_Language boolean expressions `e` and data contexts for which neither evaluation returns `STEP_LIMIT_EXCEEDED`, evaluating `not (not e)` SHALL return the same value or the same evaluation error code as evaluating `e` (metamorphic property). [Foundation]
9. IF a division or modulo operator receives a divisor equal to zero, THEN THE Expression_Evaluator SHALL return an evaluation error of code `DIVISION_BY_ZERO`. [Foundation]

### Requirement 7: Untrusted Content Handling

**User Story:** As a user who imports third-party files, I want the Platform to treat all imported content as data, so that malicious documents cannot harm my device or data.

#### Acceptance Criteria

1. THE Platform SHALL treat all content of Imported_Documents as data and SHALL not execute spreadsheet macros or embedded scripts, and SHALL not evaluate spreadsheet formulas, keeping each formula only as literal text. [Foundation]
2. WHEN imported text is displayed, THE App_Shell SHALL show the characters `<`, `>`, `&`, `"` and `'` literally and SHALL create no HTML element, HTML attribute or script from that text. [Foundation]
3. WHILE Cloud_Sync is disabled, THE Platform SHALL send no network request that contains Imported_Document content or content extracted from it. [Foundation]
4. IF the size of an Imported_Document exceeds the configured size limit (default 25 MB, where 1 MB = 1,048,576 bytes), THEN THE Platform SHALL reject that file, create no Imported_Document or Document_Revision for it, return a Validation_Issue with severity `error` and code `FILE_TOO_LARGE`, display the limit and the file size in MB to one decimal place, and continue processing any remaining files. [Later]
5. IF the file extension or media type of an Imported_Document does not match its detected content signature, THEN THE Platform SHALL reject that file, create no Imported_Document or Document_Revision for it, return a Validation_Issue with severity `error` and code `CONTENT_TYPE_MISMATCH`, display a message stating the declared extension or media type and the detected type, and continue processing any remaining files. The content signature is the ZIP header for XLSX and DOCX, the `%PDF-` header for PDF, and, for CSV, JSON, TXT and Markdown, the absence of a NUL byte in the first 8,192 bytes. [Later]
6. WHEN the Platform serves a production HTML response, THE Platform SHALL include a Content-Security-Policy header whose `script-src` directive contains neither `'unsafe-inline'` nor `'unsafe-eval'` and permits an inline script only when that script carries the per-response nonce. [Foundation]
7. THE Platform SHALL make no network request to any URL found in an Imported_Document and SHALL display each such hyperlink, external reference or embedded-object URL as inert text. [Foundation]
8. IF a ZIP-based Imported_Document (XLSX or DOCX) has a total uncompressed size above 200 MB (1 MB = 1,048,576 bytes), more than 10,000 archive entries, or an archive entry whose uncompressed size divided by its compressed size is above 100, THEN THE Platform SHALL reject that file before extracting further entries, create no Imported_Document or Document_Revision for it, return a Validation_Issue with severity `error` and code `ARCHIVE_LIMIT_EXCEEDED` that names the exceeded limit, and continue processing any remaining files. [Later]

### Requirement 8: Local-First Storage

**User Story:** As a user, I want all my work saved on my own device by default, so that the Platform works at zero cost without an account.

#### Acceptance Criteria

1. THE Local_Store SHALL persist Workspaces, Projects, WeaveSpec_Documents, Imported_Documents, Document_Revisions, Simulation_Records, Operational_Records, Published_Versions and Audit_Events in IndexedDB through Dexie. [Foundation]
2. WHEN a WeaveSpec_Document is saved, THE Local_Store SHALL validate the document with the WeaveSpec_Validator and SHALL persist the document if the result contains no `error` Validation_Issues, including when the result contains `warning` or `info` Validation_Issues. [Foundation]
3. WHEN a write of one or more records is requested, THE Local_Store SHALL complete the write in a single IndexedDB transaction that either commits all changes or none, so that a subsequent read returns either all of the written records or the state before the write. [Foundation]
4. IF the browser denies IndexedDB access, THEN THE Local_Store SHALL return a typed error of code `STORAGE_ACCESS_DENIED`, SHALL persist no data, and THE App_Shell SHALL display, within 1 second, a message that states access to browser storage was denied and names the data-export option. [Foundation]
5. IF the storage quota is exhausted during a write, THEN THE Local_Store SHALL return a typed error of code `STORAGE_QUOTA_EXCEEDED`, SHALL leave previously stored data unchanged, and THE App_Shell SHALL display, within 1 second, a message that states the storage quota is exhausted and names the data-export option. [Foundation]
6. THE Local_Store SHALL record the schema version as a positive integer and, WHEN the application opens a database whose stored schema version is lower than the application's schema version, THE Local_Store SHALL apply the Dexie upgrade steps in ascending version order and SHALL preserve all existing records. [Foundation]
7. THE Local_Store SHALL store Simulation_Records, Operational_Records and Draft_Configurations in three separate tables, with each record held in exactly one of them. [Foundation]
8. FOR ALL valid WeaveSpec_Documents, saving then loading from the Local_Store SHALL return a document whose WeaveSpec_Serializer output is text-identical to the serializer output of the saved document (round-trip property). [Foundation]
9. IF a WeaveSpec_Document save is requested and the WeaveSpec_Validator result contains at least one `error` Validation_Issue, THEN THE Local_Store SHALL reject the save, SHALL return the Validation_Issues to the caller, and SHALL leave the previously stored document unchanged. [Foundation]
10. IF the stored schema version is higher than the schema version the application supports, THEN THE Local_Store SHALL return a typed error of code `STORAGE_SCHEMA_NEWER`, SHALL modify no stored data, and THE App_Shell SHALL display a message that states the stored data was written by a newer version. [Foundation]
11. IF a write transaction aborts for a reason other than access denial or quota exhaustion, THEN THE Local_Store SHALL return a typed error of code `STORAGE_WRITE_FAILED` and SHALL leave previously stored data unchanged. [Foundation]

### Requirement 9: Storage Mode Transparency and Honest Capability Reporting

**User Story:** As a user, I want the Platform to state clearly where my data lives and which features exist, so that I am not misled about persistence, sharing or security.

#### Acceptance Criteria

1. WHILE Cloud_Sync is disabled, THE App_Shell SHALL display, on every route and without requiring user interaction, a storage-mode indicator whose text reads "Local browser storage". [Foundation]
2. THE Platform SHALL ship with Cloud_Sync disabled and not implemented. [Foundation]
3. WHILE Cloud_Sync is not implemented, THE App_Shell SHALL label every interface element whose purpose is cloud storage, account sign-in, sharing or multi-user access with the text "Not available" and SHALL render each such element so that activating it sends no network request and changes no stored data. [Foundation]
4. THE Platform SHALL not render any sign-in form, signed-in user identity, permission-enforcement indicator or shared-publishing link as an enabled interface element without a "Not available" or "Planned" label while the capability behind it is not implemented. [Foundation]
5. WHEN a route is requested for a feature whose Implementation_Status in the Feature_Matrix is `planned`, THE App_Shell SHALL display the text "Planned" within the page heading region of that route. [Foundation]
6. WHERE Cloud_Sync is implemented in a later phase, THE Platform SHALL document in `docs/SECURITY_MODEL.md`, before Cloud_Sync can be enabled, each category of data that leaves the device, the name of each Supabase table involved and, for each table, the access-control policy stating who may read and who may write. [Later]
7. WHILE Cloud_Sync is enabled, THE App_Shell SHALL display on every route a storage-mode indicator whose text reads "Cloud sync enabled" in place of "Local browser storage". [Later]
8. IF the user confirms the opt-in action while the Supabase project URL is missing or not a well-formed `https` URL, or the Supabase public client key is missing or empty, THEN THE App_Shell SHALL keep Cloud_Sync disabled, keep the "Local browser storage" indicator, display a message naming each missing or invalid value, and transmit no data to any server. [Later]
9. WHERE Cloud_Sync is implemented in a later phase, THE Platform SHALL enable Cloud_Sync only after the user performs an explicit opt-in action and both a well-formed `https` Supabase project URL and a non-empty Supabase public client key are present, where the explicit opt-in action is activating an enable control and then confirming a dialog that lists the categories of data that will leave the device. [Later]

### Requirement 10: Draft, Published and Simulation Separation

**User Story:** As an application builder, I want drafts, published versions and simulation data kept apart, so that experiments never corrupt released applications or real records.

#### Acceptance Criteria

1. THE Platform SHALL store exactly one Draft_Configuration per Project, and SHALL store each Published_Version as its own entry in a table separate from the table that holds the Draft_Configuration. [Foundation]
2. WHEN a Published_Version is created, THE Local_Store SHALL store the canonical JSON produced by the WeaveSpec_Serializer for the WeaveSpec_Document and a SHA-256 content hash of the UTF-8 bytes of that JSON, encoded as 64 lowercase hexadecimal characters. [Foundation]
3. IF an update, overwrite or delete targets an existing Published_Version, THEN THE Local_Store SHALL reject the operation with a typed error of code `PUBLISHED_VERSION_IMMUTABLE` and SHALL leave the stored canonical JSON, content hash and version number of that Published_Version unchanged. [Foundation]
4. WHEN Simulation_Records are written to the Local_Store, THE Local_Store SHALL write the records to the Simulation_Record table, SHALL not write them to the Operational_Record table, and SHALL not modify the Draft_Configuration or any Published_Version. [Foundation]
5. WHEN a request to delete Simulation_Records is received by the Local_Store, THE Local_Store SHALL remove only the selected Simulation_Records and SHALL leave the content and count of all Operational_Records, the Draft_Configuration and all Published_Versions unchanged. [Foundation]
6. WHEN a Published_Version is created, THE Local_Store SHALL assign it a version number equal to the highest existing Published_Version number in the same Project plus 1, starting at 1 for the first Published_Version, and SHALL not reuse a number within that Project. [Foundation]
7. WHEN the Draft_Configuration is edited or saved after a Published_Version exists, THE Local_Store SHALL leave the canonical JSON and content hash of every existing Published_Version unchanged. [Foundation]
8. IF the Local_Store fails to complete the creation of a Published_Version, THEN THE Local_Store SHALL return a typed error, SHALL persist no partial Published_Version entry and SHALL leave the Draft_Configuration unchanged. [Foundation]

### Requirement 11: Application Shell, Navigation and Routing

**User Story:** As a visitor and as a workspace user, I want a coherent navigable interface, so that I can reach every planned experience from the first release.

#### Acceptance Criteria

1. THE App_Shell SHALL be a Next.js App Router application written in TypeScript with strict mode enabled and SHALL pass type-checking with zero errors. [Foundation]
2. THE App_Shell SHALL provide exactly one route for each of the following 22 experiences: landing page, product demonstration, features and use cases, documentation, workspace dashboard, project creation, document import, document explorer, schema designer, rule review, workflow builder, application studio, simulation laboratory, version history, analytics, application publishing, generated application runtime, workspace settings, data export and deletion, WeaveTrace, WeaveGuard and WeavePort. [Foundation]
3. WHEN a route is requested whose feature Implementation_Status in the Feature_Matrix is `planned`, THE App_Shell SHALL render a placeholder page that names the owning module or capability, lists every Requirement_ID that the Feature_Matrix maps to that route and displays the status value `planned`, rendered as the label "Planned" required by Requirement 9 criterion 5. [Foundation]
4. IF a requested path does not match any of the 22 routes, THEN THE App_Shell SHALL render a not-found page that states the page was not found and contains a link whose target is the landing page route. [Foundation]
5. IF an unhandled error is thrown while rendering a route, THEN THE App_Shell SHALL render an error boundary in the route content area that states an error occurred, shows an error summary as plain text limited to the first 200 characters of the error message and without a stack trace, and provides a retry control, while keeping primary navigation visible and operable. [Foundation]
6. THE App_Shell SHALL provide primary navigation containing 11 entries, one for each of the eight modules (WeaveFusion, WeaveSchema, WeaveFlow, WeaveStudio, WeaveLab, WeaveSync, WeaveInsights and WeaveDeploy) and one each for WeaveTrace, WeaveGuard and WeavePort, and each entry SHALL link to a route of criterion 2. [Foundation]
7. WHEN a user activates the retry control of the error boundary, THE App_Shell SHALL re-attempt rendering the failed route, and IF the re-attempt throws an unhandled error, THEN THE App_Shell SHALL render the error boundary again. [Foundation]
8. WHEN a route is requested whose feature Implementation_Status in the Feature_Matrix is `in-progress`, `implemented` or `verified`, THE App_Shell SHALL render the feature page for that route and SHALL NOT render the placeholder page. [Foundation]
9. WHEN a user activates a primary navigation entry, THE App_Shell SHALL display the target route within 1,000 ms without a full page reload. [Foundation]

### Requirement 12: Themes and Responsive Layout

**User Story:** As a user on any device, I want light and dark themes and layouts that fit my screen, so that the Platform is comfortable to use anywhere.

#### Acceptance Criteria

1. THE App_Shell SHALL provide a theme control with exactly three options (light, dark and system-preference), SHALL indicate which option is currently selected, and SHALL resolve the system-preference option to the light or dark theme according to the operating-system color-scheme preference. [Foundation]
2. WHEN a user selects a theme option, THE App_Shell SHALL apply the theme within 200 ms without a full page reload and SHALL persist the selection on the user's device without transmitting it to any server, so that the selection is restored on the next page load. [Foundation]
3. WHEN the page loads with a valid stored theme selection, THE App_Shell SHALL apply that theme before the first paint, so that the first painted frame uses the stored theme and no frame is painted in a different theme. [Foundation]
4. THE App_Shell SHALL render every route listed in Requirement 11 criterion 2 at every viewport width from 320 px to 1920 px with the page scroll width equal to the viewport width, so that no horizontal page scrolling occurs. Content wider than the viewport, such as tables, SHALL scroll horizontally inside its own container. [Foundation]
5. WHILE the viewport width is below 768 px, THE App_Shell SHALL hide the primary navigation by default and SHALL present it in a menu that opens and closes through a toggle control operable by keyboard and pointer. [Foundation]
6. THE App_Shell SHALL define colors, spacing, typography and radii as named design tokens, and `docs/DESIGN_SYSTEM.md` and `.kiro/steering/design-system.md` SHALL each list every token name with its value, with color tokens listed separately for the light theme and the dark theme. [Foundation]
7. THE App_Shell SHALL render body text with a contrast ratio of at least 4.5:1 against its background in both the light theme and the dark theme, and SHALL render large text (at least 24 px, or at least 18.66 px bold) with a ratio of at least 3:1. [Foundation]
8. THE App_Shell SHALL make every interactive control reachable with the Tab key and operable with the keyboard alone, and SHALL display a focus indicator of at least 2 px with a contrast ratio of at least 3:1 against adjacent colors on the focused control. [Foundation]
9. WHILE the operating-system reduced-motion preference is enabled, THE App_Shell SHALL set the duration of all decorative and transitional animations to 0 ms. Loading and progress indicators are exempt. [Foundation]
10. IF the theme selection cannot be written to storage, THEN THE App_Shell SHALL still apply the selected theme for the current page session and SHALL display a message stating that the selection could not be saved. [Foundation]
11. IF no theme selection is stored or the stored value is not one of the three theme options, THEN THE App_Shell SHALL apply the system-preference option before the first paint. [Foundation]
12. WHILE the system-preference option is selected, WHEN the operating-system color-scheme preference changes, THE App_Shell SHALL switch to the matching theme within 1 second without a full page reload. [Foundation]

### Requirement 13: Public Experiences

**User Story:** As a visitor, I want a compelling public presentation of SCHEMWEAVE, so that I can understand the product and try its ideas quickly.

#### Acceptance Criteria

1. WHEN a visitor requests the landing route, THE App_Shell SHALL display the name "SCHEMWEAVE", the exact tagline "Weave your documents into software" and the names of all eight modules (WeaveFusion, WeaveSchema, WeaveFlow, WeaveStudio, WeaveLab, WeaveSync, WeaveInsights, WeaveDeploy), each with its Implementation_Status. [Foundation]
2. WHEN a visitor requests the documentation route, THE App_Shell SHALL list every Markdown planning document in `docs/` by title and, on selection of a title, SHALL render that document's content as escaped text within 1,000 ms. [Later]
3. IF a planning document in `docs/` cannot be loaded or rendered, THEN THE App_Shell SHALL display an error identifying the document, SHALL keep every other listed document selectable and SHALL display a retry control for the failed document. [Later]
4. WHEN a visitor starts the product demonstration, THE App_Shell SHALL guide the visitor through these ordered steps using only Synthetic_Records: view a sample document, review the proposed Entities and Fields, and operate the generated application. THE App_Shell SHALL render each step within 1,000 ms of the visitor's action and SHALL let the visitor complete all steps without supplying a file. [Later]
5. WHILE the product demonstration is running, THE App_Shell SHALL label every demonstration record as synthetic, SHALL not transmit demonstration data to any server and SHALL not write to the Operational_Record table, any Project's Draft_Configuration or any Published_Version. [Later]
6. WHEN a visitor requests the features-and-use-cases route, THE App_Shell SHALL display, for each of the eight modules and each of the five Example_Applications, its name, a description of 1 to 300 characters and its Implementation_Status. [Later]
7. WHEN a public page renders a capability, THE App_Shell SHALL display the Implementation_Status recorded for that capability in the Feature_Matrix (`planned`, `in-progress`, `implemented` or `verified`) and SHALL not display a status further along than the recorded one. [Foundation]
8. IF the Feature_Matrix has no entry for a capability shown on a public page, THEN THE App_Shell SHALL label that capability "Status unavailable" and SHALL not label it `implemented` or `verified`. [Foundation]

### Requirement 14: WeaveFusion Document Import and Intelligence

**User Story:** As a business user, I want to import several business documents at once and see what they contain, so that I can start building from files I already have.

#### Acceptance Criteria

1. WHEN a user supplies 1 to 20 files in one import action, THE WeaveFusion SHALL process the files in the supplied order, SHALL parse each file of a Supported_File_Type in the browser, and SHALL create one Document_Revision and one Imported_Document (recording file name, Supported_File_Type, byte size and content hash) for each file that parses successfully and whose content hash is not already recorded in the Project. [Later]
2. THE WeaveFusion SHALL parse XLSX with ExcelJS, PDF with PDF.js, DOCX with Mammoth, and CSV with Papa Parse. [Later]
3. THE WeaveFusion SHALL parse JSON, TXT and Markdown with deterministic parsers that execute no embedded code, and SHALL return identical extracted items, item order and Source_References for identical file bytes. [Later]
4. WHEN a file is parsed successfully, THE WeaveFusion SHALL extract each table, heading, list, key-value pair and paragraph that the file contains, and SHALL attach to each extracted item exactly one Source_Reference that identifies its location in the Document_Revision at the granularity defined in the Source_Reference glossary entry for that Supported_File_Type. [Later]
5. IF a file is encrypted, corrupted, unparsable, still parsing after 60 seconds, or rejected by the Platform for exceeding the size limit, for a content-signature mismatch or for exceeding an archive limit, THEN THE WeaveFusion SHALL display an error for that file showing its file name and a Validation_Issue with severity `error` (code `FILE_ENCRYPTED` for encrypted files, `FILE_TOO_LARGE`, `CONTENT_TYPE_MISMATCH` or `ARCHIVE_LIMIT_EXCEEDED` for files rejected under Requirement 7 criteria 4, 5 and 8, and `FILE_UNPARSABLE` for every other parsing failure), SHALL create no Imported_Document or Document_Revision for that file, and SHALL continue importing the remaining files. [Later]
6. WHEN a file is imported whose SHA-256 content hash equals the hash of a Document_Revision already recorded in the Project, THE WeaveFusion SHALL link the import to that existing Document_Revision, SHALL create no new Imported_Document or Document_Revision, and SHALL display a notice naming the file as a duplicate. [Later]
7. WHEN a user opens the document explorer, THE WeaveFusion SHALL display within 1 second, for a Project with up to 20 Imported_Documents and up to 5,000 extracted items, each Imported_Document with its file name, Supported_File_Type and Document_Revisions (each with content hash and import timestamp), and its extracted items grouped by kind, each with its Source_Reference; and WHEN the Project has no Imported_Documents, THE WeaveFusion SHALL display an empty-state message. [Later]
8. THE WeaveFusion SHALL define a common importer interface that returns extracted items and Validation_Issues, SHALL return any parse failure as a Validation_Issue with severity `error` instead of throwing, and SHALL return equal results for equal input, so that each importer is testable independently. [Foundation]
9. IF a user supplies more than 20 files in one import action, THEN THE WeaveFusion SHALL import the first 20 files in the supplied order and SHALL display for each remaining file an error with a Validation_Issue of severity `error` and code `IMPORT_BATCH_LIMIT_EXCEEDED`, without parsing those files. [Later]
10. IF a supplied file is not of a Supported_File_Type, THEN THE WeaveFusion SHALL display an error for that file showing its file name and a Validation_Issue of severity `error` and code `UNSUPPORTED_FILE_TYPE`, SHALL create no Imported_Document or Document_Revision for that file, and SHALL continue importing the remaining files. [Later]
11. IF a file parses successfully but yields zero extracted items, THEN THE WeaveFusion SHALL still create the Imported_Document and Document_Revision and SHALL display a Validation_Issue of severity `warning` and code `EMPTY_DOCUMENT` for that file. [Later]
12. WHEN the WeaveFusion processes an import action, THE WeaveFusion SHALL process the files one at a time and SHALL release the parsed buffers of each file before starting the next file, so that peak memory use does not grow with the number of files in the import action, while keeping the limits of 25 MB per file, 20 files per import action and 60 seconds per file. [Later]

### Requirement 15: WeaveSchema Inference and Modeling

**User Story:** As a business analyst, I want entities, fields and relationships proposed from my documents, so that I can confirm a data model instead of designing one from scratch.

#### Acceptance Criteria

1. WHEN extracted tables are available, THE WeaveSchema SHALL propose one Entity per extracted table and one Field per table column, attach the Source_Reference of the table or column to each proposal, and return identical proposals in identical order for identical input, without changing the Draft_Configuration. [Later]
2. THE WeaveSchema SHALL propose as Primary_Key the first column, in column order, of a table with at least one data row whose values are all non-empty and pairwise distinct across all rows, and SHALL mark the proposal as `candidate`. [Later]
3. WHEN two proposed Entities contain Fields of the same Field_Type where at least 90% of the distinct non-empty values of one Field, with a minimum of 5 distinct values, appear among the values of the other Entity's proposed Primary_Key, THE WeaveSchema SHALL propose a `one-to-many` Relationship from the Entity owning the Primary_Key to the Entity owning the referencing Field and SHALL display the evidence: both Field names, the overlap percentage, the count of matching distinct values and up to 5 sample matching values. [Later]
4. THE WeaveSchema SHALL provide a schema designer in which a user can accept, rename, retype (to any Field_Type), merge (two or more Entities into one Entity holding the union of their Fields and Source_References), split (one Entity into two Entities, with the user assigning each Field to exactly one of them) and reject each proposal, where a rejected proposal is not applied to the Draft_Configuration. [Later]
5. WHEN a user accepts, renames, retypes, merges, splits or rejects a proposal, THE WeaveSchema SHALL revalidate the Draft_Configuration with the WeaveSpec_Validator within 2 seconds for a Draft_Configuration of up to 50 Entities and 1,000 Fields, and SHALL display each returned Validation_Issue with its severity, code, JSON path and message. [Later]
6. THE WeaveSchema SHALL change the Draft_Configuration only after the user performs an explicit accept action on a proposal. [Later]
7. WHEN the WeaveSchema infers the Field_Type of a column, THE WeaveSchema SHALL ignore empty values and assign the first type in the order `boolean`, `integer`, `decimal`, `currency`, `date`, `datetime`, `enum`, `string` for which every non-empty value conforms, where: `boolean` is `true`, `false`, `yes` or `no` in any letter case; `integer` is an optional sign followed by digits only; `decimal` is an optional sign and digits with one decimal point; `currency` is a decimal preceded by one of `$`, `€`, `£` or `¥`; `date` is ISO 8601 `YYYY-MM-DD`; `datetime` is ISO 8601 date and time; and `enum` is a column with 2 to 10 distinct values among at least 20 non-empty values. A column with no non-empty values SHALL receive `string`. [Later]
8. IF no column of a table qualifies as a Primary_Key under criterion 2, THEN THE WeaveSchema SHALL propose no Primary_Key for that Entity, SHALL attach a Validation_Issue with severity `error` and code `MISSING_PRIMARY_KEY` to the Entity proposal, and SHALL refuse the accept action for that Entity until the user designates one or more Fields as its Primary_Key. [Later]
9. IF a user enters an Entity or Field name that is empty, longer than 64 characters, or equal to another Entity name in the Draft_Configuration (for an Entity) or to another Field name in the same Entity (for a Field), THEN THE WeaveSchema SHALL reject the rename, keep the previous name, and display an error stating which of the three rules was violated. [Later]
10. THE WeaveSchema SHALL apply the thresholds of criteria 3 and 7 (the 90% overlap, the minimum of 5 distinct values and the type-inference rules) only as heuristics for proposing candidate Relationships and Field_Types, SHALL not apply them as constraints on a Relationship or Field_Type that a user defines manually, and SHALL not reject a manually defined Relationship for failing the overlap threshold. [Later]

### Requirement 16: Business Rule Extraction and Review

**User Story:** As a business analyst, I want policies in my documents surfaced as reviewable rules, so that the application enforces what my documents say and I stay in control.

#### Acceptance Criteria

1. WHEN extracted text matches a rule pattern documented in `docs/WEAVESPEC.md`, THE Platform SHALL create one Candidate_Rule per match with status `candidate`, an Expression_Language expression that the Expression_Parser parses without error, and a Source_Reference to the matched text. The same text and the same patterns SHALL always produce the same expression. [Later]
2. THE Platform SHALL provide a rule review page that lists every Candidate_Rule with its source excerpt (the matched text, truncated to 500 characters with a visible truncation indicator), its generated expression in canonical text from the Expression_Printer, and a plain-language explanation. The explanation SHALL be one sentence generated from the expression that names each Field, comparison and literal value the expression uses. [Later]
3. WHEN a user approves a Candidate_Rule, THE Platform SHALL, in a single Local_Store transaction, change the status to `approved` and append one Audit_Event with action code `RULE_APPROVED` and the rule identifier as subject identifier. IF the transaction fails, THEN THE Platform SHALL leave the status as `candidate` and SHALL display an error stating that the approval was not saved. [Later]
4. WHEN a user rejects a Candidate_Rule, THE Platform SHALL, in a single Local_Store transaction, change the status to `rejected` and append one Audit_Event with action code `RULE_REJECTED` and the rule identifier as subject identifier. IF the transaction fails, THEN THE Platform SHALL leave the status as `candidate` and SHALL display an error stating that the rejection was not saved. [Later]
5. THE Platform SHALL evaluate Business_Rules with status `approved` and SHALL not evaluate Business_Rules with status `candidate` or `rejected` when it validates input at application runtime. [Later]
6. THE Platform SHALL document the rule-pattern grammar in `docs/WEAVESPEC.md`, giving for each pattern its recognized text form, the Expression_Language expression it produces and at least one example. [Foundation]
7. WHEN rule extraction runs on a Document_Revision that already has a Business_Rule of any status with the same Source_Reference and the same canonical expression text, THE Platform SHALL not create another Candidate_Rule for that match. [Later]
8. IF the expression generated for a matched rule pattern fails to parse or exceeds 2,000 characters or an AST depth of 32, THEN THE Platform SHALL not create a Candidate_Rule for that match, SHALL return a Validation_Issue with severity `warning`, code `RULE_EXTRACTION_FAILED` and the Source_Reference of the match, and SHALL continue processing the remaining matches. [Later]

### Requirement 17: WeaveFlow Workflow Designer and Engine

**User Story:** As a process owner, I want to design and run workflows visually, so that approvals and lifecycles in my documents become executable processes.

#### Acceptance Criteria

1. THE WeaveFlow SHALL provide a visual workflow builder using React Flow in which a user can add a state, connect two states with a Transition, label a state or Transition with 1 to 100 characters, and delete a state or Transition. [Later]
2. WHEN the user changes the visual graph, THE WeaveFlow SHALL update the Workflow in the Draft_Configuration within 500 ms so that the graph and the WeaveSpec_Document contain the same state identifiers, Transition identifiers, Transition source and target states, event names and labels, and SHALL display each Validation_Issue that the WeaveSpec_Validator returns for the Workflow next to the affected state or Transition. [Later]
3. THE Workflow_Interpreter SHALL execute a Workflow deterministically so that an identical WeaveSpec_Document, initial state, event sequence and supplied `now` value produce a resulting state and action log that are deeply equal, including entry order, and so that the action log contains no wall-clock timestamp or random value. [Foundation]
4. WHEN an event is applied, THE Workflow_Interpreter SHALL, within 100 ms for a Workflow of up to 100 states and 500 Transitions, select the Transition whose source is the current state, whose event name matches and whose Guard evaluates to true, treating a Transition that has no Guard as having a Guard that evaluates to true. [Foundation]
5. IF an event matches no enabled Transition, THEN THE Workflow_Interpreter SHALL leave the current state and record data unchanged and SHALL return a rejection result containing the reason code `NO_ENABLED_TRANSITION`, the event name and the current state. [Foundation]
6. IF more than one Transition is enabled for an event, THEN THE Workflow_Interpreter SHALL select the Transition with the lowest declared priority number, SHALL select the first of the tied Transitions in declared order when the lowest priority number is shared, and SHALL record the identifiers of all enabled Transitions and the identifier of the selected Transition in the action log. [Foundation]
7. IF a selected Transition names an action that is absent from the Approved_Action catalog, THEN THE Workflow_Interpreter SHALL invoke none of that Transition's actions, SHALL leave the current state and record data unchanged and SHALL return a rejection result containing the reason code `UNKNOWN_ACTION`. [Foundation]
8. FOR ALL Workflows and event sequences, THE Workflow_Interpreter SHALL end in a state declared in the Workflow after every applied event, whether the event was accepted or rejected (invariant property). [Foundation]
9. FOR ALL Workflows and event sequences, applying a rejected event SHALL leave the current state and record data unchanged and SHALL invoke no Approved_Action (invariant property). [Foundation]
10. WHEN a Transition is selected, THE Workflow_Interpreter SHALL invoke the Transition's Approved_Actions in declared order, SHALL then set the current state to the Transition's target state and SHALL append one action-log entry containing the event name, source state, Transition identifier, target state and the ordered list of invoked actions. [Foundation]
11. IF a Guard evaluation returns an evaluation error, THEN THE Workflow_Interpreter SHALL treat that Transition as not enabled and SHALL record the Transition identifier and the evaluation error code in the action log. [Foundation]
12. IF an Approved_Action fails while a selected Transition executes, THEN THE Workflow_Interpreter SHALL roll back the current state and record data to their values before the event, SHALL invoke no further action of that Transition and SHALL return a rejection result containing the reason code `ACTION_FAILED` and the name of the failed action. [Foundation]

### Requirement 18: WeaveStudio Application Generation

**User Story:** As a no-code builder, I want working forms, tables and dashboards generated from my model, so that I can run an application without writing code.

#### Acceptance Criteria

1. WHEN a WeaveSpec_Document is valid (the WeaveSpec_Validator returns no `error` Validation_Issues), THE WeaveStudio SHALL generate, within 2 seconds for a document of up to 50 Entities, one default Form_Definition with one input per Field, one default Table_Definition with one column per Field and one default Dashboard_Definition with a record-count widget for each Entity that does not already have that definition. [Later]
2. IF a WeaveSpec_Document contains at least one `error` Validation_Issue, THEN THE WeaveStudio SHALL generate no Form_Definitions, Table_Definitions or Dashboard_Definitions, SHALL leave the Draft_Configuration unchanged and SHALL display the `error` Validation_Issues. [Later]
3. THE WeaveStudio SHALL render Form_Definitions, Table_Definitions and Dashboard_Definitions from WeaveSpec data at runtime without generating, compiling or executing source code derived from that data. [Later]
4. WHEN a user submits a generated form, THE WeaveStudio SHALL validate each input against its Field_Type and against every Approved_Rule that applies to the form's Entity, SHALL ignore Business_Rules with status `candidate` or `rejected`, and SHALL display each violation as a message adjacent to the offending Field. [Later]
5. IF a submitted form has at least one violation or an Approved_Rule evaluation returns an evaluation error, THEN THE WeaveStudio SHALL write no Operational_Record, SHALL append no Audit_Event, SHALL retain all entered values in the form and SHALL display a form-level message indicating that the submission was not saved. [Later]
6. WHEN a form submission has no violations, THE WeaveStudio SHALL write one Operational_Record to the Operational_Record table of the Local_Store and SHALL append one Audit_Event identifying the created record, in a single Local_Store transaction. [Later]
7. IF the Local_Store returns a typed error while writing a valid form submission, THEN THE WeaveStudio SHALL persist neither the Operational_Record nor the Audit_Event, SHALL retain all entered values in the form and SHALL display a message stating the cause of the failure. [Later]
8. THE WeaveStudio SHALL provide an application studio where a user can reorder form fields, change a label to text of 1 to 100 characters, and show, hide or reorder table columns, and SHALL store each change in the Draft_Configuration within 1 second without altering any Published_Version. [Later]
9. THE WeaveStudio SHALL render the generated application runtime at viewport widths from 320 px to 1920 px without horizontal scrolling of the page. [Later]

### Requirement 19: WeaveLab Simulation and Validation

**User Story:** As a process owner, I want to simulate my workflow with test scenarios, so that I can find mistakes before I publish.

#### Acceptance Criteria

1. THE WeaveLab SHALL provide a simulation laboratory in which a user can create, edit and run Simulation_Scenarios, each containing 1 to 1,000 events and 0 to 100 assertions. [Later]
2. WHEN a Simulation_Scenario runs, THE WeaveLab SHALL apply the events one at a time in declared order with the Workflow_Interpreter and, after each event, SHALL display the step number, the event name, the current state, the field values of every Simulation_Record in the run, and the action log entries of that step. [Later]
3. WHEN a run finishes, THE WeaveLab SHALL report the visited states (including the initial state), the taken Transitions, the unreachable states (states with no directed path from the initial state through declared Transitions, ignoring Guards) and the untaken Transitions (declared Transitions that did not fire during the run), each listed in Workflow declaration order. [Later]
4. WHEN a run executes, THE WeaveLab SHALL write run output only to Simulation_Records and SHALL leave Operational_Records, the Draft_Configuration and Published_Versions unchanged. [Later]
5. WHEN a user replays a Simulation_Scenario with the same Draft_Configuration content, the same initial records, the same event sequence and the same `now` value, THE WeaveLab SHALL produce a run with identical step snapshots, action logs, coverage report and assertion results, ignoring only the run identifier and the run's wall-clock timestamps. [Later]
6. WHEN a run finishes, THE WeaveLab SHALL evaluate each assertion on the expected final state and on the expected field values of Simulation_Records without type coercion, and SHALL report `pass` or `fail` for each assertion, with the expected value and the actual value shown for each `fail`. [Later]
7. IF the WeaveSpec_Validator returns any `error` Validation_Issue for the Draft_Configuration, or the Simulation_Scenario references a state, event, Entity or Field that is absent from the Draft_Configuration, THEN THE WeaveLab SHALL not start the run, SHALL display the Validation_Issues (using code `DANGLING_REFERENCE`, as defined in Requirement 2 criterion 3, for each absent reference, and applying that code also to an event name that no Transition of the Workflow declares) and SHALL write no Simulation_Record. [Later]
8. IF the Expression_Evaluator returns an evaluation error (`STEP_LIMIT_EXCEEDED`, `TYPE_MISMATCH` or `UNKNOWN_FIELD`) while a Guard is evaluated during a run, THEN THE WeaveLab SHALL stop the run at that step, SHALL display the error code, the step number and the Transition identifier, SHALL retain the Simulation_Records of the steps already completed, and SHALL report every assertion as `not evaluated`. [Later]
9. IF a user saves a Simulation_Scenario whose event sequence contains 0 events or more than 1,000 events, THEN THE WeaveLab SHALL reject the save with a Validation_Issue of severity `error`, code `INVALID_EVENT_COUNT` and the JSON path of the event sequence, and SHALL leave the previously saved Simulation_Scenario unchanged. [Later]

### Requirement 20: WeaveSync Versioning and Evolution

**User Story:** As a maintainer, I want the Platform to track document changes and show their effect on my application, so that my application evolves safely.

#### Acceptance Criteria

1. WHEN a new Document_Revision of an existing Imported_Document is imported and its content hash differs from the content hash of the most recent earlier Document_Revision of that Imported_Document, THE WeaveSync SHALL compute a structured difference against that earlier Document_Revision within 10 seconds for a file up to the 25 MB size limit, and SHALL produce an identical difference for identical pairs of Document_Revisions. [Later]
2. THE WeaveSync SHALL list each added, removed and changed table, column and rule excerpt, where tables are matched by name, columns are matched by header text within a matched table, and a rule excerpt is a text span referenced by the Source_Reference of a Business_Rule. A renamed table or column SHALL appear as one removed item and one added item. Each added item SHALL carry a Source_Reference into the new Document_Revision, each removed item SHALL carry a Source_Reference into the previous Document_Revision, and each changed item SHALL carry Source_References into both. [Later]
3. WHEN a difference affects an Entity, Field or Business_Rule, THE WeaveSync SHALL propose a candidate change of type add, modify or remove for that element. Each candidate change SHALL show the identifier of the affected element, the Source_References of the difference that caused it, and its status as awaiting user approval. THE WeaveSync SHALL leave the Draft_Configuration unchanged until the user approves the candidate change. [Later]
4. THE WeaveSync SHALL provide a version history page that lists Document_Revisions, each saved change to the Draft_Configuration and Published_Versions in one list ordered by recorded timestamp from oldest to newest, with entries that share a timestamp kept in the order they were recorded. Each entry SHALL show its entry type, timestamp and identifier. WHILE no Document_Revision, Draft_Configuration change or Published_Version exists, THE WeaveSync SHALL display an empty state on that page. [Later]
5. WHEN a Document_Revision is created, THE Platform SHALL compute its content hash as the SHA-256 digest of the file's bytes, written as 64 lowercase hexadecimal characters, so that identical bytes always yield an identical hash. [Foundation]
6. WHEN a user approves a candidate change, THE WeaveSync SHALL apply it to the Draft_Configuration, validate the result with the WeaveSpec_Validator, and append an Audit_Event identifying the candidate change. IF the WeaveSpec_Validator returns any `error` Validation_Issue, THE WeaveSync SHALL leave the Draft_Configuration unchanged and display each `error` Validation_Issue. WHEN a user rejects a candidate change, THE WeaveSync SHALL discard it and leave the Draft_Configuration unchanged. [Later]
7. IF an imported file's content hash equals that of the most recent Document_Revision of the same Imported_Document, THEN THE WeaveSync SHALL create no new Document_Revision, SHALL propose no candidate change, and SHALL return a Validation_Issue with severity `info` and code `REVISION_UNCHANGED`. [Later]
8. IF the structured difference cannot be computed, THEN THE WeaveSync SHALL keep the imported Document_Revision, SHALL propose no candidate change, SHALL leave the Draft_Configuration unchanged, and SHALL return a Validation_Issue with severity `error` and code `REVISION_DIFF_FAILED` that names the reason. [Later]

### Requirement 21: WeaveInsights Analytics

**User Story:** As an operations manager, I want charts and metrics on application activity, so that I can see how the process performs.

#### Acceptance Criteria

1. THE WeaveInsights SHALL compute analytics only from Operational_Records and Audit_Events stored in the Local_Store and SHALL exclude Simulation_Records. [Later]
2. THE WeaveInsights SHALL present, using Recharts, the count of Operational_Records in each Workflow state and the throughput over time, where throughput is the number of Transitions completed per calendar day in the browser's local time zone. [Later]
3. WHEN a user selects a date range, THE WeaveInsights SHALL recompute all displayed metrics within 2 seconds for up to 10,000 Operational_Records and 50,000 Audit_Events, counting only Audit_Events whose timestamp falls between 00:00:00 on the start date and 23:59:59.999 on the end date, both inclusive. [Later]
4. WHILE zero Operational_Records exist for the selected date range, THE WeaveInsights SHALL display an empty state in place of the charts, and the empty state SHALL state that no records exist for the range and, if the Local_Store holds no Operational_Records at all, SHALL explain that submitting a generated form creates data. [Later]
5. THE WeaveInsights SHALL make zero network requests that carry analytics data or Operational_Record content to any origin other than the origin that serves the App_Shell. [Later]
6. THE WeaveInsights SHALL present the mean time in each Workflow state in hours, rounded to 1 decimal place, calculated from completed intervals between the Audit_Event that records entry into the state and the Audit_Event that records exit from it, and SHALL exclude intervals that have not ended. [Later]
7. IF a user selects a date range whose end date is earlier than its start date, THEN THE WeaveInsights SHALL display an error message indicating that the range is invalid and SHALL keep the previously selected range and its displayed metrics unchanged. [Later]
8. IF reading from the Local_Store fails, THEN THE WeaveInsights SHALL display an error message indicating that analytics data could not be read, SHALL display no metrics or charts, and SHALL leave all stored Operational_Records and Audit_Events unchanged. [Later]

### Requirement 22: WeaveDeploy Publication and Version Management

**User Story:** As an application builder, I want to publish a stable version of my application, so that users operate a fixed configuration while I continue to edit the draft.

#### Acceptance Criteria

1. WHEN a user requests publication, THE WeaveDeploy SHALL run the WeaveSpec_Validator and the WeaveGuard analyzers on the Draft_Configuration and SHALL display every resulting Validation_Issue with its code, severity, JSON path and message. [Later]
2. IF the validation and analysis results contain at least one `error` Validation_Issue, THEN THE WeaveDeploy SHALL block publication, SHALL create no Published_Version and SHALL leave the Draft_Configuration unchanged. Issues with severity `warning` or `info` SHALL NOT block publication. [Later]
3. WHEN a user requests publication with no `error` Validation_Issue and a change summary of 1 to 500 characters after trimming leading and trailing whitespace, THE WeaveDeploy SHALL create a Published_Version, SHALL mark it as the active version and SHALL append an Audit_Event. The Published_Version SHALL have these properties:
   - A version number that is a positive integer, equal to the highest existing version number in the Project plus 1, or 1 if the Project has no Published_Version.
   - The submitted change summary.
   - A creation timestamp.
   - The SHA-256 content hash of the canonical JSON of the Draft_Configuration, computed over the UTF-8 bytes of that JSON and encoded as 64 lowercase hexadecimal characters, as defined in Requirement 10 criterion 2.

   The Published_Version SHALL be stored within 5 seconds for a WeaveSpec_Document of up to 1,000 elements. [Later]
4. IF the change summary is empty or longer than 500 characters after trimming, THEN THE WeaveDeploy SHALL reject the publication request with a Validation_Issue of severity `error` and code `INVALID_CHANGE_SUMMARY`, SHALL create no Published_Version and SHALL retain the entered text in the publication form. [Later]
5. IF the Local_Store write fails during publication, THEN THE WeaveDeploy SHALL create no Published_Version, SHALL leave the previous active version and the Draft_Configuration unchanged, SHALL not consume the version number, and SHALL display an error message that states the cause and offers a retry. [Later]
6. THE WeaveDeploy SHALL provide a publishing page that lists Published_Versions in descending version-number order. Each entry SHALL show the version number, timestamp, change summary and content hash, and exactly one entry SHALL be marked as active. WHEN the Project has no Published_Version, THE WeaveDeploy SHALL display an empty-state message and no active marker. [Later]
7. WHEN a user activates a Published_Version that is not the active version, THE WeaveDeploy SHALL make that version the active runtime configuration in a single Local_Store transaction and SHALL append an Audit_Event whose action code identifies activation and whose subject identifier is the activated version. The activation SHALL leave the Draft_Configuration, all Published_Versions and all Operational_Records unchanged. [Later]
8. IF an activation request targets a version that does not exist or the Local_Store write fails, THEN THE WeaveDeploy SHALL keep the previous active version, SHALL append no Audit_Event and SHALL display an error message that states the cause. [Later]
9. WHILE Cloud_Sync is disabled, THE WeaveDeploy SHALL display on the publishing page a statement that Published_Versions are stored only in this browser and are not synchronized to any other device. [Later]
10. WHEN a user requests export of a Published_Version, THE WeaveDeploy SHALL pass that Published_Version to WeavePort, and THE WeavePort SHALL produce the export. [Later]

### Requirement 23: WeaveTrace Provenance

**User Story:** As an auditor, I want every generated field and rule traced to its source, so that I can verify where the application came from.

#### Acceptance Criteria

1. THE WeaveSpec SHALL allow each Entity, Field, Relationship and Business_Rule to carry from 0 to 20 Source_References. [Foundation]
2. WHEN a Field or Business_Rule is generated from an Imported_Document, THE WeaveTrace SHALL attach a Source_Reference that identifies the Document_Revision by its element identifier and records the location in the form defined in the Source_Reference glossary entry for the Supported_File_Type of that document. [Later]
3. WHEN a user selects a Field or Business_Rule that has one or more Source_References, THE WeaveTrace SHALL display every Source_Reference with its Document_Revision, its location and the text found at that location, and SHALL truncate each displayed excerpt to 500 characters with a visible truncation indicator when the text is longer. [Later]
4. IF the Document_Revision named by a Source_Reference does not exist in the Local_Store, THEN THE WeaveTrace SHALL display that Source_Reference with the label `unresolved` and SHALL retain the Source_Reference unchanged in the WeaveSpec_Document. [Later]
5. IF a user selects a Field or Business_Rule that has no Source_References, THEN THE WeaveTrace SHALL display a `no source recorded` indicator in place of the Source_Reference list. [Later]
6. IF the Document_Revision named by a Source_Reference exists but the text at the recorded location cannot be read, THEN THE WeaveTrace SHALL display the Source_Reference with its Document_Revision and location and an `excerpt unavailable` indicator, and SHALL continue to display the other Source_References of the selected element. [Later]
7. IF the Document_Revision named by a Source_Reference does not exist in the Local_Store, THEN THE WeaveSpec_Validator SHALL return one Validation_Issue with severity `warning`, code `UNRESOLVED_SOURCE` and the JSON path of that Source_Reference. [Later]

### Requirement 24: WeaveGuard Safety Analysis

**User Story:** As a process owner, I want automatic detection of conflicting policies and unsafe changes, so that I do not publish a broken application.

#### Acceptance Criteria

1. THE WeaveGuard SHALL define a common analyzer interface, and every analyzer that implements it SHALL return Validation_Issues in the shared Validation_Issue format, with identical Validation_Issues in identical order for identical input, and SHALL return an empty list when the analyzer finds no problem. [Foundation]
2. WHEN a Workflow is analyzed, THE WeaveGuard SHALL return one Validation_Issue with severity `warning` and code `UNREACHABLE_STATE` for each state that no path of enabled Transitions leads to from the initial state, with the JSON path of that state. Reachability SHALL ignore Guard results and treat every Guard as satisfiable. [Later]
3. WHEN a Workflow is analyzed, THE WeaveGuard SHALL return one Validation_Issue with severity `warning` and code `DEAD_END_STATE` for each state that is not marked as a final state and has zero outgoing enabled Transitions, with the JSON path of that state. [Later]
4. WHEN two Approved_Rules constrain the same Field with conditions that no single value of that Field can satisfy at once, THE WeaveGuard SHALL return one Validation_Issue with severity `error` and code `POLICY_CONFLICT` that names the identifiers of both rules and the Field. [Later]
5. WHEN a Draft_Configuration is analyzed against the most recent Published_Version, and the Draft_Configuration removes an Entity or Field that the Published_Version, a Form_Definition or an Approved_Rule references, THE WeaveGuard SHALL return one Validation_Issue with severity `error` and code `UNSAFE_CHANGE` for each removed Entity or Field, naming the removed element and each referencing element. [Later]
6. WHEN a Workflow is analyzed, THE WeaveGuard SHALL return one Validation_Issue with severity `error` and code `NONDETERMINISTIC_TRANSITION` for each set of two or more enabled Transitions that share a source state, an event name and a priority number, naming the identifiers of the Transitions in the set. The check SHALL apply regardless of Guard expressions. [Later]
7. IF an analyzer cannot decide a result because an expression uses a construct it cannot analyze, THEN THE WeaveGuard SHALL return a Validation_Issue with severity `warning` and code `ANALYSIS_INCOMPLETE` naming the undecided subject, SHALL still run the remaining analyzers and SHALL leave the Draft_Configuration unchanged. [Later]

### Requirement 25: WeavePort Export and Import

**User Story:** As a user, I want to export and import my application configuration and my data, so that I can back up, move and share my work.

#### Acceptance Criteria

1. WHEN a user requests export of a Project whose Draft_Configuration has no Validation_Issue of severity `error`, THE WeavePort SHALL produce a single JSON package file containing the Draft_Configuration serialized by the WeaveSpec_Serializer, a package version equal to the `specVersion` of that WeaveSpec_Document, and a content hash (SHA-256 over the UTF-8 bytes of the serialized WeaveSpec_Document text, encoded as 64 lowercase hexadecimal characters). [Foundation]
2. WHEN a package of at most 50 MB is imported, THE WeavePort SHALL verify the content hash, SHALL parse the package with the WeaveSpec_Parser, SHALL apply the WeaveSpec_Migrator when the package version is older than the current `specVersion`, and SHALL validate the resulting WeaveSpec_Document with the WeaveSpec_Validator, all before any change is written to the Local_Store. [Foundation]
3. IF a package is larger than 50 MB, is not valid JSON, fails the WeaveSpec_Parser or WeaveSpec_Validator with any Validation_Issue of severity `error`, or has a content hash that does not match the hash recomputed from the package's WeaveSpec_Document text, THEN THE WeavePort SHALL reject the package, SHALL display each Validation_Issue with its code, severity, JSON path and message, and SHALL leave the Local_Store unchanged, including Audit_Events. A package larger than 50 MB SHALL be reported with code `PACKAGE_TOO_LARGE` and a hash mismatch with code `PACKAGE_HASH_MISMATCH`. [Foundation]
4. FOR ALL valid Projects, exporting then importing SHALL produce a Project whose WeaveSpec_Document, serialized by the WeaveSpec_Serializer, is text-identical to the serialization of the original WeaveSpec_Document (round-trip property). [Foundation]
5. WHEN a user requests a full data export, THE WeavePort SHALL produce a single JSON file containing all Workspaces, all Projects and all Published_Versions in the Local_Store, and SHALL include Operational_Records and Audit_Events only for each of those two categories that the user selected before the export started, with both categories unselected by default. [Foundation]
6. WHEN a user confirms data deletion, THE Platform SHALL remove every record belonging to the selected Workspace from the Local_Store, including its Projects, Imported_Documents, Published_Versions, Simulation_Records, Operational_Records and Audit_Events, and SHALL display the integer count of records removed. [Foundation]
7. WHEN a user requests data deletion, THE Platform SHALL display a confirmation step that names the Workspace to be deleted and the count of records to be deleted, and SHALL remove no record until the user confirms; IF the user cancels, THEN THE Platform SHALL leave the Local_Store unchanged. [Foundation]
8. WHEN a package passes the checks in criterion 2, THE WeavePort SHALL create a new Project with a new unique identifier in the active Workspace, SHALL leave all existing Projects unchanged, and SHALL display a success message naming the new Project. [Foundation]
9. IF a user requests export of a Project whose Draft_Configuration has one or more Validation_Issues of severity `error`, THEN THE WeavePort SHALL produce no package file and SHALL display those Validation_Issues. [Foundation]
10. IF removal of records fails after the user confirmed data deletion, THEN THE Platform SHALL restore all records of the selected Workspace to their state before the deletion began and SHALL display an error stating that no data was deleted. [Foundation]
11. IF a WeavePort package has a JSON nesting depth greater than 64 (the root value has depth 1) or contains more than 100,000 WeaveSpec_Elements, THEN THE WeavePort SHALL reject the package, SHALL display a Validation_Issue with severity `error` and code `PACKAGE_RESOURCE_LIMIT_EXCEEDED` that names the exceeded limit, and SHALL leave the Local_Store unchanged, including Audit_Events. These limits apply in addition to the 50 MB package limit of criterion 3. [Foundation]
12. WHEN the foundation implementation completes, THE App_Shell SHALL render the data export and deletion route (Requirement 11 criterion 2) as a working page that provides the export, confirmation, deletion and restore-on-failure behavior of criteria 5, 6, 7 and 10, and SHALL NOT render the placeholder page of Requirement 11 criterion 3 for that route, and THE Feature_Matrix SHALL record the Implementation_Status of that route as `in-progress`, `implemented` or `verified`. THE WeavePort SHALL deliver the Project-package export and import of criteria 1 to 4, 8 and 9 at minimum as service functions covered by automated tests, and the user interface for that export and import MAY be limited to a minimal working page. [Foundation]

### Requirement 26: Example Applications with Synthetic Data

**User Story:** As an evaluator, I want five complete example applications, so that I can see the Platform handle different business domains without exposing real data.

#### Acceptance Criteria

1. THE Platform SHALL document in `docs/FEATURE_MATRIX.md` and `docs/IMPLEMENTATION_ROADMAP.md` a plan for five Example_Applications: inventory management, employee leave management, university transcript processing, procurement approvals and IT asset maintenance, and the plan for each SHALL state its business domain, the Supported_File_Types of its source documents and an Implementation_Status. [Foundation]
2. THE Platform SHALL contain no records other than Synthetic_Records in all Example_Applications, fixtures and tests. [Foundation]
3. WHERE an Example_Application is delivered, THE Platform SHALL include for that Example_Application at least 2 source documents, one WeaveSpec_Document containing at least one Workflow, at least one Simulation_Scenario and at least one Dashboard_Definition. [Later]
4. WHEN the Example_Application import pipeline runs on the source documents of an Example_Application, THE Platform SHALL produce a WeaveSpec_Document that the WeaveSpec_Validator accepts with zero `error` Validation_Issues, and the delivered WeaveSpec_Document of that Example_Application SHALL also return zero `error` Validation_Issues. [Later]
5. THE Platform SHALL provide a script that scans every fixture file for patterns resembling email addresses, telephone numbers (7 to 15 digits with optional separators) and national identifiers outside a documented synthetic allow-list, and that exits with code 0 when it finds no match outside the allow-list. [Foundation]
6. IF the fixture scan script finds one or more matches outside the documented synthetic allow-list, THEN THE Platform SHALL make the script exit with a non-zero code and report each match as a Validation_Issue with severity `error`, code `UNALLOWED_REAL_DATA_PATTERN`, the file path, the line number and the pattern category, without printing the full matched value. [Foundation]
7. IF the fixture scan script cannot read a fixture file, THEN THE Platform SHALL make the script exit with a non-zero code and report a Validation_Issue with severity `error`, code `FIXTURE_UNREADABLE` and the file path. [Foundation]

### Requirement 27: Technology Stack and Dependency Policy

**User Story:** As a maintainer, I want a modern, compatible and verified stack, so that the project builds reliably and deploys to Vercel at no cost.

#### Acceptance Criteria

1. THE Platform SHALL consist of one npm package with one build output and SHALL include no separately deployed microservice. [Foundation]
2. THE Platform SHALL declare Next.js, React, Tailwind CSS, shadcn/ui, Lucide icons and Motion as dependencies in `package.json`, SHALL use the Next.js App Router for all App_Shell routes, and SHALL set the TypeScript `strict` compiler option to true. [Foundation]
3. THE Platform SHALL declare Zod, Dexie, React Flow and Recharts as dependencies in `package.json`, and SHALL use each one only for its stated purpose: Zod for schema validation, Dexie for IndexedDB access, React Flow for the visual workflow canvas and Recharts for charts. [Foundation]
4. THE Platform SHALL declare Vitest, fast-check and Playwright as development dependencies in `package.json`, and SHALL use each one only for its stated purpose: Vitest for unit tests, fast-check for property-based tests and Playwright for end-to-end tests. [Foundation]
5. THE Platform SHALL record in `docs/ARCHITECTURE.md` a section that compares XState with a typed custom deterministic Workflow_Interpreter on at least three named criteria, states the decision (adopt XState or build the custom Workflow_Interpreter), and gives a rationale of at least one sentence for each criterion. [Foundation]
6. WHEN a dependency is added, THE Platform SHALL pin in `package.json` an exact version, with no range operator (`^`, `~`, `>`, `<`, `*`) and no `latest` tag. The pinned version SHALL be the newest non-prerelease release that satisfies the peer-dependency ranges of the existing dependencies, and THE Platform SHALL record in `docs/RESEARCH_REFERENCES.md` an entry with the dependency name, the pinned version and the URL of the official documentation page that was consulted. [Foundation]
7. WHILE Cloud_Sync is not implemented, THE Platform SHALL list no Supabase package in the `dependencies` or `devDependencies` of `package.json`. [Foundation]
8. WHEN `next build` runs with no environment variable set, THE Platform SHALL complete with exit code 0 and SHALL produce output that Vercel deploys without a custom server process. [Foundation]
9. THE Platform SHALL operate every feature other than Cloud_Sync and the Semantic_Extension without calling a paid AI service, without requiring an API key, and without requiring a paid infrastructure service. [Foundation]
10. WHEN `npm ci` runs on a clean checkout that contains the committed lockfile, THE Platform SHALL complete with exit code 0 and report no unresolved peer-dependency conflict. [Foundation]

### Requirement 28: Project Tooling and Scripts

**User Story:** As a contributor, I want standard scripts and a clean repository, so that I can run, check and build the project with one command each.

#### Acceptance Criteria

1. THE Platform SHALL define in `package.json` the npm scripts `dev`, `typecheck`, `lint`, `test`, `test:e2e` and `build`, each invocable as `npm run <name>`, where `dev` starts the Next.js development server, `typecheck` runs TypeScript type checking, `lint` runs the linter, `test` runs the Vitest tests once without entering watch mode, `test:e2e` runs the Playwright tests and `build` runs `next build`. [Foundation]
2. WHEN `npm run typecheck` runs on a fresh checkout of the foundation code after `npm install` has completed, THE Platform SHALL report zero TypeScript errors and complete with exit code 0. [Foundation]
3. WHEN `npm run lint` runs on a fresh checkout of the foundation code after `npm install` has completed, THE Platform SHALL report zero lint errors and zero lint warnings and complete with exit code 0. [Foundation]
4. WHEN `npm run build` runs on a fresh checkout of the foundation code after `npm install` has completed, with no `.env` file present and no project environment variable set, THE Platform SHALL complete with exit code 0. [Foundation]
5. THE Platform SHALL provide a `.env.example` file in which every environment variable read by the Platform source code appears exactly once, with a value that is either empty or the literal text `your-value-here`, and with a comment line immediately above it describing its purpose. [Foundation]
6. THE Platform SHALL configure `.gitignore` so that `git check-ignore` reports as ignored each of `.env`, `.env.local`, `node_modules`, `.next`, `coverage`, `playwright-report` and `test-results`, and reports as not ignored each of `.env.example` and the `.kiro` directory. [Foundation]
7. THE Platform SHALL contain a Git repository at `D:\SCHEMWEAVE` in which every foundation file not excluded by `.gitignore` is either committed or staged, and in which no file excluded by `.gitignore` is tracked. [Foundation]
8. THE Platform SHALL document in `.kiro/steering/structure.md` exactly one existing top-level source directory for each of the WeaveSpec core, expression language, workflow interpreter, storage, module code and user interface, with no source directory listed under more than one of those areas. [Foundation]
9. THE Platform SHALL keep the source files of the WeaveSpec core, Expression_Language and Workflow_Interpreter directories documented under criterion 8 free of imports from `react`, `react-dom`, `next` and `next/*`, and free of references to the browser-only globals `window`, `document`, `navigator`, `localStorage` and `indexedDB`. [Foundation]
10. WHEN `npm run test` or `npm run test:e2e` runs on the foundation code and every test passes, THE Platform SHALL complete that command with exit code 0. [Foundation]
11. IF `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:e2e` or `npm run build` encounters an error or a failing test, THEN THE Platform SHALL complete that command with a non-zero exit code and write output that names the failing file or test, without modifying any source file. [Foundation]
12. IF a source file in a directory covered by criterion 9 contains a prohibited import or browser-only global reference, THEN `npm run lint` SHALL complete with a non-zero exit code and report the file path and line number of each violation. [Foundation]

### Requirement 29: Testing Infrastructure and Property-Based Tests

**User Story:** As a maintainer, I want automated tests with property-based coverage of the core, so that regressions in the compiler core are caught early.

#### Acceptance Criteria

1. THE Platform SHALL configure Vitest with fast-check so that every property-based test executes at least 100 generated cases per property. [Foundation]
2. THE Platform SHALL include at least one property-based test for each of these properties: Requirement 3 criteria 4 and 5 (round-trip and idempotence), Requirement 4 criterion 4 (idempotence), Requirement 5 criterion 8 (round-trip), Requirement 6 criteria 7 and 8 (determinism and metamorphic), Requirement 8 criterion 8 (round-trip), Requirement 17 criteria 3, 8 and 9 (determinism and invariants), and Requirement 25 criterion 4 (round-trip). [Foundation]
3. As a subset of the Code_Registry coverage required by criteria 9 and 10, with the Requirement 2 codes being the subset defined by the WeaveSpec_Validator, THE Platform SHALL include at least one unit test for each Validation_Issue code defined in Requirements 2, 3 and 4 (`DUPLICATE_ID`, `DANGLING_REFERENCE`, `MISSING_PRIMARY_KEY`, `INVALID_INITIAL_STATE`, `INVALID_EXPRESSION`, `MISSING_PROVENANCE`, `UNKNOWN_ACTION`, `SCHEMA_VIOLATION`, `INVALID_JSON`, `UNSUPPORTED_NEWER_VERSION`, `UNSUPPORTED_OLDER_VERSION`, `MIGRATION_FAILED` and `INVALID_SPEC_VERSION`), where the test asserts that the component that defines the code (the WeaveSpec_Validator for the Requirement 2 codes, the WeaveSpec_Parser for `INVALID_JSON` and the WeaveSpec_Migrator for the Requirement 4 codes) returns an issue with that code and the severity stated in the requirement that defines the code for a triggering document, returns no issue with that code for a valid document, and, for `INVALID_EXPRESSION`, returns the JSON path of the expression. [Foundation]
4. THE Platform SHALL configure Playwright with at least one end-to-end test that completes within 60 seconds and performs these steps in order: load the landing page and assert that the SCHEMWEAVE name and the tagline "Weave your documents into software" are visible; select the dark theme and assert that the dark theme is applied without a full page reload and remains applied after a page reload; open a route whose Implementation_Status is `planned` and assert that the status "Planned" is displayed. [Foundation]
5. THE Platform SHALL document in `docs/TESTING_STRATEGY.md`, for every acceptance criterion tagged [Foundation] and identified by requirement number and criterion number, exactly one of these labels: property test, unit test, integration test, end-to-end test or none, and, for each criterion labeled none, a reason of 1 to 300 characters. [Foundation]
6. IF a test fails or is skipped, THEN THE Handoff_Document SHALL record the test name, the status (`failed` or `skipped`) and a reason of 1 to 500 characters for each such test. [Foundation]
7. WHEN `npm run test` runs on the foundation code, THE Platform SHALL execute all unit tests and property-based tests and SHALL complete with exit code 0 if no test fails. [Foundation]
8. IF a property-based test fails, THEN THE Platform SHALL complete `npm run test` with a non-zero exit code and SHALL report the failing property name, the random seed and the shrunk counterexample. [Foundation]
9. THE Platform SHALL define every Validation_Issue code, Syntax_Error code, Evaluation_Error code, Storage_Error code and Audit_Event action code in one Code_Registry module, each entry carrying its code, kind, severity (where applicable) and phase (Foundation or Later), where an entry is identified by its code and kind because `UNKNOWN_ACTION` is both a Validation_Issue code and an Evaluation_Error rejection reason. [Foundation]
10. THE Platform SHALL include at least one unit test for each Code_Registry entry whose phase is Foundation, and an automated test that fails when a Foundation Code_Registry entry is referenced by no test, where the Foundation set includes at least the following codes. [Foundation]
    - All Requirement 2 codes, including `SCHEMA_VIOLATION`.
    - `INVALID_JSON`, `UNSUPPORTED_NEWER_VERSION`, `UNSUPPORTED_OLDER_VERSION`, `MIGRATION_FAILED` and `INVALID_SPEC_VERSION`.
    - `SYNTAX_ERROR` and `LIMIT_EXCEEDED`.
    - `STEP_LIMIT_EXCEEDED`, `TYPE_MISMATCH`, `UNKNOWN_FIELD` and `DIVISION_BY_ZERO`.
    - `NO_ENABLED_TRANSITION`, `UNKNOWN_ACTION` (Workflow_Interpreter rejection) and `ACTION_FAILED`.
    - `STORAGE_ACCESS_DENIED`, `STORAGE_QUOTA_EXCEEDED`, `STORAGE_SCHEMA_NEWER`, `STORAGE_WRITE_FAILED` and `PUBLISHED_VERSION_IMMUTABLE`.
    - `PACKAGE_TOO_LARGE`, `PACKAGE_HASH_MISMATCH` and `PACKAGE_RESOURCE_LIMIT_EXCEEDED`.
    - `UNALLOWED_REAL_DATA_PATTERN` and `FIXTURE_UNREADABLE`.
    - `KIRO_USAGE_UNVERIFIED_ENTRY`.
    - `DUPLICATE_REQUIREMENT_ID`, `MISSING_TEST_REFERENCE`, `FEATURE_MATRIX_UNREADABLE` and `INVALID_MATRIX_ROW`.
    - The Audit_Event action code `SPEC_MIGRATED`.
11. THE Platform SHALL list in the Code_Registry, with phase Later, every other code that this document defines (for example `RULE_APPROVED`, `RULE_REJECTED`, `FILE_TOO_LARGE`, `ARCHIVE_LIMIT_EXCEEDED`, `REVISION_UNCHANGED`, `POLICY_CONFLICT` and the `SEMANTIC_*` codes), and SHALL test each such entry when its owning feature is implemented. [Foundation]
12. THE Platform SHALL record in `docs/TESTING_STRATEGY.md` the reference environment (operating system, CPU class, browser and Node.js version) used to evaluate the Performance_Targets. [Foundation]

### Requirement 30: Kiro Steering Documents

**User Story:** As a Kiro user, I want persistent project context, so that Kiro follows the product, structure, security and testing rules in every session.

#### Acceptance Criteria

1. THE Platform SHALL provide the Steering_Documents `product.md`, `structure.md`, `tech.md`, `security.md`, `design-system.md`, `testing.md` and `workflow-invariants.md` in `.kiro/steering/`, each as a Markdown file with at least one heading and at least 200 characters of body text. [Foundation]
2. THE `workflow-invariants.md` Steering_Document SHALL list each invariant of Requirements 6, 10, 16 and 17 as a separate numbered entry that cites its source Requirement number and criterion number, states one rule that is either true or false for a given code change, and names the component it constrains, with at least one entry for each of the four Requirements. [Foundation]
3. THE `security.md` Steering_Document SHALL contain an explicit prohibition for each of the following: (a) dynamic code execution, meaning `eval`, the `Function` constructor and dynamic `import` of user-supplied text; (b) secret exposure, meaning committing secrets or `.env` files, writing secrets to logs and including secrets in client-side bundles; (c) automatic enabling of paid services, meaning Cloud_Sync and any paid runtime AI service are enabled only by an explicit user action. [Foundation]
4. THE Platform SHALL track `.kiro/steering/`, `.kiro/specs/` and `.kiro/hooks/` in Git and SHALL not list any of these directories in `.gitignore`. [Foundation]
5. THE Platform SHALL configure each Steering_Document with the Kiro inclusion mode that loads it in every session, with no file-match condition and no manual-inclusion requirement. [Foundation]

### Requirement 31: Kiro Hooks

**User Story:** As a maintainer, I want a small set of useful hooks, so that validation runs when relevant without wasting credits.

#### Acceptance Criteria

1. WHEN a file under the WeaveSpec core, Expression_Language or Workflow_Interpreter directories named in `.kiro/steering/structure.md` is saved, THE Kiro_Hook for targeted workflow-core validation SHALL run type checking and the unit tests and property tests located in those directories, and SHALL complete within 120 seconds without running the production build or end-to-end tests, where Kiro supports a timeout setting for hooks, and otherwise the hook command SHALL enforce the 120-second limit itself. [Foundation]
2. IF any check in targeted workflow-core validation fails or the 120-second limit is exceeded, THEN THE Kiro_Hook SHALL report the name of each failing check or the timeout and SHALL not report the validation as passed. [Foundation]
3. WHEN a maintainer manually invokes the release-validation Kiro_Hook, THE Kiro_Hook SHALL run type checking, linting, unit tests, property tests and a production build in that order and SHALL report each step as passed or failed. [Foundation]
4. IF any step of release validation fails, THEN THE Kiro_Hook SHALL report the name of the failing step and SHALL not report release validation as passed. [Foundation]
5. THE Platform SHALL store each Kiro_Hook as a file in `.kiro/hooks/` in the format that the Kiro documentation specifies for hooks, such that Kiro loads the file without reporting a format error. [Foundation]
6. THE Platform SHALL define each Kiro_Hook action so that running the hook leaves the content of every file matched by that hook's own trigger paths unchanged. [Foundation]
7. THE Platform SHALL define at most 3 Kiro_Hooks in total, SHALL restrict the trigger of each automatically triggered Kiro_Hook to file paths under the directories named in criterion 1, and SHALL not define a Kiro_Hook that triggers on every file save or every prompt submission. [Foundation]

### Requirement 32: Kiro Specs and Usage Record

**User Story:** As a project owner, I want an honest record of how Kiro was used, so that reviewers can verify the development process.

#### Acceptance Criteria

1. THE Platform SHALL contain at least one Kiro feature spec directory under `.kiro/specs/`, and each spec directory SHALL contain a non-empty `requirements.md`, a non-empty `design.md` and a non-empty `tasks.md`. [Foundation]
2. THE `docs/KIRO_USAGE.md` document SHALL record each use of Kiro specs, steering, hooks, property-based testing and other Kiro integrations as one entry that contains the Kiro feature name, the date of use in `YYYY-MM-DD` format, and at least one repository-relative artifact path. [Foundation]
3. THE `docs/KIRO_USAGE.md` document SHALL contain no entry for a Kiro feature whose artifact path does not exist in the repository. [Foundation]
4. THE `docs/KIRO_USAGE.md` document SHALL contain, within its first section, a statement that Kiro is the development agent and that no Platform runtime component calls or depends on Kiro. [Foundation]
5. WHEN a user runs the Kiro usage check script, THE Platform SHALL read every entry in `docs/KIRO_USAGE.md` and SHALL return a Validation_Issue with severity `error`, code `KIRO_USAGE_UNVERIFIED_ENTRY` and the entry's line number for each entry that has no artifact path, has a date that is not a valid `YYYY-MM-DD` calendar date, or names an artifact path that does not exist in the repository. [Foundation]
6. IF the Kiro usage check script returns at least one `error` Validation_Issue, THEN THE Platform SHALL end the script with a non-zero exit code and SHALL leave `docs/KIRO_USAGE.md` unmodified. [Foundation]

### Requirement 33: Planning Documents

**User Story:** As a contributor or reviewer, I want complete planning documents, so that I can understand the product, architecture and plan without reading all code.

#### Acceptance Criteria

1. THE Platform SHALL provide the following 14 Markdown files in `docs/`: `PRODUCT_VISION.md`, `PRODUCT_REQUIREMENTS.md`, `ARCHITECTURE.md`, `DATA_MODEL.md`, `WEAVESPEC.md`, `DESIGN_SYSTEM.md`, `SECURITY_MODEL.md`, `TESTING_STRATEGY.md`, `DEPLOYMENT.md`, `FEATURE_MATRIX.md`, `KIRO_USAGE.md`, `RESEARCH_REFERENCES.md`, `IMPLEMENTATION_ROADMAP.md` and `HANDOFF.md`. Each file SHALL contain one level-1 heading and at least 200 non-whitespace characters of body text. [Foundation]
2. THE `docs/WEAVESPEC.md` document SHALL specify each top-level element type of a WeaveSpec_Document with its fields, and SHALL state the current `specVersion` value, the rule that determines when `specVersion` increases, and the WeaveSpec_Migrator behavior for a WeaveSpec_Document with an older `specVersion`. [Foundation]
3. THE `docs/SECURITY_MODEL.md` document SHALL describe local browser persistence, optional Cloud_Sync and multi-user access in separate sections, and each section SHALL state where the data is stored, which data leaves the device, and the Implementation_Status of that capability. [Foundation]
4. THE `docs/RESEARCH_REFERENCES.md` document SHALL list each consulted source with its title, its URL beginning with `https://` and the date consulted in `YYYY-MM-DD` format, and SHALL list only sources that were actually consulted. [Foundation]
5. THE `docs/DEPLOYMENT.md` document SHALL describe the Vercel deployment steps as a numbered list that covers connecting the repository, the `next build` build command, and verifying that the target domain `https://schemweave.vercel.app/` loads the landing page, and SHALL state that deployment is performed by the owner. [Foundation]
6. THE `docs/DESIGN_SYSTEM.md` document SHALL document the color, spacing, typography and radius design tokens, the light, dark and system-preference theme behavior, an inventory that lists each shared App_Shell component by name, and the accessibility rules of 4.5:1 minimum body-text contrast, keyboard operability, visible focus indicator and reduced-motion handling. [Foundation]
7. THE `docs/WEAVESPEC.md` document SHALL specify the Expression_Language grammar in a formal grammar notation and SHALL list each Approved_Action in the catalog with its name, its parameters and its effect. [Foundation]
8. THE `docs/WEAVESPEC.md` document SHALL list every Validation_Issue code that this requirements document defines (including those defined in Requirements 2, 3, 4, 7, 14, 15, 16, 19, 20, 22, 23, 24, 25, 26, 32, 34 and 36), each with its severity (`error`, `warning` or `info`), its phase (Foundation or Later) and the condition that raises it. [Foundation]
9. WHERE a document in `docs/` describes a feature whose Implementation_Status in the Feature_Matrix is `planned` or `in-progress`, THE document SHALL label that feature "Planned" or "In progress" respectively and SHALL not describe it as working. [Foundation]
10. THE `docs/WEAVESPEC.md` document SHALL list each Syntax_Error code, each Evaluation_Error code (`STEP_LIMIT_EXCEEDED`, `TYPE_MISMATCH`, `UNKNOWN_FIELD`, `DIVISION_BY_ZERO`, `NO_ENABLED_TRANSITION`, `UNKNOWN_ACTION`, `ACTION_FAILED`), each Storage_Error code (`STORAGE_ACCESS_DENIED`, `STORAGE_QUOTA_EXCEEDED`, `STORAGE_SCHEMA_NEWER`, `STORAGE_WRITE_FAILED`, `PUBLISHED_VERSION_IMMUTABLE`) and each Audit_Event action code (`SPEC_MIGRATED`, `RULE_APPROVED`, `RULE_REJECTED`, `SEMANTIC_EXTENSION_ENABLED`, `SEMANTIC_EXTENSION_DISABLED`, `SEMANTIC_DATA_TRANSMITTED`) with its meaning and its phase (Foundation or Later), separately from the Validation_Issue codes. [Foundation]

### Requirement 34: Feature Matrix

**User Story:** As a reviewer, I want one traceable list of features and their real status, so that I can see what works and what is planned.

#### Acceptance Criteria

1. THE Feature_Matrix SHALL contain exactly one row for each numbered requirement in this specification, and each row SHALL have a Requirement_ID that is unique within the Feature_Matrix and matches `SW-<AREA>-<NNN>` (AREA is 2 to 10 uppercase letters, NNN is 001 to 999), a module or capability name of 1 to 80 characters, a priority of exactly `must`, `should` or `could`, an Implementation_Status, and an acceptance test reference that is empty only when the Implementation_Status is `planned` or `in-progress`. [Foundation]
2. THE Feature_Matrix SHALL assign the Implementation_Status `planned` to a feature that has no implementation code, `in-progress` to a feature that has implementation code but does not yet meet all of its acceptance criteria, and `implemented` to a feature that meets all of its acceptance criteria and has no passing automated test. [Foundation]
3. THE Feature_Matrix SHALL assign the Implementation_Status `verified` only to a feature that meets all of its acceptance criteria and has at least one passing automated test referenced in its row. [Foundation]
4. THE Feature_Matrix SHALL give each feature whose Implementation_Status is `implemented` or `verified` a non-empty acceptance test reference that names the test file path or the test name. [Foundation]
5. WHEN the Feature_Matrix check script runs against `docs/FEATURE_MATRIX.md` and finds no duplicate Requirement_IDs and no `verified` row with an empty test reference, THE Platform SHALL report zero issues and complete with exit code 0. [Foundation]
6. IF the Feature_Matrix check script finds a Requirement_ID that appears in more than one row or a `verified` row with an empty test reference, THEN THE Platform SHALL report one Validation_Issue with severity `error` for each violation, using code `DUPLICATE_REQUIREMENT_ID` or `MISSING_TEST_REFERENCE` respectively and naming the affected Requirement_ID, SHALL complete with exit code 1 and SHALL leave `docs/FEATURE_MATRIX.md` unmodified. [Foundation]
7. IF `docs/FEATURE_MATRIX.md` is missing or unreadable, THEN THE Platform SHALL report one Validation_Issue with severity `error` and code `FEATURE_MATRIX_UNREADABLE`, and SHALL complete with exit code 1. [Foundation]
8. IF a Feature_Matrix row has a missing column, a Requirement_ID that does not match the required format, a priority outside `must`, `should` and `could`, or an Implementation_Status outside the Implementation_Status values, THEN THE Platform SHALL report one Validation_Issue with severity `error` and code `INVALID_MATRIX_ROW` for that row, naming the row's Requirement_ID or its line number, and SHALL complete with exit code 1. [Foundation]
9. THE `docs/FEATURE_MATRIX.md` document SHALL be a Markdown table with the columns Requirement_ID, Module, Priority, Status, Route, Test Reference and Phase, THE Platform SHALL generate from that table, at build time and at test time, the Status_Registry that the App_Shell reads for every status label and placeholder page, and IF the generated Status_Registry is out of date with `docs/FEATURE_MATRIX.md`, THEN THE Feature_Matrix_Check_Script SHALL report a Validation_Issue with severity `error` and code `INVALID_MATRIX_ROW` and SHALL complete with exit code 1. [Foundation]

### Requirement 35: Security and Privacy Posture

**User Story:** As a security-conscious user, I want the Platform to avoid collecting or exposing my data, so that I can use confidential documents with confidence.

#### Acceptance Criteria

1. WHILE Cloud_Sync is disabled, THE Platform SHALL send zero network requests that contain Imported_Document content, Workspace data or analytics events to any server, excluding requests for the Platform's own static assets. [Foundation]
2. THE Platform SHALL contain zero secrets, API keys or credentials in the repository, in production client bundles and in application log output, as verified by a secret-pattern scan of those three locations that reports zero matches. [Foundation]
3. WHEN the App_Shell serves a route in a production build, THE Platform SHALL include in the response a Content-Security-Policy that sets `default-src 'self'`, sets `frame-ancestors 'none'` and does not permit `unsafe-eval`, an `X-Content-Type-Options: nosniff` header, and a `Referrer-Policy: no-referrer` header, all defined in the Next.js configuration or in Next.js middleware (the per-response nonce of Requirement 7 criterion 6 requires middleware). [Foundation]
4. THE Platform SHALL load zero scripts, images or frames from any origin other than the origin that serves the App_Shell. [Foundation]
5. IF `npm audit` run at phase completion reports one or more dependency vulnerabilities of severity `high` or `critical`, THEN THE Platform SHALL record in the Handoff_Document, for each vulnerability, the package name, the advisory identifier, the severity and a decision of `upgrade`, `replace` or `accept-risk` with a written justification, before the phase is marked complete. [Foundation]
6. THE `docs/SECURITY_MODEL.md` document SHALL include a threat model with a separate section for each of malicious documents, expression injection, cross-site scripting, local data tampering and loss of local data, and each section SHALL state the affected asset and at least one mitigation or a recorded accepted residual risk. [Foundation]
7. THE Platform SHALL write zero Imported_Document content and zero extracted Field values to application log output or to Audit_Events, limiting Audit_Event subject data to identifiers. [Foundation]

### Requirement 36: Optional Semantic Extension Boundary

**User Story:** As a user who wants deeper interpretation, I want any advanced semantic feature clearly optional, so that the core product stays free, deterministic and offline-capable.

#### Acceptance Criteria

1. THE Platform SHALL satisfy every acceptance criterion of Requirements 14 through 22 while the Semantic_Extension is disabled or not installed and while the device has no network connectivity. [Later]
2. WHERE the Semantic_Extension is enabled, THE Platform SHALL display the badge "Optional semantic suggestion", non-dismissible and in the same view and adjacent to each Semantic_Extension output. [Later]
3. WHERE the Semantic_Extension is enabled, THE Platform SHALL create each Semantic_Extension output as a Candidate_Rule or other proposal with status `candidate`, and SHALL leave the Draft_Configuration unchanged until the user explicitly approves that output. [Later]
4. WHERE the Semantic_Extension requires an external service, THE Platform SHALL display the complete data to be transmitted and SHALL transmit it only after the user grants explicit consent for that specific transmission, and SHALL transmit no data if the user declines or closes the consent prompt. [Later]
5. THE Platform SHALL ship with the Semantic_Extension disabled in every new Workspace, and SHALL enable it only through an explicit user action in settings. [Later]
6. WHILE the Semantic_Extension is disabled, THE Platform SHALL send no Semantic_Extension network request and SHALL display no Semantic_Extension output or badge. [Later]
7. WHEN a user enables or disables the Semantic_Extension, or grants consent for a transmission, THE Platform SHALL append an Audit_Event with action code `SEMANTIC_EXTENSION_ENABLED`, `SEMANTIC_EXTENSION_DISABLED` or `SEMANTIC_DATA_TRANSMITTED` respectively. [Later]
8. IF the external service does not respond within 10 seconds or returns an error, THEN THE Platform SHALL display an error message stating the cause, SHALL return a Validation_Issue with severity `warning` and code `SEMANTIC_SERVICE_UNAVAILABLE`, SHALL leave the Draft_Configuration unchanged, and SHALL keep all core features of Requirements 14 through 22 available. [Later]

### Requirement 37: Repository Licensing and Ownership

**User Story:** As the project owner, I want the license and legal posture handled correctly, so that the project can be published as open source without unintended commitments.

#### Acceptance Criteria

1. THE Platform SHALL include a `LICENSE` file in the repository root containing the complete, unmodified text of one open-source license approved by the Open Source Initiative. [Foundation]
2. THE Platform SHALL include a `README.md` that states the project purpose in 1 to 3 sentences, states that the core features run in the user's browser without a server while Cloud_Sync is disabled, and lists the setup commands: the dependency installation command and the `dev`, `typecheck`, `lint`, `test`, `test:e2e` and `build` npm scripts. [Foundation]
3. THE Platform SHALL state in `docs/PRODUCT_VISION.md` that competition registration and eligibility are not established, and SHALL not claim registration, eligibility or endorsement for any competition in that document. [Foundation]
4. THE Platform SHALL state in `README.md` that the project operates independently of any competition and that its license and use do not depend on competition registration or eligibility, and SHALL not claim registration, eligibility or endorsement for any competition in that document. [Foundation]
5. WHILE the project owner has not confirmed the license, THE Handoff_Document SHALL record the license name, the copyright holder named in `LICENSE` and the status "pending owner confirmation". [Foundation]
6. THE `README.md` SHALL list each of the eight modules (WeaveFusion, WeaveSchema, WeaveFlow, WeaveStudio, WeaveLab, WeaveSync, WeaveInsights and WeaveDeploy) with an Implementation_Status equal to that module's status in the Feature_Matrix. [Foundation]

### Requirement 38: Execution Integrity and Handoff

**User Story:** As the project owner, I want an accurate handoff record, so that the next phase starts from verified facts.

#### Acceptance Criteria

1. WHEN the foundation implementation completes, THE Handoff_Document SHALL contain one separately headed section for each of the following: completed work, architecture decisions, files created (one workspace-relative path per entry), commands executed (each with its exit code), actual test results, known blockers, unimplemented features, and next-phase instructions (numbered steps, each naming the command to run or the file to open). [Foundation]
2. THE Handoff_Document SHALL record, for each test result, the command, the exit code, and the pass, fail and skipped counts copied from that command's actual output. [Foundation]
3. IF a foundation check exits with a non-zero code or reports at least one failing test, THEN THE Handoff_Document SHALL record the failure, the command, the exit code and an output summary of at most 20 lines, and SHALL list the unresolved failure under known blockers. A foundation check is any of `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:e2e` or `npm run build`. [Foundation]
4. THE Platform SHALL create files only at paths inside the `D:\SCHEMWEAVE` workspace. [Foundation]
5. IF a feature has no run recorded in the Handoff_Document that exercised it and exited with code 0, THEN THE Platform SHALL keep that feature's Implementation_Status in the Feature_Matrix at `planned` or `in-progress`. [Foundation]
6. IF a foundation check was not run, THEN THE Handoff_Document SHALL list that check as `not run` with the reason and SHALL record no exit code or test result for it. [Foundation]
7. IF a path that the foundation work would write already exists and the foundation work did not create it, THEN THE Platform SHALL leave that file unchanged and THE Handoff_Document SHALL record the path under known blockers. [Foundation]
8. WHEN the foundation implementation completes, THE Handoff_Document's unimplemented features section SHALL list every Feature_Matrix entry whose Implementation_Status is `planned` or `in-progress`, and SHALL list no entry whose Implementation_Status is `implemented` or `verified`. [Foundation]
