STATUS: BLOCKED

# TSI0S08 · Licences and acceptance

Written by the orchestrator, not by a builder. The readings were taken in attempt 1 (KSI1 met, KSI2 missed in 105 of 484 cells, as `misses.json` lists). What cannot pass is the gate's `pnpm verify`: its limit is 1,000 s and this container needs longer with every test passing.

- Gate of attempt 1: stopped at 1,000 s, no failing test; its test phase ran on to its end by itself: 63,233 passed, 0 failed, 48 skipped, 1,201 s.
- Full `pnpm verify` afterwards, alone on the machine, to its end: `Verify: exit 0 in 1185 s` (1,599 files passed, 26 skipped; 63,233 tests passed, 48 skipped).

Wanted: a replan as in track T12G (`autobuild/COORDINATION.md` section 7, `autobuild/CHAIN_C.md` differences 5 and 8). No limit raised, no test changed.
