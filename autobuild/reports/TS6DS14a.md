STATUS: DONE

# TS6DS14, first brief: the application, the jobs, deletion and archive beside a move

Built on the local branch `ts6d-s14-local`, one commit per point. No full verify was run here; the coordinator runs it.
What is not closed is said at its point and gathered under "Unproven or left".

Existing code (rule 14): nothing searched, everything here is platform-specific. No file copied, no dependency added.

## Points of the brief

1. **A change of a member or an invitation and its audit row.** Real fault: a move could begin between the question and the
   library's change. The change now runs inside the tenant's write transaction that writes the row, which holds the shared hosting
   lock from before to after (`auth/{changes,instance,seats,index,members}.ts`, `procedures/members.ts`, `sso/membership.ts`,
   `scim/provision.ts`). Test: `test/hosting/member-change-window.test.ts`, 32 cases, each place with "the move comes first" and "the
   move comes during"; 27 failed on the old source. Left: the library committed and the tenant's commit then fails for another reason:
   an invitation is put back, a member's request fails and is reported.
2. **A shared page in the window.** Real, small: the first opening of a day could be shown without its note. It answers 503 now; later
   openings and the owner's are shown (`procedures/screens-shared.ts`). Test: `test/share/shared-get.test.ts`, failed before.
3. **Last attempts.** Real: table below. `test/hosting/last-attempt-moving.test.ts` refuses every database step of a last attempt
   in turn, for 14 jobs (84 tests); 13 of the 14 jobs failed on the old source. New finding on the way: a print took a refused or busy
   read for "the record is gone", or left it out (`print/{build,load,outputs}.ts`, `reports/export.ts`); repaired.
4. **Outside calls.** Table below. Real: a payment that began in the window (`payInvoice`), the tokens of a vendor, writes of
   `callConnector` without a call record, an orphaned Calendly subscription, notices without a key (domain, staff sign-in), and a
   notification mail given up for a refused log row. Did not hold: double charge, double or lost refund.
   Tests: `advertising/funds/window.test.ts` (13), `hosting/oauth-moving.test.ts` (7), `hosting/outside-calls-moving.test.ts` (5; 2 failed before),
   and one new case each in `notifications/{deliver,digest}.test.ts`, `custom-domains-safety.test.ts`, `staff-access/outbox-email.test.ts` (all 4 failed before).
5. **Jobs.** `@settle` of a tenant whose deletion is past its line: real, ends `skipped` now (`packages/jobs/src/run.ts`); in a real
   window it still waits, for an open and a closed tenant. TS6DS07e finding 2 measured: a one-minute schedule leaves 5 waiting runs for a
   window of 5 minutes, each runs once; six runs of the mail poll at once stage 4 messages once, no error notice: no harm, not repaired.
   Finding 3 (memory per process) stays as decided. Jobs that `settle` wait, and run after the window, here or in the new database. Payment
   events of a closed tenant in a window were already held by `tenant-payments/closed.test.ts` (last case). Tests:
   `packages/jobs/test/moving.test.ts` (3 new cases; the `@settle` case failed before), `inbox/email/poll.test.ts`.
6. **Deletion, export, restore, archive.**
   - Read in full: `lifecycle/{delete,retained,open-funds,open-refunds,move-settle}.ts`, `tenant-access.ts`, `tenant-lock.ts`, `copy/{window,clean}.ts`,
     `experiments/walk.ts`; the parts about a move in `restore/{engine,replay}.ts`, `export.ts`, `branch.ts`, `archive.ts`. No fault found. Cursors that keep a database id
     (export, branch, deletion) compare it with the present one; a restore reads it anew at each call and is refused beside a move.
     `letWrite` never opens a tenant past its line; transactions that name a tenant take its row first, or are in the list of `tenant-lock.ts`.
   - **Three waits at once**: suspicion did not hold. `lifecycle/advertising.test.ts`, 15 new cases: in all 6 orders, in `check` and at the
     line, each look says what still holds it (`waiting`, `waitingFor`), `pastCheckSql`, `keyLostSql` and the three alerts are right, nothing is removed
     or closed, cancel and reopening work, and the money goes back once. `holdForFunds` makes no call beside a move: Stripe is unreachable then
     in these cases, and the deletion does not come to wait for the money.
   - `personal/forget.ts`: the comment says that the caller repeats it; `personal/forget.test.ts`: a window after the first batch refuses the
     rest, also when repeated in it; the repetition after it ends it.
   - Owner tool beside a deletion (`TS6D-merge-main-7.review.md`): in main, area deletion, low, not proven; not this track's, stays on the board.
   - The four T11F findings hold: `sourceOf` asks `datedPartsDatabaseIds({ registry: false })`; `logLink` stands before both `signGet`;
     `purgeTenantBatch` is in `DIRECT` and `OPENER` (`logged.test.ts`); `unreachedArchiveRuns` is called by `tools/db/parts.mjs:166`.
   - TS6DS11d, `unexpected_rows` when a cleaning ends during the count: real, repaired, for an abort too (`archive-drop.ts`, `archive-moves.ts`): the run
     waits once and counts again. 2 cases, both failed before.
   - `unexpected_rows` when a whole move goes by while one tenant is copied: stays. A cleaning begins 7 days after the switch at
     the earliest (`KEEP_DAYS`, no tool changes it), and a slice of the copy ends with its tick (20 s in the worker). No row would be lost.
   - Two moves given up towards each other: could not be reached. A run put back by `--retry-archive` names nobody and does not begin beside
     the moves, also after a runner that ended in its abort. 1 case with both runs and both moves.
   - Month in two files when the tenant is deleted before the target's run: proven, whole in both, each removed by its own time, and
     the later run of the target writes over neither. 1 case.
   - A run held by another move that needs a person: goes on when that is ended; `database_move_failed` shows both moves. 1 case.
   - `database_move_failed` stays critical for `archive_run_open`, as decided (runbook: TS6DS16).
