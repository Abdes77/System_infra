# TS6D merge of main 18e051dd6: independent review

Merge 4244f0adec on `ts6d-merge-6` (parents dfbf04024f, the track, and 18e051dd6d, main; merge base
5067f0a71), read without the builder's report first. The report `TS6D-merge-main-6.md` was read
afterwards and its claims checked where this report says so.

## Verdict

**By reading, the merge is right for tenant isolation and sign-in; the verdict is not final until the
tests named at the end have run.** No meaning of either side is lost, also not in the files that merged
without a conflict. Through what the merge changed, no row of a tenant can be shown to, written into,
lost for or deleted for another tenant, and none is left behind or written in the old database by a move
within the regions one deployment serves. No test, assertion, limit, exemption or frozen clause was
weakened. No MUST. One fault of the joining was repaired (finding 1, low). One point must be closed
before the track is merged into main, and can wait until then (finding 2, the move to another region).

Nothing was run: no test, no typecheck, no lint, no check of the repository, no database command. Only
`git`, `grep`, reading, `sha256sum` of the three contract files and `JSON.parse` of the seven JSON files the
merge joined. The repair and its test case are therefore not run either.

Frozen files the merge changed: `docs/contracts/tenancy.md` (merge record line of
`docs/DECISIONS.md`, line 16832: f5ad1ef3… of 3a0356db… and 14235770…). Its text is main's plus this
track's three rows of section 3 (`tenant_move_notice`, `tenant_moves_due_notices`,
`tenant_move_notice_sent`) and the one sentence of section 8, nothing else
(`git diff 18e051dd6d 4244f0adec -- docs/contracts`); its hash is the one in
`tools/contract-frozen.json`. `docs/contracts/permissions.md` and `docs/contracts/records.md` are main's,
letter for letter, and so is every file under `packages/*/test/contract`. This review changed no frozen file.

## Findings

1. **SHOULD, repaired (not run). A paused automatic deletion past its `check` was replaced without its
   cleanup.** `packages/server-admin/src/lifecycle/auto.ts`, lines 296 to 305. The merge makes a deletion
   that waits for refunds in `retain` "not begun" (`deletionBegunSql`, `operations.ts:128`), which is
   right; `keyLostSql` (`operations.ts:384`) therefore holds it again when its tenant's key is switched
   off, and the hourly part marks it paused. The merge gave a `lease_until` to three ways such a deletion
   ends (`cancelOperation`, step 1 of the hourly part, `lifecycle.setRetention`), not to the fourth: the
   replacement of a paused one in step 3. Without a lease the tick never runs the cleanup, and a retained
   file that was open when the wait began (a new refund found at the start of a slice in `retain` or
   `documents`) stays unfinished in the ops store, registered nowhere, so it never expires. Now that
   statement sets `lease_until = now()` for one past its `check` (`pastCheckSql`), as the other three do;
   for one in `check` nothing changes. Test: `packages/server-admin/test/lifecycle/line.test.ts`, line
   2015, "a paused automatic deletion past its check: is replaced with a lease, so that the tick runs its
   cleanup" (written after the case at line 1986 of the same file; **not run**). One line at the end of
   `docs/DECISIONS.md`.

