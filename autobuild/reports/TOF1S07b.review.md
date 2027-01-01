Changes needed.

# TOF1S07b: independent review

Review by a reviewer who did not see the work, against `autobuild/steps/TOF1S07b.md` and `docs/design/part-42.md` 4.2, 4.4 and 7. Two looks: the first at `git diff 70ce66c4..HEAD -- . ':!autobuild'` at head `270a30ed0d`, the second at the repairs, `git diff 270a30ed0d..HEAD -- . ':!autobuild'` at head `aa1a6f3ed0`. Changes in the working tree that were not committed are not part of it. Where a finding concerns how far the limit holds, its proof was given to the coordinator and is not written here.

## Where it stands after the second look

The seven findings of the first look are settled but for parts of 4 and 5. The repairs opened one MUST (A) and one SHOULD (B).

### A. MUST: the repair of finding 4 judges one door by another reading of the request than the one that is carried out

`packages/server/src/api-keys/stage.ts:139` (`sentCommandId`) and its use in `repeats`.

The stage reads the command id from the request by itself, before the handler reads the request in its own way. The two readings do not agree for every request the handler takes, so what the stage allowed is not always what is carried out. Proved by a run here; the case is with the coordinator.

`packages/server/src/middleware/rpc.ts:130` has the same form. No request was found there for which the two readings differ (one was tried and refused by the handler, the others excluded by reading), but it rests on how a library reads a body.

Smallest repair: judge by the input the handler parsed. When the limit refuses a `records.create`, the gate lets the refusal wait in the context, and the handler of `records.create` (`procedures/records.ts`) answers it unless `commandRan` says yes for its own `input.commandId`. That serves the member, the key and the assistant alike, as the portal does already. Add the case as a test.

### B. SHOULD: without room, the assistant hands over conversations it would have left alone

`packages/server/src/inbox/ai/reply/job.ts:163-169`.

The question for room stands before `decideTurn`, so it also decides turns that need no record: nothing to answer, and after hours with the setting to stay silent. Run here, after hours and silent:

- with room: nothing handled, no pause;
- without room: the message counts as handled and the assistant is paused for that conversation without an end, until a person releases it.

So one message at night in a full company takes the assistant out of that conversation also after the company has room again.

Smallest repair: ask in `decideTurn` after the two silent cases, before the after-hours text and the model call, and answer the same hand-over there. Add the silent case to the new test.

## The findings of the first look, judged again

1. **Repeated booking command: settled.** `finish` passes its command id; a booking that was saved is finished, its hold confirmed. The Calendly way passes the hold's own id. The new test stops between the two writes at the limit.
2. **Received message whose record is saved: settled.** The early question is skipped for such a message, and the sweep starts it while there is no room. The new test shows both, and that a message without a record still waits.
3. **The bound for imports: settled.** Under a limit that is counted exactly the job asks before each record it creates, and the import ends `failed` with `quota_exceeded`, first in the list of errors and so never cut from it. Rows written before stay, an update needs no room, and a row written by an earlier run is skipped before anything is asked. The two sentences are corrected, and a test holds it for imports that were taken together.
4. **Repeated `records.create`: the behaviour is right, the way at one door is not** (A). Portal, assistant, inbox and schedule take the id from the input that is carried out. An id used for anything else is refused by the store's claim (`key_reused`) and makes nothing; other procedures are not opened.
5. **Model call without room: settled for the model call, but B.** The confirmation of a stop word still repeats a finite number of times; left on purpose and accepted, as it costs no model call and the stop word itself holds.
6. **Reason against a lock: settled.** `docs/DECISIONS.md` now calls it a choice, says what a lock in the write's transaction would bring, and that no reading was taken.
7. **Missing tests: settled.** The sweep without and with room, and the general answer to a lead or visitor with its time given back.

The sweep still asks for three places; left on purpose and accepted.

## The new code beyond the findings

- **The reader of limits made at the first question** (`limits/record-room.ts`): right. Two first questions at once make one reader, as nothing waits between the test and the making. `setRecordRoomLimits(null)` gives a fresh one.
- **The count and the version in one transaction** (`limits/record-count.ts`): right. A kept list is used only when its version is the published one in the same transaction as the count, so a list of an older version is never counted with. Only a first reading, or the first after a publish, counts in a second transaction; a publish in just that moment is seen by the next question. Versions of a company only rise, also when a restore puts an older configuration back (`packages/server-admin/src/restore/swap.ts` writes it as a new version). Entries are by company, at most 1,000, the oldest put in goes first.
- **`countLiveUpTo` with a transaction**: right. The form for one table is bounded by its own part. Its tests were changed in the call only.
- **KOF2 after the change**: 4.834 ms of 5 allowed, 537 of at most 549. Inside the target, near its edge.

## NOTE

- `jobs/records-import.ts:410`: the question for room does not pass the row's command id, which the input of the create has. Should two runs of one import overlap, a row the other run has just written can end the import as full. By reading only, and narrow. `needImportRoom(tenantId, input.commandId)` with `commandRan` closes it.
- An import that ended full answers `created` 0 although rows were written, and the dialog shows neither that number nor the row it stopped at, while its text says that the rows before stay. The same holds for the older reasons; here it is the normal end of an import in a small plan, so a person has to find out by themselves what is missing.
- `inbox/sweep.ts:321` looks for saved messages among the 200 oldest waiting rows only. In a full company with more than 200 waiting, a saved one behind them waits for room.
- From the first look: the limits of the inbox, the schedule and now the import job are up to 30 seconds old; `quota-count.mjs` does not see a call through another name.

## Checked at the first look and found right

- **Every create in `packages/server/src`**, searched by `.create(` and by what writes record rows, asks `records.count`. There is no procedure that restores a deleted record, and the staff server creates none.
- **The number is the measure's.** Types of the published configuration, deleted rows left out, typed tables and lines of documents included, types that are gone left out, no access rule.
- **Cost.** In `observe`, above 5,000, without a limit and for another quota nothing is counted. The count is a short read of its own before the write; no connection is held longer.
- **The mode stays.** Rates, the front door, the cap on database work and `inlineLimit` are unchanged and do not read the switch.
- **Outsiders.** The portal's refusal has no data; a lead, a visitor and the booking assistant get a general code; a refused Calendly delivery is answered as a general server error.
- **Loops.** None without an end was found.
- **Companies on `limits.enforce`** get the exact number and the new questions; `docs/DECISIONS.md` says so.
- **Changed tests.** Those that raised their limit above 5,000 raised the measured number with it and still assert the same status, code, `used` and `limit`. None asserts less. At the second look the list of switches in `apps/admin/test/plans.test.tsx` has the new one added, which is right.
- **The KPI tool** measures what it says; at the second look only the name of the analysed table follows the layout.

## Run here

- First look: one scratch file with four cases (findings 1 to 4), since deleted; `quota-count.test.ts` and `plans.test.ts` of the tools, 34 tests, passed.
- Second look: one scratch file for A and one for B, since deleted, with the results above (the result of A is with the coordinator); `node tools/checks/quota-count.mjs`: ok, 9 questions and 4 creates.
- Not run: the suites the repairs changed or added, the other suites, `pnpm verify`, `tools/checks/selftest.mjs` and the KPIs.