7. **The rest.** Open items of the review reports on this half: TS6DS10c (member without a row) is point 1; TS6DS07e is point 5; TS6DS06c's
   three were closed by TS6DS06e, by the line of the deletion and by `tenants.reopen`. Left as they are, all low: TS6DS10b (the 50 nearest
   windows of a notice run; a move cancelled within the 20 s of a run is still announced), TS6DS10d (three; no wrong answer follows from any), TS6DS11b (no
   restore for seven days after a move: a decision for the plan). The new tests compare sorted ids or direct counts, no page by a time.
   `docs/THREAT_MODEL.md` has HM-1 to HM-4 (added section), `docs/ARCHITECTURE.md` the changed sentences, `docs/DECISIONS.md` 15 lines.

## Point 3: the places that read `lastAttempt`

| Place | Verdict |
| --- | --- |
| `share/send.ts` ask, `sendTaken`, `contentsOf` | repaired |
| `share/send.ts` too slow | own failure, right |
| `jobs/intake-run.ts`, `import-schedules/fire.ts` (report) | repaired |
| `import-schedules/fire.ts` (outcome code) | a transient code of its own, right |
| `tenant-payments/look.ts` `isTheRuns`, `events.ts` | repaired |
| `tenant-payments/look.ts` provider, `payments.refund.send` | right before and after: one refund, same key |
| `jobs/print-render.ts`, `reports-export.ts`, `workflows-step.ts`, `formula-recalc.ts`, `formula-reconcile.ts` | repaired |
| `inbox/send/job.ts` `touchRecords`, `sendPart`, `storePart` | repaired; the provider's own failure is right |
| `inbox/ai/reply/job.ts` `giveUp`, `inbox/whatsapp/templates.ts`, `personal/sweep.ts`, `automations/results-job.ts` | repaired |
| `inbox/media.ts`, `inbox/send/unsent.ts` | right (a refusal goes through) |
| `knowledge/{crawl-job,extract,jobs}.ts` | repaired: no mark before the attempt, `failed` hook for a run cut off |
| `workflows/steps/ai.ts`, `packages/jobs/src/{drain,lane}.ts`, `server-admin/src/jobs/tenant-restore.ts` | right |

## Point 4: outside calls

