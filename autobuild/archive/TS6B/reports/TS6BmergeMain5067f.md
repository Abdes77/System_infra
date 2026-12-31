# TS6B: merge of main 5067f0a71

Prepared on branch `ts6b-merge-main-prep3`, in a worktree of its own, on ad0ac9937. Merge commit d165b5a3c, parents ad0ac9937 and 5067f0a71; repairs 992e442b6 and the commit of this report. Nothing was pushed, `ab.mjs` did not run. **No test that needs a database has run on the joined tree**, and TS6BS14b's last changes are not in it. **Owed: an independent review**; this work touches tenant isolation, sign-in and roles.

**An event.** At 12:20:55 UTC on 29 December I ran one test file with the repository's vitest configuration, although no database was to be touched. Its global setup migrated the shared test databases with main's migrations and set the local PostgreSQL's server-wide settings (`tools/db/throwaway.mjs`: `fsync` and others off, by `alter system`). A first `pnpm check` also made and dropped a scratch database (`deploy-build`). Both were reported to the coordinator at once; the builder of TS6BS14b rebuilds the test databases from its tree. The server settings stay as set: rebuilding does not change them, and times measured since are not comparable with those before. After that, unit tests ran with a configuration without the global setup and with a closed port for `psql`.

## Conflicts and what was kept

