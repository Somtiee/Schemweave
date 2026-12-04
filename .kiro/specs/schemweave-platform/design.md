# Design Document: SCHEMWEAVE Platform (Foundation Phase)

## Overview

SCHEMWEAVE is a single Next.js (App Router) TypeScript application that, in its foundation phase, delivers four things end to end and stubs the rest honestly:

1. **WeaveSpec** — the canonical, versioned, Zod-validated intermediate representation, with a parser, serializer, migrator and validator (Requirements 1–4).
2. **The safe Expression Language** — parser, evaluator and printer, used by Guards, Business_Rules and (later) computed Fields (Requirements 5–6).
3. **The Local_Store** — a Dexie/IndexedDB persistence layer with transactional writes, draft/published/simulation separation and typed errors (Requirements 8, 10).
4. **The App_Shell** — a themeable, responsive, accessible Next.js shell with all 22 routes, honest placeholder pages driven by a generated Status_Registry, and a minimal but functional WeavePort/data-management page (Requirements 9, 11–13, 25, 27–38).

A deterministic **Workflow_Interpreter** and the **WeaveGuard**/**WeaveFusion** interfaces are also built in the foundation phase (they are pure, testable core logic required by Requirement 17 criteria tagged `[Foundation]`), but the visual workflow builder, document import pipeline, schema inference, rule extraction, simulation lab, analytics, publication UI and the five example applications are **Later** — each is represented by a named, honestly-labeled placeholder route and, where the requirement is tagged `[Foundation]` for the underlying service logic only (e.g. Requirement 25 criterion 12), by service functions with no dedicated UI beyond a minimal page.

Everything the product does is deterministic and local. There is no runtime call to Kiro, to a paid AI service or to any server other than the one serving the App_Shell's own static assets. Cloud_Sync is specified but **absent from the dependency tree and the running code** in this phase (Requirement 27.7, Requirement 9.2).

### Foundation vs. Later at a glance

| Area | Foundation delivers | Later delivers |
|---|---|---|
| WeaveSpec (Req 1–4) | Full schema, validator, serializer, migrator, one real migration step | — (complete in Foundation) |
| Expression Language (Req 5–6) | Full parser, evaluator, printer | — (complete in Foundation) |
| Workflow_Interpreter (Req 17) | Full deterministic engine, 3 Approved_Actions | Visual builder (React Flow canvas wiring to Draft_Configuration) |
| Local_Store (Req 8, 10) | Full schema, repositories, transactions, typed errors | — (complete in Foundation) |
| WeavePort (Req 25) | Export/import service functions + minimal `/port` and `/data` pages | Richer UX |
| App_Shell (Req 9, 11–13) | All 22 routes, nav, theming, a11y, placeholders, Status_Registry | Rich content on `/demo`, `/features`, `/docs` |
| WeaveFusion (Req 14) | Importer interface + contract test with a fake importer | Real ExcelJS/PDF.js/Mammoth/Papa Parse importers |
| WeaveSchema (Req 15) | — | Inference, schema designer |
| WeaveSync (Req 20) | Content-hash computation (5.5/20.5 shared primitive) | Diffing, candidate changes, version history UI |
| WeaveInsights (Req 21) | — | Analytics |
| WeaveDeploy (Req 22) | — | Publication UI (storage primitives reused from Req 10) |
| WeaveTrace (Req 23) | Source_Reference field on WeaveSpec elements | Trace viewer UI |
| WeaveGuard (Req 24) | Analyzer interface + reachability/dead-end/nondeterminism checks as pure functions | Full UI wiring into publish flow |
| WeaveStudio (Req 18), WeaveLab (Req 19) | — | Generation, simulation |
| Semantic_Extension (Req 36) | — | Entire capability |
| Example Applications (Req 26) | Plan recorded in docs + fixture-scan tooling | Actual five applications |

This table is the human-readable twin of `docs/FEATURE_MATRIX.md` (Requirement 34), which is the machine-checked source of truth.

## Architecture

### Process and runtime shape

SCHEMWEAVE is one npm package, one Next.js build, deployed to Vercel with no custom server (Requirement 27.1, 27.8). Everything executes either at Next.js build/server-render time (for static/document shell concerns such as CSP headers) or inside the user's browser (for all WeaveSpec, Expression, Workflow, and Dexie logic). No part of the foundation phase requires a database server, a queue, or an external API.

```mermaid
graph TB
    subgraph Browser
        UI[App Shell - Next.js App Router]
        Core[src/core: weavespec, expression, workflow, registry, guard, port, fusion]
        Storage[src/storage: Dexie repositories]
        IDB[(IndexedDB)]
        UI --> Core
        UI --> Storage
        Storage --> IDB
        Core -. pure functions, no IO .-> UI
    end
    subgraph Vercel Edge-Node
        Proxy[proxy.ts: CSP nonce, security headers]
        RSC[Server Components: static shell markup only]
    end
    Browser -- HTTPS GET (first load, navigation) --> Proxy --> RSC --> UI
    Dev[Kiro / Developer] -. edits source, runs scripts .-> Repo[(Git repository)]
    Repo -. npm run build .-> Vercel-Edge-Node
```

Kiro is a development-time agent only. The dashed arrow shows that Kiro edits the repository and runs local scripts; it has no edge in the runtime graph, matching Requirement 32.4 and Requirement 27.9.

### Layered core architecture

```mermaid
graph LR
    A[WeaveSpec core\nsrc/core/weavespec] --> B[Expression Language\nsrc/core/expression]
    A --> C[Workflow Interpreter\nsrc/core/workflow]
    C --> B
    A --> D[WeaveGuard analyzers\nsrc/core/guard]
    D --> B
    D --> C
    A --> E[WeavePort\nsrc/core/port]
    F[WeaveFusion interface\nsrc/core/fusion] --> A
    G[Code Registry\nsrc/core/registry] --> A
    G --> B
    G --> C
    G --> D
    G --> E
    H[Storage repositories\nsrc/storage] --> A
    H --> G
    I[App Shell\nsrc/app, src/components] --> H
    I --> A
    I --> B
    I --> C
```

`src/core/**` and `src/storage/**`'s pure logic have no dependency on React, Next.js or browser globals except where storage necessarily touches `indexedDB` (confined to `src/storage/db.ts` and repository files, not the `weavespec`/`expression`/`workflow`/`registry`/`guard`/`port`/`fusion` directories named in Requirement 28.8–28.9). This one-directional layering is what makes `src/core/**` independently unit- and property-testable in Node with no DOM.

### Repository layout

```
D:\SCHEMWEAVE
├── src/
│   ├── core/
│   │   ├── weavespec/        # schema.ts, validate.ts, serialize.ts, migrate.ts, ids.ts, hash.ts
│   │   ├── expression/       # lexer.ts, parser.ts, ast.ts, evaluator.ts, printer.ts
│   │   ├── workflow/         # interpreter.ts, actions.ts, types.ts
│   │   ├── registry/         # codes.ts, covers.ts
│   │   ├── guard/            # analyzers.ts, types.ts
│   │   ├── port/             # export.ts, import.ts, envelope.ts
│   │   └── fusion/           # importer.ts (interface + shared types), fakeImporter.ts (test-only)
│   ├── storage/              # db.ts, repositories/*.ts, errors.ts
│   ├── modules/              # one folder per module, metadata.ts only (name, routes, requirementIds)
│   │   ├── weave-fusion/ weave-schema/ weave-flow/ weave-studio/ weave-lab/
│   │   └── weave-sync/ weave-insights/ weave-deploy/ weave-trace/ weave-guard/ weave-port/
│   ├── app/                  # Next.js App Router routes (see Components section)
│   ├── components/
│   │   ├── ui/                # shadcn/ui-style primitives (Button, Card, Badge, Dialog, ...)
│   │   ├── shell/              # Nav, MobileNav, ThemeToggle, StorageIndicator, PlaceholderPage
│   │   └── shared/             # StatusBadge, NotAvailableControl, EmptyState
│   ├── lib/                   # status-registry.generated.ts, utils.ts (cn helper), result.ts
│   └── proxy.ts               # CSP nonce + security headers
├── scripts/                   # gen-status-registry.ts, check-feature-matrix.ts, check-kiro-usage.ts,
│                               # check-fixtures.ts, check-secrets.ts, bench.ts
├── fixtures/                  # synthetic-only fixtures + synthetic-allowlist.json
├── tests/
│   ├── core/ storage/ ui/     # Vitest projects (see Testing Strategy)
│   └── e2e/                   # Playwright specs
├── docs/                      # 14 planning documents (Requirement 33)
└── .kiro/
    ├── steering/ specs/ hooks/
```

`src/core/weavespec`, `src/core/expression` and `src/core/workflow` are exactly the three directories named in Requirement 28.8/28.9/31.1 ("WeaveSpec core", "expression language", "workflow interpreter"). `src/core/registry`, `src/core/guard`, `src/core/port` and `src/core/fusion` are additional pure-logic directories held to the same import restriction for consistency, even though Requirement 28.9 only names the first three; this is a deliberate stricter-than-required choice (rationale: keeping all of `src/core/**` React/Next/browser-free avoids accidental coupling and keeps the whole core testable in a single Node Vitest project).

**ESLint enforcement** (Requirement 28.9, 28.12): an `overrides` block scoped to `src/core/**/*.ts` sets:
```js
"no-restricted-imports": ["error", { patterns: ["react", "react-dom", "next", "next/*"] }],
"no-restricted-globals": ["error", "window", "document", "navigator", "localStorage", "indexedDB"]
```
This block is layered on top of `eslint-config-next`'s base config, which applies everywhere else. A fixture test (`tests/core/lint-boundary.test.ts`) additionally greps `src/core/**/*.ts` for the five forbidden globals and the four forbidden import roots as a redundant, fast, CI-independent check that does not depend on ESLint configuration staying correct.

**Hashing**: all SHA-256 content hashing (Document_Revision hashes, canonical-JSON hashes for Published_Version/Application_Version/WeavePort_Package) uses `globalThis.crypto.subtle.digest('SHA-256', bytes)`. This API exists in both the browser and in Node ≥ 19 (`globalThis.crypto` is populated by Node's WebCrypto) without a polyfill, keeping `src/core/weavespec/hash.ts` dependency-free and usable in Vitest's Node environment. The function is declared `async` everywhere a hash is computed; this is a deliberate, documented change from a hypothetical sync hash, and every function in `src/core/weavespec` that produces a Content_Hash (serialize-with-hash, migrate, port export) is async. A single `toHex(buffer: ArrayBuffer): string` helper lower-cases and zero-pads each byte to produce the 64-lowercase-hex-character form required throughout.

## Components and Interfaces

### WeaveSpec Core (`src/core/weavespec`)

**`specVersion` policy.** Current version: `1.0.0`. Rule for bumping it (documented in `docs/WEAVESPEC.md` per Requirement 33.2):
- **MAJOR**: a shape change that can make a previously-valid document invalid (renaming/removing a required field, changing a field's type, removing an element kind).
- **MINOR**: an additive, backward-compatible change (new optional field, new element kind, new enum member accepted by old readers as an opaque string).
- **PATCH**: documentation/clarification changes with no schema effect (should not occur in practice, reserved for completeness).

Lowest supported version: `0.9.0`. The migration registry (`src/core/weavespec/migrate.ts`) holds an ordered list of `{ from: string; to: string; migrate: (doc: unknown) => unknown }` steps. Exactly one step exists in the foundation phase:

**Migration step `0.9.0 → 1.0.0`** — the only exercised, tested migration:
- `0.9.0` shape: each Business_Rule had `enabled: boolean` instead of `status: 'candidate' | 'approved' | 'rejected'`, and `workflows[].transitions[]` had no `priority` field.
- Migration: for every rule, `status = enabled ? 'approved' : 'rejected'` (an `enabled: true` rule was already in force; `enabled: false` meant a human had turned it off, which is the closest existing semantic to `rejected` — this mapping is recorded in `docs/WEAVESPEC.md` with the rationale that no `0.9.0` document can distinguish "never reviewed" from "turned off," so the migration conservatively treats disabled rules as rejected rather than silently candidate). For every transition, `priority = 0` if absent. Bumps `specVersion` to `1.0.0`.

**Load pipeline** (`src/core/weavespec/load.ts`, used by the parser, the Local_Store and WeavePort import), resolving the ordering implied jointly by Requirement 2 criterion 10, Requirement 3, and Requirement 4:

```mermaid
flowchart TD
    Start([text: string]) --> P{Valid JSON?}
    P -- no --> E1[INVALID_JSON\nerror, no document]
    P -- yes --> V0{Has string specVersion\nin semver format?}
    V0 -- no --> E2[INVALID_SPEC_VERSION\nerror, no document]
    V0 -- yes --> Cmp{Compare to current specVersion}
    Cmp -- lower, below lowest supported --> E3[UNSUPPORTED_OLDER_VERSION\nerror, no document]
    Cmp -- higher --> E4[UNSUPPORTED_NEWER_VERSION\nerror, no document]
    Cmp -- lower, supported --> Mig[Apply migration steps in order]
    Mig -- step throws --> E5[MIGRATION_FAILED\nerror, no document]
    Mig -- success --> Schema
    Cmp -- equal --> Schema{Zod schema valid?}
    Schema -- no --> E6["SCHEMA_VIOLATION (one issue per failure),\nerror, no document, referential checks skipped"]
    Schema -- yes --> Ref[Referential + semantic validation\nDUPLICATE_ID, DANGLING_REFERENCE,\nMISSING_PRIMARY_KEY, INVALID_INITIAL_STATE,\nINVALID_EXPRESSION, MISSING_PROVENANCE,\nUNKNOWN_ACTION, UNRESOLVED_SOURCE]
    Ref -- any error-severity issue --> E7[Reject: return issues, no document]
    Ref -- zero error-severity issues --> Ok[Return document + any warning/info issues]
