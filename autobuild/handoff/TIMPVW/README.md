# TIMPVW: where the track rests (30 December 2026)

S01 is closed: whole run on de801fec1, exit 0, 162,240 tests passed (a first run was red on F-03-rate-limit alone, repaired in main since).
S02 is built and committed (d92af5fbd), its gate passed. It is **not reviewed**, and no whole run has seen it.

To go on, when the chain session wakes the track:

1. `node autobuild/ab.mjs resume`, then `next`: the review of S02 (opus, high). It was issued and never started, so start it. Then the gate.
2. The gate issues S03 at once, and a plan cannot be changed while a step is issued. So run `node autobuild/ab.mjs pause "main and the plan's corrections"` first, right
   before that gate, and look at its answer: only when S03 is not issued merge `origin/main`, apply `plan-edits.patch` and run `replan`. If it is issued, build S03 first and try
   again after it.
3. `plan-edits.patch` joins group A to B (one whole run for S01, S02, S03, S05, S05c), says the one place of S05's wiring and holds S06a to S06c to order 507.
   S05 must not start without it.

This folder goes when the patch is in.
