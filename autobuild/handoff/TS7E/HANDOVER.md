# TS7E: hand-over, 25 December 2026, 04:52 UTC

The account of chain F stops at its weekly limit. This says where the track is and what comes next.

## Done
- TS7B's reviewed head b0c04a8bf is merged in, reviewed (autobuild/reports/TS7E-merge-ts7b.md and .review.md): full `pnpm verify` exit 0, K1 0 leaks, K2 100 %.
- The plan (23 steps) is committed, the run is started (0 of 23 done). The check-in is trig_0122hnGUrDW5GUFXR9AauhZh.
- TS7ES01 is written, and saved in the commit that adds this file. That commit is NOT a closed step: its gate and its formal review (fable, high) have not run. The step's base stays the one in autobuild/state.json.

## Open for TS7ES01
- The builder has reported (autobuild/reports/TS7ES01.md, STATUS: BLOCKED): all its own checks pass; one full verify ended with exit 1 on packages/server/test/inbox/ai/kpi.test.ts alone. After that run the keeper's reviewed repair of that file (66ed8d51b, order 453) was put in, with a DECISIONS line. No full verify has run since.
- Next: do NOT run the gate on that report (it would open a rescue). Start one builder (opus, high) with: "Finish step TS7ES01 (autobuild/steps/TS7ES01.md); its work is committed and its report says BLOCKED only for want of a full verify. Run one full `pnpm verify` with nothing beside it; if it exits 0, bring the report up to date (STATUS: DONE, the line `Verify: exit 0`, all runs told truly); if not, repair the cause." Then `node autobuild/ab.mjs gate --wait 540`, then the formal review (fable, high) the gate prints.
- For the reviewer and docs/THREAT_MODEL.md (TS7ES11): SQL run as `erp_client` or `erp_admin` can set `erp.region_quiet` and so leave no mark.
- An independent reading of its code found nothing that must change (readings/s01-reading.md); its points are in the corrected brief of TS7ES02a.

## Between TS7ES01 and TS7ES02a, before the next build is started
1. Copy the corrected briefs in: `cp -r autobuild/handoff/TS7E/planfix/. autobuild/`, then `node autobuild/ab.mjs replan` (it validates). They hold the corrections of five readings (readings/), found after the plan was committed. If the review changed `region_mark_tenants()` or `region_usage_seen` in 3120, compare the brief of TS7ES02a first.
2. Acceptance limits: not a change now, but before TS7ES12 and at the next merge of `main`. By the keeper's table (`git show b12938695:autobuild/reports/keeper-budget-table.md`) and order 676, five limits the merge lowered are under 1.5 times the slowest recorded run: test:replica 52 (62.8 s, needs 95), access-delegation 62 (48.1 s, 73), logs:slow 30 (27.8 s by the chain session, 42), records:index-plan 76 (60.1 s, 91), hosting 40 (28.6 s, 43); standby 120 has 89.5 s (a red run). Pull request 220 lands first with its own figures: take `main`'s for these suites at the merge, never the lower side, and put them into the brief of TS7ES12. What then does not fit under the cap stands outside the core list with its own command and reading, said openly in the closing report. The limits bite only in acceptance runs; `pnpm verify` checks the total alone.
3. Finding TS7E-F5 (readings/webhook-finding.md): written and proven by a run (red as predicted). Chain D's TUI08 or chain F's repairs repair it, not this track.
4. Delete autobuild/handoff/TS7E/planfix once it is copied in.

## Rules that are easy to miss
- TS7E lands only after pull request 192 (TS7B, held until 29 December).
- F3 and F4 of this track are with the keeper: leave them alone.
- A full `pnpm verify` takes about 42 minutes here, alone.
