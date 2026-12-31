STATUS: DONE

`ts6b-checks.mjs frozen` exits 0, but only because `autobuild/reports/TS6BS14c.review.md` holds a copy of the contract review, which read the text before its repair (hash `2462014b…`). The full review still has to read the repaired clauses. Everything else holds; the full verify is the orchestrator's.

Verify: exit 0 by GitHub's run 52673042810 in place of the local run (order 1031): every job green on head ff09caad0 of draft pull request 303 (static, 8 test parts, second-factor, browser, verify, e2e), joined with main 287ac68c8. `browser (3)` was red once on main's own case e2e/a11y/template-assist.spec.ts:85 and green at its one re-run.

Two whole local runs before it do not count: on 97e5b484de red in four cases (one was this track's expectation, repaired in a5024994a; three of other tracks: TS6B-F19, F20, F21), and on b0f352d5b5 stopped with F19 and F20 red again.

The second gate stopped because main was merged while the step was open and brought corrected plan files; the orchestrator closes the step on the files it was issued with and puts the corrected ones back between the steps. No code changed for it.

`git merge-base --is-ancestor 25691b4a5 HEAD` exits 0.

## Done when

1. **The red tests failed on the unchanged code, and pass now.** Before any product code was written (`vitest run -t only-workers`, six files): `Tests 5 failed | 1 passed`.
   - queue-lag.test.ts "only-workers: a client project without the queue's login is ready while a worker lives, and knows lag and dead jobs": `expected { database: 'ok', …(6) } to match object { database: 'ok', …(2) }`
   - jobs.test.ts "only-workers: overview, failures, retry and discard without the queue's login": `jobs.overview {… "status":409 … "data":{"reason":"dispatch_not_configured"}}: expected 409 to be 200`
   - alert-rules.test.ts "only-workers: worker_down and jobs_failing raise without the queue's login": `expected [] to deeply equal [ { …(3) } ]`
   - health.test.ts "only-workers: counts a tenant's open failures without the queue's login": `expected +0 to be 2`
   - gate.test.ts "only-workers: job_failures is checked without the queue's login": `expected { due: true, ok: true, …(2) } to deeply equal { due: true, ok: false, …(2) }`
   - dispatch-role.test.ts "only-workers: neither a client nor a staff process can become erp_dispatch" was green before, as the brief says, and stays so.
   - **Left out on purpose:** the same with a sealed `dispatch` row and `DATABASE_SECRET_KEYS`. That is the red test of TS6BS14d; a comment in the case says so. That way to the role is still open.
   - The further tests of the brief (functions, comparison, notes, hanging read, database behind) were written after the code they test, so I did not see them fail first. One did catch an error: `least()` skips nulls, so an empty queue answered the largest integer as its lag; repaired in the migration.
2. **The search:** in packages/server and packages/server-admin only the two cron routes use the login. The list is at the end.
3. **`pnpm db:migrate` twice:** the first run applied `tenant/3011_queue_figures.sql`, the second `migrate: ok, 0 file(s) applied`. packages/db/test/security passes.
4. **`node autobuild/steps/ts6b-checks.mjs frozen`:** `ts6b frozen: ok, every frozen contract file is reviewed`, with the reservation above: run it again once the full review has replaced that file.
5. **The files of the gate:** `ts6b tests: ok, 478 test(s) of 30 file(s) passed, none skipped`, on the code after the repairs below.
6. **`pnpm kpi:k1 --gate`:** `K1: 0 leaks (4570 cases, 0 failed; …)`, on the code before the repairs of the contract review.
7. typecheck, lint and check exit 0.

Also run: packages/jobs, packages/db, packages/server-admin, server health, regions and background, tools/db: 9126 passed, 1 failed (`no-record-data.test.ts`: `jobs.retry` answered 500). That was a fault of mine, repaired (Deviations, 6); then packages/server-admin whole: 3174 passed, 4 skipped, 0 failed. The other folders were not run again after that repair, which is in `procedures/jobs.ts` alone. Under `ERP_TEST_ENV=split`: the new and changed queue, readiness and definer files, and jobs.test.ts, pass.

## Repairs after the contract review (autobuild/reports/TS6BS14c.contract-review.md)

- **M1: a narrower policy, not a wider sentence.** `due_figures` holds only where `session_user` is `erp_client` or `erp_admin`, so only inside a definer function; `erp_migrator`'s own login reads no pointer, with row security still forced. §5.5 (b) names that one exception and what leaves through it (one age for the client; count and age for staff). New case: "the policy on the pointers is for reading, inside a function that an app role called".
- **S1:** §1.7 names what `erp_admin` reads of the failed jobs, for every tenant of a database at once; §1.4 names the three integers and which queues they leave out. The record line has the new hash `96ca4522…` and names the policy, the failed jobs and the one write.
- **M2:** `tools/standby/test/tables.test.ts` failed with the old policy (`expected 1 to be +0`) and passes with the new one. Its assertions are unchanged; only its comment names the policy.
- **S2:** an infinite `run_at` or `created_at` is left out of the age, in both functions and in `stats()`. The same fault was open by a second way, a very old `run_at` with a large `tries` ("timestamp out of range"), so the age is now counted in seconds. `stats()` is capped at the largest integer like the functions. The pointers stay in the count. Three new cases, with pointers `erp_client` planted itself.
- The new cases and the standby case were run before the repair: `Tests 5 failed | 26 passed (31)`.
- Migration 3011 was corrected in place (never released). docs/HOWTO.md has no rule for a changed checksum, so on the seven local databases that had it I took its functions, policy and row in `meta.schema_migrations` out, and `pnpm db:migrate` and the test setup applied the file again.

Runs after the repair, all on the final code: the gate's files `ts6b tests: ok, 478 test(s) of 30 file(s) passed, none skipped`; typecheck, lint and `pnpm check` exit 0; all of tools/standby/test with the slow files, and tools/regions/test/set, tools/db (two files) and tools/kpi/test/jobs: 545 passed; under `ERP_TEST_ENV=split` queue-figures and jobs-roles: 37 passed. For tests outside the gate that name policies, functions or grants of schema `jobs`: packages/db, packages/jobs, tools/db, tools/kpi/test, the folders isolation, health and background of packages/server and report, logs and restore of packages/server-admin, whole: 11939 passed, 4 skipped, 0 failed. `pnpm kpi:k1 --gate` (item 6) was not run again.

## What was built

- `packages/db/migrations/tenant/3011_queue_figures.sql`: seven functions and the policy `due_figures`.
- `packages/db/src/queue-figures.ts` (`readinessFigures`, `queueReader`); `queue-rows.ts` holds what it shares with queue.ts (names, checks, cursor), so nothing is written twice in TypeScript.
- Readiness, its `notes`, `worker_down`, `jobs_failing`, tenant health, the rollout gate and the four `jobs.*` procedures use them.

## Deviations:

1. The statements run in a transaction with `openTenantPool` and `poolAfterAuthFailure`, not through `tenantStatement`: that sends one statement outside a transaction, where `set local statement_timeout` does nothing.
2. Arguments are named `only_state`, `failure` and `new_state` where the brief has `state` and `id`: a PostgreSQL function cannot have an argument and an answered column of one name. The page function gives 100 rows at most, so for a page of 100 the reader asks for one more row by itself.
3. Notes with several databases: `jobs-by-cron` while one of them has no live worker, `dispatch-login-left` only when all have. Taking the login out earlier would stop the jobs of the one the cron still serves.
4. `jobs_failing` now ends as a failed rule (nothing ends) while a listed database cannot be asked, also one without an admin credential. So the first case of registry-rows.slow.test.ts expects exactly that line where it expected none, and its list of unreachable databases names `nourl` too.
5. Changed cases the brief does not list, none loosened: asleep.test.ts (the closing of idle, refused and retired queues went out with the open queues; "alert-no-credential" goes by the workers' note), fleet/databases.test.ts, database-loops.test.ts, two files that closed the queues. `closeJobsQueues`, `setJobsIdleTimer` and the like are gone.
6. A listed database without a usable admin credential does not turn `jobs.retry` or `jobs.discard` of an unknown id into an error; one that does not answer still does.
7. **jobs.test.ts, for the reviewer:** its four cases "several tenant databases" were skipped outside `pnpm test:split`, so the gate, which allows no skipped case, could not pass with this file. They run always now, on the databases of the target `multi`, with the same assertions. The title still names `test:split`, because tools/test/count-baseline.json knows it by that.
8. `servesCursor` (lane.ts) takes a region, and drain.ts exports `servesNoteFresh`, taken out of `servedByWorker`. `drainOnce` and the workers behave as before.
9. `worker_down` can be raised wrongly for a short time in one case: every worker was dead for over 24 hours, no cron stands in, and a new worker has not opened all its databases yet. The next minute ends it.

`packages/server/test/isolation-inputs` got the inputs of the seven functions and two argument types.

Contract: `docs/contracts/tenancy.md` §1.4, §1.7, §5.5 (b); its record line is at the end of docs/DECISIONS.md, `pnpm contract:record` was run. No file under `packages/*/test/contract/` changed.

Searched for existing code (rule 14): not applicable, platform-specific code only.

## Skipped:

Nothing the step asks for. No hosted project was touched.

NOT FROM BLOCKS: none, no screen was built or changed.

## For HUMAN_TODO:

Written, as the brief names them: added lines at 2.10, 3.2 and 5.6 (the variable is in the client and staff projects only until the workers run). Nothing new for the owner.

## For THREAT_MODEL:

Written: CF-TS6B-1 (`jobs.readiness_figures`), CF-TS6B-2 (the six `jobs.staff_*`), CF-TS6B-3 (the policy on `jobs.due` that lets the functions, and not the migrator's login, read the pointers). Left open there: SQL typed as `erp_admin` can mark an open failure as resolved in any staff member's name, without the audit row the procedures write.

## For FINDINGS:

- `nextWork()` of `packages/db/src/queue.ts` (when a sleeping database has work again) does `min(run_at) - now()` too, so a planted infinite `run_at` that is the earliest time there should make it fail the same way. Read, not run; older than this step and not repaired here.
- Order 748 is met but for the sealed `dispatch` credential (TS6C-L2-1), which TS6BS14d closes.
- Nothing names a staff project that still has the variable after go-live; the runbook has it looked at by hand.
- In a fresh split run the first cases of jobs.test.ts can miss database `b`: `createTestTenant` registers it while the list is cached for 60 seconds. Seen once, then green; the cache is older than this step.

## The search, `<ref> → <owner>`

- `packages/db/src/queue.ts` :11, :15, :19, :21, :23, :51, :759, :773, :784, :792, :793, :804, :808, :825, :877, :884, :1223 → the queue itself (definitions, comments); holds the login for whoever runs it: the workers and the drain
- `packages/db/src/testing.ts` :677 → tests only (scratchQueue)
- `packages/jobs/src/drain.ts` :4, :124, :232, :266, :477 → the drain, called by the two cron routes only
- `packages/jobs/src/lane.ts` :216, :219, :558 → the workers
- `packages/jobs/src/testing.ts` :68 → tests only
- `packages/jobs/src/worker.ts` :3, :129, :250, :387 → the workers
- `packages/server-admin/src/app.ts` :414, :417 → staff cron route: the stand-in drain, uses the login until go-live
- `packages/server-admin/src/fleet/alert-rules.ts` :65, :125 → the reader (erp_admin), no login
- `packages/server-admin/src/fleet/health.ts` :21, :55, :224 → the reader (erp_admin), no login
- `packages/server-admin/src/fleet/rollouts/gate.ts` :17, :41, :118 → the reader (erp_admin), no login
- `packages/server-admin/src/procedures/jobs.ts` :71, :130 → the reader (erp_admin), no login
- `packages/server/src/health/facts.ts` :176, :178 → readiness: looks only whether the variable is set
- `packages/server/src/routes/cron.ts` :52, :64, :135 → client cron route: the stand-in drain, uses the login until go-live

Not deployed, unchanged: `tools/kpi/*`, `tools/dev/lib.mjs`, `tools/rehearse/*`, `packages/jobs/src/testing.ts`, `e2e/db.ts`.

## Early review, before the full verify

`autobuild/reports/TS6BS14c.early-review.md` read the whole step and the repaired clauses (all three SOUND) and repaired two things: the reader refuses a login that only became `erp_client` or `erp_admin` (`QUEUE_FIGURES_LOGIN`) in place of an empty answer, and `nextWork()` holds an infinite `run_at`. This file was put together again by the orchestrator from the builders' own commands after the script had taken it away at the second attempt.

For FINDINGS:

- TS6B (TS6BS14c, by its early review; open): `worker_down` ends after 24 hours of silence though nobody runs the jobs, because a dead worker is no longer "seen in 24 hours"; for kind `staff` nothing else reports it. The brief fixes that rule. The runbook says it.
