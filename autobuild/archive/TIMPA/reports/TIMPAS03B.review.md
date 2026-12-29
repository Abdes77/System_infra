# Review of TIMPAS03B

One problem found and fixed in `packages/server/src/intake/ai-map-types.ts`, with one new test in `packages/server/test/intake/ai-map-types.test.ts` and one line in `docs/DECISIONS.md`. It was reproduced with a scratch test before the fix.

## Found and fixed

1. **Serious: a reference could silently point to the wrong table.** The rules run for the settled tables alone, so they do not see a table of the same type that is in the plan already. With `Customers` in the plan and `Suppliers` and `Deals` settled together, a column of `Deals` whose ids both tables have was mapped to `Suppliers`, with nothing in `open`. For the whole file `proposePlan` makes no reference there and says `reference_unresolved`. Now such a reference is left out and the column is open as `reference_unresolved`, when a table of the referenced type that had its object before has a column with every value and no repeat (the rules' own condition). A reference only one table can mean is still made; the test has both cases. The rules still run once, for the settled tables only.

## Seen, not changed

- The tests run 34 fixture tables, not the 40 the brief names: only 34 have an expected type, as the builder's report says.
- Objects are tried in load order, not in file order, so at the limit of 50 a referenced table may get the last place before an earlier one. Recorded in `docs/DECISIONS.md`.
- With a repeated table name, all open items of that name stand at its first place in the file. None is lost.
- In a new type an e-mail column named as the owner fills `ownerId` instead of a new field. That is the rules' own result.

## Checked without a finding

By reading: which types are taken and every code; that names and keys in the result come from the file and the targets; the hidden type; `__proto__`; free keys of fields and types; the comparison of errors by count; that the error of `planSchema` is not read beyond `success`; the order of `open`; that no input is changed; the tests' assertions. With a scratch test: new types for table names that are blank, without Latin letters, `constructor`, only digits, and longer than 200 characters including emoji.

Time after the fix, 12 tables settled beside 6 of the referenced type, measured once with a scratch test that is removed: 191 ms for 500 columns with 1,000 rows, 1.6 s for 62 columns with 20,000 rows.

No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Checks after the change

- All nine checks of the step that the plan lists: exit 0. Among them `30 tests passed` for `type:`, `pnpm test packages/server/test/intake/` with 156 tests passed, and typecheck, lint and check of `tools/verify.mjs`.
- The full `pnpm verify` was not run again, as the brief tells the reviewer. The log in `.tmp/timpas03b-verify.log` ends with `exit 0` and is from before this change.