| File | Kept |
| --- | --- |
| `.github/workflows/ci.yml` and its copy | main's question "is a newer commit live", `queue: max`, permissions, the noted release; ours: secrets per step, 90 and 60 minutes, `standby:migrate --all`, the gate `db:versions`, the comparison of regions, the North American step. All that migrates or deploys waits for main's yes. The two files are equal byte for byte |
| `tools/checks/test/ci-workflow/ci-workflow.test.ts` | the rules and cases of both. New: the gate and the North American step wait for the yes; the EU never puts up what another project's step built last |
| `packages/db/src/migrate.ts` | main's repeat after a lost lock (C19) with our limit of the wait (F28) and our label in the lines |
| `packages/db/src/archive-drop.ts` | main's look at the lease (C12), our look at the database's own id (F13); only the head comment conflicted |
| `packages/db/src/index.ts`, `packages/server/src/index.ts` | the exports of both |
| `packages/jobs/src/schedules.ts` | our lists by region, main's `account.ts` |
| `lifecycle/auto.ts`, `alert-rules.ts` | main's `dueSql`, `blockedSql` and the question about posted documents; our `servedHereSql` inside `dueSql`, so `deletion_stuck` leaves other regions out too |
| `lifecycle/delete.ts`, `procedures/delete.ts` | `other_region` is asked before the posted documents |
| `lifecycle/export.ts`, `restore/engine.ts` | the refusals of both |
| `routes/handoff.ts`, `routes/sso.ts` | main's calls without features; our founder's rule and `WrongRegionError` |
| `api-contract-admin/src/roles.ts` and its test, `staff-roles.test.ts`, `client-role.extras.json`, both catalogs, `isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `pools.test.ts`, `export.test.ts`, `export-delete.test.ts` | the entries of both |
| `tools/checks/index.json`, `egress-allow.json` | both; the Neon entry is ours (`packages/db/src/hosts/neon-api.ts`) |
| `docs/contracts/tenancy.md` | §6.2 main's, §6.3 ours |
| `docs/DECISIONS.md` | every line of both. One line changed its form: 06820b61 was the merge line of a hash that main's merge line of 2274d616 names as well, and a hash can be a merge parent once. It is a record line with its review now, as main did with 1a34143e |
| `docs/ARCHITECTURE.md`, `RUNBOOK.md`, `THREAT_MODEL.md`, `KPI_LOG.md`, `autobuild/FINDINGS.md` | both |
| `autobuild/kpi.json` | main's readings |
| `tools/contract-frozen.json` | made anew, with one merge line for tenancy.md |

No migration number is taken twice. No test limit, suite limit or `minPassed` was loosened.

## Joined by text, repaired

1. **Sign-in (look here first).** `handoffPolicyFor` said the policy of a workspace of another region is known from its feature keys. Since main's J-3 a saved policy holds without them, and the joined code would have opened the other region's database: the guard throws, and the platform address would answer 404. It answers null for every such workspace now; the workspace's own side decides.
2. **Schedules.** Main reads the tenants before it claims, so that nothing is lost. Our guard answered "no tenants" for a database that is not served, or not known to be served while the list cannot be read, and the claim followed: the run was lost. It is not claimed any more.
3. **`POST /api/hooks/payments`** (new in main) caught the region guard's refusal, answered 500 and raised an alarm. It answers 404 now, by the rule for open webhooks, and has its delivery in `isolation/regions.test.ts`, which would have been red without one. `GET /api/pay/:token` lets the refusal through as well.
4. **Cron entries** `billing-meter` and `door-clean` are `perDeployment`.
5. **Lists of databases.** The alert `signin_rule_unmet` and `pnpm signin:rules` left out a registry database without a usable credential; they walk every database in use now and say "not read". `signin:rules`, `tools/config/hidden-reads.ts` and `tools/documents/typed-check.mjs` read `DATABASE_SECRET_KEYS` with `--target` too.
6. `withAdvisoryLock` is gone in main: our two users take `withTryLock`.
7. Main's check `url-can-parse`: three places of `registry-write.ts`. Main's check `assistant-actions`: a rule row for `signup.regions`.
8. `tools/standby/test/regions.test.ts` expects main's `jobs:rebuild --staff`, once for all regions.

Main's new code was read for new sweeps, lists, platform-wide SQL and tenant connections (the greps of ORCHESTRATOR_NOTES, "Closing", 2). What else it brings goes through `getTenantDb`, `openTenantPool` or schedules. I read the hits of the greps, not every line of main's change.

New findings: `TS6B-F15` (Stripe has one event address for connected accounts; a dispute or refund of an older payment is lost for another region; it stands in `OPENING_WAITS_FOR`) and `TS6B-F16` (sign-in rules are judged by the EU's methods only).

## For the independent reviewer

`git show --remerge-diff d165b5a3c` shows what was written by hand in the merge; 992e442b6 is the repair.

- Isolation: `packages/jobs/src/schedules.ts`; `packages/server/src/tenant-payments/events.ts`, `routes/payments-hook.ts`, `routes/payments-pay.ts`; `packages/server/test/isolation/regions.test.ts`; `lifecycle/{auto,delete,export,alert-rules}.ts`, `restore/engine.ts`, `procedures/delete.ts`.
- Sign-in: `packages/server/src/auth/handoff.ts`, `routes/handoff.ts`, `routes/sso.ts`; two changed expectations in `packages/server/test/regions/handoff.test.ts` (without a key the early refusal is gone; a stored policy without its key refuses the founder).
- Permissions and roles: `roles.ts`, `client-role.extras.json`, `client-functions.test.ts`.
- Databases and releases: `migrate.ts`, `archive-drop.ts`, `registry-write.ts`, `fleet/signin-rules.ts`, `ci.yml`, `tools/checks/ci-workflow.mjs` (its rule on the region comparison has a new exception).
- Contract: `docs/contracts/tenancy.md` (merge line, and the changed form of 06820b61).

## Repairs of the review

All five of `TS6BmergeMain5067f.review.md` are built; I disagree with none. Only the case of N2 has run (`ci-workflow.test.ts`, 272 passed). The others need a database: written, typechecked and linted, **not run**.

| Point | Repair | Case |
| --- | --- | --- |
| N1 | FINDINGS (`TS6B-F15`), RUNBOOK, HUMAN_TODO, `tools/regions/set.mjs` and DECISIONS say that disputes and refunds made at Stripe for a payment older than the daily look's 3 days are lost, and FINDINGS says what the repair of F15 is and its test; THREAT_MODEL has the route under RG-1 | none until F15 is repaired; FINDINGS holds the case |
| N2 | `tools/checks/ci-workflow.mjs`: `!builds(s)`, so only a step that does nothing but put up goes without the comparison | `tools/checks/test/ci-workflow/ci-workflow.test.ts`, "refuses a step that pulls, builds and puts up the EU client in one line" (**ran, green**) |
| N3 | cases only | `packages/jobs/test/region-loops.test.ts`, "a database not known to be served is not claimed: it stays due until the list answers, and runs once" |
| N3 | | `packages/server-admin/test/fleet/signin-rules.test.ts`, "a database in use without a credential is looked at: its workspace is unread, so \"none\" is not said" |
| N3 | | `tools/signin/test/rules.test.ts`, "a database without a credential is not left out: its workspace counts as not read, exit 1" |
| N3 | | `packages/server/test/regions/pool-guard.test.ts`, "on the address where somebody pays" |
| N4 | `packages/db/src/migrate.ts`: `requireLock` before `planned.finish` | `packages/db/test/migrate/lock-lost.test.ts`, "records what a database has only with the lock, also when it was cut during its dated parts" |
| N5 | `migrate.ts`: the waits of all tries on one database count towards the one limit of 20 minutes; no limit was raised, and the comment in `ci.yml` is true again | the same file, "waits for the lock within one limit, however often it loses it" |

The files are in groups 2 to 5 below; run these five first.

## C17 (c)

Reviewed in the "Second round" of the review; its M1 (the place) and M2 (the 31 cases) are repaired, not read again. Main's repairs 18 left it to this track (docs/DECISIONS.md, "C17 (c) stays open for TS6B"), and the open half of F16 (C3, sequence B) hung on it.

- `.github/workflows/ci.yml`, job `deploy`: the step "Every database still has this build's migrations" runs `pnpm db:versions --gate` after the question whether a newer commit is live and before "Build the client app", so before every `pnpm dlx`, whose packages are in no lockfile, and before the first deploy command. It waits for `steps.release.outputs.go`; the migrator's two addresses and `DATABASE_SECRET_KEYS` stand in its `env` alone. No time limit changed: the command gives up on a database after 10 s to connect and 10 s per statement.
- It fails closed: `behind`, `changed`, `unreachable` (a credential that does not open included) and a platform database that cannot be read exit 1, and then nothing was noted or deployed. `ahead` is a warning, so a rollback goes on.
- There is no deploy job of a region: North America is a later step of the same job. The rule in `tools/checks/ci-workflow.mjs` (`checkLastLook`) asks every job that deploys, so also one a region may get, and holds when the file and its copy are changed together. `ts6b-checks.mjs ci` asks for it too.
- Planted: fixtures `deploy-without-gate`, `deploy-gate-after-deploy` and `deploy-gate-after-build` (the first place, which M1 refused). Thirteen cases more of the check and eight of the rules in `ci-workflow.test.ts`. The reviewed copy and the seven older `deploy-*` fixtures have the step.
- What remains: a database opened from an older checkout between that look and the last deploy step (minutes; the three apps are built in between, one more than at the first place). The next release finds it. GitHub has not run the step.

The 31 planted cases of the check `suites` are in the tree again: `autobuild/steps/ts6b-suites-cases.mjs`. The keeper's four `two-users-*` files are back in `autobuild/wip` as main has them.

## Commands here

| Command | Result |
| --- | --- |
| `pnpm install` | exit 0, `pnpm-lock.yaml` as main's merge left it |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| every entry of `pnpm check` but `deploy-build` | ok; the self-test: 260 fixtures |
| `deploy-build` | **not run on the final tree** (needs a database); it passed once on the merge before the repairs |
| `pnpm check` as one command | not run to its end for that reason |
| `frozen.mjs --reviewed`, `ts6b-checks.mjs frozen` | ok, 54 files |
| `ts6b-checks.mjs docs` | red, as before: TS6BS16 writes these texts |
| tests without a database | `tools/checks/test`, `tools/deploy/test`, `packages/api-contract-admin/test`, `exports.test.ts` and the unit tests of `tools/`: green after the repairs. `tools/standby/test/regions.test.ts`: 30 passed, 5 need a database; `tools/regions/test/set.test.ts` needs one and did not run |

## Tests to run on the joined tree

First join TS6BS14b's last changes, `pnpm install`, then `pnpm check` whole. Start no second vitest while the first one's global setup still migrates. Group 1 can run beside any other. Of groups 2 to 5 two at a time on 4 cores. Group 6 alone, last. Each group is one command, `pnpm test <paths>`.

1. Hardly any database (two files make a scratch one): `tools/checks/test tools/deploy/test tools/regions/test tools/standby/test/regions.test.ts tools/standby/test/hosting.test.ts packages/api-contract-admin/test`
2. Database package: `packages/db/test`
3. Jobs and staff: `packages/jobs/test packages/server-admin/test`
4. Isolation and regions: `packages/server/test/isolation packages/server/test/regions packages/server/test/auth packages/server/test/sso packages/server/test/handoff.test.ts packages/server/test/signup`
5. The rest of the server that both changed: `packages/server/test/background packages/server/test/billing packages/server/test/billing-stage packages/server/test/tenant-payments packages/server/test/feed packages/server/test/health packages/server/test/domains packages/server/test/jobs packages/server/test/sites/door packages/server/test/portal packages/server/test/assistant tools/db tools/seed tools/signin tools/config tools/documents tools/backup tools/accept tools/dev`
6. Slow, one after the other: `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate packages/db/test/hosts packages/db/test/generated/registry.slow.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts`, then `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/fleet packages/server-admin/test/databases packages/server-admin/test/lifecycle tools/db`, then `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts tools/standby/test`; then `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, and last one `pnpm verify`.

