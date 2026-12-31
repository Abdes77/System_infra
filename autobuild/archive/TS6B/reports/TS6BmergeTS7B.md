# TS6B: merge of TS7B (b0c04a8bf) and of main (b069e2035)

Branch `claude/final-build-ts6b-f`, from 484b13803. Only the merges and what they broke; J1 and J2 of `autobuild/specs/TS7B-JOIN.md` are not built.

| Commit | What |
| --- | --- |
| af3fe6ef2 | `Merge TS7B (b0c04a8bf, tenants live in a region) into TS6B`, parents 484b13803 and b0c04a8bf |
| 6a3dca297 | `Merge main b069e2035 into TS6B`, parents af3fe6ef2 and b069e2035 |
| after it, `TS6B: ` | the repairs of the review and of the tests (below), this report |

Independent review of both merges: `autobuild/reports/TS6BmergeTS7Bmain.review.md` (changes needed for F1; repaired).

## Merge 1 (TS7B): conflicts

- `apps/admin/server/worker.ts`, `packages/db/src/index.ts`, `packages/db/src/schema/platform.ts`, `packages/server-admin/src/index.ts`, `tools/dev/lib.mjs`, `tools/rehearse/load.mjs`, `packages/db/test/registry/sealed-path.test.ts`: both sides (the worker as main has it).
- `procedures/delete.ts`, `procedures/export.ts`: T11F's form (an operation of the lifecycle tick) with TS7B's refusal `CONFLICT` `other_region`, before a log row or an operation is made.
- `packages/server-admin/src/app.ts`, `gate.ts`: this track's. TS7B's change served the stream of export format 1, which is gone with T11F.
- `test/overrides/no-record-data.test.ts`, `test/export-delete/export-delete.test.ts`: both sides' cases.
- `tools/accept/suites.json`, `docs/acceptance/*.json`, `autobuild/kpi.json`: replaced by merge 2, see there.
- Shared documents: both sides, TS7B's block first. `docs/DECISIONS.md` and `tools/contract-frozen.json`: see "Frozen contracts".

Beyond the text, because T11F and TS7B meet here for the first time: T11F deletes tenants by itself, TS7B's refusal stood only in the two procedures. `servedElsewhere` and `OTHER_REGION` now stand in `lifecycle/operations.ts` and hold in both runners (`failed: other_region`) and in `lifecycle/auto.ts` (no automatic deletion and no notice for a tenant of another region); the code is in `LIFECYCLE_ERROR_CODES`. New cases in `auto.test.ts`, `delete.test.ts`, `export.test.ts`. The fake of `object-order.test.ts` answers the statement that also reads `region`; no assertion changed. `lifecycle/delete.ts` also deletes `platform.api_key_hours`, as main does.

## Merge 2 (main): conflicts

