STATUS: DONE

The finished track is measured. Every reading passed on its first run; K1 was 1.4 s under its time limit. The full verify exited 0. No code, test, limit or check changed.

Verify: exit 0
2,965 s; 2,661 test files (34 skipped); 114,383 tests: 114,320 passed, 0 failed, 63 skipped

Suite verify: not run through `accept:run` (it stops at 1,000 s); its entry in `docs/acceptance/suites.json` is still the old one of 21 December (timed out) and says nothing about this track. `pnpm verify` run directly: exit 0, 2,965 s, no second run.
Suite kpi:k1: pass, 238.6 s of 240 s; no second reading.
Suite kpi:k2: pass, 83.1 s of 100 s; no second reading.
K1: 0 leaks over 3,984 cases, 0 failed; tenant tables 133 of 133, procedures 316 of 316, jobs 69 of 69. Against main (merge base b0f3c081): 0 leaks over 3,959 cases, so 25 cases more.
K2: 100 %, 23,864 of 23,864 matrix cases. Against main: 100 %, 23,830 of 23,830, so 34 cases more.
K6: navigation p95 70.5 ms (limit 150 ms), shell 323.38 kB gzip (limit 350 kB); met on the first run. Against main: 65.5 ms and 323.35 kB, so +5.0 ms and +0.03 kB. No file of an app or a client package changed in this track; I did not look for the cause of either difference.
Hosts outside the constants: 0 over 15,000 settings in the three seeded cases (H19 with the pattern `.*`, 5,000; H19 with a closed list, 5,000; O10 over the four OAuth requests, 5,000) and H19's hostile rows through `callConnector`, all passed now. TIMPVHS07 tried 375,000 further settings (25 seeds of 5,000, three connector shapes) with 0 outside; on the code as S06 left it, not run again here.
Migrations: none
Frozen: none
Deploy: nothing
Deleted files: none
Not verified: no real vendor was called; no connector uses the new members yet. No browser suite was run and `main` was not merged (both outside this step).

## Done when

- **check:selftest, frozen:reviewed, e2e-gate:reviewed.** `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0; `pass 18.1 s`, `pass 2.1 s`, `pass 0 s`.
- **K1 0 leaks, K2 100 %, each to its end.** `pnpm accept:run --only kpi:k1,kpi:k2 --strict`: exit 0; `K1: 0 leaks (3984 cases, 0 failed; ...)`, `K2: 100% (23864 of 23864 matrix cases pass, 0 fail ...)`.
- **K6.** `pnpm kpi:k6 --gate`: exit 0, `K6: navigation p95 70.5 ms (...); shell 323.38 kB gzip (production build); target met`.
- **Connector tests.** `pnpm test packages/server/test/connectors`: exit 0, 25 files, 896 tests passed. In the full run the track's seven test files, the isolation and server-admin ones included, have 224 tests, all passed.
- **The report has all its lines.** Above; no suite missed on time.
- **Decision line.** `- TIMPVHS08:` on the suite `verify`, at the end of the TIMPVH section of `docs/DECISIONS.md`.
- **Three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the full verify. `pnpm verify`: exit 0, begun 2026-12-25 17:34 UTC on 689b8a4ce3, after the last commit of code (17:15 UTC); copy in `.tmp/timpvh-verify-TIMPVHS08.json`.

First check: the review file ends with `Final commit: 310269c7999293628e743dcd763cc3bbb31726f6` and `Verdict: approved`; from that commit to HEAD only files under `autobuild/` changed.

Deviations:
- The full verify ran directly, not as the suite `verify`, as the brief orders; it departs from the spec.
- K1 and K2 ran as `accept:run` runs them, without `--gate`. The flag only turns a reading that is no pass into exit 1, and both readings are passes, so they were not run a second time.
- The verify's time limit was two hours, as the caller's correction ordered.

Skipped: none (no live check in this step).

Changed: `docs/acceptance/suites.json`, `docs/KPI_LOG.md` (one K6 row), `autobuild/kpi.json`, `docs/DECISIONS.md` (one line), this report. `autobuild/state.json` was modified before the step began and is not mine. No server I started is left running.

Rule 14: no search made; this step writes no code.
