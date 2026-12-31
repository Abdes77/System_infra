# Independent review on Fable, 23 December 2026: support half of track T12G

Read only, at 52324d729, against b72034c57, by an agent that did not see the work.

VERDICT: APPROVED

Scope: my half of `git diff b72034c57 HEAD` (support.start lock, redeem re-check, migration 1204 and its wrapper, `staffTenantDb` and its call sites, their tests). Read only; no test, server or migration was run. I found no MUST defect. Four SHOULD findings follow.

## Findings

**SHOULD 1. The two new lock waits have no time limit.**
- Where: `packages/db/src/platform-api.ts:522-546` (`handoff_staff_allowed`) and `packages/server-admin/src/auth/managers.ts:71` (`lockStaffChangesShared`).
- Scenario: a staff change holds the exclusive lock and does not end (an admin process stalled mid-transaction, or an operator session holding the key). Every support redeem then waits inside `begin`, each holding one of the 4 connections of the tenant host's platform pool (`poolOf`, `max: 4`). That pool also serves the platform calls of every other request of that instance. Four pending support redeems stall the instance. `support.start` waits the same way on the admin pool.
- Reachable only with valid support tokens, so by staff, not tenants; this is availability, not isolation.
- Fix: `set local lock_timeout` (a few seconds) before the lock statement in both places. Map the timeout to the redeem's existing refusal and to an error in `support.start`.
- Proving test: in `packages/server/test/support/redeem-staff-check.test.ts`, hold `pg_advisory_xact_lock(7310028786351826534)` on a migrator connection without releasing; assert the redeem answers without a cookie within the limit and that `platformApi('client')` still answers meanwhile.

**SHOULD 2. The source guard of Q12.119 only knows three opener names.**
- Where: `packages/server-admin/test/tenant-access/logged.test.ts:58` (`OPENER`), and the `MOVED` check at line 215.
- Scenario: `loadConfigInput(tenantId)` of `@erp/config/server` opens the tenant database itself (`packages/config/src/server/loader.ts:126`). It is already imported in `procedures/record-storage.ts:21`, where it is safe because it runs after `staffTenantDb`. A later procedure that calls it, or `openQueue`, without `staffTenantDb` reads a tenant unlogged and the guard still passes.
- Fix: add the indirect openers the staff packages can import to `OPENER`, with an entry for the record-storage call ("after the log row").
- Proving test: a fixture source in the guard test that calls `loadConfigInput(input.tenantId)` without `staffTenantDb` must be reported as unlisted; today it is not.

**SHOULD 3. Two recorded departures from the letter of the spec; the owner should see them once.**
- Q12.86 says `handoff_staff_allowed` answers false for another tenant's hand-off id. The function has no caller tenant (the signature Q12.73 fixes) and answers true for B's live support hand-off; `packages/server/test/isolation/audit-log.test.ts:350-362` asserts true. It is one bit, and only the app role can ask. Recorded in `docs/DECISIONS.md:5828`.
- Q12.78 says a refusal leaves no row. When the second check refuses (`packages/server/src/routes/handoff.ts:253-256`), the session is deleted and no cookie is sent, but the `tenant.staff_access` row and its `staff_access.started` email stay. The tenant's admins are told of a sign-in that did not happen. Recorded in `docs/DECISIONS.md:5830`.
- Neither is exploitable. Fix if the owner wants the letter: pass the tenant id to the function, or mark the row as refused.

**SHOULD 4. The shared test helper leaves staff users behind.**
- Where: `packages/server/test/support/staff-member.ts` (`supportStaffMember`), used by nine test files.
- It inserts active staff users of role `support` and never removes them, so the shared test database gathers staff who hold `support.signin`.
- Fix: delete them in the callers' `afterAll`, as the two new test files do for their own.

## Checked and found right

