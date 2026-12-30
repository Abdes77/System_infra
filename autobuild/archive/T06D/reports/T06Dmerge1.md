STATUS: DONE

T06Dmerge1: the merge of origin/main (d4c2ca2bc) into track T06D, finished in the working tree. Nothing is committed. Migration 0670 is
unchanged by the merge.

## Conflicts

| File | Resolved |
| --- | --- |
| `packages/config/src/fair-use.ts`, its test | both: `ai.overage` and main's new keys; 17 keys |
| `packages/db/src/contract.ts`, `platform-api.ts` | both: `INVALID_METER` and main's 12 error codes |
| `packages/db/test/contract/platform-api.test.ts` | both: the meter functions and main's experiment functions |
| `packages/server-admin/src/procedures/delete.ts` | main's; the meter's delete moved to `lifecycle/delete.ts` |
| `packages/server-admin/test/export-delete/delete-cancels.test.ts` | both header texts; two new cases, see below |
| `packages/server/src/cron.ts` | both: `meterReportJob()` directly after `billingAdvanceJob()`, main's jobs after it, `fxFetchJob()` last |
| `packages/server/src/middleware/rpc.ts` | main's `authorizeProcedure`, with the rule put in |
| `packages/server/src/procedures/limits.ts` | both imports |
| `packages/server/test/isolation/client-functions.test.ts` | both lists of functions the client may not call |
| `tools/contract-frozen.json` | rebuilt by `pnpm contract:record` |

`tools/accept/suites.json` is main's, without `kpi:meter`. `docs/acceptance/suites.json` came merged: no `kpi:meter` entry, but its rows
`kpi:fleet`, `kpi:rollout` and `kpi:billing` are T06D's own later runs, not main's. I left it. The script `pnpm kpi:meter` stays.

## Who asks the quota

| Caller | `ai.tokens_month` |
| --- | --- |
| `middleware/rpc.ts` `authorizeProcedure` | yes: `ai.ask`, `ai.converse`, `aiBuilder.propose`. Has the rule |
| `intake/ai-map.ts` `admit` | yes. Has the rule now |
| `api-keys/stage.ts` | not today: it asks `api.calls_month` and the quota of the procedure called, and none of the 10 public procedures has this one. No rule given; a new test fails when one gets it |
| `ai/actions.ts`, `portal/data.ts`, `import-schedules/fire.ts`, `procedures/csv.ts` | no: `records.count` only |
| `kept-files/storage.ts`, `jobs/webhooks-deliver.ts` | no: `storage.bytes`, `webhooks.deliveries_month` |
| `workflows/steps/ai.ts` | asks no monthly quota at all (a comment says it is to come). The use counts and is billed, but never stopped. That is the keeper's order 518; its helper must be given the rule |
| `procedures/limits.ts` (`limits.status`) | only shows it, by the same check |

## Who writes the five tables

I searched main's new and changed files since 869ea4c4d (SQL and code, statements over several lines too).

- **SQL functions**: main replaced none of the functions the triggers depend on and none that 0670 defines. Its new triggers on
  `platform.tenants` (3002: `tenants_place`, `tenants_route_guard`) look at `database_id` and run before the insert, so before the meter's lock.
- **Lifecycle**: `auto.ts` sets `closed_at` only. The deletion locks the tenant, which is closed: nothing is noted and no lock is waited for.
- **Staff procedures**: `overrides.*` and `settingPresets.assign` now lock the tenant first; `trials.extend` did so already. Then the row, then the
  meter's lock. `tenants.close` writes no column the triggers look at.