```

This single ordering satisfies every criterion: JSON syntax is checked first (Req 3.2) since nothing else is possible without it; `specVersion` shape/compatibility is checked before migration (Req 4.2/4.6/4.7) because migration needs to know the source version; migration runs before Zod validation so a `1.0.0`-shaped document is what Zod ever sees; Zod schema validation short-circuits referential validation on failure (Req 2.10 — "SHALL not run the referential-integrity checks of criteria 2 to 8"); referential validation runs last and only on schema-valid documents (Req 2.2–2.8, 2.7, 23.7).

**Validator contract** (`src/core/weavespec/validate.ts`):
```ts
export interface ValidationIssue {
  code: string;            // from Code_Registry
  severity: 'error' | 'warning' | 'info';
  path: string;             // JSON Pointer-ish dotted/bracket path, e.g. "entities[2].fields[0].id"
  message: string;
}
export interface ValidationResult {
  valid: boolean;           // true iff zero issues with severity 'error'
  issues: ValidationIssue[]; // sorted: path (UTF-16 code-unit asc), then code asc, then message asc
}
export function validate(doc: WeaveSpecDocument): ValidationResult;
```
`validate()` assumes its input already passed the Zod schema (callers run schema parsing first); it performs only the referential/semantic checks (Req 2.2–2.8, 23.7) and is a pure function of its input, guaranteeing Req 2.9 (identical input → identical, identically-ordered output) by construction: every check function returns an array in a fixed deterministic order (by iterating `doc` arrays in document order), and a single final `sort()` by `(path, code, message)` makes the combined result order-independent of which check ran first.

**Parser / Serializer contract** (`src/core/weavespec/{parse,serialize}.ts`):
```ts
export interface ParseResult {
  document: WeaveSpecDocument | null;
  issues: ValidationIssue[];
}
export function parseWeaveSpec(text: string): ParseResult;              // runs the full load pipeline
export function serializeWeaveSpec(doc: WeaveSpecDocument): string;     // canonical JSON text, see below
export async function hashWeaveSpec(doc: WeaveSpecDocument): Promise<string>; // sha256(utf8(serializeWeaveSpec(doc)))
```

**Canonical serialization algorithm** (Requirement 3.3, 3.5, 3.7):
1. Walk the document recursively. For every plain object, collect `Object.keys`, drop keys whose value is `undefined` (optional-property omission), sort the remaining keys by ascending UTF-16 code-unit order (`keys.sort()` — JS's default string sort is exactly UTF-16 code-unit order), and rebuild the object with keys in that order.
2. Arrays are walked in place; element order is preserved (array order is semantic, Req 3.3).
3. The reordered tree is passed to `JSON.stringify(tree, null, 2)` to get two-space indentation.
4. `\r\n` (if any came from a source string value is untouched — only structural JSON text uses `\n`) line endings in the structural output are already `\n` because `JSON.stringify` always emits `\n`; no further normalization is needed there.
5. The result is encoded as UTF-8 with no BOM (`Buffer.from(text, 'utf8')` / `TextEncoder` never emit a BOM) and exactly one trailing `\n` is appended (`text.replace(/\n*$/, '\n')`).

Because step 1 is a pure function of the parsed value (not of the original text's key order or whitespace), two JSON texts that parse to the same value always serialize identically — this is precisely the canonical-form property (Req 3.7) and is what makes the round-trip (3.4) and idempotence (3.5) properties hold: `serialize` depends only on the `WeaveSpecDocument` value, and `parse ∘ serialize` is the identity on valid documents by construction (Zod `.parse` does not invent or drop fields beyond optional-omission, which the canonicalizer already mirrors).

**Identifier rule** (Requirement 1.3): `src/core/weavespec/ids.ts` exports `isValidId(s: string): boolean` (`/^.{1,128}$/s.test(s)` after confirming non-empty) and `assertUniqueIds(doc)` used inside `validate()` to produce `DUPLICATE_ID`. IDs are plain opaque strings generated with `crypto.randomUUID()` by default; the schema does not require UUID *shape*, only the 1–128-character non-empty constraint, so imported/migrated documents with human-chosen ids remain valid.

### Expression Language (`src/core/expression`)

**Grammar** (EBNF, documented verbatim in `docs/WEAVESPEC.md`):
```
expr        = or_expr ;
or_expr     = and_expr , { "or" , and_expr } ;
and_expr    = not_expr , { "and" , not_expr } ;
not_expr    = { "not" } , eq_expr ;
eq_expr     = rel_expr , [ ("==" | "!=") , rel_expr ] ;
rel_expr    = add_expr , [ ("<" | "<=" | ">" | ">=" | "in") , add_expr ] ;
add_expr    = mul_expr , { ("+" | "-") , mul_expr } ;
mul_expr    = unary_expr , { ("*" | "/" | "%") , unary_expr } ;
unary_expr  = [ "-" ] , primary ;
primary     = literal | field_ref | call | list_lit | "(" , expr , ")" ;
literal     = string_lit | number_lit | "true" | "false" | "null" | date_lit ;
string_lit  = '"' , { any_char_except_quote_or_escape | escape } , '"' ;        (* ≤ 1000 chars *)
number_lit  = digit , { digit } , [ "." , digit , { digit } ] ;
date_lit    = "@" , YYYY , "-" , MM , "-" , DD ;
field_ref   = identifier , [ "." , identifier ] ;
identifier  = ( letter | "_" ) , { letter | digit | "_" } ;                      (* 1-64 chars *)
list_lit    = "[" , [ expr , { "," , expr } ] , "]" ;
call        = identifier , "(" , [ expr , { "," , expr } ] , ")" ;
```
`eq_expr` and `rel_expr` are written non-left-recursive (single optional operator) to keep comparisons non-chaining (`a == b == c` is a syntax error, matching "no statement separator / unknown shape" rejection and keeping the grammar simple); `add_expr`/`mul_expr`/`or_expr`/`and_expr` are left-associative via the repetition (`{ ... }`) form, matching Requirement 5.10's left-associativity rule for equal-precedence binary operators.

**Precedence table** implemented in the Pratt-style recursive-descent parser (`parser.ts`), highest to lowest, exactly mirroring Requirement 5.10: parentheses; unary `-`; `*, /, %`; `+, -`; `<, <=, >, >=, in`; `==, !=`; `not`; `and`; `or`.

**AST** (`src/core/expression/ast.ts`), a discriminated union:
```ts
export type Expr =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' }
  | { kind: 'date'; iso: string }                       // "YYYY-MM-DD"
  | { kind: 'field'; name: string; qualifier?: string }  // a.b -> qualifier: 'a', name: 'b'
  | { kind: 'unary'; op: '-' | 'not'; operand: Expr }
  | { kind: 'binary'; op: BinOp; left: Expr; right: Expr }
  | { kind: 'list'; items: Expr[] }
  | { kind: 'call'; name: BuiltinName; args: Expr[] };
export type BinOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'and' | 'or' | '+' | '-' | '*' | '/' | '%' | 'in';
```
Date values flow through evaluation as a tagged runtime value `{ kind: 'date'; iso: string }` (never a native `Date`), so determinism and equality comparisons never depend on timezone or `Date` mutation.

**Built-in function catalog** — a closed, pure, side-effect-free set, each entry `{ name, arity, argTypes, returnType, impl }`:

| Name | Signature | Behavior |
|---|---|---|
| `abs(n: number)` | `number` | absolute value |
| `round(n: number)` | `number` | round half away from zero |
| `floor(n: number)` | `number` | `Math.floor` |
| `ceil(n: number)` | `number` | `Math.ceil` |
| `min(a: number, b: number)` | `number` | lesser of two |
| `max(a: number, b: number)` | `number` | greater of two |
| `len(s: string)` | `number` | UTF-16 code-unit length of a string |
| `lower(s: string)` | `string` | lowercase |
| `upper(s: string)` | `string` | uppercase |
| `trim(s: string)` | `string` | strip leading/trailing whitespace |
| `contains(s: string, sub: string)` | `boolean` | substring test |
| `startsWith(s: string, prefix: string)` | `boolean` | prefix test |
| `endsWith(s: string, suffix: string)` | `boolean` | suffix test |
| `isEmpty(s: string)` | `boolean` | `s.length === 0` |
| `coalesce(a: any, b: any)` | type of whichever is returned | `a` unless `a` is `null`, else `b`; `a` and `b` must share one of the five value types or be `null` |
| `daysBetween(a: date, b: date)` | `number` | whole days from `a` to `b`, may be negative |
| `addDays(d: date, n: number)` | `date` | `d` shifted by integer `n` days |
| `year(d: date)` / `month(d: date)` / `day(d: date)` | `number` | calendar components |

Each built-in validates argument count and type at call time; a type mismatch (wrong arity included, since arity mismatch is a kind of "argument of a type it does not accept" — no argument supplied has no type) returns `TYPE_MISMATCH`, never a silent coercion.

**Parser errors**: `SYNTAX_ERROR` (unknown function name, assignment `=`, statement separators `;`/`,` outside a call/list, a property chain of more than two identifiers, a reference to a global identifier such as `globalThis`/`window`/`this`, the literal names `__proto__`/`constructor`/`prototype` anywhere an identifier is expected, unterminated strings, invalid date literals, unconsumed trailing tokens, or empty/whitespace-only input) all carry `{ line, column }` of the first offending token, computed by the lexer tracking `\n` counts and column resets. `LIMIT_EXCEEDED` covers three independent limits, each with its own message naming which limit fired: input length > 2000 chars (checked before lexing), string literal length > 1000 chars (checked while lexing a string token), and AST depth > 32 (checked after parsing, by a `depth(node)` walker where a leaf has depth 1 and a node's depth is `1 + max(childDepths)`).

**Evaluator contract** (`src/core/expression/evaluator.ts`):
```ts
export type Value = string | number | boolean | null | { kind: 'date'; iso: string };
export interface DataContext { now: Value; [field: string]: Value | Record<string, Value> }
export type EvalOutcome =
  | { ok: true; value: Value }
  | { ok: false; code: 'STEP_LIMIT_EXCEEDED' | 'TYPE_MISMATCH' | 'UNKNOWN_FIELD' | 'DIVISION_BY_ZERO'; message: string; path: string };
export function evaluate(ast: Expr, ctx: DataContext): EvalOutcome;
```
Evaluation is a recursive, depth-first, left-to-right tree walk carrying a mutable step counter (incremented once per node visited, each `evaluate(node)` call counts as one step regardless of node kind); exceeding 10,000 steps aborts immediately with `STEP_LIMIT_EXCEEDED` and no partial value (Req 6.4). Left-to-right, depth-first evaluation order plus "return the first error encountered" (rather than collecting all errors) is what gives Req 6.1's "first failing AST node in left-to-right, depth-first order" guarantee for free: each binary node evaluates its left child fully (and returns immediately on error) before evaluating its right child. `now` is read only from `ctx.now`, never from `Date.now()` (Req 6.3); a field reference whose name is absent from `ctx` (including `now` itself if the caller omits it) yields `UNKNOWN_FIELD` — presence with value `null` is distinguished with `Object.prototype.hasOwnProperty.call`, not a truthiness check (Req 6.6). `ctx` is never mutated (Req 6.2); the evaluator holds no reference to `Date`, `Math.random`, `fetch`, `localStorage` or `indexedDB`.

**Printer** (`src/core/expression/printer.ts`): a recursive `print(node, parentPrecedence)` that:
- renders binary nodes as `print(left, thisPrec) + " " + op + " " + print(right, thisPrec + (leftAssocTieBreak))`, wrapping a child in parentheses only when the child's own precedence is lower than required (i.e., lower than the parent's precedence, or — for the right operand of a left-associative operator — equal to it), which yields the "parentheses only where precedence requires" rule and is also exactly what makes the printer's own output re-parse to an equal AST (the round-trip property, Req 5.8): the printer never needs a parenthesis that the parser's precedence climbing would not already imply, and it always adds one where omitting it would change the parse.
- renders `not` with exactly one trailing space before its operand.
- renders strings double-quoted with `"`, `\` and control characters escaped.
- is a total function on any AST satisfying the grammar with depth ≤ 32 (the only ASTs the parser can ever produce), so equal ASTs (structurally `deepEqual`) always print to identical text — the printer contains no non-determinism (no object key iteration, no `Math.random`, no locale-dependent formatting).

