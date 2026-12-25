STATUS: DONE

Verify: exit 0 in 2943.3 s
Browser seconds: 57.0
Shell gzip: base 320.77 kB, now 321.21 kB
Left out: verify (the acceptance suite stops at 1,000 s and a full run takes about 3,000 s here, so it is not in the strict run; its old entry in `docs/acceptance/suites.json` (`fail`, timed out, 21 December) is not changed).
test:e2e: not run whole locally by this step's builder or its gate; the track session ran it whole once on 25 December 2026: 213 of 213 passed, 0 flaky, 2,149.5 s of 2,400 s.

The readings of the gate stand in `docs/acceptance/suites.json` and `autobuild/kpi.json`. For K1 and K2 the to-the-end readings are in `kpi.json` only; their suite entries in `suites.json` stay `missed` (`kpi:k1`, 231.1 s) and `fail`, timed out (`kpi:k2`, 100.1 s).

This attempt started no verify, no K suite and no browser suite (the coordinator's instruction: all had run). It checked the files and ran the three cheap checks below.

## Done when

**Full verify.** `verify-TUI06S16a.log` in `/tmp/claude-0/s/875474170873/scratchpad/`, with `verify-TUI06S16a.done` beside it (`exit 0`):

```
 Test Files  2520 passed | 34 skipped (2554)
      Tests  111457 passed | 63 skipped (111520)
verify: ok in 2943.3 s
```

- The track session ran it, started 06:09:42 UTC on 25 December 2026, ended 06:58, on a rebuilt `erp_test` (the rebuild is its statement; the log does not show it).
- It is newer than the last commit under `packages`, `apps`, `tools`, `templates` and `e2e` (`0a4df878f`, 06:09:37; that commit changes only `tools/accept/suites.json` there).
- The first green run, which the brief names: exit 0 in 2959.9 s, 111,457 passed, 63 skipped, on merge `46734815c` (03:50 to 04:40 UTC).

**`.tmp/verify/vitest.json`** of the 2943.3 s run is there and untouched: `success true`, 111,520 tests, 111,457 passed, 0 failed, 63 pending, start 2026-12-25T06:09:42.359Z.

**`frozen --reviewed` and `e2e-gate --reviewed`**, run in this attempt:

```
node tools/checks/frozen.mjs --reviewed    frozen ok: 54 frozen files match the manifest and are reviewed   (exit 0)
node tools/checks/e2e-gate.mjs --reviewed  e2e-gate ok: 0 recorded exceptions are reviewed                  (exit 0)
node tools/accept/run.mjs --floor          accept: floor ok                                                 (exit 0)
```

**The gate's readings of attempt 1** (05:15 to 05:32 UTC, `autobuild/logs/TUI06S16a.build.1.log`):

| Check | Reading |
|---|---|
| K1, to its end | 0 leaks in 3,831 cases, 130/130 tables, 306/306 procedures, 69/69 jobs; 289 s of 240: NOT MET ON TIME |
| K2, to its end | 23,830 of 23,830 cases; 93 s of 100 |
| K6 | navigation p95 64.5 ms (at most 150); shell 321.2 kB (at most 350, and at most 321.77 = base of main 320.77 + 1) |
| `test:a11y` | pass, 30 passed, 0 failed, 367.4 s |
| `e2e/extras/csv.spec.ts` | pass, 43.2 s |
| The track's own browser specs | 8 passed (50.5 s) |
| `frozen:reviewed`, `e2e-gate:reviewed` | pass |

- The failed check of attempt 1 was the floor alone: `test:e2e: 190 passed, at least 191 required`. That was main's own state (190 recorded, 191 asked). The entry is now 213 passed (ended 06:09:20 UTC) and `minPassed` is 213, so `--floor` passes.
- `warm-start.spec.ts` (order 407) did not turn K6 red.

**K1 and K2, the lines of `docs/DECISIONS.md`** (their times are of earlier runs than the table's):

- TUI06S16, K1: 0 leaks in 3,831 cases (0 failed; 130 of 130 tables, 306 of 306 procedures, 69 of 69 jobs), 254.7 s of 240: NOT MET ON TIME (`pnpm kpi:k1 --gate` to its end, exit 0, on a compacted `erp_test`). Before it the gate's suite `kpi:k1` was stopped at its limit once (240.1 s) and ran whole once (231.1 s) with one failed case, `packages/server/test/isolation/lifecycle.test.ts` "lifecycle: no lifecycle procedure answers a record value…" (`queued` instead of `running`). That case is no time fault and is named here, not counted as time. Its cause is proven and is main's: `createOperation` stores `not_before` with the database's microseconds, `claimOperation` (`packages/server-admin/src/lifecycle/tick.ts`) compares it with a JavaScript time cut to milliseconds, so an operation claimed in the millisecond of its creation is not due yet (2,246 of 4,000 fresh operations missed in a throwaway test); no record is shown to anyone. This branch touches neither that folder nor that test; not repaired here, passed to the keeper.
- TUI06S16, K1's check (chain session's ruling of 25 December 2026 under order 327, as TUI17S20a): the step's gate runs `pnpm kpi:k1 --gate` to its end and asks for exit 0, 0 leaks and full coverage, in place of the suite with its 240 s limit. The limit stays, the suite's entry in `docs/acceptance/suites.json` stays `missed`, no case is skipped.
- TUI06S16a, K2: 23,830 of 23,830 cases, 102.5 s of 100: NOT MET ON TIME (`pnpm kpi:k2 --gate` to its end, exit 0; the gate's suite was cut at 100.1 s twice; on a rebuilt `erp_test` 102.0 s and 94.9 s). This branch changes nothing in `packages/permissions` or `packages/config/src`; main b069e2035 alone read 128 s (T15K's line). By order 327 and the chain session's ruling of 25 December 2026, which names K1 and K2 only, the step's gate runs K2 to its end and asks for exit 0 with every case passing; the 100 s limit stays and no case is skipped. K1 in the same gate: 0 leaks in 3,831 cases, 282 s of 240, NOT MET ON TIME.

**`docs/DECISIONS.md`** has a new `- TUI06S16a:` line at its end; the `- TUI06S16` lines before it are unchanged.

Deviations:
- The whole browser suite was run once by the track session, against point 6 of the brief. So the `test:e2e` entry in `docs/acceptance/suites.json` is a new reading of this track, not the old one, and the floor went from 191 to 213 (`test:a11y`: 29 to 30). The chain session agreed to that run.
- The `Verify:` run was started and awaited by the track session, not by this step's builder. A second full run was made although the brief names the first as the reading: the commit of the readings touches `tools/accept/suites.json`, and the gate wants a run younger than the last commit under `tools`.
- `Shell gzip:` is TUI06S15d's, as the working notes say, not TUI06S15c's as the "Done when" line says.
- The server check of point 1: ports 3000 and 3001 were free at the end; this attempt started no server and no database.

Skipped: nothing that needs an account or a key.

Existing code (rule 14): no search; the step builds nothing.
