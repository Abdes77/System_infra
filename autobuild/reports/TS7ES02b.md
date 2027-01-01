STATUS: DONE

Full verify: owed by batch B

Migration `packages/db/migrations/platform/3123_region_snapshot_functions.sql`: `region_snapshot`, `region_setup_put`, `region_setup_state`, `region_setup_done`, and `provision_tenant` with one statement more. One method each on `PlatformApi`; the bodies are `RegionBodies` and `RegionSnapshot<kind>` in `packages/db/src/contract.ts`. Nothing calls the four functions yet. The step is built, not finished: the whole run is the batch's.

## Done when

**The run of the step.** `node autobuild/steps/ts7e-batch.mjs run TS7ES02b`, then `wait TS7ES02b`:

Selection: exit 0 in 817 s (359 test files, 12725 passed, 0 skipped, none new; pnpm kpi:k1 --gate; packages/blocks/test/contract packages/config/test/contract packages/db/test packages/permissions/test/contract packages/records/test/contract packages/server-admin/test/contract packages/server/test/contract packages/server/test/isolation); whole run owed by batch B

It was the second run. The first ended with exit 1 at `pnpm kpi:k1 --gate`, after 285 s: 1 of 5,021 cases was red, by a fault of this step, not a flaky test. See "The red run".

| File in the green run | Tests | Time |
| --- | --- | --- |
| packages/db/test/regions/snapshot-functions.test.ts (new) | 31 | 12.3 s |
| packages/db/test/regions/triggers.test.ts | 5 | 0.1 s |
| packages/server/test/isolation/regions.test.ts (one case added) | 24 | 7.9 s |
| packages/server/test/isolation/platform-api.test.ts | 964 | 28.8 s |
| packages/server/test/isolation/client-functions.test.ts | 24 | 1.2 s |
| packages/server/test/isolation/client-role.test.ts | 1 | 0.1 s |
| packages/server/test/isolation/settings-module.test.ts (unchanged) | 15 | 3.1 s |

`platform-api.test.ts` was over 20 s before this step (26.1 s in the report of TS7ES02a).

