# Track TS9A was paused (22 December 2026, 16:39 to 18:56 UTC)

**Resumed.** The owner said "Resume chain A" (22 December 2026, 18:53 UTC; order 9 on the board).
Landing order: TINB2, TS6A, TS10A, TS7A, then TS9A. Main is merged only when this track's turn is
next, with a new independent isolation review after that merge. What follows is the state at the
pause; its measurements, findings and overlaps still count until the closing.

The owner asked, on 22 December 2026, 16:31 UTC (session "Work coordination brief"): "pause all
the sessions for now until I coordinate the work between the 3 accounts". The run is paused with
`node autobuild/ab.mjs pause`; the hourly check-in is off. Nothing continues before the owner says so.

## Where the track is

- Branch `claude/final-build-ts9a`. 6 of 9 steps done, reviewed (Opus at high, by an agent that
  did not see the work), gated and pushed: TS9AS01, S02, S03a (replaces S03), S04, S05, S06.
- **TS9AS07 (integration): not finished.** Attempt 1's builder reported done; its gate failed.
  Attempt 2 of 4 was stopped for this pause while its `pnpm verify` ran; it had changed nothing.
  Its review has not run.
- Left after it: TS9AS08 (acceptance), TS9AS09 (documents), the merge of main, the closing.

## The unfinished work

`autobuild/failed/TS9AS07-paused.wip.patch` applies on 1444bd5c (or this commit) with
`git apply autobuild/failed/TS9AS07-paused.wip.patch`. It holds all of attempt 1's work:

- `tools/dev/stack.mjs`: `dev` and `e2e` set `REPORTING_TENANT_DATABASE_URL` to the stand-in;
- `docs/DECISIONS.md` (two TS9AS07 lines) and `docs/KPI_LOG.md` (one KR2 row).

`autobuild/failed/TS9AS07-attempt1-report.md` is attempt 1's report, recovered from its
transcript (the gate removes a failed attempt's report). It is evidence, not a passed step: its
first line says DONE, its gate did not pass. The local git stash of TS9AS03 is not needed; its
content is `autobuild/failed/TS9AS03.patch` and is built as TS9AS03a.

## Already measured (do not run again for its own sake)

On the container of 18 December, by attempt 1 of TS9AS07:

- `pnpm verify` 0 twice: 861 s and 842 s. `pnpm test:e2e` 184 of 184 in 2,000 s (limit 2,400 s).
- `csv.spec.ts` median 84.3 s without the stand-in, 85.2 s with it (limit +4.2 s): it stays.
- `pnpm test:replica` 3 of 3 on a real standby (KR1). KR2: 0 % on that run, -4 % to -6 % on the
  three earlier runs in `docs/KPI_LOG.md` (target at most +20 %). `pnpm check:selftest` 0.
- TS9AS05: K1 0 leaks in 1,608 cases, K2 100 %.
- `pnpm test:split` 1: 6 of 33,962 tests failed, none in a file of this track; peak 103 entries of
  `pg_stat_activity`, background processes included, `max_connections` 100 (not raised).

On the container of 22 December (4 CPUs, fresh boot), branch without main merged:

- Gate of attempt 1: `pnpm verify` timed out at 1,000 s, **and one test failed in it**:
  `packages/server/test/request-path/route-limiter.test.ts`, "600 POST /api/inbox/hooks/test ...
  call 601 is 429". This track does not touch the file. Cause not established.
- Attempt 2: `pnpm verify` stopped by the pause after 965.6 s, not finished, no failed test in the
  part that ran. This is no reading of the full suite.
- Between the two, `erp_test` was compacted (`vacuumdb --full`, 1,638 MB to 77 MB). That alone did
  not bring verify under its limit. `autobuild/COORDINATION.md` gives 1,150 to 1,370 s for main.

## Findings not written elsewhere yet

None is this track's; they belong in `autobuild/FINDINGS.md` at closing, if main still has them:

- `packages/server/test/health/ready-route.test.ts`: 3 tests fail every time under
  `pnpm test:split`, also on main 83b8b561 (the queue-read stubs are counted once per database).
- `packages/server/test/settings-module/resolver.test.ts`: fails when a random id contains `999`.
- `tools/tenant-restore/test/cli.test.ts`: failed once under load (pg_dump beside other suites).
- Under full split load only: `connectors/call.test.ts` (deadlock 40P01),
  `db/test/restore/functions.test.ts` and `server-admin/test/templates/templates.test.ts` (5 s).
- `ab.mjs` stops only the parent of a timed-out verify: its vitest group kept running beside the
  next work. Check `pgrep -fa vitest` after a gate that timed out.

Also open: the TS9A rows of `autobuild/FABLE_OWED.md` still say "filled at review" (TS9AS09 fills
them), and TS9AS03's attempts 3 and 4, printed for Fable, ran on Opus at high and have no row yet.
TS9AS03's failures were a quoting fault in a plan check, corrected by replan (`docs/DECISIONS.md`).

## Overlap with other tracks

Main is not merged; no merge is half done. A trial merge (`git merge-tree`, main 6befe96f, base
336fbc57) conflicts in 14 files: `.env.example`, `autobuild/FABLE_OWED.md`, `autobuild/kpi.json`,
`docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `package.json`,
`packages/db/src/index.ts`, `packages/db/src/tenant-db.ts`,
`packages/db/test/write-path/exports.test.ts`, `packages/server/src/context.ts`,
`packages/server/src/procedures/csv.ts`, `tools/accept/suites.json`, `tools/contract-frozen.json`.
None is settled yet. The ones that need thought:

- `tenant-db.ts`: T06C put a cap on database work per tenant into `inTenantTransaction`, T11A
  changed the write path. A reporting read must keep the one prologue and pass the same cap.
- `csv.ts` and `context.ts`: T10B audits `records.exportCsv`, T06C shares the CSV rows, T06A and
  T07D changed the store's options and the policy, and a preview now exports with the published
  roles. The export's second store must get exactly the request store's dependencies.
- `tools/accept/suites.json`: `test:replica` (120 s) and `kpi:k6` 520 s to 400 s filled the
  16,200 s cap exactly; main has added suites since, so the budget must be worked out again.

This touches tenant isolation: the merged result needs its own independent review.
TS9C (and TCH) wait for this track.

## To continue, when the owner says so

1. Read the plan that then holds (`autobuild/COORDINATION.md`, the board) and check that TS9A is
   still this chain's: `node autobuild/coord.mjs board` after main is merged.
2. `pg_ctlcluster 16 main start`; turn the check-in `trig_01P4JiBWKYyceY6BHvzSJovY` on again (only
   the session it is bound to can use it; another session makes its own).
3. `git apply autobuild/failed/TS9AS07-paused.wip.patch`
4. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs start`: it prints TS9AS07, build
   attempt 2 of 4, `opus` at `high`. Another session runs `node autobuild/ab.mjs takeover` first.
5. After TS9AS07: merge main once, then plan the gates of the steps left as
   `autobuild/CHAIN_C.md` difference 8 says. New ids carry `TS9A`. At closing send the chain
   session "ready" with a `Deploy:` line; the chain session merges.
