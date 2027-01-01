VERDICT: APPROVED, on condition that the cases listed at the end are seen green

Last look at TS6DS14 on 7003c29280 (`claude/final-build-ts6d-f`), read from git objects only
(`git show`, `git diff`, `git grep`). Nothing was run and nothing was written in any checkout. Every
statement below is from reading; all four parts say of themselves "not run yet", so the verdict of each
part counts only once its cases are green. No MUST. Two SHOULD, five NIT.

## Verdict of each part

| Part | Commits | Verdict |
| --- | --- | --- |
| 1. Merge of main ebb138158a and what it needs | e3b06a7897, 3e0ae4c36f | right by reading; unproven until run |
| 2. Repairs of 14a (M1, S1 to S7) | e07d10ebab..a4343bc6f3 | M1 closed; no older test proves less, one proves it by a planted row (N2) |
| 3. Repairs of 14b (S1 to S4) | 0e636c7047 | all four closed; S4 went further than asked, and is right |
| 4. `repair-5984.ts` on `withMigrationLock` | 7003c29280 | right |

## Part 1: the merge, and the deletion rule first

**`ofAnotherWord` (`packages/server-admin/src/lifecycle/documents.ts:632-647`, asked in
`lifecycle/delete.ts:1704-1709`). Right.** What I checked:
- A deletion is taken over only while it is `queued` (`procedures/delete.ts:82-87`); that statement
  replaces `cursor.acceptLostFiles` whole. A running slice therefore never sees its word change.
- Every slice past `check` asks for a move before anything else (`delete.ts:1508-1510`), then enters its
  phase. In `objects`, before the line, the new question sends a deletion whose given-up files (`lost`)
  or look (`look`) are of another word, or of none, back to `documents`, where `underNewWord` takes the
  half-written bundle away and writes all anew under `pass + 1`; without a word the lost file ends it
  `document_file_missing` with nothing removed. With the same word (reason, number and person equal)
  nothing is written again. Nothing given up and no look: the word does not matter, and it answers no.
- Past the line it is not asked, which is right: from there the deletion runs to its end.
- The function is the one main's `underNewWord` used, moved out unchanged, so the phase `documents`
  decides as before.
- It also covers the time between two slices of the phase `objects` without any move. That part is
  not this track's making: named here by area only (deletion, kept documents; low; the same place).
- The order in `deletionToRun` is right: `closingToDelete`, `hasOpenMove` (`move_open`), then the
  take-over or the new operation with the word, then `record`. A refusal comes before anything is
  accepted or recorded.

**The conflict resolutions** (`online.ts`, `lifecycle/delete.ts`, `procedures/delete.ts`,
`overview.tsx`): both sides are whole in each; `waitForMove` saves the whole cursor, the word with it.
Main brought no migration, job, tool with the migrator's role, frozen contract file or change under
`packages/db/src/copy`, `auth/` or `server/src/hosting` (checked by the list of the 95 files).
The portal sign-out is a comment and a test.

## Part 2: the repairs of 14a

**M1, closed.** `packages/server/src/auth/changes.ts` at a4343bc6f3:
- `openChange` notes why the tenant's transaction ended before it was told to commit (`lost`).
  `closeChange` writes the rows in a transaction after it (`writeLate`) in exactly the two cases where
  nothing can have been written: lost before the commit was asked for, and `TransactionTimeoutError`.
  Every other failure of the commit stays "nobody knows": undo, report, throw. That is the line I asked for.
- `assertRecorded` is asked by the adapter before every write of `member`, `invitation` and
  `organization` (`adapter-functions.ts:471, 504, 631`; `update` and `updateMany` share the first,
  `delete` and `deleteMany` the second, the insert asks behind the wait for the seats). The one
  exception, an invitation set back to `pending`, is the taking back of a change and must pass.
- `writeLate` never surfaces the refusal itself: while the workspace moves it undoes where it can
  (an invitation), else leaves the rows to `writePastMove`, and throws an error of its own that carries
  the code as text only. `noteUnrecorded` turns the library's 500 into ours, so it is reported.
- `changeRecorded` (cancelled invitations, the directory) now goes the same way; it had the same gap.
  The rows keep their order and actors (`writeRows`: the last is the row of the `commitChange`).
