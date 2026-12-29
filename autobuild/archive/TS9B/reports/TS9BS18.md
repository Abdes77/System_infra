STATUS: DONE

# TS9BS18 · Acceptance: the suites and the full verify

Every suite of the brief passed on the final code, and the full verify passed last, on its first run. One suite, `test:legacy`, ran
over its limit; it passes run directly and is not called accepted. Nothing was repaired: no code, test, tool or limit was changed.

## Done when

The lines.

Verify: exit 0

Whole suite: 1,516 files passed and 26 skipped (1,542); 58,939 tests passed and 48 skipped (58,987); 0 failures; 1567.8 s. One full
run of `pnpm verify`, alone on the machine, started 04:08 UTC on 2026-12-24, log `.tmp/ts9b-verify.log`, record
`.tmp/verify/vitest.json`.

K1: 0 leaks (2,538 cases, 0 failed; tenant tables covered 99 of 99; tenant procedures 225 of 225; tenant jobs 52 of 52). Suite
`kpi:k1` passed inside its limit this time, 210.4 s of 240 s (TS9BS13: over it). Finding TS9B-13-1 stays for the keeper.

K2: 100 % (13,948 of 13,948 matrix cases pass, 0 fail). Suite `kpi:k2` 58.2 s of 100 s.

K4: met. 0 failed of 5,117 requests (60/s over 85 s; A 905, B 4,212; latency p50 41 ms, p95 1,702 ms); the old browser session
kept working after the switch; A drained 50 open requests in 362 ms; 1,536 job events, 0 lost, 0 run twice;
`tenant/3200_totals_rollups.sql` was applied under load, with main at `7e909bbd8877` as the release before. One run, 201.8 s; the
known `read ECONNRESET` defect did not show.

Over its limit:

| suite | limit | `pnpm accept:run` | run to its end |
| --- | --- | --- | --- |
| `test:legacy` | 250 s | stopped at 250 s, not accepted | `pnpm test:legacy`: exit 0 in 321 s (158 files passed, 1 skipped; 6,478 tests passed, 4 skipped); again by `suites-in-full`: exit 0 in 306 s |

The finding for the keeper is TS9B-13-2 in `autobuild/FINDINGS.md`; it was there already and names the suite. No limit was changed.
`check:selftest` passed inside its limit (43 s of 60 s).

Before (main): from `origin/main:autobuild/kpi.json` after a fetch (main at `3dc414200`). These are readings of another code and
time, not a same-hour comparison.
- K1: 0 leaks (3,356 cases; tables 123 of 123, procedures 291 of 291, jobs 65 of 65).
- K2: 100 % (19,573 of 19,573).
- K4: 0 failed of 5,170 requests (A 1,633, B 3,537; latency p50 5,382 ms, p95 7,864 ms), 1,552 job events, 0 lost, 0 run twice.
- The case counts are larger on main than here: main has work of other tracks that this branch does not have.

Not verified:
- `checkMembers` and `checkRows` on a rollup without statistics at 2,000,000 members after the repair of TS9BS16.
- The K5 signup reading of TS9BS17: 7.04 s against 6.11 s at the start of the track, one run each; the cause was not looked for.
- Left open by TS9BS16: `ts9b-checks cases <group> legacy` group by group (`test:legacy` and the full verify ran to their ends) and
  the slow oracle (`cases s07 slow`); that the repaired unstable tests no longer fail (one green full run is no proof);
  `memory-separate:` and `fresh-pending-live:` still wait for the shared horizon within 5 s (TS9B-16-1); `totals-run.ts` and
  `totals.mjs` beyond tenant handling and imports, the OpenAPI file, the two locale files and test helpers of other packages beyond
  their diff stat; a filter value with a NUL character on a dimension; that a publish refuses a changed `column` of a field (read,
  not run); no browser test of the open page with stored totals (the browser suite passed, and the track added none).
- Left open by TS9BS17: three builds at once (`--together`) after TS9BS16; the hosted database (TS9BS19, `docs/HUMAN_TODO.md`).
- The merge with the current main: this run is of the branch as it is. K4 used main at `7e909bbd8877` as the release before, which
  is older than the fetched `3dc414200`. The merge and the pull request belong to the closing.

Deploy: migration 3200 (tenant, additive, three new tables and four functions); no new variable; nothing runs until the feature
totals.rollups is on, except one daily read per tenant.
Checked against the code, no correction: `3200_totals_rollups.sql` is the only SQL file the track added; it creates three tables,
three functions and the aggregate `tenant.totals_sum` (the fourth); `.env.example` is unchanged; `totals.plan` and `totals.sync`
have the feature `totals.rollups`, `totals.check` has `core` and runs daily.

## Commands and proof

1. `git fetch origin`, `pg_ctlcluster 16 main start`, `pnpm db:setup`: `db:setup ok: 5 roles, 5 databases`. The clone was not
   shallow.
2. `K4_STEP=TS9BS18 pnpm accept:run --only test:rollups,frozen:reviewed,e2e-gate:reviewed,kpi:k4 --strict`: exit 0.
   `test:rollups` 105.9 s, `kpi:k4` 201.8 s, `frozen:reviewed` 1 s, `e2e-gate:reviewed` 0 s, all pass.
3. `pnpm accept:run --only kpi:k1,kpi:k2,test:legacy,check:selftest`: `test:legacy` fail at 250 s, the other three pass. Then
   `pnpm test:legacy`: exit 0 (above).
4. `pnpm accept:run --only test:e2e --strict`: pass, 2073.1 s, exit 0.
5. Full `pnpm verify`, as the common file shows: `verify: ok in 1567.8 s`, `TS9B-EXIT 0`.
6. `node autobuild/steps/ts9b-checks.mjs fullrun TS9BS18`: ok (run again after `suites-in-full` and after the decisions line: ok).
   `scope TS9BS18`: ok. `suites TS9BS18 test:rollups test:e2e frozen:reviewed e2e-gate:reviewed kpi:k4`: ok.
   `suites-in-full TS9BS18 kpi:k1 kpi:k2 test:legacy check:selftest`: ok.
7. One line `- TS9BS18: ...` at the end of `docs/DECISIONS.md`.
8. No server is running: `ps` showed no node, vite, vitest or Chromium process and no database session of the `erp` roles.

Deviations:
- The line in `docs/DECISIONS.md` was added after the full verify, not before it as the coordinator advised, because the brief asks
  it to name that run's exit code and time. It is a text edit; no verify command ran after the full run, and `fullrun` passed after
  the edit.
- `suites-in-full` ran `pnpm test:legacy` to its end a second time, after the full verify; the record in `.tmp/verify` was not
  touched by it (`fullrun` ok afterwards).
- `autobuild/FINDINGS.md` got no new line: nothing failed that had no finding.

Skipped: none.

UI deferred: none; this step built no screen.

Files written: `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `docs/DECISIONS.md` (one line), this report.
(`autobuild/state.json` is changed by the orchestrator, not by this step.)
