# Independent review: merge 79c4adc637 (TS6B with main 2f26226093: TUP5, TSHO18, repairs 21 and 22)

**No changes needed.** The merge loses and weakens nothing of either side, and the claim "main's new code needs no region repair" holds. By reading only: no test was run and no database was written. Two checks that only read ran on the commit: `frozen.mjs --reviewed` (54 files, exit 0; the merge report left this result open) and `personal-tables.mjs` (ok).

## 1. Nothing lost

- The automatic merge was made again with `git merge-tree` and compared. It differs from the commit in four files only: the three with a conflict and the merge's own report.
- Main's added and removed lines against 37dc321c4c, and those of the merge against bccc1776b8, are the same over the whole tree, but for the title in `contract.test.ts` and the moved line "All but one CPU" in `docs/DECISIONS.md` with one blank line.
- `docs/DECISIONS.md`, `autobuild/FINDINGS.md`: every line either side added is there; neither side had removed one. Our two sections stand whole after main's list.
- `packages/api-contract-admin/test/contract.test.ts`: the title names `databases` and `personalSwitch`; the compared list holds both and is no looser.
- `tools/contract-frozen.json`: all 54 hashes match the files of the commit. No key stands twice in `client-role.extras.json`, `en.json` or `ar-XB.json`.
- Restore and export: `requestedTenant` (`packages/server-admin/src/restore/engine.ts:426`) and the `other_region` refusals (`lifecycle/export.ts:613`, `procedures/export.ts:44`) stand beside main's `forTenant` and `ROWS_KEPT_OUT`. The second changes which rows and counts are shown, never which database is opened.

## 2. The claim, tested

- **`personal.sweep`**: only `runSchedules` queues it, called from the worker's lane (`packages/jobs/src/lane.ts:638`) and the drain pass (`drain.ts:522`, role `client` only). It asks `servesDatabase` before it claims (`schedules.ts:257`), so another region's deployment leaves the schedule due and nothing is lost. The staff process does not register the job. The run reads and writes by `ctx.db` and `ctx.commit`; membership and status come from the platform, and a membership that cannot be read ends the run and never counts as "gone". This answers the merge agent's question 3.
- **`config.resolved` and `me.get`**: they read by the request's own handle. The one shared transaction of `load.ts` is safe with this track's second try after `TenantMovedError`: `hosting.enter` refuses before the callback runs. A failure opens the app without the layer, never a 500.
- **`personalSwitch.*`, `platform_api.personal_switch()`**: one platform row, no tenant, no tenant database. The client role holds `EXECUTE` alone.
- **Export, restore, audit log**: `hiddenFromTenant` is a constant text; the staff reader goes through `staffTenantDb` as before.
- **`packages/market`**: imports `@erp/money` and `zod` only; no process, network or database, and nothing imports it yet.
- **Start-up, webhooks, shared-link pages**: main changed no entry file, no webhook and no shared-link route. So there is no new case like `TS6B-F26`, and `OPENING_WAITS_FOR` stays as it is.
- **Tools**: only `tools/kpi/personal/sweep-child.ts` opens the queue by its login, on the scratch database `erp_jobs_kpi`.
- **Databases of the registry**: `createDatabase` runs the same `migrate` over the same folder (`packages/db/src/create.ts:655`), then `requireMigrated` and `requireSafeRoles`. Later releases reach them by `migrationTargets`. So they get tenant migration 4700 with its `tenant_fn.protect`; 4701 belongs to the platform database alone. `TENANT_TABLES` and `UNEXPORTED_PERSONAL_TABLES` are code and hold for every database.

## Findings

None that needs a repair.

Note for track T12I, no fault today: `forgetPersonal` (`packages/server/src/personal/forget.ts:130`) opens the database with the role of its process. Nothing calls it yet. Called for a tenant of `na` from the EU's client process it is refused (`WrongRegionError`), so that erasure must run in the tenant's region or as the staff role.

## Not checked

- Whether the tests pass: the merge agent's run and figures are taken as reported. Split mode, KPIs, browser suites and `pnpm verify` were not run.
- The rules inside `packages/market`, the client and staff pages, and the two new tool sets line by line; they were searched for connections, lists of databases and queue use, and are main's text unchanged.
- That migrations 4700 and 4701 apply on a real registry database or on Neon.
