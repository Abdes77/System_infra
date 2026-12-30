STATUS: DONE

TADSS04: the tenant tables `ads_objects`, `ads_budget_days`, `ads_assets` (migration 4113), `ads_figures` and `ads_reads` (migration 4114). No code reads or writes them yet.

Verify: exit 0 in 1281 s (1560 test files, 59716 tests)

One full run, green at the first try. No code or test changed after it.

## Done when

- `ready` is refused for a campaign (and for each other kind but `conversion`) by `ads_objects_ready_kind`, and accepted for a conversion; `results:x` is accepted as an `asset_key`. Cases in `packages/db/test/ads-objects-tables.test.ts`.
- `pnpm db:migrate` and `pnpm db:migrate --target test`, each run twice: 2 files applied, then `migrate: ok, 0 file(s) applied` for both. Run once more after the full verify: 0 applied.
- `packages/db/test/ads-objects-tables.test.ts`, 77 tests:
  - each of the 38 checks refuses its wrong value, compared by the **name** of the constraint; one case reads the checks from the catalog and fails for one without a case; the unique key `ads_objects_external_key` has its own case;
  - every listed value and every value at its limit is accepted; 10^15 clicks and 0.3333 leads are stored exactly;
  - `protect` for all five: row security on and forced; tenant B sees, changes and deletes nothing of tenant A, cannot plant a row there, and cannot take a row of A with an upsert on its key;
  - the rights of both roles on each table are exactly those named; DELETE and TRUNCATE tried by each role.
- `pnpm test packages/db`: exit 0, 110 files, 3229 tests.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2558 cases, 0 failed; tenant tables covered 108 of 108; ...)`.
- `node autobuild/steps/tads-checks.mjs tests packages/db/test/ads-objects-tables.test.ts packages/db/test/tenant-tables.test.ts`: 85 passed, `tads-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tads-checks.mjs free`, `scope`, `attacks --step TADSS04`: ok each (no attack case names this step).
- `node autobuild/steps/tads-checks.mjs save TADSS04`: exit 0, the Verify line above. `verified TADSS04`, run before this report existed, missed only that line.
- Extra: with `ERP_TEST_ENV=split` (two tenant databases) the new test and `packages/db/test/tenant`: 207 passed. A throwaway script compared the text of all 38 checks in the migrations with the Drizzle definitions: no difference.

Rule 14: no search made; these are tenant tables, platform code. Reused `tenant_fn.protect`, the restore manifest, the row factories and the helpers of `packages/db/test/contract/support.ts`.

Deviations: none from what the brief settles. Added where it leaves room, each with a line in docs/DECISIONS.md:
- `ads_assets_platform_id_state`: a `ready` asset has a `platform_id`, a `none` asset has none, `running` may have either. A row of this table vouches for its id at the door (TADSS10a), and TADSS09b empties the id when it forgets an asset.
- No default for `ours`, `status`, `first_seen_at` of an object and for `spend_minor`, `impressions`, `clicks`, `platform_leads`, `read_at` of a figure: the writer must give them.
- `platform_leads` is >= 0 and not `NaN` (the brief names only money, views and clicks). The two wires in `main` (Meta, LinkedIn) refuse a negative count already.
- Lengths the brief leaves open: `plan_key` 1 to 300, `final_url` 1 to 8,192, `label` up to 500, `last_error` 1 to 200; `content_hash` 64 lower-case hex characters; `cursor` is an object of at most 64 KiB.
- `packages/db/test/tenant/base-tables.test.ts`: the two names in `ADMIN_NO_DELETE`, and its comment and title name the figures too. The comparison is unchanged.

Provides: `adsObjects`, `adsBudgetDays`, `adsAssets`, `adsFigures`, `adsReads` in `packages/db/src/schema/tenant.ts` (Drizzle tables; times as `Date`, days as `YYYY-MM-DD` text, money, views and clicks as `number`, `platformLeads` as text).
- Upsert keys: `ads_objects (tenant_id, account_id, kind, external_id)`, constraint `ads_objects_external_key`; `ads_budget_days (tenant_id, object_id, day)`; `ads_assets (tenant_id, account_id, kind, asset_key)`; `ads_figures (tenant_id, account_id, day, level, external_id)`; `ads_reads (tenant_id, account_id, kind)`.
- Row factories of the same table names in `packages/db/test/tenant-rows.ts`.
- All five are `keep` in `TENANT_TABLES`; the counts in `tenant-tables.test.ts` went from 45 to 50 (and 43 to 48).

For the reviewer and later steps:
- `WireObject`: every member has a column but `name`, which goes into `data` (TADSS25b reads it there). `WireFigure`: every member has a column.
- Left to code, not checked by the database: a `conversion` may also be `active` or `paused` (TADSS10a writes only `ready` and `removed`); `paused_by` may stand on an active object, because TADSS14b sets `platform` when a person changes a budget; `edits` and `review_reasons` are checked as lists, not their entries.
- For TADSS14: an object id swapped at the platform is an update of `external_id`; it is refused by `ads_objects_external_key` when the new id already has a row of that kind and account.
- For TADSS22a: `platform_leads` is rounded to four decimals by the database.
- `autobuild/kpi.json` changed through `pnpm kpi:k1 --gate`. `autobuild/state.json` was already changed when I started; I did not edit it.

Size: about 420 lines of code (200 SQL, 215 Drizzle, 6 manifest) + about 700 of tests.

Skipped: none. No live check and no screen in this step.
