import { writeFileSync } from "node:fs";
import path from "node:path";
import { BUILTIN_NAMES } from "../src/core/expression/ast";
import { CODE_REGISTRY, type CodeKind } from "../src/core/registry/codes";
import { APPROVED_ACTION_NAMES } from "../src/core/workflow/catalog";
import { PATTERNS } from "../src/core/rules/patterns";
import { CRITICAL_ACTIONS } from "../src/core/rules/extract";

const root = path.resolve(__dirname, "..");

/** Meaning or triggering condition for every code. The generator fails if a registry code has no entry. */
const MEANINGS: Record<string, string> = {
  "DUPLICATE_ID|validation": "An element identifier appears more than once. One issue per occurrence after the first.",
  "DANGLING_REFERENCE|validation": "A foreign key, relationship, transition, form, table, dashboard, revision or scenario names an identifier that does not exist.",
  "MISSING_PRIMARY_KEY|validation": "An entity has no field with isPrimaryKey true.",
  "INVALID_INITIAL_STATE|validation": "A workflow has zero or more than one initial state.",
  "INVALID_EXPRESSION|validation": "A guard or business rule expression fails to parse (syntax error or limit exceeded).",
  "MISSING_PROVENANCE|validation": "An approved rule has no source reference and no manual-authorship marker. Does not change validity.",
  "UNKNOWN_ACTION|validation": "A transition names an action that is not in the Approved_Action catalog.",
  "SCHEMA_VIOLATION|validation": "The value does not satisfy the Zod schema (not an object, missing specVersion, wrong type). One issue per failure.",
  "INVALID_JSON|validation": "The text is empty or is not valid JSON. The message states the line and column.",
  "UNSUPPORTED_NEWER_VERSION|validation": "specVersion is higher than the current version.",
  "UNSUPPORTED_OLDER_VERSION|validation": "specVersion is lower than the lowest supported version.",
  "MIGRATION_FAILED|validation": "A migration step threw, or the migrated document is invalid. The message names the failing step's source version.",
  "INVALID_SPEC_VERSION|validation": "specVersion is present but not a MAJOR.MINOR.PATCH string without leading zeros (or is missing, in the migrator).",
  "SYNTAX_ERROR|syntax": "Expression text is not valid: unknown function, assignment, separator, long property chain, global reference, forbidden name, unterminated string, invalid date, trailing tokens or empty input. Carries line and column.",
  "LIMIT_EXCEEDED|syntax": "Expression longer than 2,000 characters, a string literal longer than 1,000 characters, an AST deeper than 32, or syntactic nesting beyond 256 levels.",
  "STEP_LIMIT_EXCEEDED|evaluation": "More than 10,000 AST nodes were evaluated. No partial value is returned.",
  "TYPE_MISMATCH|evaluation": "An operator or built-in received an operand or argument of the wrong type or arity. Nothing is coerced.",
  "UNKNOWN_FIELD|evaluation": "A referenced field, including now, is absent from the data context. A present null is not absent.",
  "DIVISION_BY_ZERO|evaluation": "The divisor of / or % is zero.",
  "FILE_TOO_LARGE|validation": "Planned. An imported file exceeds the size limit.",
  "CONTENT_TYPE_MISMATCH|validation": "Planned. A file's content does not match its declared type.",
  "ARCHIVE_LIMIT_EXCEEDED|validation": "Planned. A ZIP-based file exceeds the archive limits.",
  "STORAGE_ACCESS_DENIED|storage": "The browser denied IndexedDB access. Nothing is persisted.",
  "STORAGE_QUOTA_EXCEEDED|storage": "The storage quota is exhausted. Previously stored data is unchanged.",
  "STORAGE_SCHEMA_NEWER|storage": "The stored data was written by a newer application version. Nothing is modified.",
  "STORAGE_WRITE_FAILED|storage": "A write transaction aborted for another reason. Previously stored data is unchanged.",
  "PUBLISHED_VERSION_IMMUTABLE|storage": "An update, overwrite or delete targeted an existing Published_Version.",
  "FILE_ENCRYPTED|validation": "Planned. An imported file is encrypted.",
  "FILE_UNPARSABLE|validation": "Planned. An imported file could not be parsed.",
  "IMPORT_BATCH_LIMIT_EXCEEDED|validation": "Planned. An import action has too many files.",
  "UNSUPPORTED_FILE_TYPE|validation": "Planned. The file type has no importer.",
  "EMPTY_DOCUMENT|validation": "Planned. An imported document contains no extractable content.",
  "RULE_APPROVED|audit": "A candidate rule was approved. Recorded in the same transaction as the status change.",
  "RULE_REJECTED|audit": "A candidate rule was rejected. Recorded in the same transaction as the status change.",
  "RULE_EXTRACTION_FAILED|validation": "A matched rule pattern produced an expression that does not parse or exceeds a limit. No candidate is created for that match.",
  "NO_ENABLED_TRANSITION|workflowRejection": "No transition from the current state matches the event with a guard that is true. State and store are unchanged.",
  "UNKNOWN_ACTION|workflowRejection": "The selected transition names an action outside the catalog. No action runs. State and store are unchanged.",
  "ACTION_FAILED|workflowRejection": "A catalogued action failed (missing record, duplicate record, bad parameters). The whole transition is rolled back.",
  "INVALID_EVENT_COUNT|validation": "A simulation scenario being saved has 0 or more than 1,000 events. The previously saved scenario is unchanged.",
  "REVISION_UNCHANGED|validation": "A revised file has the same content hash as a revision already stored in the project. It is not stored again.",
  "REVISION_DIFF_FAILED|validation": "The structured difference of two revisions could not be computed (for example a stored extraction cannot be read). Nothing is changed.",
  "INVALID_CHANGE_SUMMARY|validation": "A publication change summary is empty or longer than 500 characters after trimming. Nothing is published.",
  "UNRESOLVED_SOURCE|validation": "A source reference names a document revision that does not exist in this project. The reference is kept.",
  "UNREACHABLE_STATE|validation": "A workflow state has no path from the initial state through declared transitions (guards are treated as satisfiable).",
  "DEAD_END_STATE|validation": "A workflow state that is not final has no outgoing transition.",
  "POLICY_CONFLICT|validation": "Two approved rules constrain the same field so that no value satisfies both.",
  "UNSAFE_CHANGE|validation": "A proposed change cannot be migrated safely: an existing value would no longer fit, a key would change under existing records, or a removed entity still holds records. It stays blocked until the change is revised.",
  "NONDETERMINISTIC_TRANSITION|validation": "Two or more transitions share a source state, an event name and a priority number, whatever their guards.",
  "ANALYSIS_INCOMPLETE|validation": "An analyzer could not decide a result, for example whether the routes out of a node cover every case. The other analyzers still ran.",
  "PACKAGE_TOO_LARGE|package": "The package exceeds 50 MiB. Checked first.",
  "PACKAGE_HASH_MISMATCH|package": "The SHA-256 of the package's spec text differs from its contentHash.",
  "PACKAGE_RESOURCE_LIMIT_EXCEEDED|package": "JSON nesting depth above 64 or more than 100,000 elements. The message names the limit.",
  "UNALLOWED_REAL_DATA_PATTERN|validation": "The fixture scanner found an email, phone or national-id shape that is not allow-listed.",
  "FIXTURE_UNREADABLE|validation": "The fixture scanner could not read a fixture file.",
  "KIRO_USAGE_UNVERIFIED_ENTRY|validation": "An entry in docs/KIRO_USAGE.md has an invalid date or an artifact path that does not exist.",
  "DUPLICATE_REQUIREMENT_ID|validation": "A Requirement_ID appears in more than one Feature_Matrix row.",
  "MISSING_TEST_REFERENCE|validation": "A verified or implemented row has an empty Test Reference.",
  "FEATURE_MATRIX_UNREADABLE|validation": "docs/FEATURE_MATRIX.md is missing or unreadable.",
  "INVALID_MATRIX_ROW|validation": "A row has a bad id, module, priority, status or phase, a missing column, or the generated Status_Registry is out of date.",
  "SEMANTIC_EXTENSION_ENABLED|audit": "Planned. The optional semantic extension was enabled.",
  "SEMANTIC_EXTENSION_DISABLED|audit": "Planned. The optional semantic extension was disabled.",
  "SEMANTIC_DATA_TRANSMITTED|audit": "Planned. Data was sent to the semantic service.",
  "SEMANTIC_SERVICE_UNAVAILABLE|validation": "Planned. The semantic service did not respond.",
  "SPEC_MIGRATED|audit": "A migration that applied at least one step completed. Records both versions.",
  "PUBLISH_CREATED|audit": "A Published_Version was created after the validator and every WeaveGuard analyzer reported no error.",
  "VERSION_ACTIVATED|audit": "A Published_Version was made the active version, in one transaction with this event.",
  "CANDIDATE_CHANGE_APPROVED|audit": "One proposed change from a document revision was approved and applied. The subject is the rule or field it changed.",
  "CANDIDATE_CHANGE_REJECTED|audit": "One proposed change from a document revision was reviewed and kept out of the model.",
  "RECORD_CREATED|audit": "A workflow instance or a reference record created an operational record.",
  "REVISION_IMPORTED|audit": "A revision of a document was stored. The subject is the revision. Storing a revision changes no rule, field or application setting.",
  "SCANNED_PDF|validation": "A PDF has pages with images but no text layer. Nothing is extracted. OCR is deferred.",
  "CORRUPTED_DOCUMENT|validation": "The file is damaged or truncated and cannot be parsed. Nothing is extracted from it.",
  "UNSUPPORTED_LAYOUT|validation": "A structure was found that the extractor does not interpret, such as images, an unknown element or a non-tabular layout. It is reported, not guessed.",
  "UNSUPPORTED_FORMULA|validation": "A spreadsheet formula has no cached result, or calls an external or dynamic function. Its value is left empty. Formulas are never evaluated.",
  "FORMULA_CACHED_RESULT_USED|validation": "A spreadsheet formula cell uses the result the file stored. The formula is not evaluated.",
  "DUPLICATE_HEADER|validation": "Two columns have the same header. The later column is renamed with a numbered suffix.",
  "DUPLICATE_ROW|validation": "Two rows have identical values in every column.",
  "DUPLICATE_KEY|validation": "A column chosen as primary key holds the same value in more than one row.",
  "MISSING_VALUE|validation": "Empty cells were found. They are kept as missing, never filled.",
  "HEADER_NOT_DETECTED|validation": "No header row was recognised, so generic column names are used.",
  "MIXED_TYPES|validation": "A column holds values of more than one type, so it is typed as text.",
  "AMBIGUOUS_DATE|validation": "A date such as 03/04/2024 can be read two ways. It is kept as text.",
  "UNSAFE_ARCHIVE_ENTRY|validation": "A file inside a ZIP-based document has an absolute or parent-relative path, or uses an unsupported method. The file is rejected.",
  "IMPORT_LIMIT_EXCEEDED|validation": "A row, column, cell, element or line limit was reached. Extraction stopped at the limit and the result is marked truncated.",
  "IMPORT_TIMEOUT|validation": "Processing did not finish within 60 seconds. The worker was stopped and nothing was stored.",
  "IMPORT_CANCELLED|validation": "The user cancelled processing. Nothing was stored.",
  "DOCUMENT_ALREADY_IMPORTED|validation": "A file with the same content hash is already in this project. It was not imported again.",
  "MISSING_ROLE|validation": "A rule names a role that the project does not define. Add the role or change the rule.",
  "INVALID_FIELD_REFERENCE|validation": "An approved rule reads a field that no entity defines. The rule cannot be evaluated.",
  "UNRESOLVED_RULE_FIELD|validation": "A candidate rule reads a field that no entity defines yet. It stays a candidate until the field exists or the rule is corrected.",
  "DUPLICATE_NAME|validation": "Two entities, two fields of one entity, or two roles have the same name (compared without regard to letter case).",
  "INCOMPATIBLE_FIELD_TYPE|validation": "A rule compares a field with a value of another type, or a foreign key and the key it points at have different types.",
  "BROKEN_RELATIONSHIP|validation": "A relationship has no foreign-key field that implements it, or a foreign key points at a field that is not a primary key.",
  "CANDIDATE_POLICY_CONFLICT|validation": "A candidate rule contradicts another rule. Resolve it before approving either one.",
  "CONFLICTING_THRESHOLD|validation": "Two rules apply the same action and role to the same field at different thresholds.",
  "CRITICAL_RULE_NOT_ACKNOWLEDGED|validation": "A critical rule is marked approved but has no recorded explicit acknowledgement, so it is not executable.",
  "AMBIGUOUS_RELATIONSHIP|validation": "A proposed relationship could point at more than one entity, or its values only partly overlap. It needs an explicit decision.",
  "AMBIGUOUS_STATEMENT|validation": "A statement matched a rule pattern but also contains a second reading (an exception, several values or several roles). It is queued for manual review.",
  "UNSUPPORTED_STATEMENT|validation": "A rule-like statement matched no supported pattern. It is queued for manual review.",
  "RULE_NOT_APPROVABLE|validation": "An approval was refused: the rule has an invalid expression, an unacknowledged critical flag, or an unresolved conflict.",
  "PRECISION_LIMIT_EXCEEDED|evaluation": "An exact decimal result or literal needs more digits than the limit (60 digits, 30 fractional digits, or more than 15 significant digits in a literal).",
  "RULE_CORRECTED|audit": "A rule was corrected by a person. The previous expression and values stay in the rule history.",
  "RULE_REOPENED|audit": "A rejected or approved rule was returned to candidate status.",
  "MISSING_FINAL_STATE|validation": "A workflow has no final state, so no instance can ever finish.",
  "INVALID_NODE_CONFIGURATION|validation": "A workflow node contradicts its kind, for example an approval node without a role or a completion node that is not final.",
  "UNDEFINED_ROLE|validation": "A workflow node names a role that the model does not define.",
  "WORKFLOW_BROKEN_REFERENCE|validation": "A workflow names a rule, entity or field that does not exist.",
  "RULE_NOT_EXECUTABLE|validation": "A workflow depends on a rule that is not approved, is critical without acknowledgement, or does not parse. Such a rule never runs.",
  "CONTRADICTORY_CONDITION|validation": "The guard and rules of a transition can never hold together, so the transition can never fire.",
  "UNHANDLED_OUTCOME|validation": "A node has an outcome with no route: an approval without approve or reject, an automatic node without a way out, or conditions that leave a gap.",
  "INVALID_TRANSITION_EVENT|validation": "A transition event does not fit its source node: an automatic node must use the event auto, a waiting node must not, and an approval node answers approve, reject or return.",
  "UNSUPPORTED_ACTION|validation": "A catalogued action has parameters it does not accept, or a parameter token WeaveFlow cannot bind.",
  "INVALID_CYCLE|validation": "A loop passes only through automatic nodes, so it would never wait for a person and never end.",
  "UNBOUNDED_LOOP|validation": "A loop has no node with a visit limit. An intentional loop must declare its bound.",
  "ROLE_NOT_PERMITTED|workflowRejection": "The acting role is not the role this node waits for. Nothing changes. Roles are selected locally and are not authentication.",
  "INVALID_INPUT|workflowRejection": "Submitted record values fail their field types, required fields or a foreign key. No instance or record changes.",
  "INSTANCE_NOT_ACTIVE|workflowRejection": "The instance already finished (completed, rejected or ended). A finished instance accepts no event.",
  "LOOP_LIMIT_EXCEEDED|workflowRejection": "The event would enter a node more often than its visit limit. The whole event is refused.",
  "AUTO_STEP_LIMIT_EXCEEDED|workflowRejection": "Automatic steps after one event exceeded the limit of 100. The whole event is refused.",
  "WORKFLOW_NOT_EXECUTABLE|workflowRejection": "The workflow has validation or analysis errors, or the instance is in a state its version does not declare. Nothing runs.",
  "VERSION_NOT_FOUND|workflowRejection": "The published version an instance is pinned to does not exist.",
  "VERSION_HASH_MISMATCH|workflowRejection": "The stored published version does not match the content hash the instance was pinned to. Nothing runs.",
  "EVENT_ALREADY_PROCESSED|workflowRejection": "An event with this id was already processed for the instance. The first outcome is returned and nothing happens twice.",
  "INSTANCE_LIMIT_EXCEEDED|workflowRejection": "The instance reached the limit of 2,000 history entries and accepts no further event.",
  "WORKFLOW_STARTED|audit": "A workflow instance was created from a published version.",
  "WORKFLOW_TRANSITIONED|audit": "A workflow instance accepted an event and moved to a new state.",
  "WORKFLOW_COMPLETED|audit": "A workflow instance reached a completion or end node.",
  "WORKFLOW_REJECTED|audit": "A workflow instance reached a rejection node.",
  "RECORD_UPDATED|audit": "A workflow instance changed an operational record.",
  "SCENARIO_SAVED|audit": "A simulation scenario was saved in the draft.",
  "WORKFLOW_GENERATED|audit": "A workflow proposal generated from approved rules and procedures was added to the draft.",
  "INVALID_DATE_RANGE|validation": "An analytics date range ends before it starts. The previous range and its metrics stay.",
  "ACCESS_DENIED|workflowRejection": "The acting role may not do this to this entity. Roles in a generated application are a local simulation, not authentication.",
  "REFERENCE_VIOLATION|workflowRejection": "A record names a record that does not exist, or a delete or key change would leave other records pointing at nothing.",
  "RECORD_LOCKED|workflowRejection": "The record belongs to a workflow instance and is changed only through workflow events.",
  "STALE_RECORD|workflowRejection": "The record changed after it was loaded, for example in another tab. Nothing was saved.",
  "RECORD_NOT_FOUND|workflowRejection": "The record no longer exists. Nothing was changed.",
  "RECORD_INVALID|workflowRejection": "A record failed field validation or an approved rule, or a rule could not be evaluated. Nothing was saved.",
  "WORKFLOW_REQUIRES_PUBLICATION|workflowRejection": "Records of an entity with a workflow are created by starting an instance on a published version. Publish first.",
  "RECORD_DELETED|audit": "A record was deleted in a generated application, after confirmation.",
  "REVISION_MATCH_UNCERTAIN|validation": "A revised file could not be matched to one stored document with confidence. The person chooses the document, or stores the file as a new document.",
  "MIGRATION_BLOCKED|validation": "A proposed change is blocked: an item is unsupported, or a potentially breaking item has not been resolved. Nothing was changed.",
  "ROLLBACK_BLOCKED|validation": "A configuration rollback is refused because existing records or running work do not fit the older configuration. Nothing was changed.",
  "REVISION_ADOPTED|audit": "A revision of a document was adopted: the chosen changes were applied to the draft in one transaction with this event.",
  "REVISION_DISMISSED|audit": "A revision of a document was reviewed and no change was applied. The model keeps its current content.",
  "RECORDS_MIGRATED|audit": "A migration filled empty values in existing records (never overwriting a value). Written in the same transaction as the draft change.",
  "CONFIG_ROLLED_BACK|audit": "An earlier configuration was published again as a new version and activated. Records, instances and audit events were not changed or reversed.",
  "BUNDLE_EXPORTED|audit": "A portable bundle was exported. The subject is the project; the event does not say which optional data it held.",
  "BUNDLE_IMPORTED|audit": "A portable bundle was imported as a new project.",
  "BUNDLE_MALFORMED|package": "The bundle is not a readable archive, lacks its manifest, or has an entry that is missing, repeated or not described by the manifest.",
  "BUNDLE_UNSUPPORTED_VERSION|package": "The bundle format or bundle version is not one this version reads, or the WeaveSpec version inside it is newer than supported.",
  "BUNDLE_PART_MISMATCH|package": "An entry's SHA-256 differs from the manifest, or a readable part (entities, rules, workflows and so on) does not match the WeaveSpec it was made from.",
  "BUNDLE_UNSAFE_ENTRY|package": "The bundle has an entry outside the allowed set of data files (for example a script or a path with a parent segment). Nothing is read from it and nothing is run.",
  "BUNDLE_RECORDS_INVALID|package": "Records in the bundle name an unknown entity or do not satisfy the entity's fields. The bundle is refused as a whole.",
  "SENSITIVE_DATA_NOT_CONFIRMED|package": "Records or original documents were selected for export without confirming that they may contain sensitive data. Nothing was exported.",
  // Phase 08A.
  "BUNDLE_DECRYPTION_FAILED|package": "A password-protected bundle could not be opened: the password is wrong or the file was changed. AES-GCM cannot tell the two apart, so neither does the message. Nothing was imported.",
  "BUNDLE_PASSWORD_REJECTED|package": "The password for a protected bundle is too short (fewer than 12 characters) or the key-derivation settings are outside the accepted range. Nothing was exported or opened.",
  "RECORD_RESTORED|audit": "Earlier values of a record were restored in a generated application. The restoration is a new history entry; earlier entries are kept.",
  "OCR_APPLIED|validation": "Text recognized by OCR from a page without a text layer was added to the extraction. The blocks are marked as OCR output with their confidence.",
  "OCR_APPLIED|audit": "OCR text was applied to a stored revision's extraction after review.",
  "OCR_LOW_CONFIDENCE|validation": "An OCR line scored below the confidence limit and is held back until a person keeps or corrects it.",
  "REVISION_MERGED|audit": "A local three-way merge of the draft with another version or configuration file was saved to the draft after every conflict was decided.",
  "SCHEDULE_RAN|audit": "A local schedule ran a draft check or a report export, on time, as a catch-up after the application was closed, or on request.",
};