- **Experiments, advertising, finder**: write none of the five tables (experiments and the alarms lock the tenant's row only).
- **Provisioning**: `provision_tenant` is as it was before the merge. **Tools**: seeds, pruning and measurements; no plan of theirs has overage.
- **One case left, local tools only**: `deleteTenant` of a tenant that is not closed and is billed beyond takes the meter's lock at its
  subscription and then deletes its billing row. A payment event for the same tenant at that instant could deadlock with it. By reading
  only, not reproduced. The staff procedure and the tick delete closed tenants only.
- `tenant-lock.ts` now names the meter's lock as the third and last.

## Tests added or changed

- `limits/beyond.test.ts`: `ai.converse` and the intake call, paying and refused (real state, quota and subscription; the model is a stand-in);
  the public API case; `limits.status` lists main's two new quotas. `status.test.ts`: main's new case expects `billedBeyond` too.
- `delete-cancels.test.ts`: a deletion done by `runLifecycleTick` alone with the production runner; an active tenant with overage leaves no row.
- `trials/lock-order.test.ts`: while a pass holds the meter's lock, a staff change holds the tenant, and an extension or grace period, a plan
  change and a payment event go on after it (2 cases); a closed tenant is deleted during a pass without waiting.
- `trials.test.ts`: only the comment of the T06DR03 deadlock case. Main's lock on the tenant now orders the two calls by itself, so I expect the case
  no longer proves the order of statements in `trials.extend`; I did not check that by taking the order out.
- `isolation/platform-api.test.ts`: the two meter cases first set today's AI use of A and B to 0 in their rolled-back transaction. Main's world
  now asks the model for both tenants, and that earlier use is rightly free, so `owed` was 0 instead of 50 and 250. What they expect is unchanged.

Seen failing: without the rule in `rpc.ts` and `admit`, 7 cases of `beyond` (the `ai.converse` and the intake case among them); without the delete of
`meter_reports`, 4 cases (the tick's among them); without `lockTenant` in `overrides.ts`, both new pass cases and 2 of main's.

## Main's checks

`platform.meter_reports` has its entry in `readFingerprint` (`world.ts`), no exemption in `whole.ts`; `keep` in `RESTORE_OUTSIDE`. No `URL.canParse`, no
`fc.assert` and no money digits of its own in T06D's files. The `toFixed(2)` on the
stripe stand-in's test page is main's own.

Contracts: two merge lines in `docs/DECISIONS.md`, for `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, and two T06Dmerge1 lines.

## What ran

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, on the final code | exit 0 each |
| `pnpm test` on `packages/db/test/platform`, `security`, `contract`, `packages/server/test/billing`, `limits`, `isolation`, `ai`, `intake`, `cron` | exit 1: 213 files, 9,593 passed, 2 failed, the two meter cases of `isolation/platform-api.test.ts` above |
| `pnpm test` on that file after its repair, with `packages/server-admin/test/trials`, `beyond.test.ts`, `tools/db`, `tools/seed` | exit 0, 1,369 tests |
| `pnpm test` on `packages/server-admin/test/plans`, `overrides`, `trials`, `export-delete`, `audit-usage`, `lifecycle`, `restore`, fair-use, `tools/kpi/test`, `tools/accept/test`, `tools/stripe-mock/test` | exit 0, 86 files, 1,337 tests |
| `ERP_SLOW_TESTS=1` on `lifecycle/delete-all.slow.test.ts` and `billing/plan-follows.slow.test.ts` | exit 0, 3 tests |
| `pnpm kpi:meter --gate` | exit 0, `{"off":0,"twice":0,"stray":0}`, 67.8 s |
| `--fault design-order`, `late-limits`, `no-notes` | exit 1 each, missed: 2, 24 and 24 tenants off |

The first set was not run again as a whole after the repair. After the last test runs only a comment in `tenant-lock.ts` changed. The local
`erp_*` databases were dropped and `pnpm db:setup` run. No full `pnpm verify` and no browser suite, as told. No red test outside T06D's files.

Deviations:

- The gate run wrote its row in `docs/KPI_LOG.md` and the reading in `autobuild/kpi.json`.
- A mistyped command of mine made an empty file `/x`, outside the repository. Its removal was refused, so it is still there; it can be deleted.

Skipped: nothing. Rule 14: nothing generic was built, no search. Rule 16: no screen.

## What the reviewer should look at first

1. `packages/server/src/intake/ai-map.ts` `admit`: a failure of the check is swallowed there, and the file is then mapped by the rules alone. My first
   version lacked the import, and only the new test showed it.
2. `packages/server-admin/src/lifecycle/delete.ts`: the place of the new delete, and the case left open above.
3. `packages/server-admin/test/trials/lock-order.test.ts`, the last group, against `tenant-lock.ts`.
4. The repair of the two cases in `isolation/platform-api.test.ts`: that setting the use to 0 hides nothing.
