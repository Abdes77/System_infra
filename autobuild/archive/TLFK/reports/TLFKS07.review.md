# TLFKS07: review

No wrong "ok" found in `packages/finder/src/guard.ts`; it is unchanged. Two weaknesses in the tests of the generated cases, both fixed in `packages/finder/test/guard-run.ts`.

## Found and fixed

1. **Medium: a guard that throws failed without its case.** The loop over the 100,000 cases called `mayApproach` bare, so an exception ended the test with the error alone. What is thrown is now caught and told like a wrong answer, with the whole case, what was thrown and the reference. Shown with a temporary fault that throws for a few cases: the whole case is printed.
2. **Medium: under `LAW` a missing duty passed.** The comparison looked at allowed or refused only, so a letter to the United States without `is_advertising` counted as right. An allowed answer must now also hold every duty of `referenceAnswer`. "prints a wrong case whole" got a case for it. The test under `LAW` now also checks that its counts add up to 100,000, as the one under `CASES_LAW` did.

## Checked

- Order of the questions, two countries, forms, the edge of 30 days, unreal days, duties: as in design section 5, Q39.107 and TLFKS02a. The table is read through `lawRowOf` only.
- A temporary probe with 1,000,000 cases, a fifth of the values replaced by values of a wrong type: 53,838 allowed, all of them well typed and equal to `referenceAnswer`; nothing thrown.
- The 100,000 cases: cases and reference answers are made while the tests are collected, every one is judged inside a test, against both tables, in happy-dom and in node. Moving `EVIDENCE_DAYS` to 31 fails, with the case printed. Measured in node: 365 ms and 213 ms, against vitest's limit of 5 s. No test has a time limit of its own (the calling session's order; the brief says 60 s).

## Not changed

- `lawRowOf` (TLFKS06) takes the first of several open rows of one country and channel, and a second row whose `open` is a text does not close. `LAW` cannot hold either (its reader and `law-run.ts` refuse them). It matters only to a caller that passes a table of its own, such as TLFG for staff who tighten: replace the row, or add one with `open: false`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node guard guard.node law-cases`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The lint warnings and infos name no file of this step. The tests of this step, which the package's `tsconfig.json` leaves out, were type-checked with a temporary config: exit 0.
- `pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

Frozen files changed: none. Files copied from elsewhere: none. New lines for docs/DECISIONS.md: none.
