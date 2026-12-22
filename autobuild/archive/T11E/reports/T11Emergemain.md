STATUS: DONE

No code that touches tenant isolation, sign-in or permissions was changed, and no frozen contract
file: the repair is two test files, one KPI tool with its test, and documents. It needs no
independent review for that reason.

# T11E: repair after the merge of origin/main (HEAD 002c4f4a, 21 December 2026)

## What the merge broke, and the change

1. `packages/server-admin/test/cron/parts.test.ts` (from main), 5 tests failed: the cron route now
   answers `{ drain, fleet, rollouts }`. The two apps the file builds get `rolloutTick: false`, and
   the 5 expected answers have `rollouts: null`. Every assertion is still an exact `toEqual`.
2. `packages/server-admin/test/rollouts/plan.test.ts` (T11E), green but blind on part of what it
   claims: "planning writes nothing to a tenant" counted `audit_log` and `outbox` only. Since
   T11A a database with the flag `logs` = `v2` (a freshly migrated one) writes `audit_log_v2` and
   `outbox_v2`. Both are now counted beside the old ones. The shared test databases run on
   `legacy` by default, so the test was not blind in the default run.
3. `tools/kpi/rollout.mjs` (T11E): every `commitChange` now also writes one row of `feed.ticks`
   (part 6), outside schema `tenant`, so `purge_tenant` does not remove it. The cleanup promises
   to leave `erp_perf` as it was. Measured with a seed of 20 tenants: the cleanup without the new
   statement left 1 tick (the seed writes one version through the write path; a KF3 run writes about
   1,000 more), with it 0. `tools/kpi/test/rollout.test.ts` now asks for `feed.ticks` too.

## Looked at and found compatible (nothing changed)

- Log tables: no T11E product code names one (check `log-tables`); the KF3 cleanup uses main's
  `kpi:fleet` cleanup, which already looks in both audit tables.
- Tenant stages: main keeps `platform.tenants.status`; the stages `restricted` and `shut` are apart
  from it (`billing_state`). Rollout planning selects `status = 'active'`, so it means what it did.
- `tenant_runtime`, `template_version`, the config store calls, `jobs.failures` and `queue.ts`:
  main did not change the ones rollouts and change sets call.
- The staff procedure list, the read-only list of `audit.ts`, the no-record-data inputs and the
  restore list (`restore/outside.ts`) hold both sides' entries; their tests pass.
- `test/isolation/rollouts.test.ts` reads its table list from the catalog, so it covers main's new
  tenant tables, partitioned ones included.
- The cron budgets: main's look at the dated parts runs before the fleet tick; the rollout tick's
  budget is counted from the request's start, so it shrinks with it.

## Commands

| Command | Result |
|---|---|
| `vitest run packages/server-admin/test/cron` | 2 files, 16 tests passed |
| `vitest run packages/server-admin` | 106 files passed, 2 skipped; 1,199 tests passed, 7 skipped |
| `vitest run packages/server/test/isolation` | exit 1: 44 files passed, 1 failed; 2,331 tests passed, 2 failed (see Open) |
| `vitest run packages/server/test/isolation/print.test.ts`, alone | 17 tests passed |
| `ERP_CONTRACT=1 vitest run` on `packages/server/test/permissions`, `packages/permissions`, server-admin `gate`, `rollouts`, `contract`, `staff-roles`, `boundary`, `change-sets`, `packages/api-contract-admin`, `tools/kpi`, `tools/accept`, `tools/checks/test`, `tools/perf`, db `queue-tables` and `restore` | 112 files, 9,317 tests passed |
| `ERP_SLOW_TESTS=1 vitest run packages/server-admin/test/rollouts packages/server-admin/test/fleet/stack.slow.test.ts` | 15 files, 76 tests passed |
| `LOGS_TEST_FLAG=v2 vitest run` on server-admin `rollouts`, `change-sets`, `cron`, isolation `rollouts.test.ts`, `tools/kpi/test/rollout.test.ts` | 16 files, 105 tests passed |
| `KF3_STEP=T11Emergemain pnpm kpi:rollout --gate` | exit 0, 0 conditions broken; `erp_perf` empty afterwards |
| `node tools/verify.mjs --only check`; `pnpm typecheck`; `biome check` on the changed folders | all exit 0 |

The whole `pnpm verify` was not run. The KPI run wrote `autobuild/kpi.json` and a row of
`docs/KPI_LOG.md`.

## Open

- `packages/server/test/isolation/print.test.ts` (not this track) failed 2 tests in the full
  isolation run and passed alone. "print.render" hit its 5 s limit; the next test,
  "print.outputs.cleanup", then found no finished job of its own. It looks like load, with the
  second following from the first, but the cause was not traced. Limits were not touched.
- KF3 is slower than on 19 December: rollout total 15.0 s (was 11.1 s), command 37.4 s (was
  22.3 s), slowest tick 7.8 s of its 20 s budget. One run each, on another container. Main's write
  path does more per save now (the change feed), which may be part of it; not measured apart.

Deviations: none.
Skipped: none.
