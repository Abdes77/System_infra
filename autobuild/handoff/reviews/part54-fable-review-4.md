# Part 54 (workshop): fourth and last reading of "erasure with restore", head `783b55c71`

Read in a detached worktree of `783b55c718e9a95e8807cd5863477457aebb7596` (removed afterwards). Nothing in the repository was changed, nothing pushed, nothing run but `git` reads and text searches. "Design" is `docs/design/part-54.md`; line numbers are of `783b55c71`. "Checked" means read in that tree's code. Everything else is reasoned from the text; no code exists for this design, so no finding was run.

Read: the third reading whole; `git diff e4286670b 783b55c71 -- docs/design/part-54.md` and `git diff 07336946f 783b55c71` whole; design 4 (table), 4.5, 4.6, 5.2, 5.4 (A12-54-2, A50-54-4), 6.11, KWRK15; TWRK1's spec lines 48, 71, 88, 102, 124, 125, 143 to 145; the hand-over and round 7 of `docs/design/part-54-review.md`.

## Verdict: (B)

**Lands whole after six paste-ready sentence repairs** (section 3). Three are MUSTs: one sentence that empties another customer's records, and two sentences that collide with a neighbour. Three are completeness: the list of what is not guaranteed, part 50's contract, one test. None touches the principle. None needs a new table, column, clock, job, mark or lock. All six old texts occur exactly once in their file (searched).

Why not (A): the second pass finds its records by "an order that has a row". After a second erasure of the same person this empties what another customer's people wrote on an order that was once the person's (M1). That is outside the "not guaranteed" list and deletes files.

Why not (C): the principle can be stated in six sentences, every case of the walk follows from it, and the four departures made it simpler, not more clock-bound (section 2, v). The three MUSTs are word repairs in single sentences.

## 1. The principle, as the text now has it

1. Every emptying is remembered in a table no restore rewinds: a row per person with the time their erasure began and the own fields ever emptied for them; a row per record with the time the erasure or second pass that emptied it began, and no time when a replay first emptied it.
2. One core does every emptying, for an erasure, for its second pass and for a replay; an erasure or pass and a swap of one company never overlap (one advisory lock, shared against whole).
3. Inside every swap the replay calls that core for every person and for every record whose remembered time is later than the restore point less one minute, and writes no time itself; so a restore empties again only what a real erasure emptied, plus what hangs on those persons at the point.
4. The minute is the longest time from the begin of a transaction to its commit; the same minute bounds the second pass, which two minutes after an erasure empties what was created up to a minute after the erasure began and has no row.
5. History and audit are not ours: we give `privacy/` records and fields, it blanks every row of them whatever its time, and makes its whole list pending again in every swap.
6. The price is over-erasure in named windows, never text that survives; the windows are listed.

Invariant behind sentences 1 and 3, which the text does not spell out but which holds: for every row with a time, the emptied state is in every snapshot from that time plus one minute on; a row without a time was emptied only inside a swap, and in every other timeline the record is either found by its link or is not the person's.

## 2. The walk

### (i) Erasure at T, second pass at T2 = T+2 min, restore to P

| P | Personal text survives or returns? | Staff text lost beyond the list? | Fails, deadlocks, loops? |
| --- | --- | --- | --- |
| P < T | No. The person's row is later than P less a minute: the core for the person in the restored world, plus every row later than that. A record that does not exist at P is a no-op | No: "somebody else's at the point but emptied since" is listed | No |
| T < P < T+1 min | No. Same as above; whether the erasure had committed at P does not matter | Listed (under a minute) | No |
| T+1 min ≤ P < T2+1 min | No. The erasure is inside the snapshot (commit at most 50 s after begin; checked: the limit is per transaction, `tenant-db.ts` 76 to 118). What the pass emptied has a row with the pass's time, later than P less a minute, and is emptied again. If the pass had not run yet, its job is not set aside (its outbox row is older than P; checked: `swap.ts` 242 to 260 sets aside only rows created after the point) and runs in the restored world | Text between T and P on records the pass touched. Listed up to the pass; the minute after the pass is missing in the words (paste 4) | No |
| P ≥ T2+1 min | Nothing is replayed; everything is in the snapshot | None | No |

One path of probability near zero stays, and belongs under "an order once linked … is left": an order created in flight, unlinked from the person before the pass ran, and a restore point in the one minute between T+1 min and the pass. Not a MUST.

### (ii) Restore to P, again to P, undo, new erasure

