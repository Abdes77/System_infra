# TLFKS02a: review

One small problem found and fixed; no error in the expected answers.

## Found and changed

1. **Minor: the generator came from another package.** `packages/finder/test/law.reference.ts` imported `rng` from `packages/runtime/test/offline/model/prng.ts`, because `test/random.ts` of TLFKS01b was missing from the builder's tree. It now uses `mulberry32` and `picker` of `./random.ts`, as the brief asks. The draws are the same and in the same order, so the generated cases did not change: seed 39107, 100,000 cases, `allowed` 34,778, `said_no` 4,966, `country_unknown` 3,802, `country_closed` 25,913, `legal_form` 14,045, `address_kind` 7,108, `no_evidence` 9,388, exactly the numbers of the builder's report.
2. **Minor: the decision about that import is void.** Its line is removed from `docs/DECISIONS.md` (it was this step's own). For the calling session: do **not** copy the first line under "Decisions" of `autobuild/reports/TLFKS02a.md`, nor its first deviation; the two other decision lines stand.

No test was added: the change alters no behaviour, and the existing tests of the generator cover it.

## Checked

- `CASES_LAW` against design 6.1 and 6.2: the open rows and forms are exactly those; the closed rows are DE e-mail, US and GB calls.
- Every expected answer against "The rule", the days (30 and 31 days, leap days, turn of the year, days that are not real) by hand. Each trap of the brief has a case. The pair `country_unknown` with `country_closed` cannot occur, as the builder says.
- `referenceAnswer` has a table of its own, imports only types from `src` and from `law.cases.ts`, and reckons days without `Date`.
- A scratch guard written from the rule (not in the tree) agrees with all 176 cases and all 100,000 generated ones. 25 deliberately wrong versions of it were tried (wrong limit of days, future days, lenient dates, small letters, `open` ignored, one country enough, address or evidence asked for calls, neighbouring noes swapped, missing or double duties and others). The written cases catch 24; the last swaps the pair that cannot occur, so its answers are right. The generated cases catch 23: besides that one they miss a guard that trims the country code, which a written case catches.
- No frozen file and no frozen contract file changed; nothing was copied from elsewhere. Size: 544 lines for the three test files.

## Commands, after the change

- `node packages/finder/test/gate.mjs purity surface internal internal.node law-cases`: `gate ok`, exit 0. This is the full list of the brief, which the builder could not run. `law-cases` has 184 passed tests, none skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The line with seed and counts is printed by the test, but vitest's default output on this machine hides it for a passed test; `--reporter=verbose` shows it. The seed also stands in the test's title.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.
