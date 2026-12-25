STATUS: DONE

TS9BS11 "Staff procedures": `totalsRollups.tenant/create/rebuild/setEnabled` and the staff permission `totals.manage`.
Built from `autobuild/failed/TS9BS11.patch` (unchanged), plus the one missing name in `tools/seed/platform.test.ts` and one
repair of "switch off" found on reading the patch against the brief (see Deviations).

## Done when

1. `node autobuild/steps/ts9b-checks.mjs cases s11` prints `ts9b-checks cases s11: ok` (exit 0); with `legacy` too.
   `packages/server-admin/test/totals.test.ts` has 18 cases carrying the nine tags.
2. `pnpm test packages/server-admin/test/gate packages/server-admin/test/overrides packages/server-admin/test/staff-roles packages/api-contract-admin/test packages/server/test/isolation/staff.test.ts packages/i18n/test tools/seed/platform.test.ts`:
   `Test Files  16 passed (16)`, `Tests  682 passed (682)`.
3. `pnpm check`: `verify: pnpm check ok` inside the full verify. Owner, support and no session over the four procedures:
   the staff matrix, `gate.test.ts` and `staff-support-refused:`.
4. Full `pnpm verify` on the final code, run alone: `Test Files  1512 passed | 26 skipped (1538)`,
   `Tests  57943 passed | 48 skipped (57991)`, `verify: ok`, `TS9B-EXIT 0`.

Verify: exit 0

Reused:
- `storedRollups`, `insertRollup`, `rebuildRollups`, `setRollupState`, `lockTotals`, `TotalsBusy` (`@erp/records/rollup-maintenance`).
- `definitionAllowed`, `defHash`, the `TOTALS_*` limits (`@erp/records/rollup-plan`).
- `commitChange`, `jobEvent`, `context.audit.record`, `platformApi('admin').tenant_runtime`, `publishedConfigOf`,
  `toSchemaView`, `TOTALS_SYNC_JOB`.
- In tests: the helpers of `packages/records/test/rollup/support.ts`, `planRollups`, the real jobs.
- No outside code; nothing generic to search for.

Deviations:
- New in this attempt: `setEnabled(false)` on a rollup that is off for another reason than `staff` (`unused`,
  `feature_off`, ...) did nothing, so the daily plan brought the definition back. It now stores the definition anew as
  `disabled`, reason `staff`, under a new id (not when an active rollup has it or the type no longer allows it). Two new
  `staff-switch:` cases; line added in `docs/DECISIONS.md`.
- A staff rebuild switches the replaced rollup off with reason `rebuild`, not `staff` as design 2.9 lists: `planRollups`
  never creates a definition again that has a `disabled` row with reason `staff`.
- `create` sorts dims and measures as the plan does, refuses a field named twice, and answers a passed limit with path
  `typeId` (per type) or `tenantId` (per tenant).
- Switching on, or rebuilding a rollup that is off, obeys the same limits (`VALIDATION` path `rollupId`) and is
  `CONFLICT` when another active rollup has the definition. A definition the record type no longer allows is `VALIDATION`
  path `rollupId`.
- A tenant id that is no id is `VALIDATION` with code `invalid_id`, as `recordStorage.tenant` does.
- Wiring outside "Owns": `@erp/server` exports `TOTALS_SYNC_JOB` and `publishedConfigOf`; `audit.ts` lists
  `totalsRollups.tenant` as read-only.
- Outside the lists of the brief: the refused-to-support list in `packages/server-admin/test/coverage.test.ts` got the new
  name, and `packages/records/test/rollup/support.ts` one type annotation in `runPass` (`server-admin` type-checks its
  tests, so importing the helper showed an inference error; no behaviour change). No assertion was loosened.
- `packages/i18n/locales/ar-XB.json` is the output of `pnpm i18n:test-language`.
- `autobuild/FINDINGS.md` has TS9B-11-1 from attempt 1 (`totals-sync.test.ts` "sync-overlap" red once under load); it
  passed in this full run.

Skipped:
- none

## Left open (no "Done when" item depends on it)

- A rollup switched off by staff and then switched on, or created again, before `totals.sync` has deleted its data
  (normally within a minute) keeps its old row with reason `staff`. If the new rollup later goes away, the daily plan
  will not create that definition again (staff still can). The repair belongs in `planRollups` (protected here): let the
  newest row of a definition decide, as `planTenant` does for returning staff rollups.

## For `autobuild/UI_DEFERRED.md`

- TS9B, TS9BS11: the section "Pre-computed totals" on the staff tenant page: the list with state, counts and times and
  whether the feature is on (`totalsRollups.tenant`); add one (`totalsRollups.create`), rebuild
  (`totalsRollups.rebuild`), switch off and on (`totalsRollups.setEnabled`), the three writes only with `totals.manage`.
  Switching off or on can change a rollup's id, so the screen reads the list again after it.
