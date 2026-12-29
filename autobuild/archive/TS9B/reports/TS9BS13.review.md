# TS9BS13 review

## Found and fixed

1. **Low: one reason of `advice-holds-nothing:` proved nothing for a member without a `config.*` grant.**
   For the reason `scope` the test asked as `reader`, who reads every record. That person's total is answered from stored
   totals, so no advice could arise, whatever the product does. The other six reasons were sound.
   - `packages/server/test/isolation/part-32.test.ts`: a person `narrowReader` with the same read rule as `narrowAuthor`
     and no grant now asks for `scope`. For every reason the member's whole answer must equal the plain one, not only lack
     the member `advice`.
   - Tried against a product that explains to anybody who sends the preview header: the test fails. That edit was undone.

No product file changed and no leak was found. The step changed no frozen contract file, and neither did this review.

## Checked, no change needed

- **The oracle is independent.** `part-32-oracle.ts` takes only types from the product and uses neither the matcher, the
  store nor `buildAccessPolicy`. Hidden fields follow the same rule as the frozen model; "can be answered" follows design 2.4.
- **The matrix notices errors.** Accepting a range that is not on an hour failed 22 tests; accepting an `or` over two fields
  failed 30. Both edits were undone. All query shapes, sources and extra cases of the brief are there.
- **The isolation cases have controls.** A's own rows can be changed by the same SQL, the transaction commits before B is
  compared, and A's own change-log row is applied after B's were not. All three tables and four staff procedures are tried.
- **Design 5.3, items 1, 2 and 4 to 6:** looked up where the report says they are: the job entries, the refusal of fields of
  another type, `no-table-read:`, the three fixtures of `rollup-importers`.
- **Shared database:** pointers of the outbox are claimed per tenant in tests, so comparing B's outbox rows is stable.

## Commands run after the change

- `ts9b-checks.mjs cases s13` and `cases s13 legacy`: ok, both.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. No full `pnpm verify`
  (`TS9B-common.md`, "Reviewers": no product code changed).
- `pnpm kpi:k1 --gate`: 0 leaks, 2538 cases, everything covered, 181 s. `pnpm kpi:k2 --gate`: 100 %, 13948 of 13948, 54 s.
- `ts9b-checks.mjs suites-in-full TS9BS13 kpi:k1 kpi:k2 test:legacy check:selftest`: ok. It ran `test:legacy` to its end:
  exit 0 in 319 s.

## Still open

- `kpi:k1` and `test:legacy` went over their limits in `pnpm accept:run` and are not accepted. This is in the step's report and in
  findings TS9B-13-1 and TS9B-13-2, for the keeper of `tools/accept/suites.json`. `accept:run` was not repeated here.
- The matrix runs in the old record layout only through this step's gate: `pnpm test:legacy` does not include
  `packages/permissions/test/matrix`. Adding it would lengthen a suite that is already over its limit.
