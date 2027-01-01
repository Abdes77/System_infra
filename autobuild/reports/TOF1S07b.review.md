Changes needed.

# TOF1S07b: independent review

Review by a reviewer who did not see the work, of `git diff 70ce66c4..HEAD -- . ':!autobuild'` at head `270a30ed0d`, against `autobuild/steps/TOF1S07b.md` and `docs/design/part-42.md` 4.2, 4.4 and 7. The builder's report did not exist; that is known and not a finding. Three findings are MUST. Where a finding concerns how far the limit holds, its proof was given to the coordinator and is not written here.

## Findings

### 1. MUST: a repeated booking command gives its time back although the booking exists

`packages/server/src/schedule/book.ts:213` (`finish`), with `isRefusal` at line 108.

`finish` asks for room before it creates, also when it finishes an earlier command. A booking whose record was saved and whose hold was not yet confirmed (the process stopped between the two) took the last place itself. The same command again is refused, and the refusal releases the hold.

- Before this step: the create answered the repeat, and the hold was confirmed.
- Now, run here at 499 of 500: the repeat answers `QUOTA_EXCEEDED`, the hold goes from `held` to `cancelled`, the record stays `confirmed`.
- Effect: the member is told that nothing was booked while the calendar shows a meeting. Its time is no longer held, and the hold is what refuses an overlap for a member who may not read that booking. The sweep does not repair it: it confirms `held` holds only.

Smallest repair: as `workflows/steps/createRecord.ts` does, when the limit refuses, look in `tenant.command_log` for the command, and go on when it was committed. A parameter `commandId` of `askForRecords` would serve this site and finding 4. Add a test that stops between the two writes at the limit.

### 2. MUST: a received message whose record is saved is not finished at the limit

`packages/server/src/inbox/ingest.ts:238`, and `packages/server/src/inbox/sweep.ts:316`.

The first question for room stands before the job knows what is already there. A run that saved the message as the last record that fits and stopped before its last step is run again, finds no room, and returns as done.

- Run here (limit 500, a new sender at 497, the run stopped after step 3): all three records exist, the repeat ends without an error, the row stays `staged`. With one more place the same call stores it.
- Effect: the message is no record too many, yet nobody is notified, it is not counted as unread, and the assistant does not answer it. The sweep starts the job again only when three places are free, which may be never.

This is against the brief's rule that what was made already is not refused, and against the head of the file ("a run cut off anywhere is finished by a retry").

Smallest repair: drop the early question when the message's record exists (the count of what is missing, further down, is right), and let the sweep also start rows whose record exists. Add a test for both.

### 3. MUST: the stated bound is not the one that holds for imports

`packages/server/src/limits/quota.ts:334-336`, the second line of TOF1S07b in `docs/DECISIONS.md` ("may end a few above the limit"), `packages/server/src/procedures/csv.ts:498` and `packages/server/src/import-schedules/fire.ts:242`.

Both sentences give a bound that is right for single creates. For started and planned imports it is not, and `exact-count.test.ts` holds it for single creates only. Proved by a run here. The case, its numbers and the smallest repair are with the coordinator and are not written in this public file. After the repair both sentences are corrected and a test holds the bound for imports too.

### 4. SHOULD: a repeated `records.create` is refused when it made the last record

`packages/server/src/middleware/gate.ts:89`, `api-keys/stage.ts:271`, `portal/data.ts:109`.

A client that lost the answer sends the same `commandId` again. Run here at 499 of 500: the first call is 200, the same command again 402, and 500 records are there. Before this step the measure was older than the record, so the repeat normally passed. The client takes `QUOTA_EXCEEDED` for "the server did nothing" (`packages/runtime/src/data/live/attempts.ts`), and the offline queue keeps the command waiting (`offline/classify.ts`), though it was carried out.

Smallest repair: on a refusal of `records.count`, look for the command in `tenant.command_log` before answering 402, at least for `records.create`.

### 5. SHOULD: the reply job asks the model before it asks for room

`packages/server/src/inbox/outbound.ts:279`, reached from `inbox/ai/reply/commit.ts:238` and `inbox/handoff/opt-out.ts:186`.

When the received message took the last place, the turn runs, the model answers, and then the reply is refused as an error. The run is repeated by the queue (default 2 repeats), each time with a model call that is paid and counted, before a person is told. It ends, so it is no endless loop. The confirmation of a stop word fails in the same way, without a model. By reading, not run.

Smallest repair: ask `roomForRecords` before the model call and hand over at once when there is none; treat `isRecordsFull` in `answerOptOut` as done.

### 6. SHOULD: the reason against a lock per company is not the whole truth

`docs/DECISIONS.md`, second line of TOF1S07b. The reason says a lock would need a second connection, held over the count and the write, for every create. That is so where the question stands today. The record store also has `beforeWrite` (`packages/records/src/contract.ts:692`), which runs first in the write's own transaction: a lock and a count there need no second connection, and only where a small limit refuses.

