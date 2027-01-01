# TS6B: merge of main 25691b4a5 (track TS6C)

Prepared in a worktree of its own from a9fb2fa15 while TS6BS14 was being built; the branch `ts6b-merge-main-prep` is local and not pushed. Merge commit d23073fd1, parents a9fb2fa15 and 25691b4a5, base b069e2035.

**No test ran, and nothing touched Postgres** (the machine was the builder's). What ran: `turbo run typecheck` 53 of 53 on the merged product code and tests; every check of `tools/checks/index.json` but `public-api`, `deploy-build` and `selftest`, each exit 0; `frozen.mjs --reviewed` and `ts6b-checks.mjs frozen` ok; `biome check .` without an error. A full `pnpm verify` and an independent review of this merge (tenant isolation, roles, credentials) are owed after the join.

## Conflicts and what was kept

| Files | Kept |
| --- | --- |
| `packages/db/src/contract.ts`, `platform-api.ts` | both sides' lines |
| `packages/db/src/registry.ts` | main's form; TS7B's map of regions, the key of the list per role and region, `onUnopened`, `databaseRegion` carried in |
| `packages/db/src/queue.ts` | main's form (`queueDatabases`, the credential from the registry, sleep). Region rules carried in: a client process names only databases its region serves; a deployment of another region never names `main` and needs no dispatch URL in its environment; `queueDatabases` takes a `role`, by default that of the process |
| `packages/db/src/region-sweep.ts` | this branch's; `servesNone` exported inside the package |
| `packages/jobs/src/drain.ts`, `schedules.ts`, `worker.ts` | main's form. The fallback of the schedules on `sweep_tenants` is now `sweepLocalTenants` (TS7B-JOIN.md section 4, item 4). TS7B's `relistMs` is gone: TS6C's `refreshMs` and `reopenMs` do it |
| `packages/server-admin/src/fleet/alert-rules.ts`, `procedures/jobs.ts` | main's form for the queue rules, asked as `admin` (all regions); `isolation_defect` keeps this branch's `servedDatabaseIds()`. The line `no_dispatch_url` of this branch is gone: an active database without a usable `dispatch` access opens `worker_down` |
| `packages/server/src/feed/expire-job.ts` | `localDatabaseIds` and `regionCursor` with main's `databaseAsleep` |
| `packages/server/src/middleware/procedure-errors.ts`, `portal/app.ts` | both refusals; a tenant of another region stays `NOT_FOUND`, now through main's `withRate` |
| `tools/db/databases.mjs` | `listDatabaseRows` stays in `registry-write.ts`; `list` adds main's sleep column in a function of its own; `sleep on/off` and the warning about a region without a database both stay |
| `tools/dev/lib.mjs`, `tools/jobs/rebuild.ts` | both |
| `tools/dev/stack.mjs`, `secrets-env.test.ts` | this branch's process group with main's `secretsEnv(name)`; the test asks for exactly that line |
| `isolation-inputs/platform-api.ts`, `isolation/platform-api.test.ts`, `staff-roles.test.ts`, `exports.test.ts`, `tools/seed/platform.test.ts` | both sides' entries |
| `docs/contracts/tenancy.md`, `tools/contract-frozen.json`, `docs/DECISIONS.md` | both; see "Frozen contracts" |
| `docs/ARCHITECTURE.md`, `RUNBOOK.md`, `THREAT_MODEL.md`, `KPI_LOG.md`, `autobuild/FINDINGS.md`, `FABLE_OWED.md` | both; ARCHITECTURE has a paragraph on regions in TS6C's part on lanes and a sentence in "Schedules" |
| `autobuild/kpi.json` | main's (this branch had no reading there that main lacks) |

No migration of either parent was changed or removed. `autobuild/plan.json`, `state.json` and `autobuild/steps/` equal a9fb2fa15. `autobuild/specs/TS7B-JOIN.md` is still there.

### Tests that had to follow (please review; none ran)

- `packages/jobs/test/region-databases.test.ts`: the option names and the log lines are main's now; the lines `NO_CREDENTIAL` of the databases without access are expected exactly. **New case** "opens a database only the registry holds a dispatch credential of in its own region alone": client `na` serves `na1` alone, client `eu` serves `main` alone, staff both.
- `packages/jobs/test/schedules.test.ts`: the fallback must walk the region's list and never `sweep_tenants`.
- `packages/db/test/registry/dispatch.test.ts`: the case that renames `main` in its scratch database switches off the trigger of 3114 around the rename.
- `packages/server-admin/test/fleet/registry-rows.slow.test.ts`: `worker_down` opens for the active row without a dispatch access as well, as main's rule says; the one log line is `db.credential_unusable`.

## Joined by git without a conflict

59 files were changed by both sides. Those joined silently were read for meaning, and no defect was found: `packages/db/src/{tenant-db,index}.ts` and `schema/platform.ts`; `packages/jobs/src/lane.ts` (changed here: the cursor of what a worker serves goes through `regionCursor`); `packages/api-contract-admin/src/{roles,contract}.ts`; `packages/server-admin/src/{app,audit}.ts`, `lifecycle/delete.ts`, `procedures/index.ts`; `packages/server/src/index.ts` and `middleware/`; the tests of grants, client role, coverage, export and deletion, gate, alert rules, billing matrix; `egress-allow.json`; both `suites.json`; `.env.example`, `HOWTO.md`, `HUMAN_TODO.md`, `BUILD_REPORT.md`; `tools/db/databases.test.ts`.

Main's new staff code that reads `platform.databases` (`databases/capacity.ts`, `procedures/jobs.ts`, the alert rules) sees all regions, as staff code should. `region-sweeps` is green over 828 files.

## Frozen contracts

- `docs/contracts/tenancy.md` is now 06820b61…, with a merge line at the end of `docs/DECISIONS.md` (parents d99ee7a6…, 164b3f1a…).
- One older line of this branch was rewritten: that of d99ee7a6… was a merge line naming 3c8c2417…, which a merge line of main names too, and a hash can be a parent once. It is a change record now, as TS6C did three times for the same reason. Its review is `TS6BmergeTS7Bmain.review.md`, which compared exactly that file ("no clause is lost"); that review's verdict "changes needed" was about a test (F1, repaired).
- **After the join, repeat**: `pnpm contract:record`, `node tools/checks/frozen.mjs --reviewed`, `node autobuild/steps/ts6b-checks.mjs frozen`. If this merge commit is not kept as a parent in the history, the merge line is not valid.

## F29: no `dispatch` access under the client's key ring

**The gap is open from this merge on.** Migration 3023 lets `erp_client` read the sealed `dispatch` value of any database but a restored copy, in every region, and every client process holds `DATABASE_SECRET_KEYS`. So code in a client process can log in as `erp_dispatch` wherever such a row exists. According to finding TS6C-L2-1 none is stored for a hosted database today (not looked up here).

Nothing was changed here: every place lies in a file TS6BS14 is changing.

| Place | Today | Must change | By |
| --- | --- | --- | --- |
| `packages/db/src/create.ts:513-521` (the loop that calls `setCredential`) | stores `dispatch` for every server | for a server that is not a loopback one (`local` in line 507 is false): make the role, store no `dispatch`, and say so in one line | TS6BS14b (C23); **not in its tree yet** |
| `create.ts:474` (`stands`), `:487` and the result's `skippedRoles` | a required role without a row means "not finished", so a rerun asks for the owner URL | the missing `dispatch` row of such a server is expected | TS6BS14b |
| `packages/db/src/hosts/roles.ts:46-48`, in the builder's tree `hosts/database-roles.ts` | the comment says that only the workers read this credential | true only with the second ring: correct it with the change above | TS6BS14b |
| `tools/db/databases.mjs` `set-credential --role dispatch`, through `replaceCredential` in the builder's tree | stores it for any server; only documents advise against it | seals under the queue's own ring and refuses without it. Until then a refusal for a server that is not a loopback one closes the last way; proposed for TS6BS14b, since C23 names only `db:create` | TS6BS14d (`TS6B-dispatch-keys.md`); the refusal: the orchestrator decides |
| `registry-write.ts` `resealCredentials` | seals every role under the one ring | each role under its own | TS6BS14d |
| tests: `create.slow.test.ts` | the stored roles are listed for a loopback server | that case stays; a new one for a server that is not a loopback one | TS6BS14b |
| `docs/HOWTO.md` "Register a database", `docs/RUNBOOK.md` 2685 and 2700 | already say "not for a hosted database yet" | the runbook also names `pnpm db:create`, which it does not mention at all | TS6BS16 |

`tools/db/regions-target.mjs` and `tools/dev` seal no `dispatch`. The other places are tests on loopback.

**Until when**: nobody runs `pnpm db:create` for a hosted database until C23 is repaired, and nobody stores a `dispatch` access for a hosted database until TS6BS14d is live and the workers hold the second ring. Meanwhile such a database gets its background work from `DISPATCH_TENANT_DATABASE_URL_<ID>`. **New with this merge**: an active database without a usable access raises the critical alert `worker_down`, so once C23 leaves the access out, that variable has to be set in the staff project and the workers before the database is opened. The line `db:create` prints and the runbook should say it.

## OPENING_WAITS_FOR: 'TS6C' can go

TS7B-JOIN.md section 5, item 6: the name goes when TS6C's jobs, staff jobs and nightly copy follow the registry. In the merged code they do:

- jobs: `queueDatabases()` reads the registry and the sealed access of the databases of its region (`packages/db/src/queue.ts`); proven by the new case in `region-databases.test.ts` once it has passed;
- staff jobs: the same list as `admin`, all regions (same case);
- nightly copy: `BACKUP_DATABASES=registry` (`tools/backup/databases.mjs`, `tools/backup/test/registry.test.ts`).

`ts6b-checks.mjs regions` allows it, because `autobuild/archive/TS6C` is in the tree. **It was not taken out.** Whoever does it, after those two test files passed: `tools/regions/set.mjs:38` and its comment, the sentence in `tools/regions/test/set.test.ts`, and the texts in `RUNBOOK.md` 3431 and 3433, `ARCHITECTURE.md` 51 and `THREAT_MODEL.md` 790. The other four names stay, so North America stays closed. Section 8 asks for more than code, namely that TS6C "is in use": the copy job must run with `BACKUP_DATABASES=registry`, and a hosted database of `na` has no background work without its variable until TS6BS14d. Both belong in the opening steps of the runbook.

## Acceptance run

- **Core 12,596 of 12,600 s**, all 15,851 of 16,200 s: it fits, with 4 s free. No limit was changed by this merge. Main changed none since the base; its `minPassed` 199 (`test:e2e`) and 30 (`test:a11y`) are in; `regions-guard` and `regions-signup` stay.
- **`registry` (36 s) will probably not fit.** That is exactly 1.5 times the 24.0 s recorded before the merge, and the suite now also runs TS6C's `dispatch.test.ts` and `touch.test.ts`. To be measured after the join; only 4 s are free.
- `regions-guard` (83 s, slowest recorded 55 s) has one case more: measure.
- **Does not fit**: TS6C's own suites `sleep` 56, `worker-registry` 32 and `backup-registry` 21 (109 s) are not in main's list either; they wait for the owner's question on the caps, as do this track's `migrate-all` and `hosts`.
- Several older limits of main (`test:e2e`, `test:a11y`, some `kpi:*`) are below 1.5 times their slowest recorded run. That is main's state, not this merge's.
- `docs/acceptance/suites.json` holds main's `kpi:k1` as `fail` at 240.1 s, stopped by its limit.

## The join with TS6BS14

Compared with `/home/user/System_infra` on 25 December 2026, still uncommitted: 24 changed files and 4 new ones. A trial join of each file gives **text conflicts in two only**: `docs/DECISIONS.md` (both append at the end) and `packages/server-admin/src/fleet/alert-rules.ts` (three places). Look again when TS6BS14 is committed.

1. **`fleet/alert-rules.ts`**: main's form stays for `worker_down` and `jobs_failing` (all databases at once, a time limit for each, a sleeping one is not asked). `askEach` stays for `lifecycle/alert-rules.ts`. Two things of the builder's to carry over:
   - `jobs_failing`: main counts 0 for a database that does not answer, so an open alert would end although not every database was asked. Remember that one failed and throw when the count is below the threshold, as the builder does.
   - `worker_down` needs no `notReached`: main opens `worker_down:<id>:worker` for a database that does not answer. But an open alert of its other kind, `staff`, would end; there `ctx.notReached?.(id)` is right.
2. **`registry-rows.slow.test.ts`** joins without a conflict but not in meaning: the builder's new cases expect `<rule>.database_not_reached` for the two queue rules, and main logs `alerts.database_unavailable`. `worker_down` also opens for `nourl` there. The cases for `partitions_short` stay as they are.
3. **Migrations 3012 and 3013 break tests of TS6C, not its code.** The hourly look at sizes writes only columns 3013 leaves to `erp_admin` and only closes a database. But:
   - `packages/server-admin/test/databases/capacity.test.ts` inserts rows as `erp_admin` with `kind`, `max_tenants`, `max_bytes` and the default state: refused by 3013 (`42501`) and 3012 (`DATABASE_NOT_CHECKED`). The helper `database()` must write as the migrator.
   - its `beforeEach` sets every row to `preparing`, tenants or not: refused (`DATABASE_IN_USE`), for the migrator too. The tenants of earlier cases must go first, or the rows leave the look in another way.
   - `packages/jobs/test/fixtures/registry-databases.ts:165` (`forget`) does the same: check it for a database that still has tenants. `setState` there switches triggers off and is not touched by this.
   - `dispatch.test.ts` and `asleep.test.ts` change states as the migrator on rows without tenants: no refusal expected.
4. **`tools/db/databases.mjs`** and its test join by text: check that `replaceCredential`, `credentialUrlProblem` and main's `sleep` are all there.
5. **Numbers**: 3011 to 3013 lie below main's 3020 to 3023, which is allowed. `TS6B-dispatch-only-workers.md` plans a tenant migration 3011: another folder, no clash.
6. Then the F29 lines above and the frozen contracts.

## Tests to run after the join

Slow files need `ERP_SLOW_TESTS=1`. First `pnpm db:migrate` on the test databases: they do not know 3020 to 3023 together with 3011 to 3013.

1. **Database and registry**: `packages/db/test/registry`, `packages/db/test/regions`, `packages/db/test/platform`, `packages/db/test/write-path`, `packages/db/test/migrate`, `packages/db/test/contract`, `packages/db/test/database-tenants.test.ts`, `queue-next-work.test.ts`, `tenant-tables.test.ts`, `resolve-tenant-domain.test.ts`, `storage-state.test.ts`, `isolation-probe.test.ts`, `tools/db/databases.test.ts`
2. **Workers and queue**: `packages/jobs/test` whole (above all `region-databases`, `region-loops`, `schedules`, `registry-databases`, `sleep`, `sleep-others`, `drain`, `worker-lanes`, `lanes-multi`)
3. **Isolation and the client API**: `packages/server/test/isolation` whole, `packages/server/test/regions`, `packages/server/test/portal`, `packages/server/test/feed/expire-job.test.ts`, `packages/server/test/background/schedules-may-wait.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`
4. **Staff**: `packages/server-admin/test/fleet`, `test/databases`, `test/databases.test.ts`, `test/jobs.test.ts`, `test/lifecycle`, `test/export-delete`, `test/restore`, `test/tenants/region-closed.test.ts`, `test/overrides/no-record-data.test.ts`, `coverage.test.ts`, `gate`
5. **Tools**: `tools/dev/secrets-env.test.ts`, `tools/seed/platform.test.ts`, `tools/regions/test`, `tools/backup/test`, `tools/accept`, `tools/standby`, `tools/checks`
6. **Slow**: `packages/db/test/hosts`, `packages/db/test/migrate/versions.slow.test.ts` and `all.slow.test.ts`, `packages/db/test/generated/registry.slow.test.ts`, `packages/server-admin/test/fleet/registry-rows.slow.test.ts`, `tools/db/test/regions-target.slow.test.ts`, `tools/dev/test/regions-signup.slow.test.ts`, `tools/standby/test/setup.slow.test.ts`
7. **Timed, on a quiet machine**: the suites `registry`, `regions-guard`, `regions-signup`; `pnpm kpi:k1`, `pnpm kpi:k2`
8. `pnpm verify` in full

## Repairs after the independent review

Review: `autobuild/reports/TS6BmergeMain25691.review.md`, changes needed. Nothing below has run as a test yet.

- F1: repaired | `packages/jobs/test/schedules.test.ts`, "schedule-before-migration". The case asserted two opposite things. It now expects the ask for the tenants of its own database, then the walk over region `eu` from the start in pages of 500, and no call of `sweep_tenants`.
- F2: repaired | `packages/jobs/test/region-databases.test.ts`, "leaves alone what a worker of its own region serves; the note of the other region changes nothing". It fails if the name of the note loses its region: the North American worker would overwrite the EU's note. TS6C-L2-4 in `autobuild/FINDINGS.md` is marked repaired, with its first run owed.
- F3: repaired | `docs/RUNBOOK.md`, "Open the North American region" steps 3 and 6, and "Environment rules". One point differs from the review: a restart is still needed when a dispatch variable is added to a running worker, because its environment cannot change. The text says so.
- F4: left. It is no single line of this merge: it needs a new function in `@erp/db/queue`, a rule in the check `region-sweeps` and a fixture of its self-test. Both calls read only the environment and open nothing. For FINDINGS, low: `localDispatchIds(undefined, 'admin')` in `packages/jobs/src/worker.ts` and `lane.ts` passes the check `region-sweeps`, and so would a loop over every region spelled the same way.

`'TS6C'` is still in `OPENING_WAITS_FOR`.

## The join with TS6BS14 (bbb79621e)

`git merge --no-ff bbb79621e` on top of 9a00ea71c. **No test ran, nothing touched Postgres** (the reviewer of TS6BS14 had the machine). Ran: typecheck 53 of 53, `biome check .` without an error, 24 static checks each exit 0, `contract:record` ("nothing to record"), `frozen --reviewed` ok. Migrations 3011 to 3013 are the builder's bytes, and so are `registry-write.ts`, `create.ts`, `fleet/databases.ts`, `fleet/alerts.ts` and `procedures/databases.ts`.

| Conflict | Kept |
| --- | --- |
| `docs/DECISIONS.md` | both: this branch's lines, then those of TS6BS14, then a line on the join |
| `autobuild/kpi.json` | main's K1 (3979 cases). The builder's 3874 were counted without main's code. K1 has to be read again on the joined tree in any case |
| `packages/server-admin/src/fleet/alert-rules.ts` | main's form. From TS6BS14: `jobs_failing` throws below its threshold when a served database could not be asked, so no open alert ends; `worker_down` calls `notReached` for such a database, so an open alert about its staff worker stays. The line `alerts.database_unavailable` now names the rule |

Changed beside the conflicts:

- `registry-rows.slow.test.ts`: the case "worker_down and jobs_failing still open for main, …" keeps its strength. It expects exactly one line for each rule, in main's form, and `worker_down` for `nourl` as well. An open alert about the staff worker of the unreachable database was added; it must stay.
- `packages/server-admin/test/databases/capacity.test.ts`, setup only: rows are written as the migrator, and the tenants of earlier cases are deleted before their databases go to `preparing`.
- `packages/jobs/test/fixtures/registry-databases.ts`, setup only: `forget` sets the state the way `setState` did already, because `Y` keeps its tenants.
- `packages/db/test/registry/dispatch.test.ts`, setup only and **not foreseen above**: the rename of `main` would fail on the foreign key of the new table `platform.database_checks`; the row goes with it.

`askEach` is still used by `lifecycle/alert-rules.ts`. A database without any usable `dispatch` access does not count as "not asked" in `jobs_failing`: main's case `alert-no-credential` says so, and `worker_down` reports it.

F29 is unchanged: TS6BS14 does not touch what `create.ts` stores, C23 is TS6BS14b's. New for TS6BS14d: the gate in `registry-write.ts` opens every stored credential, `dispatch` too, so it needs the second ring.

**Where red is most likely**: `capacity.test.ts`, the users of the fixture (`registry-databases`, `sleep`, `sleep-others`, `registry-worker`), `region-databases.test.ts` (two new cases), `registry-rows.slow.test.ts` and `dispatch.test.ts`, because their changes never ran. Known beforehand: `packages/server-admin/test/lifecycle/stack.slow.test.ts` in the last week of a month (TS6B-F9), the time of the suite `registry`, and `ts6b-checks.mjs suites` until TS6BS15.
