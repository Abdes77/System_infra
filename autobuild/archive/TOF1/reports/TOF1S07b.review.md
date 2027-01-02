No changes needed.

# TOF1S07b: independent review

Review by a reviewer who did not see the work, against `autobuild/steps/TOF1S07b.md` and `docs/design/part-42.md` 4.2, 4.4 and 7. Three looks: the first at `git diff 70ce66c4..HEAD -- . ':!autobuild'` at head `270a30ed0d`, the second at the repairs, `git diff 270a30ed0d..HEAD -- . ':!autobuild'` at head `aa1a6f3ed0`, the third at the repairs of A and B alone, commit `0b751f603d`. The two commits between (`2191ee86a6`, a test, and `2997dffb4c`, the ids of the KPIs) were not part of any look. Where a finding concerns how far the limit holds, its proof was given to the coordinator and is not written here.

## Where it stands after the third look

Nothing is open that has to change in this step. The seven findings of the first look and the two that the second look raised against the repairs are settled.

### A (MUST at the second look): settled

The repair of finding 4 judged a request at one door by another reading than the one that is carried out (`packages/server/src/api-keys/stage.ts`, and the same form in `packages/server/src/middleware/rpc.ts`).

Now a door that lets a create pass as a repeat puts the command's id on the handler's context (`RequestContext.repeats`), and `packages/server/src/procedures/records.ts` refuses a create whose own parsed `commandId` is another. Judged by reading:

- All three places that let a call pass this way (the gate for a member, the gate for the assistant, the API key stage) set `repeats` before they answer yes, on the very context the handler gets. There is no fourth; the portal, the inbox, the schedule and the import take the id from the input they carry out.
- Only `records.create` can pass this way, and its one handler for these doors asks before it reaches the store.
- With the same id in the parsed input the store claims it: the same command is answered, any other use is refused, and neither makes a record.

Run here: the case of the second look is refused and the number of records stays; the true repeat is answered with its record. The test of this step covers the handler's refusal with a context made by hand; the whole way through the door was run here and has no test of its own (NOTE).

### B (SHOULD at the second look): settled

The question for room stands in `decideTurn` (`packages/server/src/inbox/ai/reply/generate.ts:428`), after nothing to answer and after hours with silence, and before the after-hours text and the model call. The new test holds the silent case, and the earlier one the hand-over. Judged by reading, not run again.

## The findings of the first look, judged again

1. **Repeated booking command: settled.** `finish` passes its command id; a booking that was saved is finished, its hold confirmed. The Calendly way passes the hold's own id. The new test stops between the two writes at the limit.
2. **Received message whose record is saved: settled.** The early question is skipped for such a message, and the sweep starts it while there is no room. The new test shows both, and that a message without a record still waits.
3. **The bound for imports: settled.** Under a limit that is counted exactly the job asks before each record it creates, and the import ends `failed` with `quota_exceeded`, first in the list of errors and so never cut from it. Rows written before stay, an update needs no room, and a row written by an earlier run, or by another run at the same moment, needs none (`needImportRoom` takes the row's command id since the third look). The two sentences are corrected, and a test holds it for imports that were taken together.
4. **Repeated `records.create`: settled**, with A. Portal, assistant, inbox and schedule take the id from the input that is carried out. An id used for anything else is refused by the store's claim (`key_reused`) and makes nothing; other procedures are not opened.
5. **Model call without room: settled**, with B. The confirmation of a stop word still repeats a finite number of times; left on purpose and accepted, as it costs no model call and the stop word itself holds.
6. **Reason against a lock: settled.** `docs/DECISIONS.md` now calls it a choice, says what a lock in the write's transaction would bring, and that no reading was taken.
7. **Missing tests: settled.** The sweep without and with room, and the general answer to a lead or visitor with its time given back.

The sweep still asks for three places; left on purpose and accepted.

## The new code beyond the findings

- **The reader of limits made at the first question** (`limits/record-room.ts`): right. Two first questions at once make one reader, as nothing waits between the test and the making. `setRecordRoomLimits(null)` gives a fresh one.
- **The count and the version in one transaction** (`limits/record-count.ts`): right. A kept list is used only when its version is the published one in the same transaction as the count, so a list of an older version is never counted with. Only a first reading, or the first after a publish, counts in a second transaction; a publish in just that moment is seen by the next question. Versions of a company only rise, also when a restore puts an older configuration back (`packages/server-admin/src/restore/swap.ts` writes it as a new version). Entries are by company, at most 1,000, the oldest put in goes first.
- **`countLiveUpTo` with a transaction**: right. The form for one table is bounded by its own part. Its tests were changed in the call only.
- **KOF2 after the change**: 4.834 ms of 5 allowed, 537 of at most 549. Inside the target, near its edge.

## NOTE

Not repaired in this step; the builder's report names the first two.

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
- Second look: one scratch file for A and one for B, since deleted, with the results above (the case of A is with the coordinator); `node tools/checks/quota-count.mjs`: ok, 9 questions and 4 creates.
- Third look: one scratch file for A, since deleted: seven requests at the limit, the number of records the same after each.
- Not run: the suites the repairs changed or added, the other suites, `pnpm verify`, `tools/checks/selftest.mjs` and the KPIs.


## Added by the builder after the review

The long gate for TOF1S07a and TOF1S07b together, on `1903671be1`: 45,468 tests passed and one failed, `packages/db/test/platform/limits-zero.test.ts`, which did not know the switch `limits.enforce_quotas`. The switch was added to that test's list of switches after the last look; no reviewer has seen that change. The report has the numbers.
