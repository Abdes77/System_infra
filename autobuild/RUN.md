# TAS3: parked on 23 December 2026 (order 53, chain A)

- Done and reviewed: TAS3S01, S02, S03a, S03b, S04 (5 of 11).
- In progress: TAS3S05, attempt 2 of 3. Its work is not committed as code: it is
  `autobuild/failed/TAS3S05-parked.patch`, against commit 77ac70f36.
  - Attempt 1 reported done, with a full verify of exit 0 in 1771 s. Its gate failed only because
    `pnpm kpi:k1 --gate` passed its 240 s limit; no leak was reported.
  - Attempt 2 was stopped during its full verify, before its report. What it changed since attempt 1
    has no completed verify and no review.
- To go on: `node autobuild/ab.mjs takeover` if this is another session. If the patch's files are not in the
  working tree, run `git apply autobuild/failed/TAS3S05-parked.patch`. Delete the patch, then
  `node autobuild/ab.mjs resume` and `next`: the builder of TAS3S05 finishes, verifies and reports.
- Before every K1 run (gates of S05, S08, S09): the local test database grows with each verify and K1
  then goes over 240 s (it was 509 MB, 125 MB after cleaning). Run
  `sudo -u postgres vacuumdb --full --analyze erp_test` with nothing else running.
- Check-in: trig_016aN2F9ndvW7GfLZcbcxY1W, switched off; switch it on again.
- S08's review: Fable only as `autobuild/SPEC.md` says, otherwise a line in `autobuild/FABLE_OWED.md`.
- For S08: a WAV with 800 small compressed tags takes about 270 MB for 2 s (TAS3S03a review).
- Delete this file when the track goes on.
