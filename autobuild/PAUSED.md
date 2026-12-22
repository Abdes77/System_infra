# TVSP2 paused, 22 December 2026, 16:35 UTC

Paused on a message from session_016VpDmnaWtSiqbzQitK2wtr, which quotes the owner: "pause all the
sessions for now until I coordinate the work between the 3 accounts". This session did not find
the order on the board (`claude/coord`, orders 1 to 5) nor see the owner's message itself. Resume
only on the owner's word. The check-in `trig_013rUyhqCsWbGQHp49K16KtF` is disabled.

## Where the run is

- 4 of 9 steps done and pushed: TVSP2S01 (measurement), S02 (`--limit-ms`), S03 (three tests seen
  failing on GitHub, reviewed), S04 (independent review of `apps/client/server/index.ts`).
- **TVSP2S05** (slowest files, first batch, 7 files), attempt 1, review try 1: built, its build gate
  passed, committed as `6f1e3c86`. The reviewer finished on 18 December: "No changes needed". Only
  the gate after the review is open; it was cut off twice (usage limit, then this pause). The step
  is **not** done.
- That gate on 22 December, before it was stopped: every check up to and including the three
  shards and the count compare passed; stopped inside `sensitive-k.mjs` (K1). Not run in it:
  K1/K2, `pnpm test:legacy`, `pnpm test:split`, `clean-db.mjs`. All of them passed in the build gate
  on the same code (18 December).
- TVSP2S06 to S09 not started. No merge of `main` was started.

## The patch

`autobuild/failed/TVSP2S05-paused.wip.patch` applies on `6f1e3c86` and on this commit. It holds
`autobuild/reports/TVSP2S05.review.md` (the finished review report) and the scratch measuring scripts
of `.tmp/tvsp2/` (git-ignored). No product or test code is in it: that is all committed.

Not saved, because git-ignored and large (187 MB): the run logs and JSON reports in `.tmp/tvsp2/`.
Their figures are in `autobuild/reports/` and `docs/KPI_LOG.md`. They describe the tree before the
merge of `main`, which has to be measured again anyway.

## Already measured (do not repeat for the old tree)

- `pnpm verify` on a rebuilt `erp_test`, tree of 18 December, before the repairs of S03 and S05:
  827.8, 789.2, 750.8 s warm, 805.6 s cold; 1,007 files, 34,822 tests (30 skipped). K1 1,648 cases,
  K2 12,524 of 12,524.
- The seven files of S05, each alone, summed: 89.4 s to 46.2 s.
- The three shards after S05, one after another: 305.7, 334.4, 291.9 s (22 December); 34,825 tests,
  no test of the baseline lost.
- `pnpm test:split` 766 s and `pnpm test:legacy` 174 s, both passed (18 December).
- Under load, 20 of 20 each: request-path, tenant-restore cli, implies (figures in
  `autobuild/reports/TVSP2S03.md`).
- Largest cause left (S01, for S06): three workers busy about 67 % of the time, CPUs about 28 %
  idle; 243 of 257 browser files run in the last 150 s and spend it importing.
- **None of this is the state of `main` today:** other tracks report 1,000 to 1,370 s there, chain E
  up to 1,933 s (`docs/DECISIONS.md`, TADFS15).

## Findings and decisions not written elsewhere

- **PostgreSQL setting of this container:** `pnpm test:split` passes here only with
  `max_connections = 200` in `/etc/postgresql/16/main/conf.d/erp-test-connections.conf` (outside the
  repository; peak 106 to 108, default 100). With the default, tests failed on refused connections.
  It is an aid of this machine, not a repair: the cause is idle pools of 10 per role and database
  in the shared workers (`packages/db/src/tenant-db.ts`, `vitest.config.ts`). A new container needs
  the file again until that is repaired. S06 owns `vitest.config.ts` and should look at it.
- **The track's guards after the merge of `main`:** `autobuild/checks/base.mjs` compares with the plan
  commit, so after the merge every change of `main` would count as the track's. The base and
  `tools/test/count-baseline.json` have to be set anew on the merged tree (by a replan on Opus at
  high), before S06.
- **The plan is older than the coordination rules** (`autobuild/COORDINATION.md` on `main`): S07 and
  S08 gate on whole `pnpm verify` at 1,000 s. On today's `main` that may not fit until S06 and S07
  have worked; no limit may be raised.

## Overlap with other tracks

- Changed here and on `main`: `apps/client/server/index.ts`, `packages/db/src/testing.ts`,
  `tools/tenant-restore/test/cli.test.ts`; also `docs/DECISIONS.md`, `docs/KPI_LOG.md`,
  `autobuild/kpi.json`, `autobuild/FABLE_OWED.md`.
- Chain C repaired the same tests in another way (pull requests 92, 96, 110): `implies` and
  `tenant-drain` run alone after the rest (`vitest.config.ts`), and `tools/tenant-restore/test/cli.test.ts`
  was changed. This track gave `implies` a remembered rule check and the cli case a scratch copy of
  the databases. At the merge decide per file which repair stays; do not keep two for one cause.
- If `apps/client/server/index.ts` is not merged unchanged from this track, it needs its
  independent review again.
- The chain session (session_016VpDmofqeEMTHahKnhzyj4) claimed TVSP2 for this session on the board.
  Its instructions of 22 December: merge `main` once, measure again, then no further merge until it
  says the pull request is at the head of the lane; ids carry the track id; when closed, send it
  "ready" with a `Deploy:` line; do not merge.

## To resume

```
pg_ctlcluster 16 main start        # new container: first the max_connections file above, pnpm install, pnpm db:setup
git apply --include='autobuild/*' autobuild/failed/TVSP2S05-paused.wip.patch   # new container: without --include, to get the scripts too
node autobuild/ab.mjs resume
node autobuild/ab.mjs start        # another session: node autobuild/ab.mjs takeover first
node autobuild/ab.mjs gate --wait 540   # the review gate of TVSP2S05, repeat while "running" (about 35 minutes)
```

Then enable the check-in, merge `origin/main` once, set the base and the count baseline anew,
measure, and go on with TVSP2S06.
