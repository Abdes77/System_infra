# TDSN merge of main (cd22c626): independent review

Independent review (docs/REQUIREMENTS.md section 12) of the merge commit `cd22c626` ("TDSN: merge main"). First parent: track TDSN (`47ac31f1`). Second parent: origin/main (`6f44455e`). Merge base: `3f8d8bec`. I did not see the work. For each of the 14 conflicted files I compared the result with both parents (`git diff cd22c626^1/^2 cd22c626`) and with git's own conflicted auto-merge (`git show --remerge-diff cd22c626`).

## Findings

No MUST and no SHOULD. No change was made to the working tree.

Every conflict had two additions in the same place. Each resolution keeps both sides and changes neither:

- `packages/db/src/schema/tenant.ts` (about lines 953-1035): `designSettings` is complete. It has its PK `tenant_id` and its `design_settings_pack_check`. It is followed by main's `offlineSettings`, `offlineWorkingSets` and `offlineDevices`, whose columns, checks and the `offline_devices_user_idx` index are as main has them. No column or check is mixed between the two sides.
- `packages/db/src/tenant-tables.ts:94-98`: `design_settings: keep`, plus the three offline tables as `keep`, as main has them. The classification matches DECISIONS "TDSN merge of main (restore manifest)" and TDSNS10. Tenant migration `0060_design_settings.sql` calls `tenant_fn.protect` and revokes `delete` from erp_client and `insert, update, delete` from erp_admin.
- `packages/db/test/client-role.extras.json:91-92`: both TDSN grants (`EXECUTE on platform_api.design_default`, and `SELECT, INSERT, UPDATE on tenant.design_settings`) and main's three formula/counter grants are present.
- `packages/db/test/tenant-rows.ts:360`: the `design_settings` factory sits beside main's `computed_fields` … `offline_devices` factories.
- `packages/db/test/tenant-tables.test.ts:76-88`: the counts are combined, not weakened. There are 43 restore, as main has. There are 25 keep: main's 24 plus `design_settings` (TDSN alone had 22 = 21 + 1). Main's two counters are kept. TDSN's `design_settings` assertion is kept.
- `packages/db/test/tenant/base-tables.test.ts:55-99`: `ADMIN_READ_ONLY` and the exact expected SELECT-only list both hold `design_settings` and the three offline tables.
- `packages/api-contract/src/contract/index.ts:63-64` and `packages/server/src/procedures/index.ts:54-55`: both register `design` and `offline`. The `design.settingsGet` and `design.settingsSet` procedures name feature `design.packs`, scope `tenant` and grant `customize`, unchanged from the track.
- `packages/api-contract/test/contract.test.ts:129`: only the test title was in conflict. It is now the union, and the expected key array was merged without a conflict and passes.
- `packages/server/src/testing.ts:67-101` and `packages/server/test/billing/support.ts:37-71`: the comments are unions. The filters exclude both `design.packs` and main's `offline.use`, `views.core` and `settings.module`, so the new keys stay off in test plans.
- `packages/server/test/billing-stage/matrix.test.ts:137-142`: main's `reads` list is kept whole, and `design.settingsGet` is appended. Nothing was dropped.
- `packages/server-admin/test/overrides/no-record-data.test.ts:207-225`: both the `design.platform*` cases and main's `staff.settingPresets.*` cases are present.
- `docs/THREAT_MODEL.md` CF-8 (line 207): main's row, with TDSN's `design_default` clause put back in the same place. Main's TSET module-settings sentence and its `module-settings-tables.test.ts` reference are kept.

Other checks:
- `git diff --numstat cd22c626^2 cd22c626` deletes no line of main's code outside the track's own changes.
- The migration numbers are unique in both `packages/db/migrations/platform` and `packages/db/migrations/tenant`.
- Note (no action): the merge's rename handling dropped `autobuild/archive/TDSN/reports/T08EMC.review.md`, which was another track's report copied into TDSN's archive. The identical blob (`bd5f6345`) is still in `autobuild/archive/{T07D,T21B,TS9M}/reports/`, so nothing unique was lost.

## Commands run

- `pnpm test` on the db tenant-table, base-table, contract, design-settings and staff-roles tests, on `packages/api-contract/test`, and on the server billing-stage, design and isolation tests and the server-admin overrides, coverage and gate tests: 64 files, 3,371 tests passed.
- `pnpm verify` (after `prune-test-tenants --all`): exit 0 in 955.0 s. 1,012 files and 35,004 tests passed; 17 files and 30 tests were skipped, as before the merge.
- `pnpm kpi:k1 --gate`: 0 leaks in 1,665 cases. Tenant tables covered 73 of 73, procedures 151 of 151, jobs 35 of 35.
- `pnpm kpi:k2 --gate`: 100%, 12,524 of 12,524 matrix cases.

## Frozen contract files changed

None by the conflict resolutions.
