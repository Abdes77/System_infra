# TPO12: hand-over

Written 2026-12-25, 03:32 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (6 of 13):** TPO12S01, S01b, S02, S02b, S02c, S03. Full verify exit 0 on record for S01, S01b, S02 (`autobuild/reports/*.verify.md`).
- Full verify of S02b and S02c: exit 0, on record.
- **In work:** TPO12S03b. The full verify of S03 began at 03:20 UTC on `732ed6538`; a second reading of S03 runs, its findings go into the brief of S03b.
- **Owed:** the full verify of S03, before the gate of S03b.
- **Merged of TPO9:** its reviewed head `ec29d6a12` (S09c). TPO9 must be in `main` before this track closes.
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