| Call | Key | Verdict |
| --- | --- | --- |
| Stripe: charge, void, refund of advertising money | made of stored ids | one charge, one refund at every point of the window; `payInvoice` asks right before it pays (repaired) |
| Stripe: pay page, refund, account of a tenant (`tenant-payments`) | payment id; refund id; tenant, hour and input | right; the account is asked for first (`assertTenantWritable`) |
| Stripe Billing: change, checkout, metered item | yes | platform rows, no tenant database |
| Stripe Tax | reference | no caller in the server yet |
| OAuth: refresh and finish | none possible | repaired: stored after the move, lease does not decide |
| OAuth: revoke on removal | none | best effort, its answer is only noted |
| `callConnector`, GET and HEAD | not needed | repeated |
| `callConnector`, other methods | the caller's | repaired: refused before it is sent, or the record written after the move |
| Calendly subscription | yes | repaired: undone when it cannot be stored |
| WhatsApp, Messenger | the part's id (what the provider does with it was not tested) | claim right before; the sent part is written past the move (repaired) |
| Inbox mail (SMTP) | message id only | the same; a second copy stays possible, see below |
| Webhook POST | `webhook-id`, the event's id | sent again, the attempt counts; decided |
| Mail: invitation, share, workflow, digest, billing, move notice, payments, webhook pause, company sign-on, mailbox proof, test | yes | right |
| Mail: notification, daily summary | yes | repaired: a refused log row no longer ends them `failed` |
| Mail: domain notice, staff sign-in | none before | repaired: event and administrator |
| Mail: sign-in and link codes, security notices, sending paused, sending domain failed, portal | none | sent once after the change, no tenant write follows, never repeated |
| Push | none, no body | sent again after a refused record: the device shows the same neutral text; harmless |
| Advertising platforms, exchange rates, VIES, data sources, link and site fetches, sign-on metadata | reads, or paced by the platform | repeated without harm; `dataSources.rows` asks first |
| AI model, speech | none | asked first (`ai.converse`, recordings); a call in the window may cost tokens twice, nothing is stored twice |

## Done when