Expected red by time or date: `lifecycle/stack.slow.test.ts` in the last week of a month (TS6B-F9); `packages/server/test/sites/door/counters.test.ts` between 22:30 and 23:00 UTC. Look first at: `packages/jobs/test/{region-loops,schedules-outage,sleep}.test.ts`, `packages/server/test/regions/{handoff,loops}.test.ts`, `packages/server/test/isolation/regions.test.ts`, `packages/db/test/migrate/{lock-lost,online,all.slow}.test.ts`, `packages/server-admin/test/fleet/signin-rules.test.ts`.

## Briefs still to come: what no longer fits

Corrected since in the briefs themselves (commit `TS6B: the briefs follow the joined tree`); the list stays as the record. Not seen when it was written: of C17 the half (c), `pnpm db:versions --gate` once more in job `deploy`, main left to this track; built since, see "C17 (c)".

- **TS6BS14c.** The lines of its table moved: `health/facts.ts` 182, 183, 188, 210; `server-admin/src/app.ts` 414, 417; `fleet/alert-rules.ts` 120, 140, 141. `health.ts`, `rollouts/gate.ts`, `procedures/jobs.ts` and `routes/cron.ts` are as named, and there is no new place that opens a queue. `packages/db/migrations/tenant/3011_queue_figures.sql` is still free. `queue.ts` has a new function, `dueSchedules`, for whoever holds the queue's login. Clauses 1.4 and 1.7 of tenancy.md have more text of main's (tables of T15D; `close_tenant_writes`): the added words go beside it, and the record line starts from 1e698245.
- **TS6BS14d.** Its paths are all there. The new ring belongs in no step of `ci.yml`; the test "job migrate gives each step its own secrets" holds that.
- **TS6BS15.** The sums are unchanged: core 12,596 of 12,600 s, all 15,851 of 16,200 s, 112 suites. `minPassed` is 217 (`test:e2e`) and 34 (`test:a11y`). The baseline of "not worse than before" is main's `kpi.json` of 5067f0a71 (K1 there: 4280 cases, 141 tables, 331 procedures, 74 jobs), not that of b069e2035.
- **TS6BS16.** `OPENING_WAITS_FOR` has five names, `TS6B-F15` is new: its sentence "Still in ..." and `briefs-6.patch`, which names four, follow it. The CI job as the brief describes it lacks main's question before the migration (`release.mjs ask`, `RELEASE_ROLLBACK_TO`). A role other than the known ones is kept out by the standby's fence now. Chain F's repairs of C12, C17, C19 and C21 are in main: no line for them in FINDINGS, or as closed. New finding ids start at `TS6B-F17`.
- **Closing.** `autobuild/archive/TS7B` is in main, so this track no longer waits for it.