- An accepted invitation gives its roles after a late row (the hook goes on behind `endChange`).

**S1** closed (three cases: removal, new member, acceptance, each "told and reported once").
**S2** closed (`recordMade`; the case "joins while they ask to leave").
**S3** answered with figures and the case with twelve joins and four platform connections.
**S4** lessened, not closed, and said so: the kept write tries every second to its end, and whoever
takes over a lease or claim that was never given back waits 2.5 s (`keptWritesFirst`), then reads the row
anew (`refresh.ts:396-400` answers `REFRESHED` when the kept tokens are there). See N1.
**S5** closed: `replaces` is both tokens (`oauth/store.ts:291-296`).
**S6** withdrawn in the second half. **S7** left as it was (area permissions, low, the acceptance
hook; also in main).

**The older tests that were changed. None proves less; one proves it differently.**
- `member-change-window.test.ts`: `lostAfter(model)` became `lostAt(action)`. The connection is now
  lost while the row is written (nobody knows), where the undo still belongs; the old point (lost before
  the row) has a better end now and is held by "lost before the row was written" and, for every place,
  by "its change took too long". The assertions of the two old cases are unchanged.
- `oauth-moving.test.ts`: the one replaced assertion (`{ ok: false }` of the quicker caller) is replaced
  by a stronger one (refreshed, one call to the vendor, the tokens alive). The revival of a marked
  connection has a case of its own, with the mark planted by SQL: N2.
- `inbox/send/job.test.ts` and `last-attempt-moving.test.ts`: only the wait of a take-over is switched
  off where sixty crashes without a move would wait 2.5 s each; no assertion changed, and the wait has
  its own case ("takes over after a move waits for the id of the part").

## Part 3: the repairs of 14b

- **S1 closed.** `placesIn` counts `tenantUrlOf(`, `setDbRole(`, the variable's name, and a role in a
  variable where the file has the word; my four rows are in, with six more. Four files new on the list
  and four counts raised, each with a reason that fits what I read in the second half.
- **S2 closed**, as proposed (`'open move'`, thrown inside the transaction), with the case I wrote and
  one step more (asked again, the look is made and the files count).
- **S3 closed.** `hooksOf` puts the rule first whatever list a run is given; the case covers no hook,
  one, the registered list handed over, a window left open, and a given hook with `crossRegion`.
- **S4 closed, by more than I asked.** A migration that waits holds `erp:migrate:<schema>:waiting`;
  a new window tries that lock shared, for its own statement only, before the migration lock; a window
  that a run left open does not ask (its tenant cannot save). Read for a ring: none. Every lock is
  tried, never waited for; the waiting lock is taken once per backend (`claimed`), let go when the
  migration has the lock, and ends with the session otherwise; a second waiter simply does not get it.
  The holder's name comes from `application_name` of the window's own connection, set in the same
  statement; only holders of the migration lock are listed, so a lane that keeps the name later is not
  named. `(classid << 32) | objid = hash` parses as meant (`=` binds weaker than `|`), `objsubid = 1`
  is the one-key form. `withTryLock` lost its fifth parameter's old meaning (`onWait` once, now `onBusy`
  awaited after each try): no other caller passes one.

## Part 4: `repair-5984.ts`

