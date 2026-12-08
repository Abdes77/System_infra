# Spec of track T07B: the formula language

Part 7 of `docs/plan/BUILD_ORDER.md`, first half of work group F4 of `docs/plan/ROADMAP.md`;
decision record 017. The design is `docs/design/part-07.md` (sections 2.12 to 2.19, 4.3, 4.4,
10.1); it holds the exact names and this spec points at them. Step ids are `T07BS01` to
`T07BS14`. No migration, no online step, no procedure, no feature key. Branch
`claude/final-build-t07b`. Needs: no other track. It adds one package and one folder; the only
existing files it edits are named in design section 10.6 (`tools/checks/layout.mjs`, the catalog
and `tools/checks/pins.mjs`, `packages/records/package.json`, the i18n locale folders).

Words: a *formula* is a text such as `price * quantity`. The *tree* is the formula after
parsing. A *plan* is the tree after type checking, with its result type and what it reads. The
*interpreter* walks a plan and returns a value; nothing is ever turned into code. A *rollup* is
an aggregate over the records that point at a record. *Volatile* means the result depends on
the time or the user.

## Where the track starts

- Conditions exist as JSON (`{ v: 1, root }`, `packages/records/src/expr/`), evaluated in the
  browser by `evaluate` and in SQL by `compileExpr`; the frozen cases pin version 1.
- No formula code, no parser library and no decimal library are in the repository.
- `tools/checks/layout.mjs` allows a fixed list of packages.
- `RecordStore` has `getMany` and `totals`; `SchemaView` lists record types and fields with
  `key`, `type`, `options`, `targetTypeId`.

## Requirements

- **Q7.21 Package.** `packages/formula` (`@erp/formula`) exists with the seven entries of
  design 4.3, imports no workspace package, and is in the layout check. Chevrotain and the
  decimal library are pinned, their licences read from the installed packages are on the allowed
  list of `CLAUDE.md`, and only `src/parse/` imports Chevrotain (a test of the import graph).
- **Q7.22 Language document and corpus.** `docs/FORMULAS.md` states every rule of design 4.3
  with examples; `packages/formula/test/corpus/*.json` holds at least 300 examples in the form
  `{ name, formula, env, record, expected }`, covering every operator, every function, every
  issue code and every error code. The corpus is written before the implementation and the
  implementing steps do not change an expected value; a wrong expectation is reported and
  corrected by its own reviewed change.
- **Q7.23 Parser and printer.** `parseFormula` accepts the grammar of design 4.3 and returns
  issues with positions otherwise; `printFormula(parse(x))` parses to the same tree; limits
  `too_long` (4,000 characters), `too_complex` (500 nodes), `too_deep` (32).
- **Q7.24 Values.** Exact decimals; money as decimal with currency; dates, date-times,
  durations as design 4.3; conversion of numbers to text in plain decimal form; no binary
  floating point in any arithmetic path (a test greps the sources for `Number(`, `parseFloat`
  and `Math.` outside `values/convert.ts`).
- **Q7.25 Type checker.** `checkFormula` resolves names through `TypeEnv` (fields, dot paths up
  to two relations, reverse relations, variables, options by id or label), applies the type
  rules, enforces `allow` and `expect`, the money rounding rule (design 2.26) and
  `where_not_filterable`, and returns a `Plan` with `deps`, `needs`, `volatile`, `cross`.
- **Q7.26 Interpreter.** `evaluatePlan` is synchronous, pure for a given context, follows the
  empty-value rules of design 2.16, returns error codes and never throws for a value error.
  Function lookup is by `Map`. No `eval`, `new Function`, dynamic import or property access on
  a host object by a name taken from a formula.
- **Q7.27 Limits.** 10,000 steps, lists of 200, text of 10,000 characters, the deadline checked
  every 256 steps; each gives its code (`limit_steps`, `limit_size`, `limit_time`).
- **Q7.28 Functions.** Every function of design 4.3 exists through `defineFunction` with a
  catalog key `formula:fn.<NAME>`; `functionList()` returns them; rounding is half away from
  zero; date functions use `Intl.DateTimeFormat` with an explicit time zone.
- **Q7.29 Translation to conditions.** `toExpr` accepts exactly the subset of design 4.3 and
  answers `not_filterable` with a position otherwise; every result passes `parseExpr`.