- Second restore to the same P: the person's time has not changed, so the same call; rows keep their times, rows a replay added have none; part 50's core is called for every order emptied (d), so the checklist is emptied again. The version is P's version plus 1,048,576 both times; a client that holds it holds the emptied record. No text returns.
- Undo: the point is the second before the swap began (checked: `swap.ts` 335). The person's time and the rows of T and T2 are not later than that less a minute, rows without a time never are: nothing is emptied, the text of 10:10 stands (the test of S14b passes; the third reading's E3 is gone). The pass a replay queued is set aside by the undo's swap (its outbox row is later than the undo point), so it never runs in the undone world.
- New erasure after any of these: sets the person's time anew and renews the rows of what hangs on them now. A later undo then empties what staff wrote in between: listed.
- No loop: a replay is finite; a pass calls the core only for records without a row and so ends. No failure but the swap's time limit, which is real and correctly described: checked, `swap.ts` 31 to 33 and 467, the run waits in `needs_command` and `resume` sets no limit.

### (iii) An order linked only after P; an order unlinked after the erasure

- Linked between P and T: found by its row; emptied although it is somebody else's at P. Listed. The same record at every restore, no growth, because a replay writes no time.
- Linked after T: never emptied, never replayed. Right.
- Unlinked after the erasure and now somebody else's: no replay touches it unless P is before T (then it is the person's at P). **But the second pass of a later erasure of the same person does: M1.**

### (iv) Late job, open form, offline queue