2. **SHOULD for this merge, MUST before the track is merged into main (TS6DS14). A move to a database
   that another deployment serves.** Not repaired here, by judgement. As built
   (`packages/db/src/move-rules.ts:21`, Q30.58, design part 30, 2.21) a tenant without stored files may
   move to another region and `platform.tenants.region` becomes the target's
   (`copy/switch.ts:103`). With main's regions, when the two regions are served by different
   deployments (`servingRegion`, `eu` to `na` or `ca`), read to the end:
   - the workspace answers `404` on its own address, before anything of it is read
     (`middleware/host.ts:101`, `refusedHere`), and the client role opens no pool of its database
     (`tenant-db.ts:237`). It fails closed: nothing of the tenant is shown to anybody;
   - the move itself does not end: after the route is changed, `finish` rebuilds the queue as `client`
     (`copy/switch.ts:203`, `238`), which the pool guard refuses in the command of the old region
     (`rebuild_failed`). The move stays `switched`, so the old copy is never emptied (`isFinished`, line
     181; it stays `moved` and is refused to every app role), the tenant's open events get no pointer in
     the new queue, and `open_move` refuses a move back, until somebody runs the command with the
     `APP_REGION` of the target;
   - an event of the payment provider that reaches the old region is answered `200` and dropped
     (`tenant-payments/events.ts:161`, `databaseElsewhere`); the provider does not send it again;
   - staff can neither delete, export nor restore it (`other_region`: `lifecycle/delete.ts:965`,
     `procedures/delete.ts`, `procedures/export.ts`, `restore/engine.ts:479`), and no automatic deletion
     is made for it (`servedByStaffSql`);
   - main refuses a new workspace in a region that is not open (`procedures/tenants.ts:318`,
     `region_closed`); the move asks nothing about that.
   **Judgement: it can wait for TS6DS14, and must not wait longer.** Why it can wait: no row is shown,
   written into or lost; the old copy is kept, not written; only the owner can start such a move
   (`databases.move`, `pnpm db:move`); it needs a registered database of another serving region, and none
   exists while North America is closed; the track is not in main before step 16. Why not here: the
   refusal contradicts Q30.58 and changes three test files (`packages/db/test/copy/hooks.test.ts` lines
   102 to 108 and 162 to 172, with `schedule.test.ts` and `server-admin/test/moves.test.ts` beside
   them), and nothing can be run in this review. The rule TS6DS14 should build, not only decide:
   `cross_region` when `servingRegion(from) !== servingRegion(to)` and no hook has `crossRegion`, with or
   without files, at the schedule, at the preflight and in the window; a move between two regions of one
   deployment (`na` to `ca`) keeps the rule as built. The hook of part 31, 2.31 (TS7F) lifts it.

3. **Note, for TS6DS12 and TS6DS14.** `tenant_moves_due_notices(50)` answers the due moves of every
   region, the nearest window first, and a deployment passes the other region's by without marking them
   (`hosting/notice-sweep.ts:165`). Fifty due moves of tenants whose own deployment does not run the
   sweep would hold back every notice of this one. No such tenant exists today.

4. **Note, for TS6DS14.** Main's shared screens (TAS5): `screens.sharedGet` in a move's read-only window
   shows the screen and loses the note of the opening, with one log line
   (`procedures/screens-shared.ts:156`), where `records.exportCsv` answers `TENANT_MOVING`. The viewer
   sees only what they may see; the audit row "opened" of that day is missing unless they open it again.
   The mails of a copy claim their recipient before they send, so a window repeats none.

5. **Note, for TS6DS11b and 11c.** A deletion sent back from its line for refunds keeps
   `cursor.waiting` until it is past the line (`delete.ts:1622`). When it then waits for a move before
   the line, its progress holds `waiting: move_open` and `waitingFor: refunds` at once: it counts as not
   begun (staff may cancel it and open the tenant, which is harmless, nothing is removed before the
   line), `deletion_stuck` leaves it out and `deletion_refunds` may name it. "Begun" means "past the
   line" for it already; 11b should decide the same for a plain wait for a move.

6. **Note, for TS6DS11b.** A tenant closed while its move is open: the deletion waits for the move in
   `check` (`moveWait`), and the move's preflight refuses while a deletion is `queued`
   (`openOperations`, `operation_open`). Older than this merge and not read to its end here; a wait for
   refunds makes the deletion's side of it last up to weeks. The brief of 11b names it.

7. **Note.** The old merge line of 3a0356db… is a change line now (`docs/DECISIONS.md` line 16811), as
   main did with its own at line 16263, because a hash can be a merge parent once. It names
   `TS6DS01b.review.md`; that text was also read in `TS6D-merge-main-5.review.md`. It is the one line of
   this track's `DECISIONS.md` that the merge rewrote; every line of main stands, in main's order, and
   main's file is the unchanged beginning of the merged one. `frozen.mjs --reviewed` has to say that it
   accepts both lines.

