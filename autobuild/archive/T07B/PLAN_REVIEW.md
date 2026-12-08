# Plan review of track T07B

Three read-only critics (completeness and architecture; step design; model, effort and cost)
read `autobuild/PLANNING.md`, the spec, design part 7, the plan and the briefs. Their findings
were consolidated into 33 items. After round 1 the plan has 18 steps (it had 14):
T07BS02, T07BS10, T07BS11 and T07BS12 of the first plan were each split in two, and the steps
were renumbered in build order. Round 2 changed no step count.

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| 1 | Remove `fable` from `plan.models` | Applied. Models are haiku, sonnet, opus. Fable builds nothing (CHAIN.md), and no step changes tenant isolation, sign-in or permissions (design section 5: T07B needs no isolation review), so a retry ladder must stop at opus at high. |
| 2 | Delete `pg_ctlcluster` gate checks | Applied. It is now an instruction in the briefs only; verify runs `tools/db/ensure.mjs`. |
| 3 | Drop checks that verify already runs | Applied: layout, pins, licences, imports, no-eval, `pnpm check` and the per-package typecheck are no longer step checks. |
| 4 | Protect each guard test from the step after the one that writes it; `packages/records` protected in the toExpr step | Applied. Imports and keys tests from T07BS02; corpus, envs, format, shape test and FORMULAS.md from T07BS04 (T07BS03 may not touch FORMULAS.md, the format or T07BS02's files); `sources.test.ts` from T07BS06; `expr.test.ts` from T07BS08; `corpus.test.ts`/`corpus-run.ts` from T07BS09; `functions-complete.test.ts` from T07BS13; `packages/records` in T07BS07. |
| 5 | Hardening depends on the functions and adapter steps | Applied. T07BS16 depends on T07BS10, T07BS12, T07BS13, T07BS14. |
| 6 | Name the shared files outside design 10.6; layout counts from the list | Applied. T07BS01 names `.dependency-cruiser.cjs`; T07BS15 names `packages/i18n/src/init.ts` and `packages/i18n/test/i18n.test.ts`; T07BS18 records them in DECISIONS. layout.mjs prints counts from `expected.*.length`. |
| 7 | Compute expectations with scripts; `span` on every issue; shape test checks it | Applied in T07BS02 and T07BS03. |
| 8 | Errata overlay `corpus-corrections.json` | Applied. It is created by T07BS02, applied by `loadCorpus` and not protected. Each entry cites a FORMULAS.md heading, which the shape test checks. Implementing steps add an entry instead of stopping, and reviewers confirm it. T07BS17 lists the entries and T07BS18 records them in DECISIONS. |
| 9 | Each function in two examples, boundary regex | Applied (`callsOf`, `(?<![A-Z0-9_])NAME\s*\(`), in T07BS03. |
| 10 | Split the corpus step | Applied: T07BS02 (document, format, envs, shape test, function-free examples) and T07BS03 (function examples, `reference.json`, the every-function and every-code checks); both opus/high with an opus/high review. |
| 11 | Settle depth, nodes, steps, empty first arguments, lists, name collisions, `cross`, `LABEL` without label, `NOT (x)` | Applied as settled rules in T07BS02. Parse tests now include 2,000 nested parentheses and 3,999 unary minus signs (T07BS04). |
| 12 | `money_needs_round` against design 10.3 and the `value` purpose | Applied as `CheckOptions.moneyRound`. `planFormula` passes it for `computed` and `default`. A stored money field therefore writes `ROUND(quantity * unit_price)`, which T07BS18 records. Each form of design 2.26 has corpus examples with and without the option. |
| 13 | One definition of `missingFunctions` | Applied with the same wording in T07BS06 and T07BS08, and used by T07BS10. Names outside `FUNCTION_NAMES` always run and must give `unknown_function`. |
| 14 | Checker rules keyed by flags, not names | Applied: `FunctionDef.money`, `options` and `label` are set in T07BS01. The checker reads the flags, tested with test-only names. The check and eval entries import `functions/all.ts`. |
| 15 | Rollup typing from a fixed table; no second MIN/MAX | Applied. The table is in T07BS06. T07BS10 owns no rollup typing, and `aggregate.ts` defines only SUM, AVG and COUNT. |
| 16 | toExpr tests on hand-written plans; `filterOps` the only source; long literals refused | Applied in T07BS07. T07BS09 and T07BS10 keep `expr.test.ts` passing (it is protected from T07BS08). |
| 17 | Volatile in WHERE; `scope.today`; `Need.where` within parseExpr limits | Applied in T07BS06 (volatile), T07BS07 (flattened, depth 9 and 198 nodes) and T07BS12 (`opts.scope`, a `TODAY()` case). |
| 18 | Limits on every intermediate value | Applied in T07BS05 (`pow` loop, `checkTextSize`), T07BS08 (every produced value) and T07BS09 (size checked before allocating). |
| 19 | Sources regex and the `toJsNumber` case | Applied in T07BS05. |
| 20 | Import-closure test; `stripPositions` in a neutral file | Applied in T07BS01 (closure walk) and T07BS04 (`src/tree.ts`). |
| 21 | `FieldInfo.unusable`; mapping by string with a default | Applied in T07BS01, T07BS06 and T07BS11. |
| 22 | Restricted readers in rollups; MIN/MAX cap documented; sort to stop early | Applied in T07BS12 (four cases, sort by measure) and T07BS02 (the 2,000-record cap in FORMULAS.md). |
| 23 | Browser half without parser and `@erp/db` | Applied both ways: `@erp/records/formula` (browser) plus `@erp/records/formula/server` (planning and loading) in T07BS11, and a bundle case in T07BS14. |
| 24 | Import rules for consumers decided once | Applied in T07BS01: records, server and server-admin get any entry; blocks, runtime and builder get `index`, `eval` and `print` only; config gets none. T07BS18 writes this into ARCHITECTURE. |
| 25 | Plans are data: JSON round trip | Applied in `runExample` (T07BS08) and check.test (T07BS06). |
| 26 | Strict KPI targets behind `FORMULA_KPI=1`; smoke set in verify | Applied in T07BS13 and T07BS14 (500 generated, 2,000 ms deadline, loose size and time bounds). The KPI commands and acceptance checks use `FORMULA_KPI=1`. Assertions are on counted outcomes. |
| 27 | SQL comparison not vacuous | Applied in T07BS13: at least 80 % translate, every form on every class, literals of 16 or more digits. |
| 28 | Split the adapter | Applied: T07BS11 (env, values, row, plans, exports; opus/high, opus/medium review) and T07BS12 (loading; opus/high, opus/high review). |
| 29 | Split the proofs | Applied: T07BS13 (generator, generated cases, SQL; opus/high, opus/high) and T07BS14 (browser run, bundle, speed; sonnet/high, opus/medium). T07BS14 may tune code within targets without changing a result. |
| 30 | Split messages from hardening | Applied: T07BS15 (sonnet/medium, opus/medium) and T07BS16 (opus/high, opus/high). |
| 31 | First full-corpus step at high, may fix sources | Applied: T07BS10 at opus/high owns listed fixes in `src/**`, but not the rollup typing and the rollup node unless listed with a reason. |
| 32 | Checker review at high; package step on sonnet/high | Applied. |
| 33 | Acceptance builder runs only the KF commands; gate runs e2e and K1 to K7; verdicts in the docs step | Applied: T07BS17 on sonnet/medium; the "not worse" verdicts are in T07BS18. |

Not applied: none.

## Round 2

| # | Finding | How applied |
| --- | --- | --- |
| MUST 1 | No entry exports the value helpers that T07BS11 and T07BS12 need | T07BS08 re-exports `dec`, `plain`, `checkRange`, `fromJsNumber`, `toJsNumber`, `toStoredNumber`, `toMinor`, `fromMinor`, `roundMoney` from `@erp/formula/eval` (browser-safe), with a done-when item. T07BS11 and T07BS12 list them under Read and import them only from that entry. T07BS18 records them in ARCHITECTURE and DECISIONS as an addition to design 4.3. |
| MUST 2 | Round 1 #4 was only partly applied | Protect lists and "Do not change" sections now name: `expr.test.ts` in T07BS13, T07BS14 and T07BS16; `gen.ts`, `generated.test.ts` and `to-expr-sql.test.ts` in T07BS14 and T07BS16; `corpus-browser`, `bundle`, `speed` and `messages` tests in T07BS16; the records `env`, `values`, `plans` and `load` tests in T07BS13, T07BS14 and T07BS16; and the imports, keys, sources, expr, corpus, corpus-run and functions-complete tests in T07BS15. To guarantee these files exist, T07BS14 now depends on T07BS13 and T07BS16 on T07BS15. |
| SHOULD 3 | A missing protected path disables the whole protect list | T07BS02 has a new plan check (and a done-when item) that each of its eleven corpus files exists and holds a non-empty array. A script checked every protect path in the plan: each exists now or is created by a step the protecting step depends on, directly or through its dependencies. |
| SHOULD 4 | Interpreter depends on toExpr | T07BS08 `depends_on` is now T07BS06 and T07BS07. |
| SHOULD 5 | The protected files bind the reviewer too | The sentence is added to "Do not change" of T07BS04 to T07BS16. |
| SHOULD 6 | `callsOf` without whitespace; call forms of AND, OR, NOT | T07BS02's `callsOf` uses `(?<![A-Z0-9_])NAME\(`, so the operators `AND`, `OR` and `NOT` are allowed in the function-free examples. T07BS03 requires two examples each of `AND(...)`, `OR(...)` and `NOT(...)`. |
| SHOULD 7 | Money rounding through relations and rollups | New settled rule in T07BS02, implemented in T07BS06: money fields reached through a `via` path and `SUM`, `MIN`, `MAX` money rollups count as money fields; an `AVG` money rollup needs `ROUND`. T07BS03 adds one accepted and one refused example for each of the three; T07BS18 records the rule. |
| SHOULD 8 | `where` root is nested, not spread | T07BS12 filter is `and(in(...), Need.where.root)` with the root nested; a new load.test case uses a `WHERE` of 100 conjuncts. |

Not applied: none.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": by design. The spec orders the document refresh
  after the acceptance run (CHAIN.md: "the acceptance run of the track ..., then the refresh of
  the documents"). T07BS18 only adds lines to documents; its greps and the added-lines check
  prove it, and `pnpm verify` runs after it. The KPI readings come from T07BS17, which is kind
  accept.
