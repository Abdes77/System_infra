# TPREP1S04 review: Starting and reading

No fault found in the code of the step. Three gaps in its tests, all closed with new cases. Only two test files changed after the builder's full verify, and I did not repeat that verify; what I ran instead is below.

## Found and changed

1. **The proof of "an origin nobody used yet is written once by eight starts at once" held only by luck (moderate; no fault in the code behind it).** The eight calls do not always meet at the unique index. With the `on conflict` of `writeOrigin` pointed at the wrong index, the builder's case stayed green in 2 of 8 runs of the whole file (3 of 3 alone were red). The builder's report says this fault turns a test red; that is so only most of the time.
   - Added in `packages/server/test/checklists/start.test.ts`: "waits for the start that writes the origin first, and takes its template". It goes on only when a later start is really blocked by the first. With the same fault it was red in 5 of 5 runs. The builder's case stays as it was.
2. **Two questions `holdChecklist` asks again after its last lock had no test (moderate: they are part of the access rule, and the brief names the first).** They are: is the record still one of the checklist's subjects, and is the person still its filler. Either could be taken out and every test stayed green.
   - Added in `packages/server/test/checklists/can.test.ts`: "are asked again once the checklist is held: the record is off it, or another fills it in". Red without either question, each tried alone.
3. **A start on a record whose removal is under way had no test (minor).** The wait was tested for `holdChecklist` only; `startChecklist` uses `holdSubject`.
   - Added in `start.test.ts`: "starts nothing on a record whose removal is under way". Red without the hold.

## Commands I ran

- `node autobuild/steps/tprep1-checks.mjs report TPREP1S04`, before my changes: exit 0. It now exits 1 ("the code is not the one the full verify saw"), because of my two test files.
- `tprep1-checks.mjs both` with the builder's list of tests, with the cases of points 2 and 3: tests exit 0 in 215 s; typecheck, lint and check exit 0.
- `tprep1-checks.mjs both` on the final code with the four paths of "Done when": tests exit 0 in 153 s; typecheck, lint and check exit 0.
- `start.test.ts` and `can.test.ts` three more times on the final code: 65 of 65 each time.
- The faults I put in were taken out again; `git status` shows no changed source file.
- No whole verify (`TPREP1-common.md`, "For the reviewer"). `tools/test/count-baseline.json` does not hold the three new cases yet; the next step's full run writes them.

## Checked, no change

- **Who may read, change, fill in, start** (`access.ts`): the person's own store and `mayWrite` decide; inside a change both are asked on its own transaction, after the record is held; the order of locks is that of the common page. Unknown, foreign and unreadable give one answer; `FORBIDDEN` goes only to who may read. A holder and the filler count only with read.
- **Starting**: published versions only, also for an exact `versionId`; `not_offered` by id and by origin; a repeat before and after the template changed; a command whose checklist is gone; ids only in audit rows and events.
- **Reading**: a record one may not read is only counted, also in the assistant's grounds; people are names, never ids.
- **Contract, K1 and K2 inputs, assistant rows, catalog**: complete for the three procedures; the oracle imports nothing of the code.
- **The deviation on the company's language**: I searched too and found no stored setting that holds one.
- **The count baseline**: compared with the one before, 1,007 titles left their file; 995 are in the other of the two `procedures` files, and 12 are the renamed ranges of `cross-cutting.test.ts`. The 43 titles of `main` are still in it, as the report says.
- No frozen contract file and no path under "Do not change" was changed, by the step or by me. No copied file, no secret, no stub.

I added the line of this step to `autobuild/FABLE_OWED.md`, as the common page asks of the reviewer: the review on Fable is still owed.

## For later steps

- **`can.start` of a single checklist** means "on some record through which this one may be changed". For a checklist on two records it can be true while the record on the screen may only be read. A page of a record must use the `can.start` that `checklists.on` answers for the record itself (S09 and later).
- **Tests of calls "at once"**: let one call hold the lock and wait with `blockedBy` until another is blocked; `Promise.all` alone may miss the race.