/** The rule-pattern grammar, generated from the pattern catalog that the extractor runs, so the two cannot differ. */
function ruleGrammar(): string {
  const rows = PATTERNS.map((p) => `| ${p.id} | ${p.kind} | ${p.form.replace(/\|/g, "\\|")} | ${p.produces.replace(/\|/g, "\\|")} | "${p.example}" gives \`${p.expected}\` |`).join("\n");
  return [
    "Rule extraction reads one sentence at a time, or one row of an approval table, and matches it against the patterns below. A sentence that matches none of them, or that has a second reading, is not turned into a rule: it goes to the manual review queue. The extractor does not interpret free language.",
    "",
    "Patterns are tried in the order listed and the first match wins, so the same text always produces the same expression. Every candidate has the status `candidate`, keeps the original sentence and its source location, and lists the evidence for its confidence score. Nothing is executed until a person approves it.",
    "",
    "| Pattern | Kind | Recognized text form | Produces | Example |",
    "|---|---|---|---|---|",
    rows,
    "| P15 | sequence | consecutive numbered steps of a procedure | `steps.<earlier step> == true` on the later step | step 1 \"Raise the purchase order\" then step 2 gives `steps.raisePurchaseOrder == true` |",
    "| P16 | threshold-approval | a table with a limit column and an approver column, one rule per row | `<field> <= <n>` (or the comparison the cell states); mode trigger; action require-approval | row \"Department head, Up to 50,000\" gives `<field> <= 50000` |",
    "",
    "A **constraint** rule must be true for a record to be valid. A **trigger** rule applies its action to a record when its expression is true. Numbers are compared as exact decimals. A literal with more than 15 significant digits is refused.",
    "",
    "The target field is resolved from the schema when the sentence names a field, or when a monetary amount, stock quantity or spending figure matches a field by name and entity. When nothing matches, a default identifier is used and the confidence score is lowered. Several equally good fields send the statement to the review queue.",
    "",
    "Confidence is the sum of listed evidence weights, limited to 0 to 1: 0.35 for matching a pattern, then 0.05 to 0.25 for each element found (comparison, amount, role, requirement wording, target field in the schema). The list of evidence is shown with every candidate.",
    "",
    `A rule is **critical** when its action is one of ${[...CRITICAL_ACTIONS].map((a) => `\`${a}\``).join(", ")}. A critical rule cannot be approved without an explicit acknowledgement, and an approved critical rule without one is reported as \`CRITICAL_RULE_NOT_ACKNOWLEDGED\` and is not executed.`,
    "",
    "Wording that the patterns do not read and that sends a statement to the queue: an exception or condition (`unless`, `except`, `however`, `subject to`), a negated approval (`do not require`), a hedge (`ideally`, `usually`), several numbers or several roles in a threshold, months and working days in a time limit, and a numeric condition that the matched pattern does not capture.",
  ].join("\n");
}
function table(kind: CodeKind, withSeverity: boolean): string {
  const entries = CODE_REGISTRY.filter((e) => e.kind === kind);
  const header = withSeverity ? "| Code | Severity | Phase | Owner | Condition |\n|---|---|---|---|---|" : "| Code | Phase | Owner | Meaning |\n|---|---|---|---|";
  const rows = entries.map((e) => {
    const meaning = MEANINGS[`${e.code}|${e.kind}`];
    if (!meaning) throw new Error(`no meaning for ${e.code}|${e.kind}`);
    return withSeverity
      ? `| \`${e.code}\` | ${e.severity ?? ""} | ${e.phase} | ${e.owner} | ${meaning} |`
      : `| \`${e.code}\` | ${e.phase} | ${e.owner} | ${meaning} |`;
  });
  return `${header}\n${rows.join("\n")}`;
}

