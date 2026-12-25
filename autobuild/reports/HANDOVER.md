# TPO12: hand-over

Written 2026-12-25, 05:05 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (8 of 13):** TPO12S01, S01b, S02, S02b, S02c, S03, S03b, S05. Full verify exit 0 on record for all but S05 (`autobuild/reports/*.verify.md`).
- **Not run yet:** the full verify of S05 (`1ec3155ee`); it waits for the usage reset and is needed before the gate of S06a.
- **Open:** a second reading of S05 at `1ec3155ee` runs; without its findings, start it again.
- **In work:** TPO12S06a, the build (attempt 1).
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **How each step goes:** the gate of the build; then the review and the full verify of the build commit in a clean worktree at the same time; a second, independent reading of each closed step, whose findings go into the next brief at a boundary (`pause` before the gate of the review, edit, commit, `replan`, `resume`).
- **Merged of TPO9:** its reviewed head `ec29d6a12` (S09c). TPO9 must be in `main` before this track closes.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
