# TPO12: hand-over

Written 2026-12-25, 02:35 UTC. The run itself is in `autobuild/state.json`; this holds what that file does not say.

- **Done and reviewed (5 of 12):** TPO12S01, S01b, S02, S02b, S02c. Full verify exit 0 on record for S01, S01b, S02 (`autobuild/reports/*.verify.md`).
- Full verify of S02b: exit 0, on record.
- **In work:** TPO12S03 (see `state.json`). TPO12S02c is closed; its full verify began at 02:40 UTC on `40de60ba5`.
- **Owed after it:** the full verify of S02c, before the gate of S03.
- **Merged of TPO9:** its reviewed head `ec29d6a12` (S09c). TPO9 must be in `main` before this track closes.
- **Next command:** `node autobuild/ab.mjs start`; before each gate `node autobuild/steps/tpo12-checks.mjs verified <step before>`.
- **Check-in of this session:** `trig_01QNN7TUn2juyvE9Nr8HRwtM`, to be deleted when the track is merged.
