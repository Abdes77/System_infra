# Track TIMPVN (reading from Notion): hand-over

Kept by the track session; state on 25 December 2026, 02:15 UTC. Truth for the loop is `autobuild/state.json`.

- **Branch** `claude/final-build-timpvn`. No pull request yet. Nothing online, nothing bought, no call to Notion's API.
- **Done and reviewed:** TIMPVNS01, 02, 03 (one full verify: exit 0 in 3900 s, 97,016 tests), 04, 05, 02b. 12 steps in all; TIMPVNS02b and 06b were added on 25 December (reasons: `autobuild/PLAN_REVIEW.md`).
- **Full runs of the track session:** on the commit of TIMPVNS02b (3d934c1e2), for 02, 04, 05 and 02b: running since 03:00 UTC, no result yet. Next: one for 06 and 06b.
- **In work:** TIMPVNS06 (builder). Order after it: 06b, 07 (full verify), 08, 09 (full verify), 10.
- **Next command:** `node autobuild/ab.mjs status`, then `node autobuild/ab.mjs gate --wait 540` if the step's report is there, else `node autobuild/ab.mjs next` and start the agent it prints. Briefs change only while the run is paused: `pause "<why>"` before the gate that closes a step, edit, `validate`, `replan`, `resume`, `next`.
- **Readings beside the builder:** those of steps 3 and 4 and the simulations of 06b and 07 are done and stand in the briefs.
- **To report to chain F at the end** (shared code, not this track's): run.ts:337-341 drops the detail of a 429 (`Retry-After`); run.ts:206 has no line for `secret_unknown`, so a token removed during a run ends `refused`, not `signed_out`; pipedrive.ts names no `cleanSecrets`, so a token given back in a JSON escape passes; a connection test says ok for any 2xx.
- **At the end:** CHAIN.md step 6 with the differences of CHAIN_F.md; the live test stays locked until docs/HUMAN_TODO.md TIMPVN-1 (Notion's developer terms) is ticked.