const doc = `# WeaveSpec reference

WeaveSpec is the canonical, versioned description of an application. Every module reads and writes application structure only through a WeaveSpec document. This file is generated by \`npm run gen:docs\` (\`scripts/gen-weavespec-doc.ts\`), and the code tables below are produced from the Code_Registry, so they cannot drift from the code.

## Version policy

- Current \`specVersion\`: **1.0.0**. Lowest supported: **0.9.0**.
- \`specVersion\` is a string in \`MAJOR.MINOR.PATCH\` form with non-negative integers and no leading zeros.
- Bump MAJOR for a change that can make a previously valid document invalid (renaming or removing a required field, changing a field type, removing an element kind). Bump MINOR for an additive, backward-compatible change. Bump PATCH for clarifications with no schema effect.
- A version above the current one is rejected with \`UNSUPPORTED_NEWER_VERSION\`. A version below the lowest supported one is rejected with \`UNSUPPORTED_OLDER_VERSION\`. A version between them is migrated.

## Load pipeline

1. Parse JSON (\`INVALID_JSON\`).
2. Check that the value is an object with a \`specVersion\` (\`SCHEMA_VIOLATION\`) in semantic-version form (\`INVALID_SPEC_VERSION\`).
3. Compare with the current version, then migrate older supported versions (\`MIGRATION_FAILED\`).
4. Validate with the Zod schema (\`SCHEMA_VIOLATION\`, one issue per failure; referential checks are skipped).
5. Run the referential and semantic checks. Any \`error\` issue rejects the document. Warnings and info issues are returned with the document.

## Document elements

Every element has an \`id\` of 1 to 128 characters, unique across all element types in the document.

| Top-level field | Element fields |
|---|---|
| \`specVersion\` | string, MAJOR.MINOR.PATCH |
| \`workspaceMeta\` | \`id\`, \`name\` |
| \`importedDocuments\` | \`id\`, \`fileName\`, \`fileType\` (xlsx, pdf, docx, csv, json, txt, md), \`byteSize\`, \`contentHash\` (64 lowercase hex) |
| \`documentRevisions\` | \`id\`, \`importedDocumentId\`, \`contentHash\`, \`importedAt\` |
| \`entities\` | \`id\`, \`name\` (1 to 64), \`fields\`, \`sourceReferences\` (at most 20) |
| entity \`fields\` | \`id\`, \`name\`, \`fieldType\` (string, integer, decimal, boolean, date, datetime, enum, reference, currency), \`isPrimaryKey\`, optional \`foreignKey.entityId\`, optional \`enumValues\` (at most 50), \`sourceReferences\` |
| \`relationships\` | \`id\`, \`fromEntityId\`, \`toEntityId\`, \`cardinality\` (one-to-one, one-to-many, many-to-many), \`sourceReferences\` |
| \`businessRules\` | \`id\`, \`status\` (candidate, approved, rejected), \`expression\` (at most 2,000 characters), \`sourceReferences\`, \`manualAuthorship\` |
| \`roles\` | \`id\`, \`name\` |
| \`workflows\` | \`id\`, \`name\`, \`states\` (\`id\`, \`label\`, \`isInitial\`, \`isFinal\`), \`transitions\` (\`id\`, \`event\`, \`from\`, \`to\`, optional \`guard\`, \`priority\`, \`actions\` as \`name\` and \`params\`, optional \`label\`) |
| \`formDefinitions\` | \`id\`, \`entityId\`, \`inputs\` (\`fieldId\`, \`order\`) |
| \`tableDefinitions\` | \`id\`, \`entityId\`, \`columns\` (\`fieldId\`, \`visible\`, \`order\`) |
| \`dashboardDefinitions\` | \`id\`, \`entityId\`, \`widgets\` (\`id\`, \`kind\` recordCount or chart, \`entityId\`) |
| \`applicationVersions\` | \`id\`, \`versionNumber\`, \`timestamp\`, \`changeSummary\` (1 to 500), \`contentHash\` |
| \`simulationScenarios\` | \`id\`, \`workflowId\`, \`initialRecords\`, \`events\` (1 to 1,000), \`assertions\` (at most 100) |
| \`auditEvents\` | \`id\`, \`timestamp\`, \`actor\`, \`actionCode\`, \`subjectId\`, optional \`sourceSpecVersion\`, optional \`targetSpecVersion\` |

The two optional audit fields are an additive deviation from the original design table. They let the \`SPEC_MIGRATED\` event record both versions.

## Canonical serialization

Object keys are sorted in UTF-16 code-unit order at every depth. Array order is preserved. Properties with no value are omitted. The text is UTF-8 without a byte-order mark, indented with two spaces, uses \`\\n\` line endings and ends with exactly one newline. Content hashes are SHA-256 over the UTF-8 bytes of that text, written as 64 lowercase hexadecimal characters.

## Migrations

The registry holds ordered steps. A step migrates every version v with \`from <= v < to\`. The migrator never mutates its input, appends exactly one \`SPEC_MIGRATED\` audit event when at least one step ran, and returns no document on failure.

**0.9.0 to 1.0.0**

- Each business rule's \`enabled\` flag becomes \`status\`: \`true\` becomes \`approved\`, \`false\` becomes \`rejected\`. Rationale: an enabled rule was already in force, and a disabled rule was turned off by a person. No 0.9.0 document can tell "never reviewed" from "turned off", so the migration treats disabled rules as rejected instead of silently proposing them as candidates.
- Each transition without \`priority\` gets \`priority\` 0.
- \`specVersion\` becomes \`1.0.0\`.

## Expression Language

Safe, declarative, deterministic. Expression text is parsed into an AST and evaluated by a tree walk. It is never passed to any dynamic code mechanism.

\`\`\`text
expr        = or_expr ;
or_expr     = and_expr , { "or" , and_expr } ;
and_expr    = not_expr , { "and" , not_expr } ;
not_expr    = { "not" } , eq_expr ;
eq_expr     = rel_expr , [ ("==" | "!=") , rel_expr ] ;
rel_expr    = add_expr , [ ("<" | "<=" | ">" | ">=" | "in") , add_expr ] ;
add_expr    = mul_expr , { ("+" | "-") , mul_expr } ;
mul_expr    = unary_expr , { ("*" | "/" | "%") , unary_expr } ;
unary_expr  = { "-" } , primary ;
primary     = literal | field_ref | call | list_lit | "(" , expr , ")" ;
literal     = string_lit | number_lit | "true" | "false" | "null" | date_lit ;
string_lit  = '"' , { char | escape } , '"' ;
number_lit  = digit , { digit } , [ "." , digit , { digit } ] ;
date_lit    = "@" , YYYY , "-" , MM , "-" , DD ;
field_ref   = identifier , [ "." , identifier ] ;
identifier  = ( letter | "_" ) , { letter | digit | "_" } ;
list_lit    = "[" , [ expr , { "," , expr } ] , "]" ;
call        = identifier , "(" , [ expr , { "," , expr } ] , ")" ;
\`\`\`

Precedence from highest to lowest: parentheses; unary \`-\`; \`*\` \`/\` \`%\`; \`+\` \`-\`; \`<\` \`<=\` \`>\` \`>=\` \`in\`; \`==\` \`!=\`; \`not\`; \`and\`; \`or\`. Binary operators of equal precedence are left-associative. Comparison operators do not chain. Repeated unary \`-\` and \`not\` are allowed so every printed AST re-parses.

Limits: 2,000 characters of text, 1,000 characters per string literal, AST depth 32 (root is 1), 10,000 evaluation steps. Syntactic nesting is also capped at 256 levels so deeply parenthesized input cannot exhaust the parser's stack.

Evaluation: depth first, left to right, with no short-circuiting, so the first failing node in that order is the reported error. \`and\` and \`or\` therefore evaluate both operands. \`==\` and \`!=\` accept any types. Ordering needs two numbers, two strings or two dates. \`in\` needs a list literal on the right. A list is not a value elsewhere. Dates are tagged values, never native Date objects.

Workflow guards see this data context: \`now\` (supplied), \`state\` (current state id) and \`event.name\` plus any \`event.<field>\` carried by the event.

Built-in functions (closed, pure): ${BUILTIN_NAMES.map((n) => `\`${n}\``).join(", ")}.

