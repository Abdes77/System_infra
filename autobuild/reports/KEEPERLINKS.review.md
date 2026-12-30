# KEEPERLINKS: independent review of commit f56b6adb2e (T20D-F5)

Reviewer did not see the work. Verdict: **approve**. No repair is needed before merge; four low
notes, and one severity to raise (T20D-F10) with a gate before `portal.links` goes to real customers.

## What was run (worktree root, nothing left changed)

- `packages/server-admin/test/restore/portal-links.test.ts`: 3 of 3 pass; also with `ERP_TEST_ENV=split`.
- `packages/server-admin/test/restore/swap.test.ts` and `imports.test.ts`: 34 of 34 pass.
- Planted faults, each restored afterwards (`git status` clean but for this file):
  - step removed from the swap (`swap.ts:722`): red, 2 tests (link still opens; `revoked: 0`).
  - count without revoking (`links.ts:39` a select): red, 2 tests (link still opens).
  - tenant condition dropped from `OPEN_LINKS` (`links.ts:17`): **green**. See finding 1.

## Answers

1. Survival between preview, swap and end: none found.
   - Every link is made in `commitChange` of an app role (`packages/server/src/procedures/portal-links.ts:525`),
     which holds the tenant's records lock shared; the swap takes it whole (`swap.ts:63`, step 2) before
     `endLinks` (`swap.ts:722`). Transactions are read committed (`packages/db/src/tenant-db.ts:979`), so
     the update sees every link committed while the swap waited. A request that began before and commits
     after is checked inside its transaction against the restored roles (`portal-links.ts:532-536`) and
     is judged afresh on every open (`packages/server/src/portal/link.ts:42`, no cache).
   - Made after the preview: ended (test, `late`). Resumed run: the applied-row check stops a second
     swap (`swap.ts:606`), so nothing is ended twice and a link made since stays (test 2).
   - Retried swap (40P01, or 55P03 before the lock is held, `swap.ts:788`): the whole change is rolled
     back and run again; no 40001 at read committed.
   - Split tenant database: count and update both go to the tenant's own database as the admin role
     (`count.ts:102`, `swap.ts:786`); the test passes under `ERP_TEST_ENV=split`.
2. Tenant only: the statement names `tenant_id = $1` with `tx.tenantId`; the connection is `erp_admin`
   (no `bypassrls`), the table has forced row-level security (`tenant_fn.protect`), and `commitChange`
   sets `app.tenant_id`. Tenant B's rows keep their `xmin` (test 1).
3. Atomic: the update and its audit row are written inside the swap's `apply`; a hook that throws
   after it leaves every row with its `xmin` and no audit row (test 2). One audit row per run, also
   after a resume (test 2); none when nothing ended (test 3).
4. Fails closed: a throw in `endLinks` is a throw in `apply`; only 40P01 and an early 55P03 are retried,
   everything else ends the run with nothing changed. A database without the table answers 42P01 in the
   dry run already (`count.ts:526`), so no real run starts; the swap would roll back the same way.
5. Pinned lists: only `portal.links.revoke` added (`swap.test.ts:1114`, `imports.test.ts:212`).
   Comparison: see finding 2.
6. The builder's list (DECISIONS, seven ways) matches the code: `clearLeftRoles` is called by
   `members`, `auth/instance.ts:935`, `sso/membership.ts:134`, `scim/provision.ts:80,192`. T20D-F10: see
   finding 5.
7. Docs: true, but for finding 4.

## Findings

1. Low. `packages/server-admin/test/restore/portal-links.test.ts`: no test tells the tenant condition of
   `links.ts:17` from row-level security; with the condition removed all tests pass. The rows are safe
   (forced RLS), the claim "tenant id in every statement" is not pinned. A unit test of the statement text,
   or a run of `endLinks` on a superuser connection in a test, would pin it.
2. Low. `packages/server-admin/test/restore/swap.test.ts:668`: `portal_links` is now left out of the
   row-by-row comparison whole, so that test no longer says that `token_hash`, `expires_at` and the other
   columns of an ended link are unchanged; what follows (`:695-706`) checks keys and `revoked_at` only, and
   `revoked: linksIn(keepBefore).length` holds only while every fixture link is open. `portal-links.test.ts`
   covers `revoked_at` and `xmin` of links that were over, not the other columns of ended ones. Compare the
   print without `revoked_at` instead of skipping the table.
3. Low. `packages/server-admin/src/restore/links.ts:39`: `revoked_at = now()` is the start of the swap's
   transaction; a link committed while the swap waited for the lock can carry `created_at` later than
   `revoked_at`. Nothing reads the order; `clock_timestamp()` would differ from `swappedAt`, so leave it,
   and say it in the comment. Also `swap.ts:58-66` (lock order, KR3-13) does not name the row locks on
   `portal_links`; harmless (every other writer of the table holds the records lock), but the list says a
   new one takes its place there.
