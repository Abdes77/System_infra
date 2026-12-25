# Track TIMPVN (reading from Notion): hand-over

Kept by the track session; state on 25 December 2026, 02:15 UTC. Truth for the loop is `autobuild/state.json`.

- **Branch** `claude/final-build-timpvn`. No pull request yet. Nothing online, nothing bought, no call to Notion's API.
- **Done and reviewed:** TIMPVNS01, 02, 03 (one full verify: exit 0 in 3900 s, 97,016 tests), 04. 12 steps in all; TIMPVNS02b and 06b were added on 25 December (reasons: `autobuild/PLAN_REVIEW.md`).
- **In work:** TIMPVNS05 (builder). Order after it: 02b, 06, 06b, 07 (full verify), 08, 09 (full verify), 10.
- **Next command:** `node autobuild/ab.mjs status`, then `node autobuild/ab.mjs gate --wait 540` if the step's report is there, else `node autobuild/ab.mjs next` and start the agent it prints. Briefs change only while the run is paused: `pause "<why>"` before the gate that closes a step, edit, `validate`, `replan`, `resume`, `next`.
- **Readings beside the builder, running:** an attack on notion-cells.ts (repairs go to TIMPVNS07, which owns that file too, or to 02b), a simulation of the brief of 06b. Lost with the container if it stops: start them again.
- **To report to chain F at the end** (shared code, not this track's): run.ts:337-341 drops the detail of a 429 (`Retry-After`); run.ts:206 has no line for `secret_unknown`, so a token removed during a run ends `refused`, not `signed_out`; pipedrive.ts names no `cleanSecrets`, so a token given back in a JSON escape passes; a connection test says ok for any 2xx.
- **At the end:** CHAIN.md step 6 with the differences of CHAIN_F.md; the live test stays locked until docs/HUMAN_TODO.md TIMPVN-1 (Notion's developer terms) is ticked.