- **Q7.30 Adapter: types and values.** `formulaEnv`, `toFValue`, `fromFValue`, `rowContext`
  (design 4.4): names per design 2.19; a hidden field does not exist; a stored number has 15
  significant digits; money converts to whole minor units or is refused.
- **Q7.31 Adapter: loading.** `loadNeeds` and `evalOnRecords` load relation paths with one
  `getMany` per hop and target type for all rows, and rollups with one `totals` per rollup;
  `partial` as design 4.4; the number of store calls for 50 rows does not depend on the number
  of rows (a test counts them).
- **Q7.32 Adapter: planning.** `planFormula` with the six purposes of design 4.4.
- **Q7.33 Browser equals server.** The corpus runs in the browser the way
  `expr-browser.test.ts` runs today and gives the same results to the last digit.
- **Q7.34 SQL equals evaluator.** For generated formulas of the subset and generated rows,
  `evaluatePlan`, `evaluate` of the `toExpr` result and the rows selected by `compileExpr` agree.
- **Q7.35 Generated cases.** A seeded generator (`packages/formula/test/gen.ts`) produces 10,000
  formulas: parse, print, parse again gives the same tree; none makes the checker or the
  interpreter throw or run past the deadline.
- **Q7.36 Size.** The bundle of `@erp/formula/eval` with the decimal library is at most 25 kB
  gzip and contains no Chevrotain module.
- **Q7.37 Messages.** Catalog namespace `formula` holds a text for every issue code, error code
  and function, in every locale folder (the test language included).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KF1 corpus | 100 % of at least 300 examples, server and browser | `pnpm test packages/formula/test/corpus.test.ts` and the browser run |
| KF2 generated cases | 10,000 cases, 0 differences | `pnpm test packages/formula/test/generated.test.ts packages/records/test/formula/to-expr-sql.test.ts` |
| KF3 size of the eval entry | at most 25 kB gzip, no Chevrotain | `pnpm test packages/formula/test/bundle.test.ts` |
| KF4 speed | 10,000 evaluations of `corpus/reference.json` in at most 250 ms | `pnpm test packages/formula/test/speed.test.ts` |
| K1, K2 | unchanged: 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K3, K6, K7 | not worse | `pnpm accept:run --only kpi:k3,kpi:k6,kpi:k7` |

K4 and K5 are not measured: no migration, no online step, signup untouched.

## What changes for people using the app

Nothing yet. The track delivers the language that computed fields (T07D), workflows (part 8)
and reports (part 10) use.

## Frozen clauses changed

None. `expr-cases.json`, records.md §4 and §5 stay as they are (design 2.14). If a frozen test
fails, the step stops and reports.

## Out of scope

Any use of formulas in the configuration, the store, the builder or a block (T07D). A version 2
of the condition format. User-defined functions. Functions that read data. Mutation testing.

## Decisions taken by default

- Chevrotain in the version decision 017 names if the registry has it, otherwise the newest
  release under Apache-2.0; `big.js` as the decimal library, with the fallbacks of design 2.15.
  T07BS01 reads both licences from the installed packages. Nothing is copied into the
  repository, so `THIRD_PARTY.md` gets no line unless a file is copied.
- The configuration will store formula text only; plans are derived (design 2.13). This track
  therefore gives no storage format for trees beyond the JSON `Node` sent to browsers.