## Tests on the joined tree

29 December 2026, 15:00 to 20:15 UTC, 4 cores, the only agent on the machine. The groups ran on 3f7cd69b6; the one repair (5382251293) changes one slow test file and a line of FINDINGS, no product code.

| Group | Result | Time |
| --- | --- | --- |
| The files to look at first, with those of the review's repairs | 21 files, 494 passed | 56 s |
| 1 hardly any database | 28 files, 995 passed | 23 s |
| 2 database package | 213 files, 5,045 passed; 1 file, 1 test skipped | about 4 min |
| 3 jobs and staff | 241 files, 3,465 passed; 4 files, 11 tests skipped | 1,063 s |
| 4 isolation and regions | 164 files, 5,643 passed | 762 s |
| 5 rest of the server, tools | 195 files, 4,463 passed | 700 s |
| 6a slow: migrate, hosts, registry | 32 files, 480 passed | not noted |
| 6b slow: fleet, databases, lifecycle, `tools/db` | 60 files, 855 passed; **1 file, 2 tests failed**, repaired below | 212 s |
| 6c slow: `regions-signup`, standby | 27 files, 415 passed | not noted |
| `pnpm kpi:k1 --gate` (5382251293) | exit 0: 0 leaks, 4,569 cases; tables 155 of 155, procedures 350 of 350, jobs 77 of 77 | 322 s |
| `pnpm kpi:k2 --gate` (5382251293) | exit 0: 100 %, 24,383 of 24,383 | 120 s |
| `pnpm check` whole, with `deploy-build` (5382251293) | exit 0; self-test 263 fixtures of 46 checks | 110 s |