- Open form or phone on an emptied record: refused. Checked: a save behind the stored version merges only with complete history (`merge.ts` 59 to 75), the core writes none; across a swap the step of 1,048,576 is far outside the merge window of 50 (`merge.ts` 9).
- Open edit form of a comment: refused, because the comment is marked deleted. Checked: `comments/store.ts` 606 and 617.
- Record or comment created while the erasure ran: emptied by the pass, also when changed again before it (creation time is the transaction's `now()`; checked: `write.ts` 304 with `computed.ts` 480, `0720_comments.sql` 13). 50 s plus 50 s is under the two minutes.
- PDF job: stores nothing where a row stands, and the pass releases files once more. Holds.
- **Not caught, and inherent:** a new order or comment sent later than T+1 min from a form opened before T, a creation queued on a phone, a job or workflow step that carries the old text in its payload and writes it afterwards. The list's last point ("text typed again … beyond the refused save") covers it only loosely: a new record has no save to refuse. SHOULD 2.

### (v) The four departures

| Departure | Clock rule or "which writer" back? | Over-erasure that grows? |
| --- | --- | --- |
| (a) the pass writes its own `now()`, on record rows | No. It makes the rule uniform: a row's time is the begin of the transaction that emptied it, whoever that was. The nine points' "both the erasure's `now()`" was the cause of the fresh reviewer's M1. Two values remain and each has one writer: the person's time (the erasure) and a record's time (erasure or pass) | No |
| (b) the replay takes a record later than P when its person is not | No. It is the principle said without exception: "everything emptied after the point less a minute". The replay reads one column the same way for every row | No: rows a replay adds have no time and are never replayed by row |
| (c) the pass goes by creation, not later than the erasure's time plus a minute | A bound, not a writer rule. "Created" stands in for "was in flight", and is loose in one direction: an older record that is linked to the person, or hung on one of their orders, before the pass ran is emptied whole. By the table of 4.5 it is then the person's, so this is no MUST, but the list does not name it (paste 4) | Not with restores: a pass after a replay finds only what came to hang on the person in the two minutes after the swap. **It does grow through the words "an order that has a row": M1** |
| (d) part 50's core for every order the replay empties | No clock at all | No. It needs part 50's core to be harmless when called again; the wording does not ask for that (paste 5) |

### (vi) Collisions between sentences, and with the tests

**M1. The second pass empties another customer's records (4.5, line 218).** "…the core for what hangs on the person now, **or on an order that has a row**, and has no row itself; comments on **their records**". Rows are never removed. Order X is emptied for A at T; later it becomes B's (the customer or the contact is changed), and B's people write estimates, reports, notes of slots and time, comments. A is erased again at T'' ("erased twice" is a test of S14a; the old text said "erasing the same person again is allowed"). The erasure itself leaves X alone, rightly. Its pass takes every record on X that has no row and was created not later than T'' plus a minute: all of B's. Files of estimates and reports are deleted. The same after a restore that was undone, for an order the replay found by its link and the undo gave back to somebody else (its row has no time, but it "has a row"). Not on the list. The nine points said "on their orders"; the rewrite changed the words. Repair: go by the link now, as the core and the replay do (paste 3).

**M2. "A second pass writes rows `record` only" against "it adds them to `fields`" (lines 205 and 212).** `fields` is a column of the person's row. This is the third reading's E1 again, in the pass instead of the replay: built by line 205, an id first met by the pass is not remembered and its history is never listed; built by line 212, the person's row is written. The sentence means the time. Paste 1.

**M3. "The core for" a list of records, where the core is defined by person (lines 216 and 218).** The core's set is "the orders that hang on the person now and the records in `also`". Only a replay "may leave `person` out". A pass that calls the core with its person empties all the person's orders again, with everything written in the two minutes, and gives every row the pass's time; then every restore to a point up to a minute after the pass empties them all once more. The next sentence ("it takes only what was created…") and one test show the intent, so a careful builder gets there, but the two sentences as written cannot both be built. This is the third reading's E8. Paste 2.

**Checked and found consistent:** every other test of S14a and S14b against the text (the undo case with its three times; "between the erasure and its second pass"; "rows keep their `at`"; "a comment written two minutes later stays"; "also at the second restore to the same point"; "harmless own fields stay"); the table row of 5404 against "What is stored"; 6.11 against 4.5 step 4 and 4.6; Q54.117 against 4.5 (it puts the refusals in the thin functions, the design in the core "as an erasure": the same behaviour); KWRK15 against the list.

## 3. The repairs, exact

| No. | Where | Old words | New words |
| --- | --- | --- | --- |
| 1 (M2) | design 4.5, "What is stored", line 205 | ``a second pass writes rows `record` only.`` | ``a second pass sets no person's `at`; like a replay it may add to `fields`.`` |
| 2 (M3) | design 4.5, "As an erasure", line 216 | ``(`person` may be left out by a replay: then the set is `also` alone, with the `fields` of the person each row names.)`` | ``(The set is `also` alone, without the person's other orders, whenever the second pass calls, and when a replay calls for a record whose person's row is not later; the `fields` are then those of the person the pass runs for or the row names.)`` |
| 3 (M1) | design 4.5, "The second pass", line 218 | ``the core for what hangs on the person now, or on an order that has a row, and has no row itself; comments on their records; and the release of files once more.`` | ``the core for what hangs on the person now, or on an order that hangs on them now, and has no row for them itself; the comments, not yet marked deleted, on the records that hang on the person now or on such an order; and the release of files once more.`` |
| 4 | design 4.6, "Too much can be emptied", line 243 | ``what staff wrote on these records between an erasure and a restore point less than a minute after it, or before its second pass has run (two minutes, more when it had to wait);`` | ``what staff wrote on these records between an erasure and a restore point less than a minute after it or after its second pass, or before that pass has run (two minutes, more when it had to wait); the whole of an older record that was linked to the person, or hung on one of their orders, before that pass has run;`` |
| 5 | design 5.4, A50-54-4, line 331 | ``and it does not throw for a subject without checklists.`` | ``and it does not throw for a subject without checklists. Called again for a subject it emptied before, it changes nothing and does not throw: the replay calls it for every order it empties, at every restore.`` |
| 6 | `autobuild/specs/TWRK1/SPEC.md`, TWRK1S14a, line 124 | ``a comment written two minutes later stays;`` | ``a comment written two minutes later stays; an order emptied for the person, then given to another customer, and the person erased again: what was written on it since stays;`` |

What repair 3 gives up, knowingly: a record created in flight on an order that is unlinked from the person before the pass runs. That is the listed case "an order once linked … is left".

Checked against each other and against the tests: repair 1 agrees with "it alone sets the person's `at`" and with "rows keep their `at`"; repair 2 agrees with the replay's sentence in 4.6 and with "an order always with everything that hangs on it now", which still holds for an order in `also`; repair 3 leaves the creation bound of the next sentence in force for records and comments alike, and agrees with "`at` is the `now()` of the … second pass that emptied the record or a comment on it"; repair 4 only adds to a list; repair 5 changes no form of the call; repair 6 is the test of repair 3.

## 4. Claims about existing code

| Claim | Found |
| --- | --- |
| The swap is one change as the admin role; hooks run inside it after the rows, the republished configuration and the set-aside of outbox rows; a throw rolls all back | `swap.ts` 1 to 33, 326 to 387 |
| The run's own lock, directly after which the new lock goes | `swap.ts` 340 to 342; `erp.restore` does not exist yet |
| The hook gets `tx` and the restore point | `replay.ts` 48 to 59 (`at: Date`) |
| `REPLAY_REQUIRED` | `replay.ts` 89: today only `erasures: 'privacy.erasures'`. An entry `redactions` must come with T12I's hook, not with TWRK1's table, or every restore is refused `replay_missing` (SHOULD 6) |
| A swap at its time limit stops at `needs_command` and is resumed | `swap.ts` 31 to 33, 420 to 423, 467; `resume` sets no limit, so a large replay ends |
| The undo point is the second before the swap began | `swap.ts` 335 |
| `computeStored` with `{ system: true }` never throws on `currency_mix` | `computed.ts` 497 to 500, 509 to 526, 554 to 556. Not exported from `packages/records/src/index.ts`; the spec says so (line 143) |
| Comments: an edit of a deleted comment is refused; a deleted comment is empty | `comments/store.ts` 606, 617, 651 |
| Search and index writers; "the index keeps entries of fields it no longer knows" | `search.ts` 98 to 127; `index-entries.ts` 100 to 103 ("a field that is no longer in the type is left alone while the record lives"); `record_unique_keys` exists (`tenant-tables.ts` 38) |
| `enqueueJob` with `runAt`, inside a transaction | `packages/jobs/src/enqueue.ts` 31 to 38: an outbox row through `writeEvent(tx, …)`, so it works in the swap's `tx`. `outbox` is `keep` (`tenant-tables.ts` 112) |
| Versions are an integer; cost of 1,048,576 | `int` (`0004_records.sql` 12 and 32, `0300_record_versions.sql` 8; the store casts `::int`). 2,147,483,647 / 1,048,576 = 2,047. No extra write: the rows are rewritten by the emptying anyway. The step does not add up over restores to the same point, since the restore rewinds first. Effects: the first save after it must name the exact version (window 50), and history shows a gap |
| Limits 5 s, 30 s, per transaction | `tenant-db.ts` 76, 94 to 118 |
| Workflow runs 400 days, steps 90 | `workflows-cleanup.ts` 27, 31; `workflow_runs` and `workflow_step_runs` are `restore` (`tenant-tables.ts` 80, 81) |

## 5. The two needs

**A12-54-2 (line 320).** One contract, no choice, replaces the earlier wordings by name. It agrees with 4.5 and 4.6 in every clause (the list, `redactLater`, "whatever its time", the lock's key, pending again in every swap, done when nothing is pending, "calls no registered eraser"). Buildable by a team that has not read part 54, with two things to carry as notes: `forId` is not said in words (the erased person: the subject's record id or the member's user id), and the operation must take a pending row `for update` before it blanks, or a `redactLater` that adds fields meanwhile is overwritten by "done". No MUST.

**A50-54-4 (line 331).** One contract. After departure (d) its reason ("a subject that is not on part 50's own list") no longer says how it is used; repair 5 adds the one clause the use needs. Its "until then" now means an audit row for every order emptied at every restore, and a replay hook has no way to write one within the rules (the swap's audit detail is the change's own; `replay.ts` 58): SHOULD 5.

## 6. SHOULD (notes for the builder; not to be patched now)

1. The core needs a mode (erasure, second pass, replay); the signature `erase(tx, person, also?)` does not show it.
2. The list's last point should also name text sent from a form opened before the erasure as a new order or comment, a creation queued on a phone, and a job that carries old text in its payload.
3. A record named in `also` that does not exist in the restored world is no error; say so beside "a type the schema does not have".
4. A record with a row never gets a PDF again, also when an undone restore gave its order back to another customer; staff make a new version. Worth one line in the runbook.
5. A50-54-4, "until then": one audit row with a number, and say who writes it.
6. `REPLAY_REQUIRED` gets `redactions` only together with T12I's hook.
7. A12-54-2: `forId` in words; the row locked before it is blanked.
8. The runbook's tool must set its transaction limit to 50 s and never to none: the minute rests on it.
9. Step 4 of the core does not say who calls part 50's eraser for an order at an erasure and at the pass (the table of 4.5 says "called for the order").
10. "The release of files once more" names no source of the file ids; presumably part 50's `releaseFiles` by holder.
11. A pass that calls the core queues another pass; it ends by itself. 6.11 says "after an erasure or a replay".
12. For a member, "future slots" in a replay: future as of when.

## 7. Not checked

T12I, T15D's typed tables, part 50's `eraseChecklists`, `releaseFiles` and `files/take.ts` as code (none is in the tree); part 50's and part 12's designs in this round; whether the snapshot's point and the database's `now()` share a clock closely enough for the ten seconds of margin (`neon.ts` not read); PostgreSQL's rule that a shared try lock is refused beside a waiting whole request (from the server's lock rules, not run); the member rows in detail; speed (2,000 orders in 30 s); design sections 6 to 20 beyond 6.11 and KWRK15; the specs TWRK2 to TWRK11. M1, M2 and M3 follow from the sentences as written; nothing was run.