- Lists, both sides: `api-contract-admin/src/roles.ts` and its test, `migrate.ts` (imports), `client-role.extras.json`, `staff-roles.test.ts`, `tools/seed/platform.test.ts`, `registry/grants.test.ts`, the locales `en` and `ar-XB`, `fleet/alert-rules.ts` (import), `isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `tools/checks/index.json`, `ci-workflow.test.ts`, `tools/dev/lib.mjs`.
- `packages/db/src/role-safety.ts`: this branch's (TS7B's split into `role-check.ts`, `checkClient`, `assertSafeDbRoleAt`); main's `JSON_TYPES` went into `role-check.ts`.
- `no-record-data.test.ts`: main's.
- `docs/RUNBOOK.md`: main's block, then TS7B's two sections; the line on archive runs is this track's (TS6BS09).
- Readings: `autobuild/kpi.json`, `docs/acceptance/k3-vs-base.json`, `docs/acceptance/suites.json` are main's; entries main lacks (KSB1 to KSB3, KL1, KL2; eight suites) stay.
- `tools/accept/suites.json`: main's with TS7B's `regions-guard` and `regions-signup`. 12,734 s was over the core cap, so five timeouts went down, each at least 1.5 times the longer of the time measured here and the recorded one: `test:replica` 120 to 55, `access-delegation` 110 to 75, `registry` 60 to 40, `workflow-permissions` 90 to 75, `logs:slow` 45 to 40. **Core 12,594 of 12,600 s**, with extras 15,849 of 16,200 s. No cap and no `minPassed` changed.

New rules of one side that the other side's code had to follow:

- Main's check `json-types`: `types: JSON_TYPES` on the connections of `hosts/local.ts`, `hosts/postgres.ts`, `versions.ts`, `role-check.ts` and `tools/regions/set.mjs`; `instanceof postgres.PostgresError` became `isPostgresError` (`packages/db/src/pg-error.ts`), because the check allows the driver's name only at a connection.
- TS7B's `perDeployment`: main's cron job `ads-managers` ignores its tenant and now says so; `loops.test.ts` lists it.
- Two tests of TS7B told a tenant pool from other clients by its option `types`, which every client has now (`regions/guard.test.ts`, `regions/recording.ts`). They now ask whether `newPool` of `tenant-db.ts` made the client. No assertion changed.
- Review F1: main's role `erp_finder_import` has nothing on a tenant database (`tenancy.md` 1.10), so `DATABASE_ROLES` stays; `roles.test.ts` and `roles.slow.test.ts` name it as the one exception, assert that the list does not hold it, and stay exact.

## Frozen contracts

`docs/contracts/tenancy.md`: 2e453840 after merge 1 (change record), d99ee7a6 after merge 2 (`merge of:` 2e453840 and main's 3c8c2417). A hash may be a merge parent once, and main's lines are fixed, so this branch's own two lines of 7d524467 are gone (main's stands) and TS7B's merge line of acfed144 is a change record with the review of its clauses. The other frozen files are main's.

## Files git joined that were read

- `auth/instance.ts`: right. TS7B had merged that main already. A lost connection becomes 503 before anything is accepted; `sameCodeRefusal` changes only the two refusals of a password code and never sees the 503.
- `tenant-db.ts`: right. `guardRegion` is asked before a pool is opened, after the wait for a sealed credential, and for reads from a reporting copy. Main only replaced the inline JSON types.
- `role-safety.ts`: in merge 1 git lost the import `assertSafeDbRoleAt` needs; repaired.
- `lifecycle/delete.ts`, `export.ts`, `auto.ts`, `archive.ts`, `alert-rules.ts`, `parts-tick.ts`, `branch.ts`: main's final form plus `servedDatabaseIds` and the region refusal. `branch.ts` equals main's and keeps the rule of TS6BS09a (no fallback on `NEON_PROJECT_ID`).
- `restore/neon.ts`, `change-feed.ts`, `platform-api.ts`, `contract.ts`, `queue.ts`, `online.ts`, `generated/apply.ts`, `testing.ts`, `server-admin/src/audit.ts`, `procedures/index.ts`, `procedures/tenants.ts`, `usage-sweep.ts`, `cron.ts`, `adapters/index.ts`: nothing lost.
- `ci.yml` and its reviewed copy are the same: job `migrate` has `--all`, the gate and `DATABASE_SECRET_KEYS`; job `deploy` has TS7B's last step.
- `tools/db/lib.mjs`, `tools/dev/stack.mjs`, `tools/standby/roles.mjs`, `.env.example`, `package.json`: both sides.
- Migrations: no function is replaced by both sides.

The two searches for `tenantUrls`, `loadDbEnv(` and `platform.databases`: main's hits in `archive-drop.ts`, `tools/db/parts.mjs` and the lifecycle files were repaired by TS6BS09 and TS6BS09a; the others read the platform database or belong to a test target. TS7B's lists are the region lists, `configuredDatabaseIds` (what is left when the registry does not answer) and `tools/db/regions-target.mjs`. No new list without an owner.

## Left for J1 and J2

Everything in sections 4 and 5 of `TS7B-JOIN.md`. Nothing here needed them to pass. J1.5: the five `deploy-na-*` fixtures still hold the old job `migrate`.

## Commands

All on the container with 4 CPUs, `NEON_API_KEY` unset. "First" is the tree of 6a3dca297, "after" the tree with the repairs.

| Command | Exit | Counts | Time |
| --- | --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | 48 of 48 tasks (from the cache) | 1 s |
| `node tools/verify.mjs --only lint` | 0 | | 17 s |
| `node tools/verify.mjs --only check` | 0 | | 93 s |
| `node tools/checks/region-sweeps.mjs`, `frozen.mjs`, `frozen.mjs --reviewed`, `autobuild/steps/ts6b-checks.mjs frozen` | 0 | 54 frozen files | 1 to 3 s |
| `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts packages/db/test/migrate tools/db`, first | 1 | 567 passed, 2 failed (F1) | 119 s |
| the same, after | 1 | 568 passed, 1 failed: `all.slow.test.ts`, TS6B-F10 (the UTC day had changed since the scratch template was built) | 126 s |
| `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/all.slow.test.ts`, template built anew | 0 | 16 passed | |
| `pnpm test packages/db/test/regions …/registry …/hosting …/role-safety`, first | 1 | 313 passed, 2 failed (the option `types`) | 29 s |
| the same, after | 0 | 315 passed | 27 s |
| `pnpm test packages/server/test/regions …/isolation …/signup …/auth packages/jobs/test`, first | 1 | 4,699 passed, 13 failed (all in `isolation/regions.test.ts` and `regions/database-loops.test.ts`, the option `types`), 3 skipped | 544 s |
| suite `regions-guard`, which holds both files, after | 0 | 360 passed | 55 s |
| suite `regions-signup`, after | 0 | 1 passed | 25 s |
| `ERP_SLOW_TESTS=1 pnpm test packages/server-admin` | 1 | 2,153 passed, 2 failed (`stack.slow.test.ts`, TS6B-F9: red on main b069e2035 too), 8 skipped | 330 s |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/pg-local.slow.test.ts` | 1 | 9 passed, 1 failed (TS6B-F8, main's own; the files are main's) | 15 s |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 3,873 cases, tables 130 of 130, procedures 307 of 307, jobs 69 of 69 | 376 s; its acceptance suite allows 240 s |
| `pnpm kpi:k1`, a second time, directly | 0 | the same counts | 398 s |
| `pnpm kpi:k2 --gate` | 0 | 23,830 of 23,830 | 121 s; its acceptance suite allows 100 s |
| `pnpm kpi:k2`, a second time, directly | 0 | the same counts | 125 s |
| `pnpm verify` on 388c3709c | 1 | 97,501 passed, 1 failed, 64 skipped; 2,406 files passed, 35 skipped. The one: `logs.test.ts`, TS6B-F11, an order of two files of main, reproduced on main b069e2035 | 3,324 s |
| `pnpm verify` on 3c9b4882b (the last code; after it only this report), `erp_test` dropped and made anew before it | 0 | 97,502 passed, 64 skipped; 2,407 files passed, 35 skipped | 3,097 s |

The third group was not run again as a whole after the repairs; the two full runs of `pnpm verify` hold it.

**Times over their limits, with every case passing; nothing was raised.** K1 and K2 as in the table. `pnpm verify` took 3,097 s: its acceptance suite allows 1,000 s, and 1,200 to 1,900 s were expected on this container (1,894 s were recorded on 24 December for 1,928 files and 79,653 tests). It now has 2,407 files and 97,502 tests, which explains a part. The rest was not looked into. `pnpm accept` was not run; on a container like this one these three suites would miss their time.

Not run after the merges: `pnpm test:e2e`, K3 to K8, `pnpm accept`.

## Look at twice

- Findings to close before North America opens: TS6B-F6 (automatic deletion and archive files of another region's tenants) and TS6B-F7 (`oauthForward`, review F2). TS6B-F7 is not yet in `OPENING_WAITS_FOR`; a later step does that.
- TS6B-F8 (review F3): main's `tools/standby/test/pg-local.slow.test.ts` expects six roles; seen red here. On main it was not seen: the try in a worktree of b069e2035 stopped at `initdb` (no access to the scratch folder), so "main's own" rests on the test and `tools/standby/pg-local.mjs` being unchanged from main. The suite `standby` holds this file, so it is red until the list is repaired.
- Tests of main that depend on the date or on the order of files, none repaired here: TS6B-F9 (`stack.slow.test.ts`, last week of a month) and TS6B-F11 (`logs.test.ts` after `id.test.ts` in one worker). Both were seen red on main b069e2035. TS6B-F10 (`all.slow.test.ts`, a scratch template of an earlier day) is this track's.
- `madeByTenantDb` in `packages/db/test/regions/recording.ts` reads the call stack: renaming `newPool` would make "no connection" pass for nothing, but the cases that expect a tenant pool would then fail.

## Corrections, 25 December 2026

After the independent review of the repairs, `autobuild/reports/TS6BmergeRepairs.review.md`. The text above stays as it was written; where it differs, this section holds. Nothing was run or measured for it.

**R1, the time limits (section "Merge 2", `tools/accept/suites.json`).** "At least 1.5 times the longer of the time measured here and the recorded one" looked at one recorded time only. Against the longest time on record, `test:replica` 55 s and `logs:slow` 40 s were too low. The limits now:

| Suite | Before the merge | After it | Now | Longest time found | Where | 1.5 times |
| --- | --- | --- | --- | --- | --- | --- |
| `test:replica` | 120 | 55 | 95 | 62.8 s | the keeper's table (below); the review had found 53 s | 94.2 |
| `logs:slow` | 45 | 40 | 42 | 27.8 s | `docs/DECISIONS.md`, T11AS10; `autobuild/archive/T11A/reports/T11AS10.md` | 41.7 |
| `access-delegation` | 110 | 75 | 73 | 48.1 s | `docs/DECISIONS.md`, "Bundle 6, acceptance time budget" | 72.15 |
| `workflow-permissions` | 90 | 75 | 71 | 47.1 s | `docs/DECISIONS.md`, the line of this merge (see R3) | 70.65 |
| `registry` | 60 | 40 | 36 | 24.0 s | `docs/acceptance/suites.json` | 36 |
| `regions-guard` | 90 | 90 | 83 | 55 s | the table "Commands" above | 82.5 |
| `regions-signup` | 50 | 50 | 41 | 27.2 s | `docs/acceptance/suites.json` | 40.8 |
| `rehearse:standby` | 130 | 130 | 116 | 77 s | the keeper's table | 115.5 |

By `totalSeconds` of `tools/accept/run.mjs`: **core 12,596 of 12,600 s**, with extras 15,851 of 16,200 s. No cap and no `minPassed` changed.

The keeper's table is `autobuild/reports/keeper-budget-table.md` at commit b12938695 (branch `claude/keeper-repairs-2-c`, named by board order 676). For the other four suites that it also has (`logs:slow`, `access-delegation`, `workflow-permissions`, `registry`), its times are shorter than those above; `regions-guard` and `regions-signup` are not in it. Of the suites order 676 leaves free, only `rehearse:standby` was needed. The others have less room than the board says, because longer runs are on record in `docs/DECISIONS.md`: `workflow-engine` 270.3 s and `kpi:lifecycle:kl4` 176.7 s (no room), `kpi:billing` 218.5 s (2 s), `webhooks` 77.3 s (4 s), `billing-stage:matrix` 37 s (4 s).

**R3, not proven: the times measured at the merge.** `docs/DECISIONS.md` gives 13.1 s (`test:replica`), 47.1 s (`access-delegation`), 14.1 s (`registry`), 47.1 s (`workflow-permissions`) and 26.2 s (`logs:slow`). No command, exit code or output of these five runs is on record, so the table the review asks for cannot be filled in here. Open:

- whether they are wall times: for `test:replica` and `registry` they are close to the `Duration` vitest printed in the recorded runs, whose wall times were 34.5 and 24.0 s;
- whether 47.1 s twice is right or a copying slip. The limit of `workflow-permissions` rests on it. The longest other times found for that suite are 41.1 s ("Bundle 6") and, in `docs/acceptance/suites.json` of another branch (commit 6bd6dfd18, a pass of 23 December 2026), 46.9 s; 71 s covers both.

The other limits of the table rest on none of these five times.

**R4, the probe for a tenant pool (last line of "Look at twice").** "The cases that expect a tenant pool would then fail" did not hold for `packages/server/test/regions/database-loops.test.ts`: no case there needed the probe to see a pool of `eu`. The `eu` run of the first case now has to have asked something of one. The case was not run when it was added.

**R5, not proven here: TS6B-F9 on main.** This report says that `stack.slow.test.ts` is red on main b069e2035 and names no command and no output of that run. `autobuild/FINDINGS.md` (TS6B-F9) names the case, "drops the old month with finishArchiveRuns once C is gone", and says 2 failed on main on 25 December; the command and the failing line are not on record there either. What the review confirmed by reading: the test and `packages/db/src/dated-parts.ts` equal main's.