- Comparisons with an empty value are false, as in records.md §4.4 (design 2.16).
- The generator is hand-written and seeded; no property-testing library is added.
- `LABEL` uses the base language `en`.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T07BS01 | Package and libraries | build | `packages/formula` with `package.json`, the seven entries as empty modules, types of design 4.3 in `src/types.ts`, `FORMULA_LIMITS`, code lists; `layout.mjs` entry; catalog and `pins.mjs` entries; `packages/formula/test/imports.test.ts` (only `src/parse/` imports Chevrotain; no workspace import); a note of both licences in the step report. Proven by `pnpm verify` | opus, medium | opus, medium | Q7.21 |
| T07BS02 | Language document and corpus | test | `docs/FORMULAS.md`; `packages/formula/test/corpus/*.json` (at least 300 examples, `reference.json`); `corpus-shape.test.ts` (every file has the form, names are unique, every operator, issue code and error code of `src/types.ts` and every function name of the document appears in an example). The examples are run from T07BS06 on. Proven by the shape test, `pnpm verify` | opus, high | opus, high | Q7.22 |
| T07BS03 | Parser and printer | build | `src/parse/{lexer,parser,tree}.ts`, `src/print.ts`; `parse.test.ts`, `print.test.ts`. Proven by the tests and the parse part of the corpus | opus, high | opus, medium | Q7.23 |
| T07BS04 | Values | build | `src/values/{decimal,money,dates,duration,convert,text}.ts`; `decimal.test.ts`, `dates.test.ts`, the source test of Q7.24. Proven by the tests | opus, high | opus, medium | Q7.24 |
| T07BS05 | Type checker | build | `src/check/{resolve,types,rules,plan}.ts`; `check.test.ts`. Proven by the test and the issue examples of the corpus | opus, high | opus, medium | Q7.25 |
| T07BS06 | Interpreter and limits | build | `src/eval/{interpret,limits}.ts`; `eval.test.ts`, `limits.test.ts`; `corpus.test.ts`, which runs every example whose formula uses no function (the rest from T07BS07 and T07BS08, selected by the function names in the tree, never by a skip list). Proven by the tests | opus, high | opus, high | Q7.26, Q7.27 |
| T07BS07 | Functions: logic, text, number, money | build | `src/functions/{registry,logic,text,number,money}.ts`; `functions.test.ts`. Proven by the test and the corpus | opus, medium | opus, medium | Q7.28 |
| T07BS08 | Functions: dates, rollups, volatile | build | `src/functions/{dates,aggregate,volatile}.ts`; tests with fixed time zones; the whole corpus passes on the server. Proven by `pnpm test packages/formula` | opus, medium | opus, medium | Q7.28 |
| T07BS09 | Translation to conditions | build | `src/expr.ts`; `expr.test.ts`. Proven by the test | opus, high | opus, medium | Q7.29 |
| T07BS10 | Adapter to records | build | `packages/records/src/formula/{env,values,row,load,plans}.ts`; export `./formula` and the dependency in `packages/records/package.json`; `packages/records/test/formula/{env,values,load}.test.ts` (store-call counts, `partial`). Proven by the tests in both storage settings | opus, high | opus, high | Q7.30, Q7.31, Q7.32 |
| T07BS11 | Browser, SQL and generated cases | test | The browser run of the corpus; `packages/formula/test/gen.ts`, `generated.test.ts`; `packages/records/test/formula/to-expr-sql.test.ts`; `bundle.test.ts`; `speed.test.ts`. Proven by the commands of the KPI table | opus, high | opus, medium | Q7.33 to Q7.36 |
| T07BS12 | Messages and hardening | harden | Catalog namespace `formula` in every locale; inputs that try to break out (very deep, very long, repeated `&`, huge `POWER`, names such as `constructor` and `__proto__`, text with script and SQL fragments) in `limits.test.ts`; repairs. Proven by the tests, `pnpm check` (no `eval`), `pnpm i18n:test-language` | opus, high | opus, high | Q7.26, Q7.27, Q7.37 |
| T07BS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`; `pnpm accept:run --only kpi:k3,kpi:k6,kpi:k7`; `node tools/accept/run.mjs --floor`; the four commands of KF1 to KF4 | opus, medium | opus, medium | all |
| T07BS14 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the package, the adapter, the rule that plans are data), `docs/HOWTO.md` ("How to add a formula function", "How to use a formula in a new place"), `docs/README.md` (the entry for `docs/FORMULAS.md`), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (design 2.13, 2.14, 2.26 against decision 017). Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T07BS01, then T07BS02. T07BS03 and T07BS04 after T07BS02; they touch
different folders and may run at the same time. T07BS05 after both. T07BS06 after T07BS05.
T07BS07 and T07BS08 after T07BS06, in that order (both edit the registry). T07BS09 after
T07BS05. T07BS10 after T07BS08 and T07BS09. T07BS11 after T07BS10. T07BS12, T07BS13, T07BS14
last, in that order. No step of this track changes tenant isolation, sign-in or permissions, so
none has a Fable review; T07D's reviews cover the places where formulas meet permissions.
