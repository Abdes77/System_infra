# TIMPS2 (undo of an import): hand-over, 30 December 2026, 20:25 UTC

Branch `claude/final-build-timps2`. Main 4695771d6c is merged. The run rests until Tuesday 5 January, 21:03 UTC, when chain D's chain session wakes it with main's newest id.

**Closed:** S01, S02 (both reviewed).

**Half built:** S02b (the mark of an undo's own write; migration 4007). Its first whole run was red on one test, by its own fault: the query in `mark.ts` used the name `owner_id`, which `packages/records/test/owner/callers.test.ts` keeps for the owner of a record. The second attempt renamed it; its whole run was started at about 20:20 UTC.
- If `git log` has a commit "TIMPS2S02b: The mark of an undo's own write…", the gate has passed.
- If not, look at `.tmp/timps2/` for the result of the run. In a fresh checkout the work is in `autobuild/handoff/TIMPS2S02b-work.patch`: `git apply` it once, start the whole run (`setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S02b`), then the gate.

**Owed, in this order**
1. The gate of S02b, if it has not passed, and its independent review: Tuesday's first work.
2. Main merged between two steps, the test counts compared, one whole run.
3. `node autobuild/ab.mjs resume`, then `next`: S03, S04, S05, S05b, S06, S07, then the closing by CHAIN.md.

**Remember**
- Before every gate compare the test counts: `node tools/test/count.mjs --compare tools/test/count-baseline.json <report>`. Every lost title must be a rename of main in a file this branch did not change; only then write the baseline again.
- Merge main only between two steps, with the run paused (`ab.mjs pause` before the last gate of a step), never by putting `state.json` back.
- For S03 and S04 (from S02's review): ids go to `isPointedAt` and `liveAmong` as the database writes them, in lower case. A badly written id answers "nothing points at it".
- S03: at the end of an undo TIMPC reads `undone_by_run_id` (a run that is `done`) and its `counts.undo.kept`; the undo does not clear `batch_import_id`. TIMPS clears it when a load is settled (its S10b).
- S05: `intake.undo.start` clears the project's old preview when it starts (its brief says so).
- S06 writes the line in `autobuild/FABLE_OWED.md`; S07 names the owed undo screen.
- Delete the patch file and this note when the track closes.