- `pnpm test` with the "application" list of `TS6DS14.md`: exit 0, 298 files passed, 1 skipped; 6909 tests passed, 3 skipped.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4950 cases, 0 failed; tenant tables covered 164 of 164; tenant procedures covered 361 of 361; tenant jobs covered 84 of 84)`.
- Each place of point 1 has its two cases: `member-change-window.test.ts`, in the run above. The way that is left is not a move's: see point 1.
- Points 2 to 5: failing cases before the repair, or the suspicion that did not hold, at each point above.
- `packages/db/src/copy` is unchanged (`git diff --name-only c38bb71875 HEAD -- packages/db/src/copy` is empty), so no `pnpm kpi:move`.
- `node tools/checks/frozen.mjs`: exit 0, 54 frozen files match. No frozen file changed.
- `pnpm typecheck` exit 0, `pnpm lint` exit 0, `pnpm check` exit 0, on the final code.
- Tests with reviewed lists (`write-path`, `contract`, `coverage`, `i18n`, `tools/checks`, `tools/test`, `gate`, `fleet`, `databases`, alert rules, `logged`, the staff contract) with
  `archive-beside-move`, `dated`, `refunds` and `tenants`: exit 0, 95 files, 3265 tests.
- Tests of the other files changed (workflows, inbox, knowledge, intake, print, reports, background, kept files, notifications, email, domains, staff access, and
  their isolation files): exit 0, 340 files passed, 2 skipped; 10639 tests passed, 4 skipped.
- The skipped tests are the suites' own; none was skipped by this step.
- Also, because `archive-drop.ts` changed: `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts
  packages/server-admin/test/lifecycle/archive.slow.test.ts`: **exit 1, 17 passed, 1 failed** (31 December 18:58 UTC). The red case is
  "--retry-archive after the orphan is gone …" of `archive.slow.test.ts`: `refused too_recent` for month 2025-11. It is red in the same way with
  `archive-drop.ts` and `archive-moves.ts` of before this step. The ticks of the test go some hours ahead of the real clock, so in the last hours
  of a month they make a run for a month that `pnpm db:parts`, by the real clock, still refuses. Not repaired, not run again. The other slow suites were not run.

## Changed old tests

- `test/scim/harden.test.ts`: its fault is put into the audit row, not into the commit's `apply`, because the transaction is open before the
  library's change now. What it asserts is the same.
- `packages/db/test/copy/archive-beside-move.test.ts`: month parts from 90 months back instead of 70, because each new case takes two months.

## Unproven or left

- A process that ends before the move does loses what `writePastMove` holds: a vendor's new tokens (a new sign-in is asked for), a call
  record, the mark of a sent inbox part. An inbox part can go out twice only then, or when the 120 s of its claim ran out in the
  window and another run is quicker than the writer.
- An accepted invitation whose roles the window refuses leaves a member without a role until an administrator gives one, as before.
- Sign-on: an account without its identity row is possible when the window comes between the two (low; the next sign-in links it by the mailed code).
- `routes/sso.ts` and `scim/users.ts` keep the plain question before the library is called for a person, not a member.
- A failed read of another kind (a lost connection) during a print still counts as "record missing", as before.
- Proven by setting the hosting state directly, not with the real runner; the archive cases use the real one.

Deviations:

- The library's change is not called from `apply`: the hooks of the library open and end the tenant's transaction, because the library calls us and
  not the other way round. The effect is the one the brief asks for.
- The knowledge jobs got a `failed` hook instead of a mark before their last attempt.
- Notifications, domain notices and staff sign-in mails are not named in the brief; they are "a mail without a key" of point 4.

Skipped: none. Nothing ran against a hosted database or a real provider; no `docs/HUMAN_TODO.md` entry is needed.

For TS6DS14:

- `packages/server-admin/test/lifecycle/archive.slow.test.ts` is red in the last hours of every month (above): a fault of the test's clock, for whoever owns it.
- No new fault of the engine, of a command of `tools/` or of `procedures/moves.ts` was found.
- Changed here and used there: `packages/db/src/archive-drop.ts` and `archive-moves.ts` (`runMeetsCleaningSql` became `runMetMoveEndSql`, not exported from `@erp/db`).
- TS6DS16 (runbook): a delivery that ends `interrupted` on its last attempt in a window is sent again by hand; `archive_run_open` ends by itself.
- TS6DS10b's two low points belong to the notice sweep and a platform function; no step has them.

## Repairs of the review

Local branch `ts6d-s14a-repair`, from `e07d10ebab`. Each finding was looked at in the code first; M1 and S1 to S5 hold.

- **M1, closed.** The transaction of the tenant can end before the library is done (its limit of 5 seconds, unchanged; also a lost
  connection). Both forms of the review were built. The store's adapter asks right before it writes a member, an invitation or an
  organization, behind the wait for the seats, whether that transaction still stands, and refuses if not
  (`assertRecorded`, `auth/changes.ts`). A change that was committed by then gets its rows in one transaction after it (`writeLate`),
  and the call goes on, so an accepted invitation still gives its roles. While the workspace moves, an invitation is put back; for a
  member the rows follow by `writePastMove` and the call ends as a failure of ours, never as `TENANT_MOVING`. The review named the
  library's hooks only: `changeRecorded` (the directory's removal, cancelled invitations) had the same gap and now uses the same
  code. An acceptance held up between its two changes is refused and the library opens the invitation again.
- **S1.** Cases for a removal, a new member and an acceptance whose row cannot be committed. The acceptance was not reported before
  (the library answered its own 500); it is now (`noteUnrecorded`, `auth/unavailable.ts`).
- **S2.** The hook behind leaving ends a change only when one is open, else it writes the row by itself (`recordMade`).
- **S3, figures.** One change holds 1 connection of the tenant's pool (10 for a shared database, 3 for a dedicated one,
  `tenant-db.ts:80`) and 1 of the tenant's 4 places (`tenant-work.ts`) from its begin to its end, at most 5 seconds, and at most 1 of
  the 4 platform connections of the process at a time (`platform-api.ts:171`). Many joins at once: 4 wait for the seat lock and hold all
  platform connections; the holder of the lock needs no other connection, so they go on one after the other, and one that waited past
  its limit is refused. While they wait, other platform calls of that process wait too, as before this step. Found while testing: the
  first write of a workspace in a database notes it in `hosting.tenants`, and other first writes wait for that row, so at most
  5 seconds, once. The test takes all 4 platform connections with 12 joins at once: all end, and each member has its row.
- **S4.** A kept write tries every second to its end. Whoever takes over a lease or claim that was never given back waits
  2.5 seconds (`keptWritesFirst`: the token refresh, `inbox.send`, `inbox.sweep`), so it comes second also from another process. Not a
  guarantee when the kept write itself takes longer than that; then the old way out stays (a marked connection is brought back).
- **S5.** `replaces` is both tokens of the box, not the refresh token alone.
- **S6** belongs to the second brief, **S7** is left as asked.

Tests: 31 new cases in `hosting/member-change-window.test.ts`, `hosting/oauth-moving.test.ts` and `inbox/send/job.test.ts`.
On the source of `e07d10ebab` 24 of the 99 cases of these files fail; with the repair 99 pass. The two cases of S5 pass on that source
for another reason (the argument has another shape); with only the new comparison taken out both fail. `member-change-window` was run
eight times in a row, 59 passed each time.

Changed old tests (reasons in `docs/DECISIONS.md`): the undo of an invitation loses its connection while the row is written, for an
earlier loss is made good now; the "quicker caller" of the tokens no longer spends the dead one, and the marked connection has a case
of its own; KINB3 and the last attempts of `inbox.send` leave out the wait of a take-over (some sixty crashes, no move). No assertion
was taken away but one: that the quicker caller fails, which it no longer does.

| command | result |
| --- | --- |
| `pnpm test packages/server/test/{auth,sso,scim,connectors,jobs,hosting,inbox,intake,advertising,isolation,permissions,security,procedures}` | 585 files, 22040 passed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, together | exit 0 each |
| `pnpm kpi:k1 --gate` | K1: 0 leaks (4950 cases, 0 failed) |

Left: a commit of the tenant that fails itself, so that nobody knows whether it was made (an invitation is put back, a member's request
fails and is reported); rows kept for the end of a move are lost with a process that ends first; and the library failing for a reason of
its own between its commit and our hook, as before this step (members and audit log, low, not repaired here).

## Repairs of the last look

Review of `7003c29280`: approved without a MUST. Written without a run, then run on `claude/final-build-ts6d-f` on top of
`da76e7fe56` (this work with main merged); the results are at the end of the section.

- **SHOULD 2, a late row written twice.** By reading, the sequence of the review does not come about in the code as it is: a connection lost
  once a transaction has begun, at its commit too, is marked by `transactionOn` (`markInTransaction`, `packages/db/src/tenant-db.ts`), and
  `isDbUnavailable` answers no for a marked error (and the driver names it `CONNECTION_CLOSED`, which it does not know as passing either), so `tryLater` says no and `writeLate` puts back what it can, notes and throws
  the failure. What `tryLater` does let through is certain: a refusal of `hosting.enter`, no place, a wait for the locks that ended, the
  time limit (rolled back), a connection that could not be opened. So no condition was changed; the rule is now written at `tryLater` and
  `writeLate`, and the log line of a kept write that ends so says "may have been written or not" instead of "was not written". What was
  missing is the proof: a case takes the workspaces' connection through a socket of its own (`lostCommit`,
  `packages/db/test/hosting/lost-commit.ts`), lets the commit of the late row reach the server and resets the connection before its answer.
  It wants exactly one row, one event, a 500 and one report. No product code changes its outcome: it guards the rule, it does not
  show a fault that was repaired.
  **The first version of the case hung** (red after 5 seconds, three times of three). The fault was in the case, not in the product: its
  server read the address to go on to from the same `URL` that was turned to the server itself, so it connected to itself without end and no
  statement ever reached PostgreSQL. The address is now kept first. The helper is in `packages/db`, the one place that may name the
  variable of a database: the first version named it in `packages/server` and `pnpm check` (`db-access`) refused that. The timeout
  and the check are as they were.
- **N1, left at 2.5 seconds: it holds.** A stale route does not cost a second try. `routedTransaction` is refused by the old database (`moved`),
  drops the cached id, asks the platform and runs on the new database within the same call; `packages/db/test/hosting/retry.test.ts` holds
  that for writes. The switch commits the route and marks the source right after (`copy/switch.ts`, `changeRoute`, then `finish`), so
  the next try of the holder, at most one second after its last refusal, writes. That leaves about 1.5 seconds for the marking and the
  write. Not covered, by a wider margin neither: a runner that dies between those two steps, when the old database goes on refusing until another
  runner comes; then the old way out stays (`replaces`, the revival of a marked connection).
- **N2.** The mark is made by `claimRefreshLease` and `markRefreshFailed` after the move. So that they come before the kept store without a race, the
  case holds a lock on the connection's row which the store waits for and those two do not. Only the time of the lease is still set by SQL.
- **N3.** One row more, "with another": written anew as `-pass2`, with that reason in the entry and in the audit row. The row "with the same" now
  reads the reason in the entry too.
- **N5, not done.** The claim is an upsert, which in PostgreSQL 16 cannot return the row it replaced: it would need a statement more in the
  claim and another answer of `claimRefreshLease`, which some thirty places of the tests read. What it would save is one read, and a wait made for nothing.
- SHOULD 1 (the readings) and N4 are the coordinator's.

Results:

| Command | Result |
|---|---|
| `pnpm test packages/server/test/hosting/member-change-window.test.ts`, three times in a row | 60 passed, three times |
| The same with `-t "nobody knows"`, and in `past-move.ts` `busySeconds(error) !== null` replaced by `true` (an unknown outcome is handed over) | red, as wanted: two rows and two events where one of each is expected; put back |
| `oauth-moving.test.ts` and `lost-files.test.ts` | green, run by the coordinator; the first again in the run below |
| `lost-files.test.ts` with the question at the line taken out of `delete.ts` | red, as wanted, run by the coordinator: exactly "without a reason" and "with another" |
| `pnpm test packages/server/test/auth packages/server/test/sso packages/server/test/scim packages/server/test/connectors packages/server/test/hosting packages/server/test/inbox/send packages/db/test/hosting/retry.test.ts` | 114 files, 2468 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0, each |
