# TS7E: hand-over, 25 December 2026, 04:52 UTC

The account of chain F stops at its weekly limit. This says where the track is and what comes next.

## Done
- TS7B's reviewed head b0c04a8bf is merged in, reviewed (autobuild/reports/TS7E-merge-ts7b.md and .review.md): full `pnpm verify` exit 0, K1 0 leaks, K2 100 %.
- The plan (23 steps) is committed, the run is started (0 of 23 done). The check-in is trig_0122hnGUrDW5GUFXR9AauhZh.
- TS7ES01 is written, and saved in the commit that adds this file. That commit is NOT a closed step: its gate and its formal review (fable, high) have not run. The step's base stays the one in autobuild/state.json.

## Open for TS7ES01
- Its report autobuild/reports/TS7ES01.md with a full `pnpm verify` at exit 0 may be missing. packages/server/test/inbox/ai/kpi.test.ts (line 166) is a known unstable test: order 453 allows holding that one file from 66ed8d51b (claude/keeper-repairs-2-c), with a DECISIONS line, main's side at the next merge.
- Then `node autobuild/ab.mjs gate --wait 540`. If no builder runs and there is no report: `node autobuild/ab.mjs next` starts one, which finds the work in the tree.
- An independent reading of its code found nothing that must change (readings/s01-reading.md); its points are in the corrected brief of TS7ES02a.

## Between TS7ES01 and TS7ES02a, before the next build is started
1. Copy the corrected briefs in: `cp -r autobuild/handoff/TS7E/planfix/. autobuild/`, then `node autobuild/ab.mjs replan` (it validates). They hold the corrections of five readings (readings/), found after the plan was committed. If the review changed `region_mark_tenants()` or `region_usage_seen` in 3120, compare the brief of TS7ES02a first.
2. Acceptance limits (chain session, 25 December): test:replica 52, access-delegation 62 and logs:slow 30 stand below 1.5 times the slowest recorded runs (62.8, 48.1, 27.8 s): the lowest allowed are 95, 73, 42. Check the figures and correct them; pull request 220 lands first and uses room of test:replica, access-delegation, registry, hosting and api-keys:safety (order 676), and TS6B counts on logs:slow and workflow-permissions. What does not fit under the cap stands outside the core list with its own command and reading, said openly in the closing report.
3. Finding TS7E-F5 (readings/webhook-finding.md): written, its test has not been run. Chain D's TUI08 or chain F's repairs repair it, not this track.
4. Delete autobuild/handoff/TS7E/planfix once it is copied in.

## Rules that are easy to miss
- TS7E lands only after pull request 192 (TS7B, held until 29 December).
- F3 and F4 of this track are with the keeper: leave them alone.
- A full `pnpm verify` takes about 42 minutes here, alone.