**Fast-check AST generator** (used by the round-trip property test, Req 29.2 for 5.8): `arbitraryExpr(maxDepth)` is a recursive fast-check `fc.letrec`-based generator that, at each level, picks among literal/field/call/list leaves (weighted higher as `maxDepth` shrinks) and binary/unary nodes (recursing with `maxDepth - 1`), stopping unconditionally at depth 32 so every generated AST is parser-legal by construction; string literal values are generated from a restricted alphabet that excludes raw `"`, `\` and control characters (the printer's escaping is tested *separately* with a smaller, targeted unit test, not the main round-trip property, to keep the property's shrinking behavior simple) — this is documented as a deliberate scope narrowing of the round-trip property to "the printer's own escaping is correct" being a unit test, and "well-formed ASTs survive print→parse" being the property test. The property asserts `parse(print(ast)).ast` is `deepEqual` to `ast` for ≥ 100 generated ASTs per run.

No part of this module ever calls `eval`, `new Function(...)`, dynamic `import()` of a string built from user input, or any other dynamic-code path (Req 5.3); this is additionally enforced by the same `no-restricted-globals`/import lint rule applied to all of `src/core`, plus a grep-based test asserting the literal substrings `"eval("`, `"new Function"`, and `"Function("` do not appear in `src/core/expression/**`.

### Workflow Interpreter (`src/core/workflow`)

**Why a custom typed interpreter instead of XState** (Requirement 27.5 requires this comparison in `docs/ARCHITECTURE.md`; reproduced here because it is a core design decision):

| Criterion | Custom deterministic interpreter | XState v5 |
|---|---|---|
| Determinism/auditability of the action log (Req 17.3) | The interpreter is a hand-written pure function `step(doc, state, event, now) -> StepResult`; the exact shape of the action-log entry is ours to define field-by-field and guarantee stable, so asserting "no wall-clock timestamp or random value" is a direct, obvious property of the code we wrote. | XState's internal event/transition machinery is designed for running actors with effects (`invoke`, delayed `after`, spawned actors); producing an *equivalent* clean, serializable action log would mean wrapping/suppressing most of XState's own feature surface, fighting the library rather than using it. |
| Rollback semantics on action failure (Req 17.12) | We own the "snapshot current state + record data, run actions, commit or restore" loop, so rollback is a five-line `structuredClone` + try/catch, exactly matched to our `RecordStore` shape. | XState actions are typically fire-and-forget side effects on a machine `context`; there's no built-in transactional rollback of a failed action mid-transition, so we would still write the same rollback loop around it. |
| Serializability of WeaveSpec workflows as plain data (states/transitions/guards as WeaveSpec JSON) | Our interpreter reads `WeaveSpecDocument.workflows[]` directly — no translation layer, one source of truth. | XState machines are normally defined in code (`createMachine({...})`); mapping a WeaveSpec Workflow to an XState config and keeping the two in sync on every edit is extra, error-prone translation code. |
| Bundle size / dependency surface | Zero runtime dependency; the whole interpreter is a few hundred lines of plain TypeScript. | XState (`xstate` ~main package) adds a non-trivial dependency and a learning-curve surface for a feature set (hierarchical/parallel states, actors, invoked services) we do not use. |
| fast-check testability | A pure function `(doc, state, events) -> (state, log)` is the easiest possible shape to property-test: generate random workflows and event sequences, assert invariants. | Testable too, but through XState's `interpret`/actor API, which is stateful and effectful by design, making property tests about pure state transitions more awkward to write. |
| React Flow interop (for the *Later* visual builder) | Our Workflow's `states`/`transitions` already are the plain-object shape React Flow's nodes/edges naturally mirror; no interpreter-level coupling either way. | XState ships its own (good) visual-editor story (Stately), but adopting it would mean also adopting XState for the interpreter to keep one system, which this comparison advises against. |

**Decision: build the custom deterministic interpreter.** `xstate` is **not** a dependency (Requirement 27 does not require it; nothing in the requirements names XState). This rejects XState for the engine while leaving the door open to use XState (or Stately's visual tooling) purely as an *authoring convenience* in the Later visual builder, without ever feeding its runtime semantics into the shipped interpreter — that interop question is explicitly deferred and not decided now.

**Types** (`src/core/workflow/types.ts`):
```ts
export interface RecordStore { [entityId: string]: Record<string, Value>[] }  // in-memory, per-run
export interface WorkflowEvent { name: string }
export interface ActionLogEntry {
  eventName: string;
  sourceState: string;
  enabledTransitionIds: string[];       // every transition that was enabled, for diagnostics (Req 17.6)
  selectedTransitionId: string | null;  // null when rejected
  targetState: string | null;
  invokedActions: string[];             // in declared order, only on success
  guardErrors: { transitionId: string; code: string }[]; // Req 17.11
}
export type StepResult =
  | { accepted: true; state: string; store: RecordStore; log: ActionLogEntry }
  | { accepted: false; reasonCode: 'NO_ENABLED_TRANSITION' | 'UNKNOWN_ACTION' | 'ACTION_FAILED'; eventName: string; state: string; failedAction?: string; log: ActionLogEntry };
export function step(workflow: WorkflowDef, state: string, store: RecordStore, event: WorkflowEvent, now: DateValue): StepResult;
export function run(workflow: WorkflowDef, initialState: string, store: RecordStore, events: WorkflowEvent[], now: DateValue): { finalState: string; finalStore: RecordStore; log: ActionLogEntry[] };
```

**Step algorithm**:
```mermaid
flowchart TD
    S([step: state, event]) --> F[Find transitions whose source == state and event == event.name]
    F --> G{Evaluate each candidate's Guard\nno Guard = always true}
    G -- guard eval error --> GE[Record transitionId + error code\nin guardErrors; treat as not enabled]
    G -- guard true --> EN[Mark enabled]
    GE --> C{Any enabled?}
    EN --> C
    C -- none --> R1[reject: NO_ENABLED_TRANSITION\nstate & store unchanged]
    C -- one or more --> PR[Sort enabled by priority asc,\nthen by declared order for ties]
    PR --> PICK[Select first = lowest priority, first-declared on tie]
    PICK --> CHK{Every action in\nApproved_Action catalog?}
    CHK -- no --> R2[reject: UNKNOWN_ACTION\nno actions invoked, state & store unchanged]
    CHK -- yes --> SNAP[Snapshot store via structuredClone]
    SNAP --> ACT[Invoke actions in declared order\nagainst a mutable working copy]
    ACT -- action throws/fails --> ROLL[Restore snapshot;\nreject ACTION_FAILED + failed action name]
    ACT -- all succeed --> COMMIT[Commit working copy as new store;\nstate := transition.target]
    COMMIT --> LOG[Append log entry: event, source,\nenabled ids, selected id, target,\ninvoked actions, guard errors]
    R1 --> LOG2[Append log entry: no selection,\nguard errors if any]
    R2 --> LOG2
    ROLL --> LOG2
```

**Approved_Action catalog** (`src/core/workflow/actions.ts`), each a pure function over `(store, params, recordRef) -> store'` or a thrown `ActionError`:

| Action | Parameters | Effect |
|---|---|---|
| `setField` | `{ entityId: string; recordId: string; field: string; value: Value }` | Sets `field` on the record `recordId` of entity `entityId` in the working store; throws `ActionError('ACTION_FAILED', 'record not found')` if no such record exists. |
| `createRecord` | `{ entityId: string; recordId: string; initialFields: Record<string, Value> }` | Appends a new record with the given id and fields to `store[entityId]`; throws if `recordId` already exists in that entity's array. |
| `appendAuditEvent` | `{ actionCode: string; subjectId: string }` | Appends an `{ timestamp: now, actor: 'workflow', actionCode, subjectId }` entry to a reserved `store.__auditEvents` array; never throws (always succeeds) since it only appends. |

Each action's parameter object is itself validated with a small Zod schema in `actions.ts`; a parameter that fails that schema is treated the same as "action is absent from the catalog" is *not* correct — a known action with bad parameters is `ACTION_FAILED` (it is in the catalog, it just fails), whereas a name not in `{setField, createRecord, appendAuditEvent}` is `UNKNOWN_ACTION`. This distinction is load-bearing for Req 17.7 vs 17.12 and is called out explicitly in code comments and in `docs/WEAVESPEC.md`.

**Invariants as properties** (Req 17.8, 17.9 — restated precisely here, formalized in Correctness Properties below): for any Workflow and any event sequence, `run()`'s final state is always one of `workflow.states[].id` (never `undefined`, never a state not declared), and for any single rejected step, the returned `state`/`store` equal the input `state`/`store` by deep equality, and `invokedActions` in that step's log entry is empty.

### WeaveGuard analyzer interface (`src/core/guard`)

```ts
export interface Analyzer {
  name: string;
  analyze(doc: WeaveSpecDocument): ValidationIssue[];  // empty array when no problem found, never throws
}
export const analyzers: Analyzer[]; // empty in Foundation; reachability, deadEnd, nondeterministicTransition,
                                     // policyConflict, unsafeChange, analysisIncomplete are all added Later
export function runAnalyzers(doc: WeaveSpecDocument, registered: Analyzer[] = analyzers): ValidationIssue[];
```
Only Requirement 24 criterion 1 (the analyzer interface itself) is tagged `[Foundation]`; criteria 24.2–24.7 — `UNREACHABLE_STATE`, `DEAD_END_STATE`, `POLICY_CONFLICT`, `UNSAFE_CHANGE`, `NONDETERMINISTIC_TRANSITION` and `ANALYSIS_INCOMPLETE` — are all `[Later]`, and Requirement 29.10's explicit Foundation Code_Registry list omits every one of them. Foundation therefore ships **only the `Analyzer` interface and `runAnalyzers`**, with `analyzers` initialized to an empty array; no concrete analyzer logic is written yet, even though the shapes above (BFS reachability, zero-outgoing-transition detection, priority-group detection) are straightforward to add later against this same interface without any further architectural change. All six codes are recorded in the Code_Registry with `phase: 'Later'`.

A contract test (`tests/core/guard/analyzer-contract.test.ts`) defines a tiny fake analyzer and asserts `runAnalyzers` includes its output untouched and in order, verifying the interface itself (not just the three concrete analyzers) is honored.

### WeaveFusion importer interface (`src/core/fusion`)

```ts
export interface ExtractedItem {
  kind: 'table' | 'heading' | 'list' | 'keyValue' | 'paragraph';
  content: unknown;          // shape depends on kind, defined per Later importer
  sourceRef: SourceReference;
}
export interface ImportResult { items: ExtractedItem[]; issues: ValidationIssue[]; }
export interface Importer {
  supportedType: SupportedFileType;
  parse(bytes: Uint8Array, fileName: string): ImportResult;  // never throws; parse failures become issues
}
```
This interface is the only piece of WeaveFusion built in the foundation phase. `src/core/fusion/fakeImporter.ts` (test-only, not shipped in the production bundle — it lives under `tests/core/fusion/` instead, re-exported for the contract test) implements `Importer` by returning a fixed, deterministic `ImportResult` for any input, and a contract test asserts: equal input bytes produce equal (`deepEqual`) results across two calls, and a parse failure is surfaced as an `issues` entry with severity `error` rather than a thrown exception — establishing, ahead of time, the exact shape the real ExcelJS/PDF.js/Mammoth/Papa Parse-backed importers must satisfy when built in a later phase (Req 14.8).

### Code Registry (`src/core/registry`)

A single module is the source of truth for every code this specification defines, each entry typed:
```ts
export type CodeKind = 'validation' | 'syntax' | 'evaluation' | 'storage' | 'audit' | 'workflowRejection' | 'package';
export interface CodeEntry {
  code: string;
  kind: CodeKind;
  severity?: 'error' | 'warning' | 'info';   // present for 'validation' kind
  phase: 'Foundation' | 'Later';
  owner: string;                              // e.g. "Req 2.2" — the defining requirement/criterion
}
export const CODE_REGISTRY: readonly CodeEntry[];
export function covers(code: string): boolean; // true iff some test called markCovered(code) during this run
export function markCovered(code: string): void;
```

Full table (every code named anywhere in requirements.md, including codes that belong to a Later feature — Requirement 29.11 requires those to be *listed* even though they are not yet exercised):

| Code | Kind | Severity | Phase | Owner |
|---|---|---|---|---|
| `DUPLICATE_ID` | validation | error | Foundation | Req 2.2 |
| `DANGLING_REFERENCE` | validation | error | Foundation | Req 2.3 |
| `MISSING_PRIMARY_KEY` | validation | error | Foundation | Req 2.4 |
| `INVALID_INITIAL_STATE` | validation | error | Foundation | Req 2.5 |
| `INVALID_EXPRESSION` | validation | error | Foundation | Req 2.6 |
| `MISSING_PROVENANCE` | validation | warning | Foundation | Req 2.7 |
| `UNKNOWN_ACTION` | validation | error | Foundation | Req 2.8 |
| `SCHEMA_VIOLATION` | validation | error | Foundation | Req 2.10 |
| `INVALID_JSON` | validation | error | Foundation | Req 3.2 |
| `UNSUPPORTED_NEWER_VERSION` | validation | error | Foundation | Req 4.2 |
| `UNSUPPORTED_OLDER_VERSION` | validation | error | Foundation | Req 4.6 |
| `MIGRATION_FAILED` | validation | error | Foundation | Req 4.5 |
| `INVALID_SPEC_VERSION` | validation | error | Foundation | Req 4.7 |
| `SYNTAX_ERROR` | syntax | — | Foundation | Req 5.4 |
| `LIMIT_EXCEEDED` | syntax | — | Foundation | Req 5.6/5.9 |
| `STEP_LIMIT_EXCEEDED` | evaluation | — | Foundation | Req 6.4 |
| `TYPE_MISMATCH` | evaluation | — | Foundation | Req 6.5 |
| `UNKNOWN_FIELD` | evaluation | — | Foundation | Req 6.6 |
| `DIVISION_BY_ZERO` | evaluation | — | Foundation | Req 6.9 |
| `FILE_TOO_LARGE` | validation | error | Later | Req 7.4 |
| `CONTENT_TYPE_MISMATCH` | validation | error | Later | Req 7.5 |
| `ARCHIVE_LIMIT_EXCEEDED` | validation | error | Later | Req 7.8 |
| `STORAGE_ACCESS_DENIED` | storage | — | Foundation | Req 8.4 |
| `STORAGE_QUOTA_EXCEEDED` | storage | — | Foundation | Req 8.5 |
| `STORAGE_SCHEMA_NEWER` | storage | — | Foundation | Req 8.10 |
| `STORAGE_WRITE_FAILED` | storage | — | Foundation | Req 8.11 |
| `PUBLISHED_VERSION_IMMUTABLE` | storage | — | Foundation | Req 10.3 |
| `FILE_ENCRYPTED` | validation | error | Later | Req 14.5 |
| `FILE_UNPARSABLE` | validation | error | Later | Req 14.5 |
| `IMPORT_BATCH_LIMIT_EXCEEDED` | validation | error | Later | Req 14.9 |
| `UNSUPPORTED_FILE_TYPE` | validation | error | Later | Req 14.10 |
| `EMPTY_DOCUMENT` | validation | warning | Later | Req 14.11 |
| `RULE_APPROVED` | audit | — | Later | Req 16.3 |
| `RULE_REJECTED` | audit | — | Later | Req 16.4 |
| `RULE_EXTRACTION_FAILED` | validation | warning | Later | Req 16.8 |
| `NO_ENABLED_TRANSITION` | workflowRejection | — | Foundation | Req 17.5 |
| `ACTION_FAILED` | workflowRejection | — | Foundation | Req 17.12 |
| `INVALID_EVENT_COUNT` | validation | error | Later | Req 19.9 |
| `REVISION_UNCHANGED` | validation | info | Later | Req 20.7 |
| `REVISION_DIFF_FAILED` | validation | error | Later | Req 20.8 |
| `INVALID_CHANGE_SUMMARY` | validation | error | Later | Req 22.4 |
| `UNRESOLVED_SOURCE` | validation | warning | Later | Req 23.7 |
| `UNREACHABLE_STATE` | validation | warning | Later | Req 24.2 |
| `DEAD_END_STATE` | validation | warning | Later | Req 24.3 |
| `POLICY_CONFLICT` | validation | error | Later | Req 24.4 |
| `UNSAFE_CHANGE` | validation | error | Later | Req 24.5 |
| `NONDETERMINISTIC_TRANSITION` | validation | error | Later | Req 24.6 |
| `ANALYSIS_INCOMPLETE` | validation | warning | Later | Req 24.7 |
| `PACKAGE_TOO_LARGE` | package | error | Foundation | Req 25.3 |
| `PACKAGE_HASH_MISMATCH` | package | error | Foundation | Req 25.3 |
| `PACKAGE_RESOURCE_LIMIT_EXCEEDED` | package | error | Foundation | Req 25.11 |
| `UNALLOWED_REAL_DATA_PATTERN` | validation | error | Foundation | Req 26.6 |
| `FIXTURE_UNREADABLE` | validation | error | Foundation | Req 26.7 |
| `KIRO_USAGE_UNVERIFIED_ENTRY` | validation | error | Foundation | Req 32.5 |
| `DUPLICATE_REQUIREMENT_ID` | validation | error | Foundation | Req 34.6 |
| `MISSING_TEST_REFERENCE` | validation | error | Foundation | Req 34.6 |
| `FEATURE_MATRIX_UNREADABLE` | validation | error | Foundation | Req 34.7 |
| `INVALID_MATRIX_ROW` | validation | error | Foundation | Req 34.8/34.9 |
| `SEMANTIC_EXTENSION_ENABLED` | audit | — | Later | Req 36.7 |
| `SEMANTIC_EXTENSION_DISABLED` | audit | — | Later | Req 36.7 |
| `SEMANTIC_DATA_TRANSMITTED` | audit | — | Later | Req 36.7 |
| `SEMANTIC_SERVICE_UNAVAILABLE` | validation | warning | Later | Req 36.8 |
| `SPEC_MIGRATED` | audit | — | Foundation | Req 4.3 |
| `PUBLISH_CREATED` | audit | — | Later | Req 22.3 |
| `VERSION_ACTIVATED` | audit | — | Later | Req 22.7 |
| `CANDIDATE_CHANGE_APPROVED` | audit | — | Later | Req 20.6 |
| `CANDIDATE_CHANGE_REJECTED` | audit | — | Later | Req 20.6 |
| `RECORD_CREATED` | audit | — | Later | Req 18.6 |
| `REVISION_IMPORTED` | audit | — | Later | Req 20.1 |

Note: `UNKNOWN_ACTION` is listed once with `kind: 'validation'` (its Requirement 2.8 meaning) — the Workflow_Interpreter's rejection of the same name is a *separate* `CodeEntry` with `kind: 'workflowRejection'` and `owner: 'Req 17.7'`, matching Requirement 29.9's explicit note that an entry is identified by `(code, kind)`, not by code alone.

**Meta-test for registry coverage** (Req 29.9/29.10): `markCovered(code)` is called by a tiny test helper `expectCoverage(code, fn)` that wraps every unit test exercising a given code; a dedicated test `tests/core/registry/coverage.test.ts` runs after all other core tests (Vitest `sequence.hooks: 'list'` plus this file ordered last by filename, or more robustly, a custom Vitest reporter that reads the shared coverage set in `onFinished`) and asserts `CODE_REGISTRY.filter(e => e.phase === 'Foundation').every(e => covers(e.code))`, failing with the list of any uncovered Foundation code.

### Local_Store / Storage Layer (`src/storage`)

**Database**: Dexie 4, database name `schemweave`, schema version `1`.

```mermaid
erDiagram
    workspaces ||--o{ projects : contains
    projects ||--|| drafts : "has exactly one"
    projects ||--o{ publishedVersions : has
    projects ||--o{ importedDocuments : has
    importedDocuments ||--o{ documentRevisions : has
    projects ||--o{ simulationRecords : has
    projects ||--o{ operationalRecords : has
    projects ||--o{ auditEvents : has
    workspaces ||--o{ settings : has
```

| Table | Primary key | Indexes | Notes |
|---|---|---|---|
| `workspaces` | `id` | `name` | top-level container |
| `projects` | `id` | `workspaceId`, `[workspaceId+name]` | |
| `drafts` | `projectId` | — | exactly one row per `projectId` (Req 10.1); the Draft_Configuration's canonical JSON text + parsed cache key |
| `importedDocuments` | `id` | `projectId`, `contentHash` | `contentHash` index enables the Req 14.6 duplicate-by-hash check when Later importers land |
| `documentRevisions` | `id` | `importedDocumentId`, `contentHash` | |
| `simulationRecords` | `id` | `projectId`, `scenarioId` | Req 10.4/10.5: writes never touch `operationalRecords` |
| `operationalRecords` | `id` | `projectId`, `entityId` | |
| `publishedVersions` | `id` | `[projectId+versionNumber]` (unique) | immutable once written |
| `auditEvents` | `id` | `projectId`, `timestamp` | append-only |
| `settings` | `key` | — | theme selection, Cloud_Sync flag (always `false`/absent), schema-version marker |

**Result type and repository shape** (`src/storage/errors.ts`, one repository module per table under `src/storage/repositories/`):
```ts
export type StorageError =
  | { code: 'STORAGE_ACCESS_DENIED'; message: string }
  | { code: 'STORAGE_QUOTA_EXCEEDED'; message: string }
  | { code: 'STORAGE_SCHEMA_NEWER'; message: string }
  | { code: 'STORAGE_WRITE_FAILED'; message: string }
  | { code: 'PUBLISHED_VERSION_IMMUTABLE'; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: StorageError };
```
Every repository method returns `Promise<Result<T>>` and never throws across its public boundary (internally it catches Dexie/DOMException errors and maps them). All multi-record writes use `db.transaction('rw', [...tables], async () => { ... })`; Dexie aborts the whole transaction on any throw inside the callback, giving the "commit all or none" guarantee (Req 8.3) directly from Dexie's transaction semantics — no extra manual rollback code is needed for ordinary writes (rollback-with-commit logic is still needed, and is written, specifically for `publishedVersions` creation and for workspace deletion, both below).

**Error mapping** (`mapDexieError(e: unknown): StorageError`):
| Observed condition | Mapped code |
|---|---|
| `DOMException` named `SecurityError`, or IndexedDB open blocked/denied (private browsing, disabled storage) | `STORAGE_ACCESS_DENIED` |
| `DOMException` named `QuotaExceededError`, or Dexie's own quota rejection | `STORAGE_QUOTA_EXCEEDED` |
| Dexie `VersionError` on open where the stored version is numerically higher than the app's declared version | `STORAGE_SCHEMA_NEWER` |
| Any other transaction abort/rejection | `STORAGE_WRITE_FAILED` |
| An update/delete attempted against `publishedVersions` | `PUBLISHED_VERSION_IMMUTABLE` (raised before Dexie is even called, see below) |

The App_Shell's root error surface (`StorageErrorBanner`, a client component watching a small storage-error store) renders the Req 8.4/8.5 required message ("access to browser storage was denied" / "storage quota is exhausted") plus a link to `/data` (the data-export route) within 1 second by rendering synchronously on the same tick the repository call resolves with an error `Result` — there is no polling or debounce involved, so the 1-second budget is met trivially by not introducing any artificial delay.

**Draft save gate** (Req 8.2, 8.9): `draftsRepository.save(projectId, doc)` first calls `validate(doc)` (after confirming `doc` already passed Zod parsing, which is the caller's responsibility when loading from untrusted text — within the app, drafts are always already-parsed `WeaveSpecDocument` objects, so only the referential `validate()` step runs here); if `issues.some(i => i.severity === 'error')`, it returns `{ ok: false, error: ... }`-shaped — actually it returns the validation issues directly as a distinct `DraftSaveResult` (not a `StorageError`, since this is a validation rejection, not a storage failure):
```ts
export type DraftSaveResult = { ok: true } | { ok: false; issues: ValidationIssue[] };
export async function saveDraft(projectId: string, doc: WeaveSpecDocument): Promise<DraftSaveResult>;
```
On success it writes the canonical serialized text inside a transaction; on a validation rejection, no transaction is opened and the previously stored draft is untouched by construction (the function returns before calling Dexie at all).

**Published_Version immutability** (Req 10.3): the repository's public API for `publishedVersions` exposes only `create` and `list`/`get` — there is no `update`/`delete` exported function at all (the *strongest* form of "the repository exposes no update/delete path"). As defense in depth against a future accidental call to Dexie directly, a Dexie `hook('updating', ...)` and `hook('deleting', ...)` are registered on the `publishedVersions` table at `db` construction time that unconditionally `throw new Error('PUBLISHED_VERSION_IMMUTABLE')`; the repository's own code never triggers these hooks (it only ever does `.add`), so the hooks exist purely to make an accidental future mutation fail loudly rather than silently.

**Version numbering** (Req 10.6, 22.3): `create(projectId, snapshotJson, changeSummary)` runs inside a transaction that reads `max(versionNumber)` for the project (via the `[projectId+versionNumber]` index, taking the last entry) and inserts `max + 1` (or `1` if none exist) in the same transaction, so two concurrent creates cannot race to the same number (Dexie transactions on IndexedDB are serialized per the browser's own locking).

**Simulation/Operational/Draft separation** (Req 8.7, 10.4, 10.5): enforced structurally — there are three distinct tables and three distinct repository modules; no shared write path exists that could write a record to the wrong table, and the `deleteSimulationRecords` repository method issues a `where` query scoped to `simulationRecords` only, touching no other table.

**Schema upgrade mechanism**: Dexie's own `db.version(1).stores({...})` is the only version declared in the foundation phase; the design reserves `db.version(2).stores({...}).upgrade(tx => {...})` as the pattern future phases add to, matching Dexie's documented ascending-version upgrade chain (Req 8.6). `STORAGE_SCHEMA_NEWER` (Req 8.10) is detected by comparing a `settings` row `schemaVersion` written by the app on every successful open against the app's own compiled-in version constant; if the on-disk value is numerically higher, the app refuses to open the database for writes and surfaces the error instead of letting Dexie's version negotiation silently fail.

**Round-trip property** (Req 8.8): because `drafts` stores the canonical serialized text (not a re-derived one), `serialize(load(projectId))` is trivially `===` to the text written, independent of Dexie; the property test (Req 29.2) still exercises the real Dexie code path (via `fake-indexeddb`) rather than asserting this by inspection, to catch any accidental re-derivation bug.

**Testing substrate**: all storage tests import `fake-indexeddb/auto` before importing `src/storage/db.ts`, giving a real (in test-process) IndexedDB implementation with no browser — this is why `src/storage` is its own Vitest project (see Testing Strategy) separate from the DOM-free `src/core` project and the jsdom-based UI project.

**Client-only initialization**: `src/storage/db.ts` guards `new Dexie(...)` behind `typeof indexedDB !== 'undefined'` and exports a lazily-constructed singleton accessed only from client components (`'use client'` modules) or from inside event handlers/effects — it is never imported from a Server Component, so Next.js server rendering never touches IndexedDB.

### WeavePort (`src/core/port` + minimal pages)

**Package envelope**:
```ts
export interface WeavePortPackage {
  packageFormat: 'schemweave-package';
  packageVersion: string;   // equals the WeaveSpec_Document's specVersion at export time
  contentHash: string;      // sha256(utf8(spec)), 64 lowercase hex chars
  spec: string;             // the canonical serialized WeaveSpec_Document JSON text, as a string value
}
```
The package is itself serialized with the same canonical-JSON algorithm (sorted keys, 2-space indent, trailing newline) so that package files are byte-stable too, though Requirement 25 does not require a round-trip property on the *package* text itself, only on the *spec* it carries (Req 25.4).

**Export** (`src/core/port/export.ts`):
```ts
export async function exportProject(doc: WeaveSpecDocument): Promise<
  { ok: true; package: WeavePortPackage } | { ok: false; issues: ValidationIssue[] }>;
```
Runs `validate(doc)` first; if any `error`-severity issue exists, returns `{ ok: false, issues }` and produces no package (Req 25.9). Otherwise serializes, hashes, and returns the envelope (Req 25.1).

**Import** (`src/core/port/import.ts`):
```ts
export async function importPackage(bytes: Uint8Array): Promise<
  { ok: true; document: WeaveSpecDocument } | { ok: false; issues: ValidationIssue[] }>;
```
Checks, strictly in this order (each a fast, cheap guard before the expensive ones):
1. `bytes.byteLength <= 50 * 1024 * 1024` else one issue `PACKAGE_TOO_LARGE` (error) and stop.
2. Parse the envelope as JSON; compute `depth` and `elementCount` of the parsed value by a single recursive walk; if `depth > 64` or `elementCount > 100000`, one issue `PACKAGE_RESOURCE_LIMIT_EXCEEDED` (error, names which limit) and stop — checked before the expensive hash/schema work specifically because a resource-limit violation should fail cheaply (Req 25.11 groups this with the 50 MB check as "applies in addition to").
3. Recompute `sha256(utf8(envelope.spec))` and compare to `envelope.contentHash`; mismatch → `PACKAGE_HASH_MISMATCH` (error) and stop.
4. Run the full WeaveSpec load pipeline (parse → migrate if `envelope.packageVersion` is older → Zod validate → referential validate) on `envelope.spec`; any error-severity issue from any stage → return those issues and stop (Req 25.3).
5. Return `{ ok: true, document }`. No Local_Store write happens inside `importPackage` itself — the caller (the `/port` page) is responsible for then calling `projectsRepository.createFromImport(document)` so that "all before any change is written to the Local_Store" (Req 25.2) is a caller-ordering guarantee as well as an `importPackage`-internals guarantee.

**`/port` page** (minimal, functional): a client component with an "Export current project" button (calls `exportProject`, then triggers a browser download of the JSON via a `Blob`/`URL.createObjectURL` anchor) and an "Import package" file input (calls `importPackage`, then on success calls `projectsRepository.createFromImport` and shows "Imported as project “<name>”" per Req 25.8; on failure, renders the returned issues in a list with code/severity/path/message). No drag-and-drop, no progress bar, no multi-package batch — just the two actions, satisfying Req 25.12's "user interface ... MAY be limited to a minimal working page."

**`/data` page** (minimal, functional): three sections —
- **Full export** (Req 25.5): two checkboxes ("Include operational records", "Include audit events" — both unchecked by default) and an "Export all data" button that reads every `workspaces`/`projects`/`publishedVersions` row plus, per checkbox, every `operationalRecords`/`auditEvents` row, and downloads one JSON file.
- **Delete workspace** (Req 25.6, 25.7, 25.10, 26.5-adjacent typed-confirmation pattern borrowed from common destructive-action UX): a workspace selector, a live count of records that would be removed (computed by counting rows across all tables scoped to that `workspaceId`), a text input requiring the user to type the workspace's exact name to enable the "Delete" button (the "confirmation token" is literally the workspace name — simple, honest, no invented secondary concept), and on confirm, a single Dexie transaction that deletes every scoped row; if the transaction throws, the repository method snapshots the to-be-deleted rows *before* attempting deletion and re-inserts them inside a `catch` block within the same outer transaction attempt (Dexie's automatic rollback on throw already restores state for the common case; the explicit snapshot/restore is the Req 25.10 "restore all records... to their state before the deletion began" guarantee stated independently of relying on IndexedDB's own abort semantics, since the requirement phrases it as an application-level guarantee). On success, displays the integer count removed (Req 25.6).

### App Shell (`src/app`, `src/components`)

**Route registry** — the single source of truth (`src/lib/routes.ts`), read by the nav, the placeholder renderer and `scripts/check-feature-matrix.ts`:
```ts
export interface RouteDef { path: string; title: string; module: ModuleName | 'WeaveTrace' | 'WeaveGuard' | 'WeavePort' | 'Public' | 'Workspace'; requirementIds: string[] /* comma-mapped from Feature_Matrix "Route" column */ }
export const ROUTES: readonly RouteDef[];
```

| # | Path | Title | Module | Req IDs (examples) |
|---|---|---|---|---|
| 1 | `/` | Landing | Public | SW-SHELL-011,SW-PUB-013 |
| 2 | `/demo` | Product demonstration | Public | SW-PUB-013 |
| 3 | `/features` | Features & use cases | Public | SW-PUB-013 |
| 4 | `/docs` | Documentation | Public | SW-PUB-013 |
| 5 | `/workspace` | Workspace dashboard | Workspace | SW-SHELL-011 |
| 6 | `/projects/new` | Create project | Workspace | SW-SHELL-011 |
| 7 | `/import` | Document import | WeaveFusion | SW-FUSE-014 |
| 8 | `/explorer` | Document explorer | WeaveFusion | SW-FUSE-014 |
| 9 | `/schema` | Schema designer | WeaveSchema | SW-SCHEMA-015 |
| 10 | `/rules` | Rule review | WeaveSchema | SW-RULE-016 |
| 11 | `/workflow` | Workflow builder | WeaveFlow | SW-FLOW-017 |
| 12 | `/studio` | Application studio | WeaveStudio | SW-STUDIO-018 |
| 13 | `/lab` | Simulation laboratory | WeaveLab | SW-LAB-019 |
| 14 | `/history` | Version history | WeaveSync | SW-SYNC-020 |
| 15 | `/analytics` | Analytics | WeaveInsights | SW-INSIGHTS-021 |
| 16 | `/publish` | Application publishing | WeaveDeploy | SW-DEPLOY-022 |
| 17 | `/runtime` | Generated app runtime | WeaveStudio | SW-STUDIO-018 |
| 18 | `/settings` | Workspace settings | Workspace | SW-SHELL-009 |
| 19 | `/data` | Data export & deletion | WeavePort | SW-PORT-025 |
| 20 | `/trace` | WeaveTrace | WeaveTrace | SW-TRACE-023 |
| 21 | `/guard` | WeaveGuard | WeaveGuard | SW-GUARD-024 |
| 22 | `/port` | WeavePort | WeavePort | SW-PORT-025 |

(Full `SW-<AREA>-<NNN>` assignment for all 38 requirements is in the Data Models section's Feature_Matrix subsection, not repeated per-route here.)

**Primary navigation** (11 entries, Req 11.6): WeaveFusion → `/import`, WeaveSchema → `/schema`, WeaveFlow → `/workflow`, WeaveStudio → `/studio`, WeaveLab → `/lab`, WeaveSync → `/history`, WeaveInsights → `/analytics`, WeaveDeploy → `/publish`, WeaveTrace → `/trace`, WeaveGuard → `/guard`, WeavePort → `/port`. Rendered by `<PrimaryNav>` (desktop: visible row; below 768px: collapsed behind a `<MobileNavToggle>` per Req 12.5) from the same `ROUTES` array filtered to these 11 paths, so the nav can never drift from the route registry.

**Placeholder rendering**: every route's `page.tsx` is a thin wrapper that reads its own entry's `Implementation_Status` from the generated Status_Registry (see dedicated subsection below) and either renders its real feature component (if status is `in-progress`/`implemented`/`verified` — Req 11.8) or `<PlaceholderPage module requirementIds statusLabel="Planned" />` (if `planned` — Req 11.3, 9.5). In the foundation phase this means: `/`, `/workspace`, `/projects/new`, `/settings`, `/data`, `/port` render real (minimal, in the case of the last two) functional pages; `/demo`, `/features`, `/docs`, `/import`, `/explorer`, `/schema`, `/rules`, `/workflow`, `/studio`, `/lab`, `/history`, `/analytics`, `/publish`, `/runtime`, `/trace`, `/guard` render `<PlaceholderPage>`.

**Not-found and error boundaries**: `src/app/not-found.tsx` renders "Page not found" plus a `<Link href="/">` (Req 11.4). `src/app/error.tsx` (per-segment) and `src/app/global-error.tsx` (root) both receive Next's `{ error, reset }` props; they render "An error occurred", `error.message.slice(0, 200)` as plain text (no stack trace), and a "Retry" button calling `reset()` (Req 11.5, 11.7); the primary nav lives in the root layout *outside* the segment where `error.tsx` applies, so a route-level error never hides it (global-error.tsx, which replaces the whole root layout, is reserved for errors Next.js cannot otherwise contain, and still re-renders a minimal nav-less page with a link home, since the root layout itself is what failed in that case).

**Theming**: `next-themes` provides the `light`/`dark`/`system` control and persistence (`localStorage`, never transmitted — Req 12.2) and supports a `nonce` prop so its pre-hydration blocking script (which sets `class` on `<html>` before first paint, satisfying Req 12.3) can carry the per-response CSP nonce issued by `proxy.ts`; this is confirmed against the installed `next-themes` package's typings at implementation time (`ThemeProviderProps['nonce']`), with the documented fallback if that prop is absent in the pinned version: render the equivalent tiny inline script manually inside `<head>` via a Server Component that reads the nonce from `headers()` and sets `nonce={nonce}` on a hand-written `<script dangerouslySetInnerHTML>` performing the same `localStorage.getItem('theme')` → `classList` logic `next-themes` itself uses. Either way, the script carries the response's nonce so it is allowed by the strict `script-src` CSP without `'unsafe-inline'`.

**Design tokens**: Tailwind v4 `@theme` block in `src/app/globals.css` defines named tokens with concrete values (abridged; full list and both-theme color tables live in `docs/DESIGN_SYSTEM.md` and `.kiro/steering/design-system.md`, verbatim-identical, per Req 12.6):
```css
@theme {
  --color-bg: #ffffff;          --color-bg-dark: #0b0f14;
  --color-fg: #0f172a;          --color-fg-dark: #e2e8f0;
  --color-primary: #2563eb;     --color-primary-dark: #60a5fa;
  --color-muted: #64748b;       --color-muted-dark: #94a3b8;
  --color-border: #e2e8f0;      --color-border-dark: #1e293b;
  --color-danger: #b91c1c;      --color-danger-dark: #f87171;
  --radius-sm: 4px; --radius-md: 8px; --radius-lg: 12px;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-6: 24px; --space-8: 32px;
  --font-sans: "Inter", system-ui, sans-serif;
  --text-sm: 14px; --text-base: 16px; --text-lg: 18.66px; --text-xl: 24px;
}
```
Dark-mode values are applied by a `.dark { --color-bg: var(--color-bg-dark); ... }` override block toggled by the `class="dark"` `next-themes` sets on `<html>`. A unit test (`tests/ui/contrast.test.ts`, pure TypeScript, no DOM) computes WCAG relative luminance/contrast ratio for `(--color-fg, --color-bg)` and `(--color-primary, --color-bg)` pairs in both themes and asserts ≥ 4.5:1 for body-text pairs and ≥ 3:1 for the large-text/focus-ring pair (Req 12.7, 12.8), using the standard WCAG formula implemented directly (no dependency needed for a ~15-line relative-luminance function).

**Responsive/accessibility mechanics**: `overflow-x: clip` on `body` plus every data-table component wrapped in its own `overflow-x: auto` container (never the page) satisfies Req 12.4; the mobile nav toggle is a real `<button aria-expanded>` controlling a `<Dialog>`-like panel (keyboard: `Tab`/`Enter`/`Esc`), satisfying Req 12.5 and contributing to Req 12.8's keyboard-operability requirement; `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0ms !important; transition-duration: 0ms !important; } }` is global CSS, with loading/progress indicators given an explicit `animation-duration` override exemption class (Req 12.9); `:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }` globally gives the ≥2px, ≥3:1 focus indicator (Req 12.8); the `system` option listens to `window.matchMedia('(prefers-color-scheme: dark)')`'s `change` event and re-applies the resolved theme within the same tick, well under the 1-second budget (Req 12.12).

**Storage-mode indicator & "Not available" controls** (Req 9.1, 9.3, 9.4): `<StorageIndicator>` is rendered in the root layout's header on every route (both placeholder and real pages share the root layout), reading a compile-time constant `CLOUD_SYNC_ENABLED = false` (not a runtime toggle — Cloud_Sync literally does not exist in the foundation bundle) and always rendering the literal text "Local browser storage". Any interface element whose purpose is cloud/sign-in/sharing (there are none with real handlers in the foundation phase, but the design reserves `<NotAvailableControl label="Cloud sync">` for use the moment any such affordance is ever drawn — e.g. a disabled-looking button in `/settings`) renders as a `<button disabled>`-style element labeled "Not available", wired so its `onClick` is never attached (no handler to even no-op) and it participates in no form, guaranteeing zero network requests and zero stored-data changes by the simple fact that it does nothing.

**Landing page content** (`/`, Req 13.1, 13.7, 13.8): hero with the exact text "SCHEMWEAVE" and the exact tagline "Weave your documents into software"; a grid of 8 module cards (WeaveFusion, WeaveSchema, WeaveFlow, WeaveStudio, WeaveLab, WeaveSync, WeaveInsights, WeaveDeploy), each with a `<StatusBadge>` reading that module's status from the Status_Registry (falling back to "Status unavailable" per Req 13.8 if no Feature_Matrix row maps to that module); a "What works today" section listing, from the Status_Registry, every capability whose status is `implemented` or `verified`; and a short, literal statement that SCHEMWEAVE is a Frankenstein-category Kiroween 2026 entry **without** asserting registration, eligibility or endorsement (the exact non-claim wording is owned by `docs/PRODUCT_VISION.md` per Req 37.3 and the landing page quotes/links to it rather than duplicating the legal nuance inline).

**Component inventory** (`src/components/ui`, hand-written in shadcn/ui's own conventions — `class-variance-authority` for variants, `clsx` + `tailwind-merge` for the `cn()` helper, each component a small typed function, not generated via the interactive CLI since this is a scripted environment): `Button`, `Card`, `Badge` (→ `StatusBadge` wraps it with the four status colors), `Dialog` (a minimal accessible implementation: focus-trapped, `Esc`-closes, `aria-modal`), `ThemeToggle`, `MobileNav`, `StorageIndicator`, `NotAvailableControl`, `PlaceholderPage`, `EmptyState`. This list is also what `docs/DESIGN_SYSTEM.md`'s component inventory (Req 33.6) enumerates verbatim.

### Security headers and CSP (`src/proxy.ts`)

**Decision: nonce-based CSP via Next.js Proxy, all routes forced dynamic.** Alternatives considered:
- *Static CSP via `next.config` headers with `'unsafe-inline'`*: rejected outright — it directly violates Requirement 7.6 (`script-src` must contain neither `unsafe-inline` nor `unsafe-eval`).
- *Experimental SRI/hash-based CSP keeping static rendering*: rejected for the foundation phase as marked "experimental" in Next.js's own docs (per [Next.js CSP guide](https://nextjs.org/docs/app/guides/content-security-policy)); the foundation phase deliberately avoids depending on an experimental Next.js flag for a security-critical header.
- **Chosen: nonce CSP generated per-request in `proxy.ts`.** Every route's root layout sets `export const dynamic = 'force-dynamic'`, so Next.js never serves a cached/statically-optimized HTML shell and a fresh nonce is minted (`crypto.randomUUID()` base64-ish, via Web Crypto) on every request.

`proxy.ts` (the Next.js 16 successor to `middleware.ts`, exporting a `proxy` function per the documented convention):
```ts
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const isDev = process.env.NODE_ENV === 'development';
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `img-src 'self' data:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    `connect-src 'self'`,
  ].join('; ');
  const res = NextResponse.next({ request: { headers: new Headers(request.headers) } });
  res.headers.set('x-nonce', nonce);
  res.headers.set('Content-Security-Policy', csp);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  return res;
}
export const config = { matcher: '/((?!_next/static|_next/image|favicon.ico).*)' };
```
The root layout (a Server Component) reads the nonce back via `headers().get('x-nonce')` (Next's documented pattern of round-tripping the nonce through a request header so Server Components can see what the Proxy generated) and passes it to `next-themes`'s `nonce` prop and to any other inline `<script>`/`<style>` the shell ever needs — the design's default posture is to avoid inline `style` attributes entirely (Tailwind utility classes only) so `style-src` never needs `'unsafe-inline'` on `style-src-attr`.

**Documented cost/performance consequence**: forcing every route dynamic means Vercel cannot serve any SCHEMWEAVE page from its static/CDN cache — every request executes the Node/Edge function. On Vercel's free tier this is still well within limits for a portfolio/demo project (no paid tier is required by Requirement 27.9), but it is a real trade-off recorded here and in `docs/ARCHITECTURE.md`: if traffic ever grows enough to matter, the documented fallback is to move to the experimental hash-based static CSP once Next.js graduates it from experimental, re-enabling static optimization at that time.

**Secret-pattern scan** (`scripts/check-secrets.ts`, Req 35.2): greps three locations — tracked repository files (via `git ls-files`), the production client bundle (`.next/static/**/*.js` after `next build`), and local log output captured from running `npm run build`/`npm run test` — against a small fixed set of regexes (`AKIA[0-9A-Z]{16}`, `sk-[A-Za-z0-9]{20,}`, `-----BEGIN (RSA|EC|OPENSSH)? ?PRIVATE KEY-----`, generic `[A-Za-z0-9_-]{32,}` assigned to an identifier containing `secret`/`key`/`token`/`password` case-insensitively) and exits non-zero printing only file path + line number (never the matched value itself, mirroring the same "don't print the matched value" discipline Requirement 26.6 states for fixture scanning).

**Fixture scan** (`scripts/check-fixtures.ts`, Req 26.5–26.7): reads every file under `fixtures/`, skips any value present in `fixtures/synthetic-allowlist.json` (a flat JSON array of allow-listed literal strings, e.g. the specific synthetic emails/phone numbers the fixtures intentionally use), and matches three pattern categories — `email` (`[^\s@]+@[^\s@]+\.[^\s@]+`), `phone` (`(\+?\d[\d\-\s().]{5,13}\d)` then re-counting digits to confirm 7–15), and `nationalId` (a conservative `\b\d{3}-\d{2}-\d{4}\b`-style SSN shape plus a generic `\b[A-Z]{1,2}\d{6,9}\b` passport/id shape) — for each match outside the allow-list, reports `{ severity: 'error', code: 'UNALLOWED_REAL_DATA_PATTERN', path, line, patternCategory }` without ever printing the matched substring, and exits non-zero if any match is found; a file it cannot read (permissions, non-UTF-8 binary) reports `FIXTURE_UNREADABLE` for that path instead of crashing the whole scan.

### Status Registry pipeline (Requirement 34)

```mermaid
flowchart LR
    FM[docs/FEATURE_MATRIX.md\nMarkdown table] -- parse --> Gen[scripts/gen-status-registry.ts]
    Gen -- writes --> Reg[src/lib/status-registry.generated.ts\n(committed to Git)]
    Reg -- imported by --> Pages[App Shell route pages, StatusBadge, PrimaryNav]
    FM -- checked by --> Chk[scripts/check-feature-matrix.ts]
    Reg -- re-generate + diff --> Chk
    Chk -- exit 0 / exit 1 + issues --> CI[npm run check:matrix]
```

`docs/FEATURE_MATRIX.md` is a single Markdown table with columns `Requirement_ID | Module | Priority | Status | Route | Test Reference | Phase`, one row per numbered requirement (38 rows). `Requirement_ID` format `SW-<AREA>-<NNN>`; the per-requirement `AREA` codes used are: `SPEC` (1–4), `EXPR` (5–6), `UNTRUST` (7), `STORE` (8), `SHELL` (9, 11, 12), `PUB` (13), `FUSE` (14), `SCHEMA` (15), `RULE` (16), `FLOW` (17), `STUDIO` (18), `LAB` (19), `SYNC` (20), `INSIGHTS` (21), `DEPLOY` (22), `TRACE` (23), `GUARD` (24), `PORT` (25), `EXAMPLE` (26), `STACK` (27), `TOOL` (28), `TEST` (29), `STEER` (30), `HOOK` (31), `KIRO` (32), `DOCS` (33), `MATRIX` (34), `SEC` (35), `SEMANTIC` (36), `LICENSE` (37), `HANDOFF` (38) — each requirement number gets exactly one row, e.g. `SW-SPEC-001` for Requirement 1, `SW-SHELL-011` for Requirement 11, `SW-MATRIX-034` for Requirement 34 itself.

**Module-status derivation on the landing page**: for a module card (e.g. "WeaveFusion"), the page looks up every Feature_Matrix row whose `Module` column equals that module's name (there is exactly one such row per module in this matrix shape, since each module corresponds to one numbered requirement) and displays that row's `Status` value directly; "Route → Requirement_IDs" mapping is the reverse index (built once in `gen-status-registry.ts`) from the `Route` column, which holds a comma-separated list of `Requirement_ID`s applicable to that route (supporting many-to-one, e.g. `/workflow` maps to `SW-FLOW-017` while `/runtime` maps to `SW-STUDIO-018`).

`Status` per row follows Req 34.2/34.3 exactly: `planned` (no implementation code), `in-progress` (code exists, not all acceptance criteria met), `implemented` (meets all criteria, no passing automated test yet), `verified` (meets all criteria and has ≥1 passing automated test referenced in `Test Reference`). `Phase` may be `Foundation`, `Later`, or `Mixed` (when a requirement has both `[Foundation]`- and `[Later]`-tagged criteria, e.g. Requirement 14 or 17) — "Mixed" rows' `Status` column reflects the Foundation-tagged criteria's actual state only, per the environmental instruction.

`scripts/gen-status-registry.ts` parses the Markdown table (a small hand-written table parser — no Markdown AST dependency needed for one fixed table shape) and emits the typed `StatusRegistry` object as committed TypeScript source; `scripts/check-feature-matrix.ts` re-parses the same file, re-generates the registry in-memory, and (a) diffs it byte-for-byte against the committed `status-registry.generated.ts` (a mismatch ⇒ `INVALID_MATRIX_ROW`, "generated Status_Registry is out of date," Req 34.9), (b) checks for duplicate `Requirement_ID`s (`DUPLICATE_REQUIREMENT_ID`), (c) checks every `verified` row has a non-empty `Test Reference` (`MISSING_TEST_REFERENCE`), (d) checks every row's `Requirement_ID` format, `Priority` enum and `Status` enum (`INVALID_MATRIX_ROW` otherwise), and (e) if the file is missing/unreadable, reports `FEATURE_MATRIX_UNREADABLE` and exits 1 immediately before attempting (a)–(d). On any issue, the script prints each issue and exits 1 without modifying `docs/FEATURE_MATRIX.md`; with zero issues it exits 0 (Req 34.5).

### Kiro Steering and Hooks (Requirements 30–31)

**Steering documents** (`.kiro/steering/*.md`), each with YAML front matter `inclusion: always` (loads every session, no `fileMatch`, no manual gate — satisfying Req 30.5 for all seven): `product.md`, `structure.md`, `tech.md`, `security.md`, `design-system.md`, `testing.md`, `workflow-invariants.md`. Each is a real, substantive document (≥200 characters of body, ≥1 heading — Req 30.1) whose content is authored directly from this design document and from `docs/*`, not duplicated here in full; their required contents (Req 30.2, 30.3) are:
- `workflow-invariants.md`: one numbered entry per invariant of Requirements 6, 10, 16, 17 (at least one each), each citing `Req X.Y`, stating a true/false-checkable rule, and naming the constrained component — e.g. "Req 17.9: for any rejected event, `state` and `recordStore` after `step()` are deeply equal to their values before `step()` — constrains `src/core/workflow/interpreter.ts`."
- `security.md`: explicit prohibitions for (a) dynamic code execution (`eval`, `Function`, dynamic `import` of user text), (b) secret exposure (committed secrets/`.env`, logged secrets, bundled secrets), (c) auto-enabling paid services (Cloud_Sync, any paid AI service — both require an explicit user action, and in this phase Cloud_Sync does not exist in the bundle at all).

An additional, explicitly **manual-inclusion** steering document, `.kiro/steering/release-validation.md` (front matter `inclusion: manual`), is the delivery mechanism for "manually invoked release validation": the Kiro documentation confirms that a true on-demand *hook* trigger is not available for new hooks created outside the legacy UI (CLI v3 can list but not invoke a Manual-trigger hook), so this capability is honestly delivered as a manual-inclusion steering file invoked as a slash command (`/release-validation`) or `#release-validation` reference, whose instructions tell the agent to run `npm run validate:release` and report each step's pass/fail — this is documented here and in `docs/ARCHITECTURE.md`/`HANDOFF.md` as a deliberate, honest substitution for an unsupported mechanism, not a silent gap.

**Hooks** (`.kiro/hooks/*.json`, at most 3 total — Req 31.7), schema `{"version":"v1","hooks":[{...}]}`:
1. **`workflow-core-validation.json`** — `trigger: "PostFileSave"`, `matcher: "^src[\\\\/]core[\\\\/](weavespec|expression|workflow)[\\\\/].*\\.ts$"` (matches both `/` and `\` separators, scoped exactly to the three directories named in Req 28.8/31.1), `action: { type: "command", command: "npm run test:core" }`, `timeout: 120`. `npm run test:core` runs only the `src/core` Vitest project's unit + property tests plus `tsc --noEmit` scoped to `src/core` — no production build, no e2e — meeting the 120-second ceiling and the "SHALL complete within 120 seconds without running the production build or end-to-end tests" requirement (the command itself also enforces its own wall-clock budget by invoking Vitest/tsc with an internal timeout flag, as a second line of defense if Kiro's own `timeout` setting is unavailable in a given Kiro version).
2. **`spec-task-validation.json`** — `trigger: "PostTaskExec"`, no `matcher` (applies platform-wide to task execution events, which are not file-save events, so the Req 31.7 "restrict... to file paths under the directories named in criterion 1" constraint — which explicitly applies to *automatically triggered* hooks whose trigger is file-based — is read as applying to the file-path-matching hooks; `PostTaskExec` has no file path to match against), `action: { type: "command", command: "npm run validate:quick" }`, `timeout: 120`. `validate:quick` runs `typecheck` + `lint` only (read-only checks; modifies no file, satisfying Req 31.6's "leaves the content of every file... unchanged" trivially since neither command writes source files).
3. A third slot is deliberately left undefined in the foundation phase (Req 31.7's "at most 3" is a ceiling, not a quota) — rationale: adding a third automatically-triggered hook (e.g. one on every `PostFileSave` across the whole repo) was considered and rejected specifically because Req 31.7 forbids "a Kiro_Hook that triggers on every file save or every prompt submission," and no other narrowly-scoped automatic trigger was identified as valuable enough to justify the added Kiro credit usage during active development.

Each hook command is read-only with respect to its own matched files (`test:core` and `validate:quick` both only run checks and report; neither writes to `src/core/**`), satisfying Req 31.6.

### npm scripts (`package.json`)

| Script | Command | Purpose |
|---|---|---|
| `dev` | `next dev` | local development server (run manually, never by an agent in the background per the long-running-command policy) |
| `build` | `next build` | production build |
| `start` | `next start` | production server (used by Playwright's `webServer`) |
| `typecheck` | `tsc --noEmit` | Requirement 28.2 |
| `lint` | `eslint .` | Requirement 28.3 |
| `test` | `vitest run` | Requirement 28.1/28.10, all Vitest projects, single run (no watch) |
| `test:core` | `vitest run --project core` | used by the `workflow-core-validation` hook |
| `test:e2e` | `playwright test` | Requirement 28.1 |
| `validate:quick` | `npm run typecheck && npm run lint` | used by the `spec-task-validation` hook |
| `validate:release` | `npm run typecheck && npm run lint && npm run test && npm run build` | invoked via the `release-validation.md` manual steering doc (Req 31.3/31.4 order: typecheck, lint, unit+property tests, build) |
| `check:matrix` | `tsx scripts/check-feature-matrix.ts` | Requirement 34 |
| `check:kiro-usage` | `tsx scripts/check-kiro-usage.ts` | Requirement 32.5 |
| `check:fixtures` | `tsx scripts/check-fixtures.ts` | Requirement 26.5 |
| `check:secrets` | `tsx scripts/check-secrets.ts` | Requirement 35.2 |
| `gen:status` | `tsx scripts/gen-status-registry.ts` | regenerates `src/lib/status-registry.generated.ts`; run manually after editing `docs/FEATURE_MATRIX.md`, and its output is also what `build`/`test` implicitly depend on being up to date (checked, not auto-run, by `check:matrix`) |

`dev`, `build` and `start` are the three scripts a user or CI would ever run long-lived or as the final artifact; all others complete and exit.

## Data Models

### WeaveSpec_Document (Zod schemas, `src/core/weavespec/schema.ts`)

All element arrays are plain arrays of objects carrying their own `id: string` (1–128 chars, unique within the document across *all* element types, Req 1.3) — not maps keyed by id — so canonical serialization's array-order-preservation rule (Req 3.3) applies uniformly. Every schema below is a single Zod schema from which the corresponding TypeScript type is inferred with `z.infer<typeof Schema>`; no type is hand-declared separately (Req 1.6).

```ts
const Id = z.string().min(1).max(128);
const Severity = z.enum(['error', 'warning', 'info']);
const FieldType = z.enum(['string','integer','decimal','boolean','date','datetime','enum','reference','currency']);
const RuleStatus = z.enum(['candidate','approved','rejected']);
const SourceReferenceSchema = z.object({
  documentRevisionId: Id,
  location: z.string(),          // form depends on file type, see Glossary; stored as an opaque formatted string
});
const FieldSchema = z.object({
  id: Id, name: z.string().min(1).max(64), fieldType: FieldType,
  isPrimaryKey: z.boolean().default(false),
  foreignKey: z.object({ entityId: Id }).optional(),
  enumValues: z.array(z.string()).max(50).optional(),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
});
const EntitySchema = z.object({
  id: Id, name: z.string().min(1).max(64), fields: z.array(FieldSchema),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
});
const RelationshipSchema = z.object({
  id: Id, fromEntityId: Id, toEntityId: Id,
  cardinality: z.enum(['one-to-one','one-to-many','many-to-many']),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
});
const BusinessRuleSchema = z.object({
  id: Id, status: RuleStatus, expression: z.string().max(2000),
  sourceReferences: z.array(SourceReferenceSchema).max(20).default([]),
  manualAuthorship: z.boolean().default(false),
});
const RoleSchema = z.object({ id: Id, name: z.string().min(1).max(64) });
const TransitionSchema = z.object({
  id: Id, event: z.string().min(1).max(64), from: Id, to: Id,
  guard: z.string().max(2000).optional(), priority: z.number().int().default(0),
  actions: z.array(z.object({ name: z.string(), params: z.record(z.unknown()) })).default([]),
  label: z.string().min(1).max(100).optional(),
});
const WorkflowStateSchema = z.object({ id: Id, label: z.string().min(1).max(100), isInitial: z.boolean().default(false), isFinal: z.boolean().default(false) });
const WorkflowSchema = z.object({ id: Id, name: z.string().min(1).max(64), states: z.array(WorkflowStateSchema), transitions: z.array(TransitionSchema) });
const FormDefinitionSchema = z.object({ id: Id, entityId: Id, inputs: z.array(z.object({ fieldId: Id, order: z.number().int() })) });
const TableDefinitionSchema = z.object({ id: Id, entityId: Id, columns: z.array(z.object({ fieldId: Id, visible: z.boolean().default(true), order: z.number().int() })) });
const DashboardWidgetSchema = z.object({ id: Id, kind: z.enum(['recordCount','chart']), entityId: Id });
const DashboardDefinitionSchema = z.object({ id: Id, entityId: Id, widgets: z.array(DashboardWidgetSchema) });
const ApplicationVersionSchema = z.object({ id: Id, versionNumber: z.number().int().positive(), timestamp: z.string(), changeSummary: z.string().min(1).max(500), contentHash: z.string().regex(/^[0-9a-f]{64}$/) });
const SimulationAssertionSchema = z.object({ id: Id, kind: z.enum(['finalState','fieldValue']), expected: z.unknown() });
const SimulationScenarioSchema = z.object({ id: Id, workflowId: Id, initialRecords: z.record(z.array(z.record(z.unknown()))), events: z.array(z.object({ name: z.string() })).min(1).max(1000), assertions: z.array(SimulationAssertionSchema).max(100).default([]) });
const AuditEventSchema = z.object({ id: Id, timestamp: z.string(), actor: z.string(), actionCode: z.string(), subjectId: z.string() });
const ImportedDocumentSchema = z.object({ id: Id, fileName: z.string(), fileType: z.enum(['xlsx','pdf','docx','csv','json','txt','md']), byteSize: z.number().int().nonnegative(), contentHash: z.string().regex(/^[0-9a-f]{64}$/) });
const DocumentRevisionSchema = z.object({ id: Id, importedDocumentId: Id, contentHash: z.string().regex(/^[0-9a-f]{64}$/), importedAt: z.string() });

export const WeaveSpecDocumentSchema = z.object({
  specVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  workspaceMeta: z.object({ id: Id, name: z.string() }),
  importedDocuments: z.array(ImportedDocumentSchema).default([]),
  documentRevisions: z.array(DocumentRevisionSchema).default([]),
  entities: z.array(EntitySchema).default([]),
  relationships: z.array(RelationshipSchema).default([]),
  businessRules: z.array(BusinessRuleSchema).default([]),
  roles: z.array(RoleSchema).default([]),
  workflows: z.array(WorkflowSchema).default([]),
  formDefinitions: z.array(FormDefinitionSchema).default([]),
  tableDefinitions: z.array(TableDefinitionSchema).default([]),
  dashboardDefinitions: z.array(DashboardDefinitionSchema).default([]),
  applicationVersions: z.array(ApplicationVersionSchema).default([]),
  simulationScenarios: z.array(SimulationScenarioSchema).default([]),
  auditEvents: z.array(AuditEventSchema).default([]),
});
export type WeaveSpecDocument = z.infer<typeof WeaveSpecDocumentSchema>;
```

Every array element's `id` field is what Req 1.3's cross-type uniqueness check walks; `isPrimaryKey` on `FieldSchema` (rather than a separate top-level `PrimaryKey` element) is a deliberate simplification consistent with the Glossary's "the Field or Field set that uniquely identifies a record" — `MISSING_PRIMARY_KEY` fires when an Entity has zero fields with `isPrimaryKey === true`.

### Storage records (non-WeaveSpec, `src/storage` table row shapes)

```ts
interface WorkspaceRow { id: string; name: string; createdAt: string }
interface ProjectRow { id: string; workspaceId: string; name: string; createdAt: string }
interface DraftRow { projectId: string; specText: string /* canonical JSON */; updatedAt: string }
interface ImportedDocumentRow extends ImportedDocument { projectId: string }
interface DocumentRevisionRow extends DocumentRevision { projectId: string }
interface SimulationRecordRow { id: string; projectId: string; scenarioId: string; entityId: string; fields: Record<string, Value> }
interface OperationalRecordRow { id: string; projectId: string; entityId: string; fields: Record<string, Value>; createdAt: string }
interface PublishedVersionRow { id: string; projectId: string; versionNumber: number; specText: string; contentHash: string; changeSummary: string; createdAt: string; active: boolean }
interface AuditEventRow extends AuditEvent { projectId: string | null /* null for workspace-level events */ }
interface SettingRow { key: string; value: string }
```

### Feature_Matrix row shape (`docs/FEATURE_MATRIX.md` / generated registry)

```ts
export interface FeatureMatrixRow {
  requirementId: string;        // SW-<AREA>-<NNN>
  module: string;               // 1-80 chars
  priority: 'must' | 'should' | 'could';
  status: 'planned' | 'in-progress' | 'implemented' | 'verified';
  route: string;                // comma-separated route paths, may be empty for non-UI requirements
  testReference: string;        // non-empty iff status is 'implemented' or 'verified'
  phase: 'Foundation' | 'Later' | 'Mixed';
}
export interface StatusRegistry {
  rows: FeatureMatrixRow[];
  byRequirementId: Record<string, FeatureMatrixRow>;
  byModule: Record<string, FeatureMatrixRow[]>;
  byRoute: Record<string, FeatureMatrixRow[]>;
}
```

### Foundation fixture (`fixtures/inventory-sample.json`)

One small, entirely synthetic WeaveSpec_Document used by core/storage tests and referenced (read-only, never mutated) wherever a realistic-but-safe example document is needed: two Entities, `Item` (`sku` primary key string, `name` string, `quantityOnHand` integer, `supplierId` reference to `Supplier`) and `Supplier` (`id` primary key string, `name` string); one Relationship (`Supplier` 1 → many `Item`); one Workflow named `PurchaseOrderStatus` with four states (`draft` initial, `submitted`, `approved`, `rejected` final) and transitions `submit` (`draft`→`submitted`), `approve`/`reject` (`submitted`→`approved`/`rejected`); a handful of synthetic `Item`/`Supplier` records for simulation fixtures. Every string value is clearly invented (e.g. supplier name "Northwind Synthetic Supply Co.", no real company, person, email or phone number anywhere in the file), and the file itself is listed in `fixtures/synthetic-allowlist.json`'s scope notes as a file that should contain zero matches needing allow-listing in the first place.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This kind of testing applies strongly to this feature's pure core logic (WeaveSpec parsing/serialization/migration/validation, the Expression Language, the Workflow_Interpreter, content hashing, and the WeavePort/Feature_Matrix/fixture-scan check scripts), and does not apply to its UI, routing, theming, tooling-configuration and documentation concerns, which are covered instead by unit, integration and end-to-end tests in the Testing Strategy section below. The properties below were derived from the acceptance-criteria prework analysis performed for this design, scoped to the `[Foundation]`-tagged criteria.

### Property 1: specVersion format is preserved and checked, never invented

*For any* string assigned to `specVersion`, the load pipeline accepts it as valid input to version comparison if and only if it matches `MAJOR.MINOR.PATCH` with non-negative integers and no leading zeros, and never silently normalizes or defaults a malformed value.

**Validates: Requirements 1.2**

### Property 2: Element identifiers survive round-trips unchanged

*For any* valid WeaveSpec_Document, serializing it, parsing the result, and reading each element's `id` back yields the identical set of ids in the identical association to their elements as before serialization, and no two elements of any type share an id.

**Validates: Requirements 1.3**

### Property 3: Validator determinism and stable ordering

*For any* WeaveSpec_Document, running `validate()` twice yields deeply equal `ValidationIssue` lists, and the list is always sorted by JSON path (UTF-16 code-unit ascending), then by code ascending, then by message ascending, regardless of the order in which individual checks internally discover issues.

**Validates: Requirements 2.9**

### Property 4: Serialization round-trip

*For all* valid WeaveSpec_Documents produced by parsing text `t`, serializing the parse result and parsing the serialized text produces a document deeply equal to the first parse result.

**Validates: Requirements 3.4**

### Property 5: Serialization idempotence

*For all* valid WeaveSpec_Documents `d`, serializing the document obtained by parsing the serialization of `d` produces text byte-identical to the serialization of `d`.

**Validates: Requirements 3.5**

### Property 6: Canonical form is independent of source whitespace and key order

*For all* pairs of JSON texts that parse to valid WeaveSpec_Documents and differ only in insignificant whitespace and object-key order, serializing the two parse results produces byte-identical text.

**Validates: Requirements 3.7**

### Property 7: Migration is idempotent at the current version

*For all* valid WeaveSpec_Documents already at the current `specVersion`, the migrator applies zero migration steps, appends zero Audit_Events, and returns a document equal to the input.

**Validates: Requirements 4.4**

### Property 8: The 0.9.0 → 1.0.0 migration always produces a schema-valid shape

*For any* document shaped like a valid `0.9.0` WeaveSpec_Document with an arbitrary mix of `enabled: true/false` rules and present/absent transition priorities, migrating it to `1.0.0` yields a document where every Business_Rule's `status` is `approved` or `rejected` (never `candidate`) and every Transition has a numeric `priority`, and the WeaveSpec_Validator reports zero `error` Validation_Issues against the result.

**Validates: Requirements 4.1, 4.3**

### Property 9: The expression parser returns exactly one of an AST or a syntax error

*For any* string, the Expression_Parser returns either an AST or a syntax/limit error, and never both and never neither.

**Validates: Requirements 5.2**

### Property 10: Expression print/parse round-trip

*For all* valid ASTs of depth at most 32 produced by the Expression_Language grammar, parsing the text printed by the Expression_Printer produces an AST equal to the original, under the precedence and associativity rules of Requirement 5.10.

**Validates: Requirements 5.8, 5.10**

### Property 11: Expression evaluation is deterministic

*For all* ASTs and data contexts, evaluating the same inputs twice returns equal results, including equal evaluation error codes.

**Validates: Requirements 6.7**

### Property 12: Double negation is metamorphic

*For all* Expression_Language boolean expressions `e` and data contexts for which neither evaluation of `e` nor of `not (not e)` returns `STEP_LIMIT_EXCEEDED`, evaluating `not (not e)` returns the same value or the same evaluation error code as evaluating `e`.

**Validates: Requirements 6.8**

### Property 13: Evaluation never mutates its data context

*For any* AST and data context, the data context after a call to `evaluate()` is deeply equal to the data context before the call, regardless of whether evaluation succeeds or returns an error.

**Validates: Requirements 6.2**

### Property 14: Type mismatches are never silently coerced

*For any* binary arithmetic or boolean operator applied to two operands that are not both of the single required type for that operator, evaluation returns a `TYPE_MISMATCH` error and never returns a computed value.

**Validates: Requirements 6.5**

### Property 15: Local_Store batch writes are all-or-nothing

*For any* set of records submitted to the Local_Store in a single write call, a read performed immediately afterward returns either every record from that write or none of them, never a partial subset, regardless of the number or shape of records in the batch.

**Validates: Requirements 8.3**

### Property 16: The draft-save validator gate is exact

*For any* WeaveSpec_Document submitted to `saveDraft`, the save succeeds if and only if `validate()` (after schema parsing) returns zero `error`-severity issues; on rejection, the previously stored Draft_Configuration is left byte-identical to its state before the call.

**Validates: Requirements 1.9, 8.2, 8.9**

### Property 17: Local_Store round-trip

*For all* valid WeaveSpec_Documents, saving the document to the Local_Store and then loading it back returns a document whose WeaveSpec_Serializer output is text-identical to the serializer output of the saved document.

**Validates: Requirements 8.8**

### Property 18: Published_Version numbering has no gaps or repeats

*For any* sequence of N successful Published_Version creations for the same Project, the resulting set of version numbers is exactly `{1, 2, ..., N}`, with no number skipped and no number assigned twice, regardless of the content or timing of the creations.

**Validates: Requirements 10.6**

### Property 19: Simulation and Operational records never cross tables

*For any* sequence of writes to Simulation_Records and any sequence of deletions of a subset of Simulation_Records, the row count and content of the Operational_Record table, the Draft_Configuration, and all Published_Versions are unchanged before and after.

**Validates: Requirements 10.4, 10.5**

### Property 20: Draft edits never alter an existing Published_Version

*For any* sequence of edits to a Project's Draft_Configuration performed after one or more Published_Versions exist, every existing Published_Version's stored canonical JSON and content hash remain byte-identical throughout.

**Validates: Requirements 10.7**

### Property 21: Displayed status never outpaces the Feature_Matrix, and absence means "Status unavailable"

*For any* set of Feature_Matrix rows and any capability shown on a public page, the status displayed for that capability is never further along the ordering `planned < in-progress < implemented < verified` than the status recorded in its matching row, and reads exactly "Status unavailable" if and only if no row maps to that capability.

**Validates: Requirements 13.7, 13.8**

### Property 22: The WeaveFusion importer contract is deterministic and never throws

*For any* byte array and file name passed to an `Importer`, calling `parse()` twice returns deeply equal `ImportResult` values, and a parse failure always appears as an `error`-severity entry in `issues` rather than as a thrown exception.

**Validates: Requirements 14.8**

### Property 23: The Workflow_Interpreter is deterministic

*For all* Workflows, initial states, event sequences and `now` values, running the interpreter twice on identical inputs produces a resulting state and action log that are deeply equal, including entry order, and the action log contains no wall-clock timestamp or random value.

**Validates: Requirements 17.3**

### Property 24: The interpreter always ends in a declared state

*For all* Workflows and event sequences, after every applied event (accepted or rejected), the current state is one of the states declared in that Workflow.

**Validates: Requirements 17.8**

### Property 25: A rejected event changes nothing

*For all* Workflows and event sequences, when an event is rejected for having no enabled Transition, the current state and record store afterward are deeply equal to their values beforehand, and no Approved_Action is invoked.

**Validates: Requirements 17.9**

### Property 26: Transition selection honors priority and declaration order

*For any* set of two or more Transitions enabled for the same event from the same source state, the interpreter always selects the one with the lowest declared `priority` number, and among Transitions tied on the lowest priority, always selects the first in declared order.

**Validates: Requirements 17.6**

### Property 27: A failed action rolls back the whole transition

*For any* Transition whose actions include one that fails partway through execution, the record store after the rejected step is deeply equal to the record store before the event, and no action declared after the failed one is invoked.

**Validates: Requirements 17.12**

### Property 28: Content hashing is deterministic

*For any* byte array, computing its SHA-256 content hash twice yields the identical 64-lowercase-hex-character string.

**Validates: Requirements 20.5**

### Property 29: WeaveGuard analyzers honor their shared contract

*For any* analyzer registered in `runAnalyzers` and any WeaveSpec_Document, calling that analyzer twice on the same document returns deeply equal, identically ordered `ValidationIssue` lists, and an analyzer that finds no problem returns an empty list.

**Validates: Requirements 24.1**

### Property 30: WeavePort export/import round-trip

*For all* valid Projects, exporting the Project to a WeavePort_Package and then importing that package produces a WeaveSpec_Document whose serialization is text-identical to the serialization of the original document.

**Validates: Requirements 25.4**

### Property 31: A content-hash mismatch always and only fails import with PACKAGE_HASH_MISMATCH

*For any* WeavePort_Package byte buffer, import fails with code `PACKAGE_HASH_MISMATCH` if and only if the SHA-256 hash recomputed from the package's `spec` text differs from the package's stored `contentHash`.

**Validates: Requirements 25.3**

### Property 32: Export is gated exactly by validator errors

*For any* WeaveSpec_Document, `exportProject` produces a package if and only if `validate()` (after schema parsing) returns zero `error`-severity issues; otherwise it produces no package and returns those issues.

**Validates: Requirements 25.1, 25.9**

### Property 33: The fixture scanner's pattern detection is exact and deterministic

*For any* string content and any allow-list, the fixture scanner reports an `UNALLOWED_REAL_DATA_PATTERN` match if and only if the content contains a substring matching the email, phone or national-id pattern category that is not present in the allow-list, and scanning the same content twice yields the same matches.

**Validates: Requirements 26.5, 26.6**

### Property 34: The Feature_Matrix checker flags exactly the malformed rows

*For any* generated set of Feature_Matrix rows, the checker reports `DUPLICATE_REQUIREMENT_ID` if and only if some `Requirement_ID` appears in more than one row, `MISSING_TEST_REFERENCE` if and only if some row has status `verified` and an empty test reference, and `INVALID_MATRIX_ROW` if and only if a row's `Requirement_ID` format, `Priority` or `Status` value is outside the allowed values.

**Validates: Requirements 34.6, 34.8**

## Error Handling

SCHEMWEAVE distinguishes four disjoint error families, each with its own typed shape and its own place in the Code_Registry, so that no catch-all `Error` ever crosses a module boundary unlabeled:

| Family | Shape | Produced by | Surfaced as |
|---|---|---|---|
| `ValidationIssue` | `{ code, severity, path, message }` | `validate()`, parser, migrator, analyzers, importers, port, fixture/matrix scripts | lists rendered next to the affected field/route, or script stdout + non-zero exit |
| `Syntax_Error` / `LIMIT_EXCEEDED` | `{ code: 'SYNTAX_ERROR' \| 'LIMIT_EXCEEDED', line, column, message }` | Expression_Parser | wrapped into a `ValidationIssue` with code `INVALID_EXPRESSION` when it occurs inside a Guard/Business_Rule; surfaced directly with line/column in any dedicated expression-editing UI |
| `Evaluation_Error` | `{ code: 'STEP_LIMIT_EXCEEDED' \| 'TYPE_MISMATCH' \| 'UNKNOWN_FIELD' \| 'DIVISION_BY_ZERO', message, path }` | Expression_Evaluator | returned inline as part of `EvalOutcome`; the Workflow_Interpreter turns a Guard's evaluation error into a `guardErrors` log entry rather than propagating an exception |
| `StorageError` | `{ code, message }` (five codes, see Storage Layer) | Local_Store repositories | `Result<T>`'s `error` branch; the App_Shell's `StorageErrorBanner` renders the two user-facing messages required by Requirement 8.4/8.5 |

**Propagation rule**: nothing in `src/core/**` or `src/storage/**` ever `throw`s across its *public* exported function boundary for an expected failure condition — every public function that can fail returns a tagged result (`ValidationResult`, `EvalOutcome`, `StepResult`, `Result<T>`, `ParseResult`). Internal helper functions may throw (e.g., inside a `try` block wrapping a single Dexie call, or inside an Approved_Action implementation, where the throw is deliberately used as the rollback trigger described in the Workflow_Interpreter section) but every such throw is caught before the enclosing public function returns. A lint rule and a small `tests/core/no-throw-boundary.test.ts` (which calls every exported function from a crafted bad input and asserts it returns rather than throws) enforce this.

**App_Shell error surfaces**: Next.js `error.tsx`/`global-error.tsx` catch *unexpected* render-time exceptions (bugs, not modeled failure modes) and show the generic 200-character-summary-plus-retry UI (Requirement 11.5); modeled failures (a `StorageError`, a `ValidationIssue` list, an `EvalOutcome` error) are never allowed to reach that boundary as a thrown exception — they are rendered by the specific page as inline, typed UI state (an issues list, a banner, a form-field message), which is both more informative to the user and keeps the generic error boundary reserved for genuine bugs.

**Fail-closed default**: every gate in the system (draft save, publish, package import/export, migration) is fail-closed — on any ambiguity or internal failure during a check, the default is to reject the operation and leave existing stored state untouched, never to proceed optimistically. This is why `importPackage`'s five checks (size, resource limits, hash, full load pipeline) run in strictly increasing cost order and each one that fails stops immediately rather than accumulating partial state.

## Testing Strategy

### Test project layout

Vitest is configured with three projects (`vitest.config.ts` workspace config), matching the three runtime environments this design's core/storage/UI split requires:

| Project | Environment | Covers |
|---|---|---|
| `core` | `node` | `src/core/**` — WeaveSpec, Expression Language, Workflow_Interpreter, Code_Registry, WeaveGuard interface, WeaveFusion interface |
| `storage` | `node` + `fake-indexeddb/auto` | `src/storage/**` |
| `ui` | `jsdom` + `@testing-library/react` | `src/components/**`, `src/app/**` (non-e2e render/interaction tests), the contrast-ratio pure-TS test |

fast-check is wired into the `core` and `storage` projects via a shared `tests/support/fc-config.ts` exporting `fc.configureGlobal({ numRuns: 100 })` imported by every property-test file, so every property test runs at least 100 generated cases per Requirement 29.1 without each test file repeating the configuration, and every property test prints its random seed on failure (fast-check's default failure output already includes the seed and the shrunk counterexample, satisfying Requirement 29.8 with no extra code).

### Mapping to the Correctness Properties

Each of the 34 properties above becomes exactly one `it.prop`/`fc.assert(fc.property(...))` test, tagged in a comment immediately above it:
```ts
// Feature: schemweave-platform, Property 4: For all valid WeaveSpec_Documents produced by parsing
// text t, serializing the parse result and parsing the serialized text produces a document deeply
// equal to the first parse result.
it('round-trips through serialize/parse', () => {
  fc.assert(fc.property(arbitraryWeaveSpecDocument(), (doc) => {
    const text1 = serializeWeaveSpec(doc);
    const { document: doc2 } = parseWeaveSpec(text1);
    expect(doc2).toEqual(doc);
  }));
});
```
Custom fast-check arbitraries live in `tests/support/arbitraries/`: `arbitraryWeaveSpecDocument()`, `arbitraryExpr(maxDepth)`, `arbitraryWorkflow()`, `arbitraryEventSequence()`, `arbitraryFeatureMatrixRows()`, each documented with the shrinking-friendliness note from the Expression Language subsection (bias toward small/shallow shapes, hard cap at the grammar's own limits so every generated value is valid by construction rather than relying on `fc.pre()` filtering, which would otherwise discard most generated cases).

### Unit tests for every Foundation Code_Registry entry (Requirement 29.3, 29.10)

`tests/core/registry/codes/*.test.ts` contains one test file per code family (validator codes, parser/evaluator codes, workflow rejection codes, storage codes, package codes, fixture/matrix codes, the `SPEC_MIGRATED` audit code), each asserting: a crafted triggering input produces an issue/error/result with that exact code and the severity the owning requirement states, a crafted valid/non-triggering input produces no such issue, and (for `INVALID_EXPRESSION` specifically) that the returned JSON path points at the offending expression. Every such test calls the shared `markCovered(code)` helper so `tests/core/registry/coverage.test.ts` (run last) can assert every Foundation-phase `CodeEntry` was exercised by at least one test, failing with the exact list of any gaps — this is the automated test required by Requirement 29.10's "fails when a Foundation Code_Registry entry is referenced by no test."

### Storage tests

All of `tests/storage/**` imports `fake-indexeddb/auto` before `src/storage/db.ts`; each test file calls a shared `resetDb()` helper between tests (delete and recreate the IndexedDB database) so tests are independent despite sharing a module-level Dexie singleton. Property tests here (Properties 15, 17, 18, 19, 20) generate random batches/sequences of records and exercise the real Dexie code path, not a mock, so a bug in an actual IndexedDB transaction boundary would be caught.

### UI tests

Component and page-level tests use `@testing-library/react` against jsdom for things that do not need a real browser (rendering a `<PlaceholderPage>` with given props, the `<StorageIndicator>` always rendering its literal text, keyboard navigation through `<MobileNav>`, the `cn()`/`cva` variant outputs of `ui/*`). The pure-function contrast-ratio check (no DOM) lives alongside these as a plain Vitest test. Snapshot/visual regression testing is intentionally not introduced for the small, hand-styled component set in the foundation phase — the explicit contrast/keyboard/viewport assertions above are considered sufficient and avoid snapshot-test brittleness; this is a deliberate choice, revisited only if the component inventory grows materially.

### End-to-end tests (Playwright)

`playwright.config.ts` runs Chromium only (foundation scope; Firefox/WebKit are not added without a stated need), with `webServer: { command: 'npm run build && npm run start', port: 3000, reuseExistingServer: !process.env.CI }` — a production build-and-start rather than `next dev`, chosen because the nonce-based CSP's `force-dynamic` behavior and security headers are proxy/production-path concerns that `next dev` does not exercise identically (dev mode relaxes CSP for its own HMR needs); e2e assertions about header presence and strictness must run against what Vercel will actually serve. Suites:
- `tests/e2e/landing-theme-planned.spec.ts` — the one required end-to-end flow (Requirement 29.4): load `/`, assert "SCHEMWEAVE" and the exact tagline are visible; select dark theme, assert it applies without a full reload and survives a reload; open a `planned` route and assert "Planned" is shown. Must complete within 60 seconds.
- `tests/e2e/headers.spec.ts` — fetches a route directly and asserts the CSP (`script-src` containing neither `unsafe-inline` nor `unsafe-eval` in production), `X-Content-Type-Options`, `Referrer-Policy` and `frame-ancestors` headers are present and correctly shaped.
- `tests/e2e/viewport-overflow.spec.ts` — for each of the 22 routes, sets viewport width to 320px and to 1920px and asserts `document.documentElement.scrollWidth === document.documentElement.clientWidth` (no horizontal page scroll).
- `tests/e2e/accessibility.spec.ts` — runs `@axe-core/playwright` against the landing page and one representative placeholder page, asserting zero violations of the `wcag2a`/`wcag2aa` rule sets relevant to contrast and keyboard/ARIA structure already designed for above.

### Performance_Targets

Numeric time/size budgets (Expression evaluator step limit aside, which is a hard functional limit, not a Performance_Target) — e.g. Requirement 17.4's 100ms interpreter budget, Requirement 11.9's 1000ms navigation budget — are measured, not asserted as hard pass/fail gates in CI, per their own definition in the Glossary. `scripts/bench.ts` runs a fixed battery (100-state/500-transition workflow stepped N times; navigation timing via Playwright's performance API) and writes timings plus the reference environment (OS, CPU class, browser, Node version) to a small JSON file that `docs/TESTING_STRATEGY.md` references; it exits 0 unconditionally (it is a report, not a gate) so a slow machine never fails CI, while still giving a documented, reproducible number for the reference environment Requirement 29.12 requires.

### Requirement-to-test-type mapping (summary)

`docs/TESTING_STRATEGY.md` records, per Requirement 29.5, exactly one label for every `[Foundation]` criterion (property test / unit test / integration test / end-to-end test / none-with-reason); the table above's "Testable" column already fixes most of that mapping. Criteria labeled `none` (e.g. Requirement 1.1 "element retrievability," Requirement 7.1's "no macro execution" absence-claim, Requirement 16.6's documentation-content rule) each get a 1–300 character reason in that document, such as "architectural property with no runtime behavior to execute" or "documentation completeness, not a code behavior."
