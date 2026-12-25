# TPO12: hand-over

Written 2026-12-25, 02:12 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (4 of 12):** TPO12S01, S01b, S02, S02b. Full verify exit 0 on record for S01, S01b, S02 (`autobuild/reports/*.verify.md`).
- **Open:** the full verify of S02b (`c767d1bd9`) began at 01:52 UTC; without `autobuild/reports/TPO12S02b.verify.md` it must be run again before the gate of S02c.
- **In work:** TPO12S02c, the build (attempt 1).
- **Owed after it:** the full verify of S02c, before the gate of S03.
- **Merged of TPO9:** its reviewed head `ec29d6a12` (S09c). TPO9 must be in `main` before this track closes.
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