8. **Note, still open from review 5.** A job `@settle` of a tenant whose deletion failed past its line
   comes back every 30 seconds (`overtaken` knows only jobs with a definition, `run.ts:421`).

## The questions

**Meaning lost, also without a conflict.** None. For the 72 files both sides changed, the lines each side
added over 5067f0a71 and the merged file lacks were listed: every one is a resolution of the remerge diff
(comments joined, two import lines joined, `tenantOf` with region and database id, main's
`beforeAcceptInvitation` re-indented under this track's `noted`, the `shared_screens` line that gained
`pageRows`). No line of `tenant-db.ts`, `platform-api.ts`, `contract.ts`, `index.ts`, `cron.ts`,
`routes/sso.ts`, `restore/engine.ts`, `lifecycle/auto.ts` or the test lists is lost. Main removed one
export since the base (`TEST_FILE`); nothing of this track names it.

**Rows of a tenant during and after a move.**
- New tenant tables: two, `shared_screens` and `shared_screen_opens` (main added eight migrations since
  the base, one in `tenant/`). Their policies (`copy/policies.ts:289`, `296`) were read against every
  writer in `share/store.ts`: the insert, the end of the sending (`sent_at`), taking back (`revoked_at`),
  and the two changes without a time (a mail to an address, the sweep that empties the addresses), which
  `open` holds on either side; the opens are inserted with `opened_at` and never updated. Deleted rows are
  the verification's, as for every `append` table. No sequence, no identity, no trigger beside `protect`.
- New direct connections of main since the base: `closeTenantUnless`, `tenantIsOpen` (`purge.ts`), both
  by the tenant's route as `admin` and called by a deletion only, which never comes to its line beside an
  open move and waits two minutes after a switch; a database that holds the tenant no longer throws
  (`hosting.enter`), and "no answer" is never read as "closed". Everything else new writes through
  `getTenantDb` and `commitChange`.
- A closed tenant now takes writes (jobs that `settles`, events of its payments). Beside a move they are
  refused in the window and come again; after the switch the pointer in the new database owns the event
  (`run.ts:455`), and the schedules walk `settling_tenants` by the tenant's present database.
  `overtaken` is asked before the wait (`run.ts:621`), a busy tenant waits first as in main; for an
  `active` tenant it answers no, so a move's wait is as it was.
- The standing of the kept tables (`kept-tables.ts`) and of the documents are sums over ids and times,
  the same in both databases, so a move between `retain` and the line does not make them differ.
- `sealedByDeletion` reads a move's `read_only` as "closed" only beside an earlier deletion past its
  line, and no move is made for such a tenant (`openOperations`).
- `hosting-notice` per region (`notice-sweep.ts:124`, `137`, `165`): right; the list of the cron jobs of
  the deployment in `regions/loops.test.ts` has it in main's order. See finding 3.
- The region guard covers the role `client` only; the copy, the window and the cleaning work as
  `migrator` and are not touched by it. `reportingCopySees` now passes the guard and answers `behind`
  when it cannot ask, which keeps a window shut, never opens one.

**A deletion that waits for refunds beside one that waits for a move.** Begun: past `check`, and not
waiting for refunds or past the line (`operations.ts:128`). Staff may end one that is not begun
(`cancelOperation`), a longer retention and a reopening end it, each with a lease past `check`, so the tick
runs the cleanup, which aborts an unfinished file of the audit rows, of the kept rows and of the documents
(`delete.ts:1822`); finding 1 closes the fourth way. Past the line nobody ends it. Lock order: the tenant's
row, then `mayDelete`, then `hasOpenMove` on the same transaction (`delete.ts:1042`), then the operation's
row; `lifecycle.setRetention` and the hourly part take the tenant's row first too; the closing holds the
tenant's hosting lock and saves the operation under limits of its own. Main adds no lock on
`platform.databases` (its two triggers fire before an update of `region` or `id`, which nothing of a move
changes).

