# TIMPS2 (undo of an import): hand-over, 30 December 2026, 22:15 UTC

Branch `claude/final-build-timps2`. Main 4695771d6c is merged. The run rests until Tuesday 5 January, 21:03 UTC, when chain D's chain session wakes it with main's newest id.

**Closed:** S01, S02 (both reviewed).

**Half built:** S02b (the mark of an undo's own write; migration 4007), open in attempt 2 of 4. Its gate was not started, so no attempt was lost since.
- First whole run: red on one test by its own fault: the query in `mark.ts` used the name `owner_id`, which `packages/records/test/owner/callers.test.ts` keeps for the owner of a record. Renamed.
- Second whole run (tree f174bf59, ended 22:05 UTC): 173,491 passed, 5 red, all in `apps/client/test/inbox-setup/routes.test.tsx`, which S02b does not touch. The first case ran out of the 1,000 ms that `vi.waitFor` gives by default (line 84; the whole case took 1.2 s in the run before). The four after it found the router still on `/`, 11 s each. Alone the file is green (10 of 10), and it was green in the run before. Not a fault of S02b. Not known: whether `unmount` of `harness.tsx`, which this track changed in f378b3b8a4, has a part in the four that followed.
- In a fresh checkout the work is in `autobuild/handoff/TIMPS2S02b-work.patch`: `git apply` it once. `autobuild/state.json` with the count of attempts is then the pushed one, which knows of no attempt.

**Owed, in this order** (`node autobuild/ab.mjs resume` first)
1. The whole run of S02b again on the same files (`setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S02b`), with the reason above in the report; compare the counts; the gate; then its independent review.
2. `routes.test.tsx`: tell the keeper or repair it between two steps (the first case waits 1,000 ms at most, and a failed case leaves the router in the middle of its way).
3. Main merged between two steps, the test counts compared, one whole run.
4. `next`: S03, S04, S05, S05b, S06, S07, then the closing by CHAIN.md.

**Remember**
- Before every gate compare the test counts: `node tools/test/count.mjs --compare tools/test/count-baseline.json <report>`. Every lost title must be a rename of main in a file this branch did not change; only then write the baseline again.
- Merge main only between two steps, with the run paused (`ab.mjs pause` before the last gate of a step), never by putting `state.json` back.
- For S03 and S04 (from S02's review): ids go to `isPointedAt` and `liveAmong` as the database writes them, in lower case. A badly written id answers "nothing points at it".
- S03: at the end of an undo TIMPC reads `undone_by_run_id` (a run that is `done`) and its `counts.undo.kept`; the undo does not clear `batch_import_id`. TIMPS clears it when a load is settled (its S10b).
- S05: `intake.undo.start` clears the project's old preview when it starts (its brief says so).
- S06 writes the line in `autobuild/FABLE_OWED.md`; S07 names the owed undo screen.
- Delete the patch file and this note when the track closes.
