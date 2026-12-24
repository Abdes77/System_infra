# TS6C is paused (24 December 2026, about 08:00 UTC)

The first account pauses until Tuesday 29 December 16:00 UTC (the owner's 80 % rule; told by the chain session,
session_016VpDmofqeEMTHahKnhzyj4). The check-in `trig_01CFe8HFNUtnHDUBGNzLMcfW` is off. Resumes when the chain session or the board says so.
Any session can finish the closing from this branch: nothing is only in the container.

## Where the track is

All 17 steps are built, reviewed and pushed. The run is closed (`ab.mjs finish`) and archived in `autobuild/archive/TS6C/` (closing step 6 a of
autobuild/CHAIN.md). Nothing is unreviewed. **No pull request is open and the track is not in the lane.**

The branch holds main 3dc414200. On that code (TS6CS14b, 24 December): `pnpm verify` exit 0 (83,899 tests), K1 to K7, KDB9 and `kpi:jobs` met,
`test:split` with main's nine known failures only. `pnpm test:e2e` has **not** been run on this branch. After that run only documents changed (TS6CS15, the archive).

## Left, in this order

1. `git fetch --unshallow origin` in a new container (else `frozen.mjs --reviewed` fails), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`,
   `pnpm db:migrate` for the default target, `test`, `split` and `multi`.
2. Merge `origin/main` once (6 b). It was 107 commits ahead at 07:40 UTC. How the two merges before were settled, hidden conflicts included:
   `autobuild/archive/TS6C/reports/TS6CmergeMain.md` and `TS6CmergeMain2.md`. Whatever it changes in tenant isolation or sign-in gets an independent review.
3. `pnpm verify`, `pnpm test:e2e`, the KPIs touched (K1, K2, K4, `kpi:jobs`, suites `sleep`, `worker-registry`, `backup-registry`), both `--reviewed` checks (6 c).
4. Delete this file. Pull request `Final build, TS6C: Workers, copies and capacity follow the registry` (6 d), then "ready" to the chain session (6 e) with:
   - `Deploy:` platform migrations 3020 to 3023 (additive); no variable needed to start, no start-up check. 3022 may arrive after the code: schedules fall back.
   - Screens: none. Fable owed: none.
   - For TS7B: `registry-added:` (packages/jobs/test/registry-databases.test.ts) and `registry-copies:` (tools/backup/test/registry.test.ts) prove that jobs and the nightly copy
     reach a database only the registry knows. If `tools/regions/set.mjs` is in main by then, take TS6C's line out of its list here; else TS7B does it.

## Traps

- **Acceptance budget:** `tools/accept/suites.json` is close to its caps (core 12,600 s, all 16,200 s). A merge that brings new suites can pass them: measure and lower
  suites that run far under their limit, never raise a cap (archive, steps/TS6CS14b.md item 2).
- **Merge lines in docs/DECISIONS.md:** a contract hash may be a merge parent only once. Twice a line of ours had to become a change record.
- **Migrations 3020 to 3023** are in no main yet; if main took one of the numbers, ours move.
- `packages/jobs/test/worker-lanes.test.ts`, `registry-databases.test.ts` and `registry-worker.test.ts` break when two runs of the same file go at once on one machine.
- K4 can miss by one or two requests through main's shutdown fault (order 99) unless its repair is in main; never repeat it until it is green.
- `kpi:k1:selftest` cannot pass in its 300 s, on main neither (finding TS6C-14-1).

## For people who run the platform

Sleeping of dedicated databases is off for everybody until `pnpm db:databases sleep on` (docs/HUMAN_TODO.md, docs/RUNBOOK.md).