**Sign-in, sessions, single sign-on, directory feed, members.** Both in force, in the right order. Main
changed, of these, `auth/handoff.ts`, `routes/handoff.ts`, `routes/signin.ts` (reads only),
`middleware/host.ts` (the region's `404` before anything of the tenant is read), `middleware/hosting.ts`
and one line of `routes/sso.ts` (`WrongRegionError` beside the other refusals of the database, line 143).
None of the places of the write pause was changed by main since the base (`auth/instance.ts:420`,
`routes/sso.ts:219`, `sso/membership.ts:159`, `scim/users.ts:516`, `procedures/members.ts:371` and `396`).
`auth/instance.ts`: main's body of `beforeAcceptInvitation` under this track's `noted` (lines 427, 935,
969), the same statements in the same order; `noting` notes a refusal of the tenant's database as well.

**Staff permissions.** `databases.read`, `databases.move` and `payments.refunds` are the owner's only, in
`roles.ts`, in the two tests of the owner's row and in `coverage.test.ts`; `moves.*` and
`payments.refunds.*` name them; `STAFF_TENANT_ACCESS` has `move`, `payments_read` and `payments_write`.
Staff open a tenant whose deletion waits for refunds, as main gave; one that waits for a move stays
refused, as this track gave. Nobody gets more than either side gave.

**Weakened.** Nothing. The tests the resolution touched hold both sides' entries; the mock of
`object-order.test.ts` answers the same row with one column more. `tools/checks`, the workflow,
`vitest.config.ts` and the allow lists are main's but for this track's own earlier lines.

## Tests that must run before the verdict is final

1. `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`.
2. `pnpm test packages/server-admin/test/lifecycle/{line,refunds,auto,auto-switch,settles,procedures,delete}.test.ts
   packages/server-admin/test/export-delete packages/server-admin/test/tenant-access
   packages/server-admin/test/{moves,coverage,payments-cancel}.test.ts` (finding 1, the new case of
   `refunds.test.ts` at line 463, the meaning of "begun").
3. `pnpm test packages/jobs/test` (`overtaken` before the wait).
4. `pnpm test packages/db/test/copy packages/db/test/{tenant-tables,snapshot}.test.ts
   packages/db/test/write-path packages/db/test/platform` (the two policies, the region rule).
5. `pnpm test packages/server/test/regions packages/server/test/hosting packages/server/test/auth
   packages/server/test/{sso,scim,network} packages/server/test/tenant-payments
   packages/server/test/isolation packages/server/test/billing-stage` (the new case of `loops.test.ts` at
   line 380, sign-in while a workspace moves).
6. `pnpm kpi:k1 --gate`, `pnpm test:replica`, then the full `pnpm verify`.

## Briefs of the open steps

- **11b**: "begun" is "past the line" for a wait for refunds already; decide it for a wait for a move
  (finding 5). A closed tenant with an open move (finding 6).
- **11c**: finding 5, the progress with both waits.
- **12**: finding 3; case 9 with a tenant of another region.
- **14**: finding 2 as work to build, with its rule and the three test files; findings 3, 4 and 8.
- **16**: "Move a tenant" says that the target is in a region the tenant's own deployment serves.
- 11d, 13a to 13c and 15: as the builder's report has them.

## After the tests ran (coordinator, 30 December 04:05 UTC)

The tests named above ran on the merge with the repair of this review: server-admin (115 files, the new case of `line.test.ts` among them),
server (344), jobs and db (121), tools (33), K1 (0 leaks), K2, replica, `frozen.mjs --reviewed`. Two test files needed repair, no product
code (`TS6D-merge-main-6.md`). Nothing contradicts the verdict; the refusal `cross_region` stays owed by TS6DS14, before the track lands.