Groups 2 and 3, then 3 and 4, ran beside each other for a part of their time. After the repair only its file and `stack.slow.test.ts` ran again (30 passed), not the whole of 6b.

**The red.** `packages/server-admin/test/fleet/registry-rows.slow.test.ts`, two cases: "worker_down opens for main and for an active row without a dispatch URL ..." and "worker_down and jobs_failing still open for main ...". Cause: the join. The file is this track's and runs every alert rule; main's new rule `signin_rule_unmet` asks the client's deployment for its sign-in methods, and no client runs beside the test (`fetch failed`). The rule is right to fail then: silence is not "no methods". The test now lets the client's own app (`createApp`) answer that one address, and every other call goes out as before. No expectation changed.

**Expected red that did not come.** TS6B-F9 (`lifecycle/stack.slow.test.ts`): green in the last week of the month; main repaired it in ebd081779a, and FINDINGS says so. No new finding.

**Files changed here that touch isolation, sign-in, permissions or roles:** none in the product. The changed test runs the sign-in rule, with the client's real answer. `autobuild/kpi.json` has the readings of K1 and K2 of this tree instead of main's (c6c77e3361); a comparison with main takes that file from 5067f0a71.

### Verify

**No whole `pnpm verify` has run to its end on this tree.** The one that was started, on c6c77e3361, was stopped from outside after 7,197 s: a background command here may run two hours at most. At that point its three other phases had passed and no completed test file was red. Set against the list of files, the log lacked three of the six `node-alone` files; the other files without a line are live and KPI files. It gave no exit 0 and no totals. The tree has 3,259 test files; the last whole run recorded here (TS6BmergeTS7B) had 2,442 and took 3,097 s. Why the time grew by more than the number of files was not looked into.

So its phases stand one by one, the tests as verify's own two shards:

| Phase of `pnpm verify` | Commit | Result |
| --- | --- | --- |
| `node tools/db/ensure.mjs` | c6c77e3361 | ok, 0.2 s |
| `pnpm typecheck` | c6c77e3361 | ok, 129.5 s, in the run that was cut |
| `pnpm lint` | c6c77e3361 | ok, 30.1 s, in the run that was cut |
| `pnpm check` | c6c77e3361 | ok, 111.9 s, in the run that was cut |
| `node tools/verify.mjs --only test --shard 1/2` | c6c77e3361 | exit 0, `verify: ok in 3077.7 s`: 1,611 files, 77,328 tests passed, 0 failed; 19 files, 33 tests skipped |
| `node tools/verify.mjs --only test --shard 2/2` | started on c6c77e3361 | exit 0 in 3848.5 s: 65,995 passed, 0 failed (`.tmp/ts6bmerge/v2.log`) |

The commit of this section came while shard 2/2 ran; it changes this report only.

**Not run:** a whole verify to its end; the browser suites (`test:e2e`, `test:a11y`); the live tests (no keys); the other KPI commands; slow tests outside group 6. The independent review of the merge stays as "Repairs of the review" says; the repair here has not been reviewed.
