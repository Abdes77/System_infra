# Independent review: TK3 totals change (PR 39, head 198fe46d)

Opus high, did not see the work, 11 December 2026.

# Independent review: TK3 grouped-totals speed-up (origin/claude/final-build-tk3)

Scope: `git diff origin/main...origin/claude/final-build-tk3 -- packages/records/src/store/get.ts packages/records/src/store/totals.ts packages/records/test/`

## Verdict: APPROVE

I found no defect in the five points. There are three non-blocking notes at the end.

## 1. Access filter and hidden fields are unchanged

- `totalsParts` (totals.ts:244-285) is unchanged by the diff. The WHERE clause is still `r.type_id = $1`, `r.deleted_at is null`, the compiled query filter, and then `access.conditions(params)` (lines 255-275). That is the same read condition that list/get use (get.ts `readAccessOrNull`, `conditions`).
- Every field in a measure or a groupBy still resolves through `access.resolve`, which is `fieldSql(visible, ref)` (totals.ts:48-56, 74, 101). A hidden field resolves as `unknown_field`, so nobody can sum it or group by it.
- The new date path (totals.ts:112-118) only removes the `::date` suffix from the SQL that `access.resolve` returned. It uses the regex `JSON_DATE` (line 35), which matches only `(r.data|extra->>'<uuid>')::date`. If the SQL does not match, it falls back to `f.sql`. So the code never builds a field reference of its own.
- The base query is still `select … from <table> r where <all conditions>` (lines 304-305), and the two-step grouping only works on top of that base query.
- I ran a differential test: two policies with a rule that limits reads to the user's own records (`read: OWN`), one hiding `number` and one hiding `date`. Every combination that names a hidden field was refused with the same `ValidationError` by both versions (450 refusals per storage).

## 2. Tenant scoping and parallel workers

- Tenant scoping has not changed. `ctx.db.read` is `inTenantTransaction(..., 'read only')` (packages/db/src/tenant-db.ts:223, 325). It runs `sql.begin` and then `set_config('app.tenant_id', $1, true)`.
- Every records table is protected by `tenant_fn.protect` (FORCE RLS). Its policy is `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid` (migrations/tenant/0090:27).
- The table name still comes only from `tableOf(type)`, which reads the transaction's layout.
- PostgreSQL passes the leader's whole GUC state to every parallel worker, and that includes custom settings set with `set_config(..., true)` such as `app.tenant_id`. RLS quals are part of the plan, so the workers run them too. `current_setting` is PARALLEL SAFE. The compiled conditions call no user-defined functions; I checked by grep. A PARALLEL UNSAFE function would stop the planner from choosing a parallel plan at all.
- Three parallel workers per gather were already on main (T02BS18). This branch only lowers `parallel_tuple_cost` from 0.1 to 0.01, which makes the planner choose a parallel plan more often.
- Empirical check, run in both the split and legacy layouts:
  - Setup: tenants A and B, each with 250 rows in the same shared table. The parallel plan was forced, and EXPLAIN ANALYZE reported `Workers Launched = 3`.
  - Grouping by month under the `OWN` rule gave exactly the JS-computed counts of A's own rows.
  - An exact count under `systemPolicy` returned 250, which is A's rows only. If the workers had not seen `app.tenant_id`, they would have contributed 0 rows; if they had bypassed RLS, B's rows would have been counted.

## 3. Results are identical to before

