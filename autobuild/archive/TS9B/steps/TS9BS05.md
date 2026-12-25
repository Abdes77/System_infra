# TS9BS05 · Answering from stored rows

## Outcome

A plan of the matcher becomes a `TotalsResult` read from the stored rows, with the same keys, order, rounding,
money lists and limits as a live answer, because both come from one statement builder.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- packages/records/src/store/totals.ts (whole: the statement `totalsSql`, `checkGroupBy`, the mapping of rows to groups)
- packages/records/src/rollup/types.ts, match.ts
- packages/records/test/totals/sql-text.test.ts (the live text is compared byte for byte), packages/records/test/totals-then-by.test.ts (expected orders)
- packages/records/src/store/rollup/maintain.ts and the tests' support file
- `grep -n "RollupPlan.buckets\|RollupPlan.empty" docs/DECISIONS.md` (two rules TS9M left for this step)

## Owns

- packages/records/src/store/totals-sql.ts (moved out of totals.ts), packages/records/src/store/rollup/answer.ts, directory.ts
- packages/records/test/rollup/answer.test.ts

## Do not change

- packages/records/src/rollup, packages/records/test/totals/sql-text.test.ts, test/totals-*.test.ts, test/contract: the live path answers and reads exactly as today

## Interfaces

- **`store/totals-sql.ts`**: `Checked`, `Key`, `Level`, `checkGroupBy`'s key building, `totalsSql` and the mapping of result rows to `TotalsGroup[]`, moved from `totals.ts` without a change of behaviour. `totals.ts` imports
  them back; `answer.ts` imports from here (no import cycle with `totals.ts`). `totalsSql` gains one option for a base of partial sums: the base then has columns `n`, `v<i>`, `n<i>`, `c<i>`, and the first level
  uses `sum(b.n)`, `sum(b.v<i>)`, `sum(b.n<i>)` in place of `count(*)`, `sum(b.v<i>)`, `count(b.v<i>)`. Everything after it stays shared: groups, order, `TOTALS_GROUPS_MAX`, money lists, rounding, `moneyCounts`, the second key.
- **The base over stored rows**: per stored row one line with its `n` and the number measures, and per money measure and currency one line with `n = 0` and that currency's sum and count, so no record is counted twice.
- **Keys**: the `Key` the live query builds, with its `sql` replaced: a dimension `(t.k<i> #>> '{}')::<SQL type of the field>`; a period or day of the bucket from `bucket at time zone 'UTC'`, null for `-infinity`.
- **Rows read**: `tenant_id`, `rollup_id`, dimension sets (`k<i> = any($n::jsonb[])`), buckets. Whenever `plan.buckets` is present, also `{}`, only `bucket > '-infinity'`; `plan.empty` gives the totals of no record, never an unfiltered read.
- `answerFromRollup(tx: TenantReadTx, input: { plan: RollupPlan; type: RecordTypeDef; query: TotalsQuery; measures: Checked[]; key: Key | null; key2: Key | null }): Promise<TotalsResult | null>`. **Null** when the rollup is no longer `live`
  after the statement has run (a state read after it: an id never becomes live again, so it was live while its rows were read; its rows may be half deleted otherwise). An ungrouped count is exact, never `capped`. It sets no `computedAt` (TS9BS06 does).
- `rollupsOf(tx: TenantReadTx, typeId: string): Promise<{ now: Date; rollups: { def: RollupDef; pending: boolean; syncedAt: Date | null; trusted: boolean }[] }>` in `directory.ts`: the `building` and `live` rollups of the type, in **one** statement with, for
  each, whether a change-log row of the type with `txid >= cursor_txid` exists, and `trusted`: all three guards of common section 2 item 8 hold (epoch, cursor not above the horizon, age at most `TOTALS_TRUST_SECONDS = 3600`, a constant beside it). It uses the SQL expressions TS9BS04 exported; `now` is the transaction's time. Read in every answer's transaction, never cached.

## Tests: names with these tags

- `answer-keys:` every groupable type, a missing value as `null`; `answer-order:` choice positions, ICU text order, nulls last; `answer-period:` the five periods over `day` and `hour`, day keys, whole-hour ranges
- `answer-money:` several currencies, averages rounded half away from zero, `moneyCounts`, two money measures in one query
- `answer-no-date:` a record without a date is in no range and under `null` in a period; `answer-empty:`; `answer-limit:` 1,001 groups; `answer-two-keys:`
- `directory-guards:` each guard alone makes a rollup untrusted, with and without pending changes
- `answer-switched-off:` the rollup is disabled and partly purged between the plan and the answer: null, never a number

Each expected value is also compared with the live answer of the same store.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s05` and `... cases s05 legacy` pass
- `pnpm test packages/records/test` passes with no existing expectation changed
- `pnpm test:contract packages/records/test/contract` passes, unchanged
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- When the store uses it (TS9BS06). A public use of the second key (TS9C).

## Note from step TS9BS01

- `tenant.totals_key` gives the numbers `1` and `1.0` different keys: never cast a dimension to a
  fixed scale.
