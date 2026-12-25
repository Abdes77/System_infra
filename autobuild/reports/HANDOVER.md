# TPO12: hand-over

Written 2026-12-25, 12:28 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (13 of 14):** TPO12S01, S01b, S02, S02b, S02c, S03, S03b, S05, S06a, S06a2, S06b, S07, S07b. Full verify exit 0 on record for all but S07b (`autobuild/reports/*.verify.md`).
- **Full verify of S07b** (`72b089aa7`): began at 12:06 UTC; it is needed before the gate of S08. S07 needed three runs (two red, one test each, not ours: `TPO12S07.verify.md`).
- **In work:** TPO12S08, documents and acceptance, with its own full verify; then the closing, for which TPO9 (pull request 235) must be in `main`. Merging it: `git merge -X no-renames`, for its run files were archived; keep its `autobuild/archive/TPO9` whole and our `autobuild/steps`.
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **How each step goes:** the gate of the build; then the review and the full verify of the build commit in a clean worktree at the same time; a second, independent reading of each closed step, whose findings go into the next brief at a boundary (`pause` before the gate of the review, edit, commit, `replan`, `resume`).
- **Merged:** `main` at `1a94b9df1`; of TPO9 its reviewed head `ec29d6a12` (S09c). TPO9 (pull request 235) must be in `main` before this track closes.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
