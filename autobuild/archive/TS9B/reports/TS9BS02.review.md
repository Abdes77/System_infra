# Review of TS9BS02 · Which definitions stored totals may have

No changes needed.

## What was checked

- **The rule.** `mayBeStored` and `storedTypeIn` are used by `definitionAdvice` (dimensions, date field, measured fields),
  `scopeFieldsOf`, `planRollups` and the extractors. `fieldTypeIn` remains only where the hash and the grain need the plain type; every
  shape passes `mayBeStored` before it is planned. A read rule or filter on a computed field finds no dimension or date
  field in an allowed definition, so it is answered live.
- **The planner.** `failed` with reason `data` refuses its hash; an active rollup with the same hash (rebuilt by staff) is still kept;
  other failure reasons are planned again, as before.
- **The switch-off.** `writeComputed` is the only caller of `updateComputed`, and calls `switchOffRollupsOf` once, in the same transaction, with
  only the fields of rows really written. The statement names the tenant and the type, touches `building` and `live` only, and is
  correct for a null `date_field`. Under READ COMMITTED its condition is evaluated again after a wait for the upkeep's row lock.
- **The tests are real.** With the `computed` condition and the call in `writeComputed` taken out for a moment, 25 tests of the four files
  failed, `computed-refused:` and `computed-toggle:` among them. Both files were put back; no difference is left.
- **Scope.** No existing expectation, contract test or `store/totals.ts` changed. Nothing copied from elsewhere, so no `THIRD_PARTY.md`
  row is due. Frozen contract files changed: none.

## Known limits, no change made (low)

1. The window the builder names is real: a rollup inserted and filled while an older recalculation is still uncommitted is not
   switched off. `checkMembers` compares values, not only versions, by the brief of TS9BS04; it must stay so, since it is what finds this case.
2. One recalculation can write several batches in one transaction. After it has switched a rollup off it holds that row while it
   locks more records, so two recalculations of one type at the same moment could deadlock and PostgreSQL would end one. It
   needs an active rollup that names the changed field, so it can happen only at the first write after a field got its
   formula. This was read from the code, not reproduced.

## Commands run

- `node autobuild/steps/ts9b-checks.mjs cases s02`, the same with `legacy`, and `report TS9BS02`: ok.
- `pnpm test packages/records/test/rollup packages/records/test/store packages/server/test/totals
  packages/server/test/background/records-formula-recalc.test.ts`: exit 0, 19 files, 694 tests passed (the browser bundle test is in it).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again (`TS9B-common.md`, "Reviewers"): this review changed no product code.