## Approved_Action catalog

| Action | Parameters | Effect |
|---|---|---|
| \`setField\` | \`entityId\`, \`recordId\`, \`field\`, \`value\` | Sets a field on an existing record. Fails if the record is missing. |
| \`createRecord\` | \`entityId\`, \`recordId\`, \`initialFields\` | Appends a record. Fails if the record id already exists. |
| \`appendAuditEvent\` | \`actionCode\`, \`subjectId\` | Appends \`{ timestamp: now, actor: "workflow", actionCode, subjectId }\` to the reserved \`__auditEvents\` list. |
| \`notify\` | \`role\`, \`message\` | Appends an in-app message for a role to the reserved \`__notifications\` list. Nothing is sent outside the application. |
| \`assignRole\` | \`role\` | Appends \`{ at: now, role }\` to the reserved \`__assignments\` list. |
| \`subtractField\` | \`entityId\`, \`recordId\`, \`field\`, \`amount\` | Subtracts an exact decimal amount from a numeric field. Fails if the record is missing, a value is not a number, the amount is negative or the result would be below zero. |

WeaveFlow (Phase 05) binds a few parameter tokens before a step runs, by whole-string match only: \`$record\` is the workflow's record, \`$lookup\` is the record of \`entityId\` that the workflow's record links to through a foreign key, \`$new\` is a fresh deterministic record id, and \`$record.<Field>\` is a field value of the workflow's record. Nothing else in a parameter is interpreted.

WeaveFlow guards and the rules a transition names are evaluated with exact decimals against: the fields of the workflow's record under their identifiers, \`now\`, \`state\`, \`event.<field>\`, \`approvals.<role>\` (true once that role approved), \`actor.role\` (the acting role) and \`<entity>.<field>\` for each record linked through a foreign key.

The catalog is exactly: ${APPROVED_ACTION_NAMES.map((n) => `\`${n}\``).join(", ")}. A name outside it is \`UNKNOWN_ACTION\`. A catalogued action with bad parameters is \`ACTION_FAILED\`.

## Application configuration (Phase 06)

Every addition is optional, so a document without them serializes as before. A model with none of them still generates an application: pages, forms, tables and a dashboard are derived from the entities, fields and workflows.

- \`appConfig\`: \`name\`, \`tagline\`, \`logoText\`, \`accent\` (indigo, teal, rose, amber or slate), \`density\`, \`navigation\` (sidebar or top) and \`pages\`.
- A page has a \`kind\` (\`dashboard\`, \`records\`, \`approvals\`, \`activity\` or \`reports\`), a title of 1 to 60 characters, and optionally an entity, a form, a table, a dashboard, a layout (table or cards), a column count, whether it is in the navigation, and the roles that see it.
- Form inputs may carry a \`label\`, \`help\` text and \`hidden\`; a form may carry a title and a submit label. Table columns may carry a \`label\`; a table may carry \`pageSize\` (5 to 100), \`sortFieldId\` and \`sortDirection\`.
- Dashboard widgets: \`recordCount\`, \`chart\`, \`statusDistribution\`, \`pending\`, \`turnaround\`, \`completion\`, \`groupedTotal\`, \`timeSeries\`, \`lowStock\`, \`dueDates\` and \`recent\`, with optional \`title\`, \`fieldId\`, \`groupFieldId\`, \`dateFieldId\`, \`aggregate\`, \`threshold\`, \`days\` and \`workflowId\`.
- A role may carry \`access\`: a preset (\`administrator\`, \`manager\`, \`staff\`, \`reviewer\`, \`viewer\`) or \`custom\` with the actions (read, create, update, delete) allowed per entity and whether reports may be opened. Access is a local simulation, not authentication: nothing proves who is acting.

## Rule-pattern grammar
${ruleGrammar()}
## Codes

Validation_Issue codes carry a severity. Syntax, evaluation, workflow rejection, storage, package and audit codes are listed separately.

### Validation_Issue codes

${table("validation", true)}

### Syntax_Error codes

${table("syntax", false)}

### Evaluation_Error codes

${table("evaluation", false)}

### Workflow rejection codes

${table("workflowRejection", false)}

### Storage_Error codes

${table("storage", false)}

### Package codes

${table("package", true)}

### Audit_Event action codes

${table("audit", false)}
`;

writeFileSync(path.join(root, "docs", "WEAVESPEC.md"), doc, "utf8");
console.log(`Wrote docs/WEAVESPEC.md (${CODE_REGISTRY.length} registry entries)`);
