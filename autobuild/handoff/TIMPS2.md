# TIMPS2 (undo of an import): hand-over, 30 December 2026, 18:35 UTC

Branch `claude/final-build-timps2`. Main 4695771d6c is merged. The run rests until Tuesday 5 January, 21:03 UTC, or until chain D's chain session wakes it.

**Done:** S01, S02 (both reviewed). S02b is built; its whole run was started at about 18:30 UTC.

**Where S02b stands:** see `git log`. If a commit "TIMPS2S02b: The mark of an undo's own write…" is there, the gate has passed and the review is next. If not, the work is in `autobuild/handoff/TIMPS2S02b-work.patch`: in a fresh checkout run `git apply autobuild/handoff/TIMPS2S02b-work.patch` once, then the whole run (`setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S02b`), then the gate.

**Next:** `node autobuild/ab.mjs resume`, then `next`. Order: review of S02b, S03, S04, S05, S05b, S06, S07, then the closing by CHAIN.md.

**Remember**
- Before every gate compare the test counts: `node tools/test/count.mjs --compare tools/test/count-baseline.json <report>`. Every lost title must be a rename of main in a file this branch did not change; only then write the baseline again.
- Merge main only between two steps, with the run paused (`ab.mjs pause` before the last gate of a step), never by putting `state.json` back.
- For S03 and S04 (from S02's review): ids go to `isPointedAt` and `liveAmong` as the database writes them, in lower case. A badly written id answers "nothing points at it".
- S05: `intake.undo.start` clears the project's old preview when it starts (its brief says so).
- S06 writes the line in `autobuild/FABLE_OWED.md`; S07 names the owed undo screen.
- Delete the patch file and this note when the track closes.
