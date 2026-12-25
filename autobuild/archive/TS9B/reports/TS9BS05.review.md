# TS9BS05 · Review

No product code changed. One line added at the end of `docs/DECISIONS.md`.

## Found

1. **Low, not repaired, now recorded: an average of a `number` can differ from the live one in the last digit.** The builder's report names it as a known limit, but
   says "more than about 16 decimals" and that it is untested. Such values are ordinary (`0.1 + 0.2` has 17 decimals). A stored sum keeps those decimals after the
   record is changed or deleted, and PostgreSQL then divides with more digits than live. Measured in SQL over 18,000 averages: 424 to 430 differ (2.4 %), each in the last digit of
   a JavaScript number. Sums, counts and money are not affected. The live scale cannot be known from a stored row, the live text is frozen, and trimming the stored sum
   would make averages differ while such records still exist. So it stays, with a line in `docs/DECISIONS.md` that also warns TS9BS07 (random comparison).

Nothing else to correct.

## Checked by reading

- **The move:** `totalsSql` differs from the old text only by the `partialSums` option; `groupKey` holds the old branches and order of refusals; `test/totals/sql-text.test.ts` is unchanged.
- **The base:** every record is counted once with several currencies and measures; amounts without a currency are in no list; `bucket > '-infinity'` whenever `buckets` is present; `empty` reads nothing;
  every dimension set is applied; the tenant and the rollup are named in the statement; all values are parameters.
- **Keys:** no fixed scale; `null` keys; the types of `fieldSql`; set values against stored `jsonb` (ids are lower case and dates are in stored form by `checkExpr`; -0; half a surrogate pair).
- **State read after the statement:** right under READ COMMITTED, because no rollup becomes live again and rows are purged only after it was switched off.
- **`rollupsOf`:** one statement, the three guards, `now` not later than the snapshot, the index `change_log_txid` fits the pending test.
- **Outside "Owns":** `jit` off in `applyRecords` (put back), `checkRows` and `checkMembers`; the shared columns and `pendingSql` keep the old conditions.
- No frozen contract file changed, no existing expectation changed, no file copied from elsewhere, no stub.

## Checked by running

- A temporary random comparison, removed again: 1,000 queries (both storages, grains `day` and `hour`, 250 records each, one and two keys, all periods, filters, up to five measures,
  `moneyCounts`): every stored answer equal to the live one.
- `ts9b-checks.mjs cases s05`, `cases s05 legacy`, `cases s03`, `cases s04`, `report TS9BS05`: ok.
- `pnpm test packages/records/test`: 93 files passed, 1 skipped; 2,926 tests passed, 4 skipped.
- `pnpm test:contract packages/records/test/contract`: 979 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- No full `pnpm verify`: no product code changed (common file, "Reviewers").