**support.start (Q12.77)**
- The shared lock is the first statement of the transaction; `editorRights` is read after it on the same transaction, never from the gate.
- The function throws outside a transaction and outside read committed.
- Every writer of staff users and roles on the request path (`changeStaffUser`, `saveStaffRole`, `removeStaffRole`) takes the exclusive form first; the sign-in library's admin routes are blocked (`auth/allow-list.ts`).
- I walked both orders: either the change's `endSupportAccess` sees the committed hand-off, or the start reads the committed ban or role and answers `FORBIDDEN`. No interleaving leaves a hand-off.
- No deadlock: no transaction takes shared then exclusive, and the change takes its lock before any row.
- `FORBIDDEN` is decided before the tenant and membership are read, so a refused caller learns nothing about them. It is a declared error of the contract.

**Redeem (Q12.78) and migration 1204**
- Check 1 comes after the token is spent and before `recordStaffAccess`; false gives the same 404 with no row, session or cookie.
- Check 2 after the session closes the remaining race. A session survives only if the change's delete missed it and check 2 said true; check 2's lock then had to wait for that change and reads the ban in a new snapshot.
- The session token stays module-private, so a failure between session and check 2 leaves an unusable row and no cookie.
- The function: definer, `search_path = pg_catalog, platform, pg_temp`, every table and type qualified, revoked from public, granted to `erp_client` and `erp_admin`, never null, same rule as `editorRights` (owner always, `banned is not true`).
- The wrapper opens an explicit read committed transaction; lock and question are two statements. The lock key equals `STAFF_CHANGE_LOCK_KEY`.
- A support session cannot mint a `self` hand-off around the check (`handoffRefusal` refuses the method `support`).

**staffTenantDb (Q12.119)**
- The row is committed through `commitChange` before the handle is returned; actor is `{ userId: null, staffId, requestId }` of the request; the tenant is the one opened.
- A name that holds an email address is left out of the detail.
- The once-per-request memory is keyed by the per-request context object built in `app.ts`.
- Call sites: `tenants.export` (before the staff audit row and the stream), staff `audit.list`, `recordStorage.tenant`, all six `tenantConfig.*`, `upgrades.plan`, `apply` and `rollback`, `rollouts.rollback`, `jobs.retry`, `jobs.discard`.
- I searched `packages/server-admin/src` and `apps/admin` for every other opener. What remains is the spec's exemptions (`tenants.get`, template usage, `upgrades.candidates`, `tenants.delete`), the cron ticks behind the secret route, the restore phases in the worker, and `tenantRestore.*`, which logs through its own change before any tenant read.
- `apps/admin` opens no tenant.

**Tests**
- `start-lock.test.ts` forces both orders for disable, role save and role move; it fails if the lock is not taken or not waited for.
- `redeem-staff-check.test.ts` covers disabled, role lost, role moved, owner, `self`, and both races.
- `logged.test.ts` calls every moved procedure and reads the tenant's row, and covers fail closed.
- Changes to existing tests are adaptations: hand-written hand-offs now name a real staff user, and row counts allow the new log row. None is weakened.
- The frozen files' hashes equal `tools/contract-frozen.json`, and their `CONTRACT` lines are in `docs/DECISIONS.md` (5826, 5827, 5851-5854, 5894, 5895).

## Could not verify

- No test was run and the migration was not applied; everything above is from reading.
- That the tenant host's and the admin host's platform URLs reach the same database in production. Advisory locks are per database; on a replica or a second database the redeem's wait would not see a staff change.
- That `internalAdapter.deleteSession` removes the session from any cache as well as the table, and that the tenant host keeps no session cache that outlives the row.
- That the function's owner can read `staff."user"` and `staff.roles` (only the test run shows it).
- `jobs.failures` and `jobs.overview` read the queue tables in tenant databases as `erp_dispatch` without a tenant log row. They are outside Q12.119's list and unchanged here; I did not check whether a failure's `message` can carry tenant data.
- `autobuild/reports` was not read, as instructed.