Right. Same lock by the same name (`migrationLock('meta')`), the same line in its log (the text is
rewritten to "a migration holds the lock; waiting for it"), and it now also keeps new windows out while
it waits, as every migration does. The role check still comes inside the lock; the look for the holder
needs no right the wrong role lacks (a foreign session's name reads as empty, which gives the plain line).

## Findings

### SHOULD 1. The readings are older than the code they are for
`packages/db/src/copy/window.ts` (the lock statement of `keepMigrationsOut`) and `copy/move.ts`
(`hooksOf`) changed in 0e636c7047, after the reading at 1,000,000 records; the brief asks for the full
`pnpm kpi:move --gate --log` once after the last change there. `autobuild/kpi.json` holds main's K1
(360 procedures, 83 jobs) where this branch counts 361 and 84: `pnpm kpi:k1 --gate` anew. Both are in
the builders' own lists; they are the two that cannot be left out.

### SHOULD 2. A late row can be written twice
`packages/server/src/auth/changes.ts` (`writeLate`) with `packages/server/src/hosting/past-move.ts`
(`tryLater`). Sequence: the tenant's transaction ran out, the member is committed; `writeLate` opens its
own transaction, the connection is lost while that one commits (`isDbUnavailable`, outcome unknown);
`tryLater` says yes, `writePastMove` writes the same rows again a second later. If the first commit had
gone through, the audit log holds `member.add` twice and the event goes out twice. Tokens and part ids,
which `writePastMove` was made for, can be written twice without harm; these rows cannot. Repair: in
`writeLate` hand over to `writePastMove` only for what is certain (a hosting refusal, busy,
`TransactionTimeoutError`, a connection that could not be opened), and report the rest as the commit of
`closeChange` does. Low: three things must coincide.

### NIT
- **N1** `past-move.ts:20` (`TAKEN_OVER_WAIT_MS` 2.5 s against a try every second). A kept writer whose
  process still holds the old route needs one try to learn the new one and a second to write: two
  seconds and two transactions, which leaves half a second. The builder says it is no guarantee and
  the old way out stays (`replaces`, the revival). Either a wider margin, or leave it and keep the sentence.
- **N2** `packages/server/test/hosting/oauth-moving.test.ts` ("brings back a connection that was marked
  meanwhile"): the mark is an `update` of the test (`refresh_failed_code = 'oauth_invalid_grant'`, the
  lease cleared), not the row the product writes when a vendor refuses. Proves the revival from that
  row only. Better: mark through `markRefreshFailed`, or let the refresh run with the wait switched off
  by a hook, as `sendHooks.takeOver` does for the inbox.
- **N3** `lost-files.test.ts`, "waiting right before its line, taken over": without a reason and with
  the same. Another reason at the line (written anew, `-pass2`, that reason in the entry) is held only
  in the phase `documents`; one row more in the `it.each`.
- **N4** `autobuild/reports/TS6D-merge-main-8.md`, second commit, item 1, last sentence but one, and
  the comment at `delete.ts:1705`: they say in words what main does between two slices. It is staff-only
  and about kept documents, so probably outside order 685; if the coordinator counts it in, that
  sentence becomes area and place only.
- **N5** `refresh.ts:386`: the lease is asked for twice (`refreshLeaseHeld`, then the claim), two
  transactions where the claim could answer what it replaced, as `claimSend` now does (`was.state`).
  Between the two a holder can give its lease back; the wait is then made for nothing, never left out.

## Earlier findings

| Finding | State |
| --- | --- |
| 14a M1 | closed by reading; cases below |
| 14a S1, S2, S5 | closed |
| 14a S3 | answered (figures, one case) |
| 14a S4 | lessened; residual stated (N1) |
| 14a S6 | withdrawn (second half) |
| 14a S7 | open, as agreed; also in main, named by area only |
| 14b S1, S2, S3, S4 | closed |

## To be seen green before it counts

1. `pnpm typecheck`, `pnpm lint`, `pnpm check` (the changed signature of `withTryLock`, the type of
   `replaces`, the new list entries), `node tools/checks/frozen.mjs` and `--reviewed`.
2. Deletion: `packages/server-admin/test/lifecycle/lost-files.test.ts` whole. And once with the six
   lines of `delete.ts:1704-1709` taken out: "taken over without a reason" must then be red
   (the builder has not shown that).
3. Members: `packages/server/test/hosting/member-change-window.test.ts`, three runs in a row (its new
   cases wait on a limit of one second), then `packages/server/test/{auth,sso,scim}` and
   `packages/server/test/procedures/members*`.
4. Tokens and inbox: `packages/server/test/hosting/{oauth-moving,last-attempt-moving}.test.ts`,
   `packages/server/test/inbox/send/job.test.ts`, `packages/server/test/connectors`.
5. The migration lock: `packages/db/test/copy/window.test.ts` (the group "pnpm db:migrate and the
   window", all cases), `packages/db/test/migrate/{migrate,repair-5984}.test.ts`,
   `packages/db/test/generated/{apply,replay}.test.ts`, `packages/db/test/copy/{generated,runner}.test.ts`.
6. The region rule and the schedule: `packages/db/test/copy/{hooks,schedule,switch,away}.test.ts`,
   `packages/server-admin/test/moves.test.ts`, `tools/db/test/{move,migrator-writers}.test.ts`.
7. `packages/server/test/portal/tenant-moving.test.ts`; the list of the merge report under "To test".
8. `pnpm kpi:k1 --gate`, and the full `pnpm kpi:move --gate --log` (SHOULD 1).

## Not checked

- Anything a run shows. The parts of main's 95 files that do not meet a move were not read; of
  `registry.ts` and `platform-api.ts` (the questions with a limit of 35 s) only the merge report's word.
- `docs/**` of the three commits beyond the decision lines; the i18n keys.
- The merge of main 2efc83bb8f, which is still to come.

---

# Merge of main 2efc83bb8f

VERDICT: APPROVED, on condition that the cases listed at the end of this section are seen green on
one tree that holds both 8b02ea7f9e and 6fd02d3b0d (they are not joined yet: 6fd02d3b0d has
7003c29280 as its parent).

Read from git objects only: 04d7400f1d (`--cc`, the resolutions), 8b02ea7f9e (the additions) and
6fd02d3b0d (the last repairs of 14a), with the code around them at 8b02ea7f9e. Nothing was run and
nothing was written but this file. No MUST. The merge report `autobuild/reports/TS6D-merge-main-9.md`
was read as a claim; what I confirm below I read in the code.

## The seven points

| Point | Verdict |
| --- | --- |
| 1. `inbox/ai/reply/job.ts`, `giveUp` and the strangers' catch | right |
| 2. `packages/db/src/archive-drop.ts`, the order | right |
| 3. `lifecycle/archive.ts`, `name()` with `attempt` and `look`; a copy that starts again | right; one case missing (N6) |
| 4. `copy/policies.ts`, three entries | right, and the check in the window is enough |
| 5. `inbox/ai/reply/unsent.ts`, ten minutes | right for what it is for; it also delays a true notice (N7) |
| 6. restore rule 3811-3815 and `restore.ts` beside a move | no case for the two together is needed; reasons below |
| 7. the changed older tests | none proves less |

**1. The reply job.** `giveUp` (`job.ts:703-727`) asks `waitsForDatabase(error)` first: then only
`releaseLease`, neither `recordGivenUp` nor `settleMeetings`, on the last attempt too. The strangers'
catch (`job.ts:248-256`) gives the lease back when the run is not the last, when it only waits, or
when staff were told. `waitsForDatabase` (`hosting/waits.ts`) is the runner's own question
(`TenantBusyError` or a hosting refusal), so what is thrown on is queued again without an attempt.
In a window the release itself is refused and swallowed; the lease then runs out by itself and the
run that comes again finds the turn `held` until it does. `emergencyNow` and `cancelledNow` come
before `giveUp` and swallow their own refusal; the run that comes again asks the model anew.
`undoQueued` (`job.ts:422`) may throw the refusal before `giveUp` is reached: what is thrown is still
a refusal, and the lease could not have been written either. The other last-attempt branches of the
inbox were looked at one by one: `generate.ts:667`, `leads/job.ts:184`, `media.ts:199`,
`send/job.ts:897` ask the same question; `media.ts:288` and `send/job.ts:359` judge a provider's
answer, not the database. Main brought two jobs (`inbox.leads.assess`, `inbox.leads.merge`); both are
in the kinds of `last-attempt-moving.test.ts`. The merge of two leads is a cursor of steps, each one
change; a refused step comes again.

**2. The drop.** `finishRun` (`archive-drop.ts:225-269`): deletions (225), moves (231), the look for
the files (246), moves again (264), the mark (269), the drop. A fault of the look ends the run
`failed` before the second question, which is right: a file that is missing is missing whatever a
move does. The second question only narrows the gap; what closes it is unchanged: a move that begins
after line 264 meets `unexpected_rows`, and line 292 asks with `claimed.since`, the time of the
claim, which lies before the look, so a move that ended during a long look is found too. A look that
outlasts the lease loses the run at line 269 (`write` is fenced by the lease) and drops nothing.

**3. `name()`.** `named = { ...c, tenant, file: null }` (`archive.ts:534-573`) carries `attempt` and
`look` as they are. At `copied` and at a fault of the look the cursor becomes `kept()` (the number
alone); every tenant is in `expected` by then, and `runNamesSql` reads `expected` first. A copy that
code from before the numbers had begun starts again (`archive.ts:721-726`): `after`, `tenant`, `file`
and `look` go, `expected` stays. A tenant that was only named (no count yet) is then named by nobody
until the new copy reaches it. That is safe by reading: the new copy has read no row of it; when it
reaches the tenant, `name()` asks again under the lock of the move's row and leaves the tenant out
once its cleaning has begun; the drop then meets a cleaning of a tenant the run does not name and
waits (`runMetMoveEndSql`). `retryArchiveRun` empties `expected` only of a `failed` run, which no
cleaning waits for (`copy/clean.ts:159`: `running`, `copied`).

**4. The policies.** `policies.ts:174-183`. Every write of `inbox_lead_assessments` sets
`updated_at` but the marks (`leads/unconfirmed.ts:170`, `:206`); `open` holds for a row with a mark
on either side, so a mark taken away is read through the target's older copy. Every write of
`inbox_merge_suggestions` sets `updated_at` (`merge.ts:341, 397, 647, 702, 1429, 1483, 1500, 1515`,
`match.ts:135`, `sweep.ts:316`); `inbox_identity_confirmations` is only inserted and deleted.
Is the check in the window enough for what a merge changes or deletes without a time? Yes: that is
the rule of the move list (`policies.ts:1-6`: a policy only shortens the rounds; the window compares
every row and repairs), and the three tables are in the list, so they are compared. The one thing a
round could break on is the second unique index `inbox_merge_suggestions_pair_idx`: on the source a
suggestion is deleted without a time (`match.ts:134`, `leads/job.ts:635`), another is moved onto its
pair with a time (`merge.ts:1483`), and the round writes the second while the target still holds the
first. `copy/bulk.ts:452-480` takes the stale holder of a unique value away on `23505` for every
table, so the round goes on. The rows a round misses are a handful per merge; they cost the window
their repair only.

**5. Ten minutes.** `unsent.ts:33-38`: a `sending` message whose `updated_at` is younger than ten
minutes may still arrive. Nothing renews `updated_at` of a `sending` message but the claim itself and
a part that was really sent (`send/job.ts:604`, `:838`); a claim given back goes to `queued`
(`:658`), where the old rule holds; the sweep takes a dead claim back only after 900 s
(`sweep.ts:105`). So no message stays untold for good, and no loop holds it. See N7.

**6. Restore beside a move.** Migrations 3811-3815 make three owner functions and no table; the
branch adds no tenant table and no tenant migration of its own beside main's
(`git diff 2efc83bb8f 8b02ea7f9e -- packages/db/migrations/tenant packages/db/test/restore` is
empty, `tenant-tables.ts` differs in two `pageRows` only), so the rule judges nothing of TS6D.
A restore and a move never work at the same time, and the merge changed neither side of that: the
start of a restore refuses under the lock of the tenant's row while a move is open or has just
switched (`restore/engine.ts:544`), the swap asks again before it reads and inside its transaction
(`restore/swap.ts:546-561`, `:655`), a point before a switch is `moved_since`
(`restore/replay.ts:386`), and no move is scheduled beside an open run (`move-schedule.ts:77`).
What main changed in the swap lies after these questions. After a move, a restore to a point behind
the switch stages the target's own past and compares `storage_state` and the invoice tables with the
target's own rows; the preflight refuses a target whose migrations differ
(`copy/preflight.ts:347`), so the functions are the same on both sides.
The one sequence that would go wrong is one the existing refusals close, not a new one:
`restoreStagePut` is a statement on `tenantAdminPool` (`packages/db/src/restore.ts:44-49`), outside
the tenant's write transaction, so no lock of a window refuses it; were a restore staging while a
move copies, its pages would go to `tenant.restore_stage` of the source, which the move skips
(`policies.ts:484`), and the swap after the switch would find `stage_missing` in the target. It
cannot begin: both sides ask under the same row lock. So the cases that must stay are the two that
exist since 14b (restore start and swap answer `move_open` / `moved_since`; `moves.schedule`
answers `operation_open` beside an open run), seen green on this tree together with
`packages/db/test/restore/rule.test.ts`.

**7. The older tests.** `archive-beside-move.test.ts`: (a) the drop is handed main's real look, less
the tenants whose counts were planted without files; the comparison of the part with `expected` in
`dropArchivedPartOn` still takes the planted counts, so every case about moves proves what it did;
(b) "a run that lost counted rows to a cleaning is refused": the planted count gets a registered file
whose years are over, so the slice's own look passes; the refusal `unexpected_rows` and the last
`expectOnce` stand; (c) the planted cursor gets `"attempt": 1`, else the slice would begin the copy
again and the case would not reach what it is about (see N6). The new case "are not dropped when a
move begins to copy while their files are looked for" fails without `archive-drop.ts:264-267`
(the part would be `dropped`), by reading. `moves.test.ts`, "whose open move ends while the schedule
waits": the helper `only` is replaced by the call itself, status 422, exactly one issue
`tenantId / open_move`, the same number of audit rows, no look for files, and the one move `aborted`;
then `only('cross_region', ...)` as before. Nothing less.

## 6fd02d3b0d: SHOULD 2, N2, N3

- **SHOULD 2 is withdrawn; the builder is right.** My sequence needed a commit whose connection is
  lost to count as `isDbUnavailable`. It does not: `packages/db/src/tenant-db.ts:1177` marks every
  failure after `begin` succeeded (`markInTransaction`), the commit's too, and
  `connection-failure.ts` never maps a marked error. `tryLater` (`hosting/past-move.ts:35-39`) is
  then false, `writePastMove` is not begun and `untilOver` stops at the first such failure. The
  commit changes comments and one log text in `auth/changes.ts` and `past-move.ts`, which is all
  there was to change. The new case in `member-change-window.test.ts` ("nobody knows whether the row
  after it was committed") puts a TCP way in front of the tenants' database that lets the commit
  through and resets its answer; `expect(way.lost()).toBe(1)` keeps it from passing when the pool
  did not go that way. Not run yet by the builder's own word.
- **N2 closed by reading.** `oauth-moving.test.ts:196-220`: the mark is now made by
  `claimRefreshLease` and `markRefreshFailed` themselves, ordered before the kept store by a row lock.
- **N3 closed by reading.** `lost-files.test.ts:903-941`: the third row "with another: written
  anew, for that one", with the reason in the bundle and in the audit row.
- **N1**: answered by the comment at `past-move.ts:18-21` (one try of the holder is enough because
  `routedTransaction` asks for the new database in that try). Not proven by a case; stays a NIT.

## Findings of this part

- **N6 (NIT)** `packages/db/test/copy/archive-beside-move.test.ts`, the case "neither names nor counts
  a tenant whose cleaning began after the tenants were listed": its setup now gives the planted cursor
  a copy number, which steps around `archive.ts:721-726` instead of proving it. No case shows a copy
  that starts again beside a move. To be proven: plant a `running` run of the source with
  `cursor = {"tenant": T}` (no `attempt`) and `expected = {}`, T with a move in `switched` from that
  database; one slice; expect the cursor to bear a number over 1, and either `expected` to hold T with
  its rows while the move's cleaning still answers `archive_run_open`, or, when the cleaning was
  begun first, T in neither `cursor.tenant` nor `expected` and the drop to answer `waits / move`.
- **N7 (NIT)** `packages/server/src/inbox/ai/reply/unsent.ts:38`. The rule holds for every workspace at
  every time, not only after a window. Sequence: a message that tells of a meeting starting in
  20 minutes waits 11 minutes on a paused channel; a run takes it up (`sending`, `updated_at` now) and
  its process dies. Before: the next sweep tells staff. Now: ten minutes later, 10 minutes before the
  meeting instead of 20; with a meeting 9 minutes ahead, after it began. Nothing is lost and the
  decision line says why; the comment's "at most five minutes" for a window is a bound I did not find
  in `copy/window.ts` or `copy/move.ts`, and past ten minutes the false notice is back (the builder
  lists this as unproven too). Either say in the comment that it is a reading, not a limit, or leave.
- **N8 (NIT, not followed to its end)** `lifecycle/archive.ts:477-480`: the file name is made of the
  tenant, the month and the copy number, not of the run's database. Since TS6D a tenant's month can
  be copied by the run of the source and by the run of the target; both write
  `<month>-archive.jsonl.gz`, and main's new `clearEarlier` and `over` were written for copies of one
  run. By reading the two files always hold the same rows (an old month is not written, a move that
  is given up is never counted by the target's run), so the worst I can build is a run that ends
  `failed` on a count that is not its own (`retained.ts:302-311`, a holder that finds the other run's
  finished file under its open cursor) and is copied again. The same key was shared before this
  merge. Named so that the next change of the names has it in view.
- **SHOULD 1 of the last look stays open**: by the report, KDB5 to KDB7 were not measured on this tree.

A fault that is also in main today: none found in this part.

## Frozen contract files changed by the merge

- `docs/contracts/tenancy.md` (conflict; the result holds every line of both sides but TS6D's own
  earlier wording of the online-step clause over main's; `CONTRACT` line with the hashes of both
  parents in `docs/DECISIONS.md` at 04d7400f1d). `tools/contract-frozen.json` was made again; its
  hashes were not recomputed by me.

## To be seen green before this part counts

On the tree that joins 8b02ea7f9e and 6fd02d3b0d:

1. `pnpm typecheck`, `pnpm lint`, `pnpm check`, the frozen check.
2. `packages/server/test/hosting/member-change-window.test.ts` (three runs, as before; the new case
   with `way.lost()` at 1), `oauth-moving.test.ts`, `packages/server-admin/test/lifecycle/lost-files.test.ts`.
3. `packages/server/test/hosting/last-attempt-moving.test.ts` whole (the kinds of an answer of the AI,
   `inbox.leads.assess`, `inbox.leads.merge`, `inbox.media.fetch`),
   `packages/server/test/inbox/ai/cannot-answer.test.ts`, `packages/server/test/inbox/unsent-meeting.test.ts`,
   the inbox sweep and send job groups.
4. `packages/db/test/copy/archive-beside-move.test.ts` whole, and once red: with
   `archive-drop.ts:264-267` taken out, "are not dropped when a move begins to copy while their files
   are looked for" must fail. Main's archive groups of `packages/server-admin/test/lifecycle`.
5. `packages/db/test/copy/policies.test.ts` (the catalog knows every table) and the copy group with
   the window's check and the unique-value case of `copy/bulk.ts`.
6. `packages/server-admin/test/moves.test.ts`.
7. `packages/db/test/restore/rule.test.ts` and the restore cases beside a move
   (`move_open`, `moved_since`, `operation_open`).
8. `pnpm kpi:k1 --gate` and the full `pnpm kpi:move --gate --log` (SHOULD 1).

## Not checked in this part

- Anything a run shows; the hashes in `tools/contract-frozen.json`.
- Main's own files where they do not meet a move: the texts of the lead assessment and merge, the
  prompts, the screens, `reporting.ts`, `registry.ts`, `platform-api.ts`.
- What the preflight does with a layout default that differs between source and target (it reads
  both, `copy/preflight.ts:134, 258, 299`; I did not follow the refusal in this look).
- N8 beyond reading: no case was written for two runs of one tenant's month.
- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/KPI_LOG.md` and `autobuild/kpi.json` of the two commits.

# After the readings

The first readings of both parts are `TS6DS14a.review.md` (CHANGES NEEDED, repaired) and `TS6DS14b.review.md` (APPROVED). The conditions of this last look were met on a60780c5d7:

- the named cases green: whole suite 178,314 tests, K1 0 leaks, the move at 1,000,000 records (`TS6DS14.md`, "The joined tree"); the slow lifecycle suites on 8b02ea7f9e (`TS6D-merge-main-9.md`);
- the named red runs red: the take-over of a deletion at its line, the second question of the drop of a month, a late row handed on twice;
- N2 and N3 repaired; SHOULD 2 withdrawn by the reviewer; SHOULD 1 settled by the new readings; N1 answered; N4, N5, N8 left as they are; N6 and N7 follow with the merge of main 20ffb91152.

Verify: exit 0
