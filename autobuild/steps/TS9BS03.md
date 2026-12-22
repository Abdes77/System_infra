# TS9BS03 · Applying records, building and deleting stored totals

## Outcome

Given a rollup and record ids, the stored rows become exactly what those records contribute now, whatever was
applied before and in whatever order. A rollup can be built from existing records in batches that may stop
anywhere, and a switched-off one is deleted. Only maintenance code can reach this module, because it reads every record without a policy.

## Read

- autobuild/steps/TS9B-common.md (all of it)
- `sed -n '/^### 2.5/,/^### 2.7/p;/^### 2.9/,/^### 2.10/p' docs/design/part-32.md`
- packages/db/migrations/tenant/3200_totals_rollups.sql
- packages/records/src/store/get.ts (`tableOf`, `rowColumns`), packages/records/src/sql/field-sql.ts
- packages/records/src/rollup/types.ts, constants.ts, match.ts (`defHash`)
- packages/records/src/store/counts.ts (a small maintenance statement), packages/records/test/totals/support.ts, packages/records/src/testing.ts
- tools/checks/staff-jobs.mjs, tools/checks/lib.mjs, tools/checks/fixtures/record-tables/ (a check and its fixtures); docs/HOWTO.md "Add a check"

## Owns

- packages/records/src/store/rollup/maintain.ts, index.ts, the entry in packages/records/package.json
- packages/records/test/rollup/maintain.test.ts (and a `support.ts` beside it for the later rollup tests)
- tools/checks/rollup-importers.mjs, tools/checks/rollup-importers.json, its fixtures, its line in tools/checks/index.json

## Do not change

- packages/records/src/rollup (browser code), packages/records/src/store/totals.ts, contract tests, other checks

## Interfaces

Provide the functions of common section 3, `maintain.ts`, exactly. In detail:

- **One place for the contribution of a record:** `contributionSql(rollup, type)` gives the SQL of `bucket`, `k1..k4` and `v` over the row
  alias `r`, built from `fieldSql` only. TS9BS04 compares with the same function. Bucket: grain `day`
  `coalesce(<date>::timestamp at time zone 'UTC', '-infinity')`; `hour` `coalesce(date_trunc('hour', <x> at time zone 'UTC') at time zone
  'UTC', '-infinity')`; `none` `'-infinity'`. A dimension: `coalesce(to_jsonb(<sql>), 'null')`; an unused one `'null'`. `v`: per measured field with a value
  `{ "<currency or ''>": [value, 1] }`. No number passes through JavaScript.
- **`applyRecords`** (the caller holds the lock): in one statement read the live rows of the ids (`tenant_id`, `type_id`, `deleted_at is null`) and their members; a
  record counts as changed when only one of the two exists or their versions differ; sum `+row` and `-member` per `(bucket, k1..k4)` and add them to the stored
  rows (`on conflict ... do update`, `v` through `tenant.totals_add`); write or delete the members. Then delete the touched rows whose `n` is 0 and
  adjust `row_count` and `member_count` by what really changed. A negative `n` is a broken invariant: throw (the change rolls back). At most `TOTALS_BATCH` ids per call.
- **`buildBatch`**: the next `TOTALS_BATCH` live records of the type after `backfill_after` in order of `id`, applied, cursor advanced. No record left: state `live`;
  from 10,000 members with `row_count * TOTALS_MIN_SAVING > member_count`: `disabled`, reason `no_saving`.
- **`insertRollup`** first deletes `disabled` and `failed` rows of the same type and hash that hold no member and no row any more, so replaced definitions do not pile up; it answers null when an active one exists.
- **A rollup may be switched off from outside the lock** (`switchOffRollupsOf`, TS9BS02). Every update of a rollup row therefore names the state it expects (`building`, or active) and throws `TotalsBusy` when it matched no row, which rolls the batch back; nothing ever turns a `disabled` row back on.
- **A value the database refuses** (SQLSTATE class 22, for example text that is no date in a date field): `applyRecords` lets the error out; export
  `isDataError(error)` so the job can set the rollup `failed` with reason `data` in a new change.
- **`markUnneeded`, `saveCheck`, `setRollupState`** are the only writers of those columns; no SQL on the three tables is written outside `packages/records/src/store/rollup/`.
- **`purgeBatch`**: at most 5,000 members and 5,000 rows of a rollup in `disabled` or `failed`; refuses (throws) for any other state; counts go to 0 with the data.
- The check `rollup-importers` fails when a file imports `@erp/records/rollup-maintenance`, or `store/rollup/` by a relative path from outside
  `packages/records/src/store/`, and is not matched by the allow list: `packages/server/src/jobs/totals-*.ts`, `packages/server/src/totals/*.ts`,
  `packages/server-admin/src/procedures/totals-rollups.ts`, `packages/server-admin/src/restore/swap.ts`, `tools/kpi/totals*`, `tools/perf/**`. Tests are not scanned.
  Fixtures: a refused product file, a refused relative import, an allowed one beside a refused one. The entry answers counts, never values: say so in its header.

## Tests: `maintain.test.ts`, on the json and the typed sample type, names with these tags

- `apply-twice:` the same ids again change no row, member or count
- `apply-version:` an update moves the record between rows and sums; a lower version counts as different too
- `apply-delete:` a soft-deleted record leaves rows and members; `apply-restore:` undeleted, it is back
- `apply-long-text:` four text dimensions of 500 four-byte characters; `apply-typed-table:` columns and `extra` of `rt_sample`, money and its currency
- `build-stop:` a build stopped after every single batch and resumed, with `applyRecords` calls between, ends with the rows of an uninterrupted build
- `build-no-saving:`, `bad-data:`, `purge:` (a stop between two batches; a live rollup is refused)
- `switched-off-while-built:` a rollup disabled between two batches, and during one, stays disabled and gets no further data
- `other-tenant:` two tenants with the same type id and definition: work for one changes no row of the other

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s03` and `... cases s03 legacy` pass
- `pnpm check` and `pnpm check:selftest` pass and `rollup-importers` is in the list
- `pnpm test packages/records/test/rollup` passes, the tests of TS9M unchanged
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Reading the change log, rebuild and the daily check (TS9BS04); jobs (TS9BS08); answers (TS9BS05).

## Note from step TS9BS01

- The functions are `tenant.totals_key`, `tenant.totals_add`, `tenant.totals_add_1` and
  `tenant.totals_sum` (schema `tenant`, not `tenant_fn`: the frozen contract gives `erp_client`
  nothing there).
- `totals_key` gives the numbers `1` and `1.0` different keys: never cast a dimension to a fixed
  scale.