The brief leaves the lock to a measurement, and the design accepts a stated bound, so leaving it out is allowed. The line should say what it is: a choice, with the bound that holds after finding 3, not an impossibility. It gives no reading of such a lock, and should say that none was taken.

### 7. SHOULD: two new behaviours have no test

- `inbox/sweep.ts:316`: no test shows that the sweep starts nothing while there is no room and starts the waiting rows once there is. `test/offers/kinds.test.ts` has the same pair for the kinds and can be followed.
- `schedule/booking-callers.ts:391`: no test shows that a lead or visitor is answered `schedule_unavailable` without a number. The code is right by reading.

### 8. NOTE

- `inbox/sweep.ts:316` wants three free places although most messages need one. With one or two places free, new messages are filed as they arrive while older ones wait. Safe, but the order is lost; `docs/DECISIONS.md` says "until there is room for all it becomes", which is less than the sweep asks.
- `limits/record-room.ts:10` keeps the limits in a reader of its own for up to 30 seconds. After a payment the inbox and the schedule follow up to 30 seconds later, as other parts do. `small-plan.test.ts` makes a new app for every request, so its "at the next request" is shown for a fresh process only.
- `tools/checks/quota-count.mjs` does not see a call through another name (`import { quotaRefusal as ask }`) and, by the brief, looks for creates in two folders only. No such call exists today.
- `limits/quota.ts:9` and the comment of `ceilingRefusal` still say that only `enforce` refuses; `checkQuota`'s comment too. `reached` says it rightly.

## Checked and found right

- **Every create in `packages/server/src`**, searched by `.create(` and by what writes record rows: `records.create` (gate, API key), the direct import, the started and the planned import, the workflow step, the portal, the assistant's proposal, three in the received-message job, one for outgoing messages, two in the schedule. Each asks. There is no procedure that restores a deleted record, and the staff server creates none.
- **The number is the measure's.** `countLiveUpTo` and `usage-sweep.ts` take the types of the published configuration, leave out deleted rows, include typed tables and lines of documents, and leave out types that are gone. No access rule on either side. The package's test compares the two on the same data.
- **Cost.** In `observe`, above 5,000, without a limit and for another quota nothing is counted. The count is one statement with a bound in each part and over all, in a short read of its own before the write, so no connection is held longer. The published configuration is kept per version.
- **The mode stays.** `limitsMode`, `limits/rate.ts`, the front door, the cap on database work and `inlineLimit` are unchanged and do not read the switch. Only `reached`, the choice of the number and the usage page use `amountsHold`.
- **What a refusal leaves behind.** An outgoing message is refused before its row, a new Calendly booking before its hold, a booking releases its hold (but finding 1). A received message may leave its identity and thread rows; the next run uses them.
- **Outsiders.** The portal's refusal has no data. A lead, a visitor and the booking assistant get a general code. A Calendly delivery that is refused is answered as a general server error, without the limit's data.
- **Loops.** The received-message job returns and is not repeated; the sweep starts nothing while there is no room. Calendly repeats by itself for a day.
- **Companies on `limits.enforce`.** They get the exact number and the new questions of the inbox and the schedule. `docs/DECISIONS.md` says so.
- **Changed tests.** Those that raised their limit above 5,000 raised the measured number with it and still assert the same status, code, `used` and `limit`, and the free side where they had one. Their subject is the measured path, which now begins there; the small path has `exact-count.test.ts`. `import-schedules/fire.test.ts` now counts from the records there are and proves the same two cases. `limits-zero.test.ts` leaves out the new switch, which is no amount. None asserts less.
- **The KPI tool.** KOF1 runs the two companies alternately through the real app, changes which is first, takes 1,000 calls of each after a warm-up, and reads the kinds of 1,000 different companies among 5,000. KOF2 times the function the sites use, configuration included, at 5,000 records with limit 5,001, and its 50 creates go through the app. A missing sample, another answer than 200 or 402, or a wrong count breaks the reading. It works in a database of its own and drops it. KOF2's bound is that of single creates, not of imports (finding 3).
- **Names and texts.** The label, the staff app's list of switches and `docs/HOWTO.md` follow the brief. No branch in code names an offer.

## Run here

- `pnpm test` of one scratch file with four cases (findings 1 to 4), since deleted: the results of 1, 2 and 4 are as written above, that of 3 is with the coordinator.
- `pnpm test tools/checks/test/quota-count.test.ts tools/kpi/test/plans.test.ts`: 2 files, 34 tests, passed.
- `node tools/checks/quota-count.mjs`: ok, 8 questions and 4 creates.
- Not run: the other suites, `pnpm verify`, `tools/checks/selftest.mjs` and the KPIs, as asked.