**snapshot-functions.test.ts**, each item of the brief:
- parts at 0, 1, 1,000 and 1,001 members and as many sessions; 4,500 members with one already read and one still to come removed between two parts: every other one is in the set, once, under one version.
- `p_only` present and gone, for both kinds, also with an id of another tenant.
- `tokenHash` equals node's SHA-256 of a token with letters outside ASCII; no token, password, access token, and no sealed value of the admin or the migrator in any body.
- a tenant of another region, of the EU, an unknown one, and each asked as `eu` or `ca`: `removed` for the five kinds that name a tenant. Kind `removed` of a tenant the region serves, or serves again: null.
- `databases` as `erp_admin` and as the migrator: `NOT_ALLOWED`; for `na` it has `ca1`, `na1` and a retired one; `sealed` equals `database_endpoint` of the client.
- `usage` before and after a report, which the case writes itself (TS7ES02c is not built); day 35 is in, day 36 is not; what another region reported is not taken.
- 1,000 sessions with every field filled and a hostname of 253 characters stay under 900 KiB.
- a pending domain is in no body, and leaves it when it goes back to pending.
- `provision_tenant` for `na` and `ca`: announced with the signup's id alone; the real setup takes its place with one new mark; a second put changes and marks nothing. For `eu` no row and no mark. Rolled back, or `NO_DATABASE`: no tenant, setup or mark.
- a revocation noted for `ap` is not in `ids`; 2,001 more are sent oldest first, 2,000 at a time.
- `presetName` with and without a preset; the ledger of that database, migrated from empty, has 3123 before 3791; `provolatile` is `v`.
- a column added to `tenant_runtime`: not in the body (done in the file's own database, in a transaction that is undone).

**One tenant alone.** regions.test.ts, "regions: region_snapshot of a tenant holds the members, sessions and addresses of that tenant alone, beside another one in its database": both tenants lie in `na1`, and each is compared with the other.

**triggers.test.ts.** `platform_api.region_snapshot` stands in `READ_FOR_A_REGION`. Before the reasons were added the test named 21 changes without a mark; each has its reason in `NO_TRIGGER` or `NO_COLUMN`. No trigger was missing, so 3123 makes none.

**Surfaces.** The four functions are in client-role.extras.json, `SURFACE` (row `CF-TS7E-1`) and the isolation inputs. In that shared database both tenants lie in the EU, so the swaps there see `removed` or a refusal; the comparison with real rows is the case above.

**Contract.** tenancy §3 has four new rows and one sentence more in the row of `provision_tenant`, with its `- CONTRACT` line. Its review, `autobuild/reports/TS7ES02b.review.md`, has to contain the path `docs/contracts/tenancy.md`. `packages/db/test/contract` passed in the run above, which uses `pnpm test:contract`.

**`pnpm kpi:k1 --gate`**, in the same run: `K1: 0 leaks (5021 cases, 0 failed; tenant tables covered 167 of 167; tenant procedures covered 369 of 369; tenant jobs covered 85 of 85)`.

**By hand**, because `provision_tenant` is used outside the selection: `pnpm vitest run packages/server/test/{regions,signup,billing} packages/server/test/sites/door/table.test.ts`, exit 0, 69 files, 1,352 tests, on the final code.

## The red run

"TSET attack 3" in settings-module.test.ts allows one function of the client role, `module_setting_preset_name`, to name `tenant_overrides.setting_preset`. `region_snapshot` read the column itself. It now calls that function; the test was not touched. The brief names the column, so this is under Deviations too. What the case guards still holds: nothing writes the assignment. But for a regional tenant the client role can now also read the preset's name through `region_snapshot`.

3123 had been applied locally before that change, so the local test databases that had it were dropped and made again with their partners (`erp_test`, `erp_multi_platform`, `_a`, `_b`, `erp_moved_platform`, `_tenant`). No session was open on them. `erp_dev` never had 3123 and was left alone.

## For the reviewer

- Apart from that case and the 21 lines of triggers.test.ts, no test was seen red against a deliberately broken function.
- The order of the version and the rows is proven by `provolatile` and by versions that rise between two clock readings, not by two readers with a change committed between them.
- `region_setup_done` also ends a setup that is only announced. Nothing in this step calls it so; TS7ES04 must call it only when the region answers that the setup is done.
- A tenant deleted between the first look and `billing_state` makes the `tenant` body fail with `TENANT_NOT_FOUND`; the next delivery gets `removed`. Not tested.
- Inside a `repeatable read` transaction the version would be newer than the rows. The function does not refuse that; the contract says it.

Deviations:
- `presetName` comes from `platform_api.module_setting_preset_name`, not from the column (above).
- New refusals: `INVALID_KIND`, and `INVALID_SETUP` for a setup without a text `ownerUserId`.
- `databases` asked for `eu` answers null, where the brief's general sentence would give `removed`.
- `after`, `version` and `only` are one optional object on `PlatformApi`.
- The reasons are in docs/DECISIONS.md, nine lines.
- Existing code (rule 14): not searched, the step is platform-specific.

Flaky: none

Skipped: none

For docs: docs/design/part-31.md 2.24 and 3.4 describe `region_snapshot` as first planned (parts by number, 2,000 rows); docs/contracts/tenancy.md §3 and `RegionBodies` hold what was built. docs/HOWTO.md says a migration that replaces `provision_tenant` starts from the body of 3111; it is now that of 3123.

For HUMAN_TODO: none

For THREAT_MODEL: row `CF-TS7E-1` is written. For TS7ES11: SQL run as `erp_client` can put a forged setup, with another owner, between `provision_tenant` and the real one, or end a setup too early, which leaves a new regional workspace unfinished with its address shut. It also reads all sessions of a regional tenant in one list, with the hashes of their tokens.