4. Low. `docs/RUNBOOK.md:2153`: "The command prints the number as `linksRevoked`" holds only above 0
   (`engine.ts:253`); with none there is no such line.
5. Medium, not low (T20D-F10, `autobuild/FINDINGS.md`): a restore of a whole database, and a switch to a
   standby that lags, reopen a public link that was revoked because its address was in wrong hands; the
   holder needs no account, and `portalLinks.revoke` promises "cannot be undone". Rare and done by staff,
   so not high. Not a fault of this commit.
6. Low, residual. A member whom the `auth` phase removes after the swap (`auth/tenant-restore.ts`, raw
   statements on the sign-in store) is not passed through `clearLeftRoles`; a link made between the swap
   and that phase would stay, suspended while the person holds no role. It needs roles in the snapshot for
   somebody who was no member in it, so it is the known "removal cut short" case; name it there.

## Before `portal.links` is switched on for real customers

- Raise T20D-F10 to medium and close it: `docs/RUNBOOK.md`, "Restore a backup or a point in time",
  "Switch to the standby (lost region)" and "Come back at another host from the nightly copy" get a step,
  before traffic is let in, that ends every open link of every tenant of the restored database (a staff
  command with an audit row, tested), or keeps `portal.links` off for all until that is done; the same
  list should name the other credentials revoked since (API keys, hook secrets, sessions).
- Findings 1 and 2 repaired, so the two properties this change rests on are pinned by tests.

## Second review: f4e9740608 and c49b0ff627 (T20D-F10, `pnpm portal:end-links`)

Verdict: **approve**. Ran `tools/portal/test/end-links.test.ts`: 8 of 8 pass. The five small findings of
the first review are repaired as said (`links.ts`, `swap.test.ts`, `portal-links.test.ts`, RUNBOOK).

- Wrong database or tenant: no. The address comes from the two `MIGRATOR_*` variables alone
  (`tools/portal/end-links.mjs:145-149`), a real run needs `--confirm <host>/<database>` equal to it
  (`:151`), a database whose `hosting.settings` names another id is refused (`:128`), only workspaces the
  platform places in that id are taken (`:159`), and a workspace of another id has no address in `vars`,
  so it cannot be reached. Every statement names the tenant; `erp_migrator` is bound by forced RLS.
- Closed and read-only workspaces: ended (the migrator skips `hosting.enter`,
  `packages/db/src/tenant-db.ts:1073`; tests at `end-links.test.ts:141, 250`).
- Stop and run again: one transaction a workspace, nothing kept; a second run finds none, rolls back and
  writes no audit row (`:89`). Dry run: `db.read` only. Output: `placeOf` prints host and path, errors
  print `message` only; no address with a name or password.
- Runbook: all three places stand before the portal project gets the address, and only `apps/portal`
  mounts `createPortalApp`, so "only the portal project opens links" is true. FINDINGS says honestly
  that nothing forces the step and that it ran on local databases only.

Findings (all low, none blocks):
1. `end-links.mjs:93`: a new outbox topic `portal.links.revoked` that no document or catalog names
   (`docs/design/part-20.md:651` lists `portal.link.revoked` only) and the swap's step does not write.
   Drop it or record it.
2. `end-links.mjs:159-165`: it does not say which other database ids the platform knows, so step 4 of
   the runbook ("for every tenant database") rests on the operator's memory. Print the ids not named.
   Its header "exit 0 when no open link is left" holds for workspaces the platform places there; rows of
   a workspace placed elsewhere or deleted stay, unserved.
3. A workspace that was being moved at the restored moment is not tested: its platform row names one
   database, rows already copied to the other are not ended there. Say in the runbook to finish or undo
   such a move before the portal gets the database, then count again.
4. `--staff` is an address typed by whoever holds the migrator's address (DECISIONS says so): the audit
   row names a claimed person. Acceptable; the runbook could say "your own".

T20D-F11: medium is right and not lower: a revoked API key or webhook secret that works again gives
write access, where a link gives one record to read; rarity (a whole-database restore, by staff) keeps
it from high. Smallest honest answer, recommended and not built: do not end all of them (that breaks
every customer's integrations). Where the damaged or old database can still be read (a point-in-time
restore keeps the old branch a week; a returned primary), one staff command re-applies by id every
revocation and ending the old one holds and the new one lacks, for links, keys, secrets, sessions and
tokens alike: it only narrows, needs no customer, and would replace "end all links" there. Where the
old database is gone, the runbook sentence that exists plus a fixed notice to each company is all that
is true; keep F11 open until the command exists.
