VERDICT: may merge

The verdict holds with the repair of finding 1 applied (a patch with its test was handed to the track). Without it: may not merge.

Note of the track session: the repair is applied in the commit that brings this file; only two comments were moved or reworded. What the last section asks to run again is in the whole verify of that commit (`autobuild/handoff/TWS1/verify-final.txt`).

# TWS1 after the merge of main: second look at tenant isolation, sign-in and permissions

Scope: merge commit 2a4770d587 (main a41261b5da into 8fff824b76) and the follow-up bc807794b8, only what they changed in tenant isolation, sign-in and permissions. The reviewer did not see the work. The state before the merge has a review of its own (`autobuild/reports/TWS1-isolation.review.md`); nothing of it is repeated here.

## Findings

### 1. Medium, repaired: in a process with connection limits an unsafe database role could be reported as a plain error

`packages/db/src/role-safety.ts`, `lookAll`. Since bc807794b8 a process that called `setDbLimits` looks at no more than `tenantConnections` databases at once. The clock that ends the check two seconds after the first failure still ran for all of them, also for those that were still waiting for their turn. A database that had not had its turn was then never looked at, and the check ended with the error of another database instead of `UnsafeDbRoleError`. The website server refuses pages only for `UnsafeDbRoleError` (`packages/server/src/sites/health.ts`), so it would have gone on serving. A process without limits was not affected: there all databases start together.

It needs several databases in trouble at the same time and an unsafe role on top; nobody from outside can bring it about. It is still the one case this check exists for.

Repair (in the patch): with a limit, each look has the two seconds from its own start, whoever holds a place longer is dropped so that the next one gets it, and an error is told only once every database had its turn. An unsafe role ends the check as before. Without a limit the code path is the one of main, unchanged. New test `the check of the role tells an unsafe role that waited for its turn behind silent databases` (`packages/db/test/db-limits.test.ts`, scenario `roleCheckBehind`): it failed before the repair (`Error` instead of `UnsafeDbRoleError`) and passes with it.

The repair changes a check of tenant isolation and was written by the reviewer: it needs a look by somebody who did not write it.

### 2. Low, open, by design of the limit: an unsafe role can be found later than in a process without limits

With a limit, databases that do not answer hold the places until they give up (3 s for one of the registry, 10 s for one the environment names). An unsafe role behind them is found only then. Meanwhile the website server serves: a page waits at most 1 s for the first check and then goes on. The time is bounded and the refusal stands once the check ends. No change proposed; it is the price of the limit and should be written where the limit is described.

### 3. Note: a company that asked for an end and owes

`sites/serve.ts` asks `workspace_end(...).cancelled` only where the stage is `shut` and the choice is `keep`, as `autobuild/SPEC.md` (Q45, "A company that cancelled") says. While the billing clock of a company that cancelled and owes is still before `shut`, its website follows the rules of a company that does not pay, like its app. That is the written design; it is named here so that nobody reads "offline whatever staff chose" as wider than it is.

### 4. Note: what the answer `hostname_proof` tells

The record to create is made from the asking workspace's own id and the name, under a key the database does not have. It tells nothing of the former holder. The answer itself tells that some workspace had the name connected before; that is the same on all three surfaces and comes with the design of main.

### 5. Note: the free address under the websites' domain

It needs no proof and can have none: the domain is ours. An address a company gave back can be given to the next company at once. A name of a customer's own cannot be obtained this way (names at or under the websites' domain are refused as custom names, the label is built by us).

One point went to the sessions.

## The six questions

