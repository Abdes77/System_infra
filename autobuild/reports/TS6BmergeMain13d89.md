# TS6B: merge of main 13d894911

Prepared on branch `ts6b-merge-main-prep4`, in a worktree of its own, on 27c620039 (TS6BS14c, unfinished). Merge commit 0b4b1e4e1, parents 27c620039 and 13d894911; the repairs that need no conflict are in it as well, the briefs and this report follow in a commit of their own. Nothing was pushed, `state.json` is untouched. **No test that needs a database has run on the joined tree. Owed: an independent review**; this work touches tenant isolation, sign-in and roles.

**An event.** I ran `packages/server/test/health/ready-route.test.ts` once without the repository's global setup, but its last two cases take the database's address from the code, not from `PGPORT`: they connected to the local PostgreSQL on 5432 and read (the role check, a ping, the queue's figures). Nothing was written or migrated. The later run had every address on a closed port.

## Conflicts and what was kept

Main's TS7B and this branch had each joined b0c04a8bf with main 5067f0a71, so most of the 72 files hold one thing in two versions. One is left of each.

| File | Kept |
| --- | --- |
| `packages/db/src/queue.ts` | ours, with main's rule that a regional deployment without any dispatch URL and without a key ring has no queue; `servesTenantsOf` is gone |
| `packages/jobs/src/schedules.ts` | main's `servesDatabase` before the claim, and once more in `tenantsOf`, so for `wakingSchedules` too; main's closed tenants that settle |
| `packages/jobs/src/{drain,lane,worker}.ts` | ours: the drain's last list is believed for 15 minutes, `servesMainUnlisted`, the role in `namedDatabases`, a cursor for a named region |
| `lifecycle/{auto,delete,alert-rules,operations}.ts`, `procedures/{delete,export}.ts`, `restore/engine.ts` | main's `servedByStaffSql` instead of our `servedHereSql`; one refusal per path; our `requestedTenant` instead of main's second look |
| `tenant-payments/events.ts`, `routes/payments-hook.ts` | main's: `200`, dropped before anything of the tenant is read (it was `404` here) |
| `auth/handoff.ts`, `procedures/signup.ts`, `middleware/procedure-errors.ts` | the code was the same, one comment each |
| `packages/db/test/regions/recording.ts`, `guard.test.ts` | our `madeByTenantDb`, which asks who made the client, not its options |
| `packages/server/test/health/ready-route.test.ts` | ours (TS6BS14c), with main's block for a shared worker; main's `oneDatabase` had only the opened queue as its reason |
| `packages/server/test/isolation/regions.test.ts` | main's cases of the payments address and of the OAuth callback; our delivery to the same address went, it was the same with another answer |
| the other tests of `packages/` and `tools/` | the cases of both |
| `ci.yml`, its copy, the `deploy-*` fixtures | ours with main's comments; each fixture is the new copy with its one fault. The rule on the region comparison is ours, which asks more steps |
| `tools/regions/set.mjs` and its test | our list without `TS6B-F7`, which TS7B repaired |
| `tools/accept/suites.json` | the lower limit of both; `regions-guard` 88 s, main's (its record is 58.4 s). Core 12,545, all 15,800 s |
| `kpi.json`, `docs/acceptance/suites.json` | main's |
| `docs/DECISIONS.md` | every line of both but two: for the hashes acfed144 and 1e698245 main's record line stands |
| `tenancy.md`, `tools/contract-frozen.json` | both sides; made anew, one merge line |
| the other documents, `autobuild/FINDINGS.md` | both; in "Open the North American region" ours, with main's second address at Stripe |

## Joined by text, repaired

1. **Readiness.** Main lets a key ring alone count as a configured queue in a regional deployment. Every regional client project has that ring, so `/api/health/ready` would have stayed green there with neither a worker nor the queue's login. `dispatchLogin` (`health/facts.ts`) counts the login only; a new case in `ready-route.test.ts` (ran, green).
2. A schedule while the list of databases cannot be read: `runSchedules` rejects now instead of answering 0. The case N3 of `region-loops.test.ts` expects that; the schedule stays due as before.
3. Things that stood twice after the join: `servedElsewhere` with its comment, the refusal in `requestRun`, `region` in two types, imports, two suites.
4. `touch.test.ts`, `region-databases.test.ts`: expectations of both sides that excluded each other stand one after the other.

Read for what git could not see: every added line of main with a queue, a dispatch login, a list of databases, a tenant pool, a sweep, a cursor, a schedule or a cron job. New in main and in order: `screens.share.expire` and `reporting.status` (its list is our `servedDatabaseIds`), the alert `deletion_refunds`, `tenant_settles` and `settling_tenants`, the staff procedures of payments. I read the hits, not every line of main. No migration number is taken twice (3011 of this branch exists for the platform and for the tenant databases, as before).

## For the independent reviewer

`git show --remerge-diff 0b4b1e4e1` shows what was written by hand.

- Isolation: `packages/jobs/src/schedules.ts` (the look at the region stands in `tenantsOf`, no longer in `walk`), `packages/db/src/queue.ts` (`queueDatabases`, `dispatchConfigured`), `packages/jobs/src/{drain,lane,worker}.ts`, `tenant-payments/events.ts`, `packages/server/test/isolation/regions.test.ts`.
- Sign-in: `connectors/oauth/callback.ts` (main's), `packages/server/test/regions/handoff.test.ts` (main's wording, no expectation fell).
- Permissions and roles: `packages/api-contract-admin/src/roles.ts` and its two tests; `payments.refunds` beside `databases.read` and `databases.manage`, all of the owner only.
- Lifecycle: `restore/engine.ts` (one refusal, for the preview and the real run), `lifecycle/{operations,auto,alert-rules}.ts`.
- Readiness: `health/facts.ts`. Contract: the merge line and the two record lines above.
- A finding that changed: `TS6B-F15` stays open for its test; `ts6b-checks.mjs regions` accepts `TS6B-F7` as repaired only with main's case in the tree.

## Commands here

| Command | Result |
| --- | --- |
| `pnpm install` | exit 0, lockfile as main left it |
| `pnpm typecheck`, `pnpm lint` | exit 0 |
| every entry of `pnpm check` but `deploy-build` | ok; self-test 263 fixtures of 46 checks. `deploy-build` makes a scratch database and did not run |
| `frozen.mjs --reviewed`, `ts6b-checks.mjs frozen`, `ci`, `regions TS6BS13b` | ok |
| `ts6b-suites-cases.mjs` | 31 of 31 |
| `ts6b-checks.mjs docs` | red: TS6BS16 writes these texts; its "lost or changed" lines are TS6BS14c's |
| tests without a database (`tools/checks/test/ci-workflow`, `tools/deploy/test`, `tools/dev`, `tools/test`, `packages/api-contract-admin/test`, `exports.test.ts`, `ready-route.test.ts`) | green; 27 cases of the last command left out, they need a database or were not selected |

## Tests to run on the joined tree

`pnpm install`, `pnpm db:migrate` on the test databases (new from main: platform 0646 and 4534, tenant 4640), `pnpm check` whole. No second vitest while the first one's global setup migrates. Two groups at a time at most, 6 alone.

0. **First:** `packages/jobs/test/region-loops.test.ts packages/jobs/test/region-databases.test.ts packages/jobs/test/schedules.test.ts packages/jobs/test/schedules-outage.test.ts packages/db/test/registry packages/db/test/regions packages/db/test/migrate/lock-lost.test.ts packages/server/test/regions packages/server/test/isolation/regions.test.ts packages/server/test/health packages/server-admin/test/export-delete packages/server-admin/test/fleet/asleep.test.ts`
1. Hardly any database: `tools/checks/test tools/deploy/test tools/regions/test tools/standby/test tools/test tools/dev packages/api-contract-admin/test`
2. `packages/db/test`
3. `packages/jobs/test packages/server-admin/test tools/jobs/test`
4. `packages/server/test/isolation packages/server/test/regions packages/server/test/auth packages/server/test/sso packages/server/test/connectors packages/server/test/signup packages/server/test/handoff.test.ts`
5. `packages/server/test/background packages/server/test/billing packages/server/test/billing-stage packages/server/test/tenant-payments packages/server/test/health packages/server/test/domains packages/server/test/tenant-domain packages/server/test/jobs packages/server/test/portal packages/server/test/assistant packages/server/test/reports tools/db tools/seed tools/signin tools/config tools/documents tools/backup tools/accept`
6. Slow, one after the other: `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate packages/db/test/hosts packages/db/test/regions packages/db/test/generated/registry.slow.test.ts packages/db/test/registry`, then `... packages/server-admin/test/fleet packages/server-admin/test/databases packages/server-admin/test/lifecycle tools/db`, then `... tools/dev/test tools/standby/test`; then `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, last `pnpm verify` (over two hours: its phases and shards one by one, as in TS6BmergeMain5067f.md).

Main runs many test files in shared workers now (`vitest.config.ts`); a file of this branch that leaves state behind shows first in a whole run, not alone. `tools/test/count-baseline.json` is main's: it does not know this branch's tests, and names the ones TS6BS14c replaced in `ready-route.test.ts`.

## Briefs

Corrected here: TS6BS14d (main's `dispatchConfigured` and `dispatchUrl` know the old ring as the queue's; two more cases seal under it), TS6BS15 (room 55 s, limits and records of main, `test:a11y` 46, K1 of main: 4565 cases, 157 tables, 353 procedures, 79 jobs), TS6BS16 (`OPENING_WAITS_FOR` has four names), `plan.json` (the baseline), ORCHESTRATOR_NOTES (the numbers, a part on this merge). `ab.mjs validate`: valid. The gate of TS6BS14c was not looked at: that step is under way in the other tree.

What TS6BS14c changes after 27c620039 is not in this branch. Expect conflicts in its report, `docs/DECISIONS.md` and, when it touches the health files or `queue.ts`, there.
