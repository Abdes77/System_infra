# TPO12: hand-over

Written 2026-12-25, 10:15 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (12 of 14):** TPO12S01, S01b, S02, S02b, S02c, S03, S03b, S05, S06a, S06a2, S06b, S07. Full verify exit 0 on record for all but S07 (`autobuild/reports/*.verify.md`).
- **Full verify of S07** (`31e9c9e05`): began at 09:55 UTC; it is needed before the gate of S07b.
- **In work:** TPO12S07b (repairs from two second readings); then TPO12S08, documents and acceptance.
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **How each step goes:** the gate of the build; then the review and the full verify of the build commit in a clean worktree at the same time; a second, independent reading of each closed step, whose findings go into the next brief at a boundary (`pause` before the gate of the review, edit, commit, `replan`, `resume`).
- **Merged:** `main` at `8a8fd3a7b`; of TPO9 its reviewed head `ec29d6a12` (S09c). TPO9 (pull request 235) must be in `main` before this track closes.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
