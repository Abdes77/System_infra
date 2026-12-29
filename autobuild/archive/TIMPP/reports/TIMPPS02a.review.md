# Review of TIMPPS02a

One problem found, in the tests. The code in `packages/intake/src/profile-match.ts` is unchanged.

1. **Medium, missing test (C1, C3).** `matchProfile` counts an alias group once, however many headers of the table fit it. No test held that: with the line that does it removed, all 17 tests still passed. Without it, a file with `Last name` and `Surname` but no first name would be recognised, which is a wrong guess. Resetting that count between tables was held only by the speed test.
   Added to `packages/intake/test/profile-match.test.ts`: `match: two headers of one group count once and do not stand in for a missing group`. It fails when either line is removed, and passes with the code as built.

## What was checked

- C1 to C3, the two tables of one name, and the denominator, read against the brief, TIMPP-DETAILS and the three lines in `docs/DECISIONS.md`.
- The matcher against a plain reference written from the rules, on 20,000 random small uploads and profiles (a temporary test, removed): the same answer each time. The reference used `groupHeaders`, so `matchProfile` and the function TIMPPS02b will use agree on which groups a table has.
- Three more faults put in by hand (optional groups not counted, first instead of last part of the name, tables without columns counted): each fails a test.
- Table names as the readers make them (`<path>/<sheet>`, repeated names with `_2`) fit the file name rule.
- The speed case: every group of every table is present, all tables fit, and each profile is within 1,000 bytes of the limit and accepted by the schema.
- Exports: one line for the function, one for the type; `groupHeaders` is not exported from `index.ts`. No file outside "Owns" was changed, nothing was copied, no frozen contract file was changed.

## Commands after the change

- The step's checks from `autobuild/plan.json`, one by one before this file existed: each exit 0 (`1133 tests, every label counted`).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as TIMPP-DETAILS A says for reviewers. The builder's full run was before the added test.