| # | Question | Tried / read | Result |
|---|----------|--------------|--------|
| 1 | `authSecret` after the move to `auth-secret.ts` | read (diff, every importer, mocks); `auth/secret.test.ts` ran | The body moved unchanged: a set secret is returned everywhere; missing or empty throws in every hosted environment and gives the fixed local secret only for `development` and `test`; a secret of blanks is returned as it is, as before. `auth/instance.ts` exports both names again, so no importer lost anything; the new file imports nothing, so the order of loading of the sign-in did not change; no test replaces either module. |
| 2 | Role check with limits | read; tried with a new test in a child process with real connections | Every database is looked at and never more at once than the limit (existing test). Finding 1 (repaired) and finding 2. One silent database alone hides nothing: it takes one place. Without limits the path is main's. A page waits at most 1 s for the first check, then goes on; it is refused only once a check ended with an unsafe role, and stays refused until a check says otherwise. |
| 3 | Names that change hands (platform 2090) on websites | read (`custom-domains.ts`, `domain-proof.ts`, `sites/domains.ts`, procedures, job, contract, deletion, 2090, 4500 to 4502 against every other migration); the two `names-change-hands` test files and `procedures/site-domains.test.ts` ran | No way found to a name another company held without the proof. Websites use the same request, verify, remove and job code as the other two surfaces; every activation notes the holder before the name answers; removal and disconnection note it again; deletion keeps the keyed hash without the tenant; a request alone holds nothing; a name asked for on one surface is not found on another. No function the track re-creates is re-created by a later migration of main, and none of main's new ones by the track's. |
| 4 | `workspace_end` in `sites/serve.ts` | read; `sites/unpaid.test.ts` ran | Offline (`closed`) when cancelled at stage `shut` with `keep`; the other choices are offline there anyway. An error throws, is not kept and is no answer. Kept 20 s per tenant, in a cache of its own; asked with the tenant of the host only. Note 3. |
| 5 | Batch purge on a live tenant (tenant 3002) | tried as `erp_admin` on a live tenant with rows in all four tables | `purge_tenant_batch` on `site_flags`, `site_approvals`, `sites`, `site_versions` and `purge_tenant`: `not_closed_for_deletion`, no row gone. Direct delete: `SITE_ROW_FIXED`; truncate, the hosting table, `hosting.set_state`, `assert_purgeable`, `set role`: permission denied. The admin role can close a tenant for deletion itself (`close_tenant_writes`, its grant, the first step of a deletion) and has no way back; only the owner's `set_state` reopens. |
| 6 | What the joining lost or opened | read (`--remerge-diff` of every joined file under `packages` and `apps` that touches these areas) | Nothing lost: `restore/outside.ts` keeps both rows, `lifecycle/delete.ts` removes the websites' names and keeps the holds, `middleware/runtime.ts` keeps the shorter time of the site app and main's end of a workspace, `platform-api.ts` keeps the limits, the door's share and main's transaction path, `secrets.json` refuses two more keys in the websites' process. `isolation/client-functions.test.ts` ran with both sides' functions listed. |

## What ran

All on a database of the reviewer's own, migrated from the copy and dropped at the end, one process at a time, single files without the global set-up.

- `packages/db/test/sites-tables.test.ts`: 63 passed.
- A temporary probe as `erp_admin` on a live tenant (question 5), removed afterwards.
- `packages/server/test/sites/names-change-hands.test.ts`, `sites/unpaid.test.ts`, `domains/names-change-hands.test.ts`, `auth/secret.test.ts`: 68 passed.
- `packages/server/test/isolation/client-functions.test.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/server/test/procedures/site-domains.test.ts`, `packages/db/test/db-limits.test.ts`: passed.
- `packages/server/test/sites/domains.test.ts`: 19 passed, 6 failed, on this database only. All six read the audit rows from `tenant.audit_log`; a database made from the migrations alone keeps them in `tenant.audit_log_v2`, where they were found. The file has to run in the standard set-up.
- With the repair: `packages/db/test/db-limits.test.ts`, `role-safety/assert-safe-db-role.test.ts`, `regions/role-safety.test.ts`: 81 passed; the new test failed before the repair. Lint of the three changed files and the type check of `packages/db`: clean.

## Not looked at

`pnpm verify`, the whole lint and checks, KPI, build (so also the check that the websites' bundle holds no sign-in library), browser suites. The apps, the locale files, the assistant, the experiment and database-version migrations of main. Of migrations 5990 to 5997 only the column `cancelled` and the stages of 5990 were read. Whether every hosted process that notes names holds the same key. The test-count baseline after the new test. Everything the first review covered.

## The repair of finding 1, read by somebody who did not write it

1 January 2027, about 09:25 to 09:31 UTC. **Holds.** Tried with a copy of `lookAll` and made-up databases, in three ways each (with a limit after and before the repair, without a limit); the rest was read. No way was found by which an unsafe role passes the check. Without limits every path is the one of before. No timer, listener or place is left over, and never more databases were asked at once than the limit.

Nothing was changed after it. Left as follow-up (`autobuild/FINDINGS.md`, TWS1-F8): with a limit the check has no end of its own if the look at one database never ended (today each has its own: 3 s or 10 s); the error that is told can be that of a database that was dropped for its time and not of the one that failed; of two unsafe roles the less serious one can be named. With many silent databases the check grows with their number. Two points that are older than this track went to the sessions.
