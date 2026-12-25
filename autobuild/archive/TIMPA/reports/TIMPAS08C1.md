STATUS: DONE

The work of TIMPAS08C was applied from its patch and read against the rules. Its open test is corrected, and the wrong answer of `openOf` is proven and repaired.

## Done when

- `pnpm verify` exits 0: `Test Files 1619 passed | 26 skipped (1645)`, `Tests 64983 passed | 48 skipped (65031)`, `verify: ok in 1334.8 s`, last line `exit 0` (`.tmp/timpas08c1-verify.log`). No test was skipped by this step.

Verify: exit 0

- The new test file passes: the first check gives `68 tests passed` (`plan-size`, both `header-currency` files and `ai-map-long-header`).
- All of the three folders: `pnpm test packages/intake/ packages/server/test/intake/ packages/server/test/ai-eval tools/kpi/test/intake-map.test.ts` gives `Tests 2842 passed (2842)`.
- `node tools/kpi/intake-map.mjs --print --gate` exits 0: KIMP8 100 % (30 of 30); KIMP2 has no value without a model key, as before.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0.
- The sections asked for are below.

## `openOf`: the suspicion was right

With the tests written first and the old `openOf`, 4 of the 5 failed. There were two faults:

- For a header over 10,000 signs that means a reference it said `reference_unresolved`, where `proposePlan` says `column_unmatched`.
- Such a header also took the reference from an ordinary column `Buyer firm` beside it, which was then `column_unmatched`.

Both are repaired: `ai-map-open.ts` now matches such a column as one without a name, as `propose.ts` does. The limit of 10,000 stands there as a constant of its own, because `@erp/intake` may export nothing new. The call never asked twice, before or after: one turn when another column is open, none when the long header stands alone. Tests hold both.

## Beyond the tests

A throw-away script made 300 random files of five tables, one of them hostile (long names of blanks, control signs, half surrogates or U+FDFA, large maps, a long table name). Every plan passed `planSchema`, `planIssues` and the limit of bytes. No table or column was silent, and no ordinary table lost a column or its object to the size.

Tests corrected:

- `edge.test.ts`, `edge: 20 of them make a plan that keeps its limits`: four lines changed (git counts three removed, because the test added beside it holds the old first line again). The headers are cut to 10,000 signs, the comment is changed, 17 fields instead of 1, 3 open columns instead of 19. The old expectation, a new field from a header of over 100,000 signs, is forbidden by rule 1. Added beside it: a test with the old 20 headers, no field and 20 columns in `open`.
- `header-currency.test.ts`, the list in `set apart, or the only capitals, it is a code`: `price_try` and `PRICE_TRY` were removed. They are questions in the new test beside it, with `top_price`, `total_all_sites` and `price_all` (rule 6).
- `ai-map-header-currency.test.ts`: no line held the old rule, so none was changed; one line of headers and one test were added.

Exports changed: none.

Outer blanks: no, not built. I tried counting the signs without the outer blanks. All figures below stayed the same and no existing test changed its result; only 10 tests new in TIMPAS08C and in this step failed. So nothing existing needs it, and the plan must name the column as the table does, which would bring the long name back into the plan.

Figures: before (the old source files put back for one run) and after are the same, no difference.

- rules only, all tables: right 76.4 % (282 of 369), wrong 0 %, type 81.9 % (50 of 61)
- ceiling, all tables: right 99.7 % (368 of 369), wrong 0 %, type 100 % (61 of 61)
- held-out, rules only: right 75.1 % (103 of 137), type 80.9 % (17 of 21); ceiling: right 99.2 % (136 of 137), type 100 %
- fresh, rules only: right 45.2 % (57 of 126), wrong 0 %, type 61.9 % (13 of 21)
- fresh, rules and stand-in: right 100 % (126 of 126), wrong 0 %, type 100 % (21 of 21)

Test findings: none.

Deviations:

- A too long header that says `Currency` is never the currency column, but the amounts beside it become a question. Treated wholly as a column without a name, euros would be read as the workspace's kronor in silence.
- The type of a table is still read from such headers. Without it tables A and B of the case would have no type and lose their `Phone`.
- A bracket on one side only (`Price (all`) no longer makes a word a code: the brief says brackets round the code.
- The names a reference repeats count for the table it refers to, so that ordinary tables do not pay for its long name.

These four came with TIMPAS08C's work; its lines are in `docs/DECISIONS.md` already.

Existing code: no search; this is the platform's own plan format.

Skipped: none.

For the chain session:

- A reference column cut only for the size of its own table is `column_unmatched` for `proposePlan`, while `openOf` should call it `reference_unresolved`: the plan does not show why a field is missing. Read from the code, not run; it is older than this step, and the column is open either way.
- TIMPAS08C measured that matching many long headers of many words is slow (19.6 s for 50 tables of 500 names of 10,000 signs). That is in `headers.ts`, outside this step, and I did not measure it again. The cut itself is within the 2 s of rule 5.
