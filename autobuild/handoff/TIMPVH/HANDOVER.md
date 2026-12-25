# TIMPVH: hand-over, 25 December 2026, 20:45 UTC

The account's weekly limit stops this session; it opens again on 31 December 2026, 13:00 UTC.

**State.** All 12 steps done, reviewed and archived (`autobuild/archive/TIMPVH/`). Main (67c333883b) is merged
(f85d527496) and that merge is independently reviewed: approved (`reviews/TIMPVH-merge-review.md`, head 326ce237f3).
No unfinished work, nothing uncommitted. No pull request is open yet.

**Running when this was written**, on 326ce237f3, one after the other: `pnpm verify`, `node tools/checks/frozen.mjs
--reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`,
`pnpm kpi:k6 --gate`, `pnpm test:e2e`. None has a result yet; logs and `summary` are in the container's scratchpad
(`closing/`) and go with it. Without them, run all again.

**Next.**
1. Read the results. Repair by the cause what the merge broke. A KPI that misses only its time is run once more alone.
2. Commit the new readings (K1, K2, K6 in `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`,
   and the table in `docs/BUILD_REPORT.md`): those there now are from before the merge.
3. Delete this folder. Push. Open the pull request as a draft, titled `Final build, TIMPVH: Hosts and clients that
   belong to a customer` (`CHAIN.md` step 6 d, with the `For TIMPVA` / `For TADQ:` lines of the S06 report); mark it
   ready when its checks are green.
4. Send the chain session "ready" with number, head, `Deploy: nothing` and the reading of deleted files.
   Main had 200 newer commits at 20:36 UTC: merge it again only when told the track is at the head of the lane.
5. On "merged": delete the check-in and stop.

**For the chain session, with "ready".** Open findings: F1 of the independent review (accepted, `should`; a later
repair); the merge review's four `low` ones, first the sign-in check of `changedToken` in `call.ts` (main's design).
Three sentences of other tracks still call TIMPVH missing: `docs/ARCHITECTURE.md` (monday.com), `docs/HUMAN_TODO.md`
TIMPVD-5 and TIMPVN-5.