I checked the SQL by hand:
- **Date grouping.** For dates stored in JSON, the inner key is now the stored text, and the outer key is `date_trunc(p, ((k)::date)::timestamp)::date` (line 115). Before, it was `date_trunc(p, ((r.data->>id)::date)::timestamp)::date`. For a date column, the inner key is the date itself. The text-to-date cast runs on every distinct stored value, so an invalid value still raises 22007. The test at k3-repair:242-265 covers that.
- **Null groups.** These still become one `null` group.
- **Sums.** `having sum(s_i) is not null` (line 222) is equivalent to the old `sum(n_i) > 0`. `n_i` is still computed for avg (lines 185-189, 217, 221).
- **Value types.** Numbers are `numeric` and money is `bigint` minor units (field-sql.ts:80, contract `number: info('numeric', …)`). The two-step `sum(sum())` is therefore exact, with the same scale and the same `numeric` result type.
- **Group limit.** `TOTALS_GROUPS_MAX` is still applied to the outer groups.
- **Empty sets and no grouping.** These are unchanged: `g` is `coalesce(sum(n),0)`, a sum becomes 0 and an average becomes null.

Differential test, new `totals` against main's `totals` copied side by side:
- **Data.** 250 random rows per storage: dates spanning 2023-12 to 2025-02, including unpadded spellings like `2024-1-7`; date-times at month and year boundaries (`…-01-31T23:xx Z`, `…-12-31T23:xx Z`); negative and decimal numbers; EUR, USD and GBP money, including `{GBP, amount:null}`; missing values.
- **Groupings.** None, choice, date, number, ownerId, and date / dateTime / createdAt with each of day, week, month, quarter and year.
- **Measures.** Four measure sets, each with and without a filter.
- **Policies.** Three policies.
- **Modes.** Serial; forced parallel with session TimeZone `Pacific/Kiritimati`; forced parallel with TimeZone `America/Adak`.
- **Result.** 990 result comparisons per storage were all equal, in both the split and legacy layouts.

## 4. The settings are transaction-local

- `readSettings` (get.ts:202-216) sets every value with `set_config(…, true)`, which is the same as SET LOCAL.
- The transaction is a real `sql.begin('read only')` (tenant-db.ts:223).
- In psql I confirmed that `max_parallel_workers_per_gather`, `parallel_tuple_cost` and `enable_sort` go back to 2 / 0.1 / on after both COMMIT and ROLLBACK, the ROLLBACK case following a 22007 error.
- Only `totals` passes `hashGroups` (grep). List, get, labels and history are unaffected.

## 5. Tests

- `pnpm vitest run packages/records/test/totals*`: 3 files and 16 tests pass.
- The whole `packages/records` package: 44 files and 1742 tests pass. The totals tests also pass with `RECORDS_TEST_LAYOUT=legacy`.
- What the tests cover: the new tests check date periods (month, year, day) with null and unpadded dates, money with currencies that have no amount, the 22007 error, the absence of `count(b.v` for sums, and 3 planned workers. `totals-one-pass` checks that the settings apply to totals and not to list, and that they are reset afterwards. The existing contract tests cover every period for date and date-time (UTC, leap day, weeks starting on Monday). `read-enforcement` covers totals under a read condition.

## Non-blocking notes

1. **Test gaps.** No committed test runs a totals statement with workers actually launched while another tenant's rows share the table. The new test only runs EXPLAIN. No committed test covers a grouped or period total under a read condition or hidden field. The reset check (`totals-one-pass`, `totals-parallel`) may read from a different pooled connection (pool size 10), so it is weak evidence; PostgreSQL's semantics are what guarantee the reset. My scratch tests showed the behaviour is correct, but these points are not pinned by the suite.
2. **Indexed mode.** `totals-k3-repair.test.ts > "a stored date that is no date"` fails under `SAMPLE_FORCE_INDEXED=1` (`pnpm test:contract:indexed`): `insertRawRecord` → `maintainIndex` casts `'soon'` while inserting. Other tests stub the variable with `vi.stubEnv('SAMPLE_FORCE_INDEXED', '')`. This run is not part of `pnpm verify` or CI, and 4 other records files already fail package-wide in that mode.
3. **Doc comment.** The comment at get.ts:194-197 claims "a list or a write never uses that pool, and a small type is never planned in parallel". Neither holds exactly. Lists keep the server default of 2 workers per gather and can be planned in parallel. Whether a plan is parallel depends on the size of the shared table, not of the type.
