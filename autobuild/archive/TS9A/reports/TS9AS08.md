STATUS: BLOCKED

# TS9AS08: acceptance run of track TS9A (attempt 2)

The acceptance run itself is green. One check of the step cannot exit 0, whatever is built. HEAD is baf08e863, the same as in attempt 1. No code, test, check, tool or configuration was changed.

## What is wrong: the plan's check that reads `.tmp/verify/vitest.json`

In `autobuild/plan.json`, step TS9AS08, the checks run in this order (positions counted from 0):

- 3, 4, 5: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- 6: `node -e "... readFileSync('.tmp/verify/vitest.json') ..."`

`main()` in `tools/verify-run.mjs` runs `rmSync(reportDir, { recursive: true, force: true })` on every start, with `--only` too, and only the `test` phase writes `vitest.json`. So check 3 deletes the file and check 6 always ends with ENOENT, as in the gate of attempt 1.

Proof without side effects: I called that `main()` with `--only typecheck`, stub phases and a scratch report folder holding a `vitest.json`. Output: `vitest.json still there after --only typecheck: false`.

The requirement itself holds. The same command as check 6, run directly after the full `pnpm verify`, exits 0 with `full run after the last code change: 59311 passed, 0 failed`.

Correction needed (replan; nothing gets looser): make check 6 the first check of the step, ahead of everything that starts `tools/verify.mjs`. The builder's full `pnpm verify` must then be its last start of `tools/verify.mjs`. A retry needs a new full run, because the previous gate has emptied the folder. TS9AS09 has the same order (`--only` checks at 9 and 10, the reader at 12).

I did not work around it (no protected, restored or hand-placed result file).

## Readings

Verify: exit 0 in 1023 s in attempt 2 (1535 test files passed, 26 skipped; 59311 tests passed, 48 skipped). This is over the 1000 s limit of the suite; `pnpm verify` was run directly, to its end, on the final tree. Attempt 1 measured 1053 s with the same counts.

Time limits: `verify` measured 1023 s (attempt 1: 1053 s) against 1000 s, run directly and not as a suite. `kpi:k1` was not run as a suite, as the brief says; `pnpm kpi:k1 --gate` took 146 s (suite limit 240 s). Every suite run through `accept:run` was inside its limit. No limit was raised.

The readings below are attempt 1's, on the same code; the long suites and KPI commands were not repeated in attempt 2.

Suites: test:e2e pass, 2007.6 s of 2400 s (attempt 1's gate ran it again: pass, 1979.3 s)
Suites: test:replica pass, 15.8 s of 120 s (gate: pass, 22.1 s)
Suites: check:selftest pass, 26.2 s of 60 s (gate: pass, 24.6 s)
Suites: frozen:reviewed pass, 0.7 s of 30 s (gate: pass, 0.8 s)
Suites: e2e-gate:reviewed pass, 0 s of 30 s (gate: pass, 0 s)
Suites: kpi:k2 pass, 45.9 s of 100 s (gate: pass, 61 s)
`docs/acceptance/suites.json` holds the gate's later readings.

K1: 0 leaks (2518 cases, 0 failed; tenant tables 96 of 96, tenant procedures 225 of 225, tenant jobs 49 of 49), `pnpm kpi:k1 --gate`, exit 0. The `TS9A case` cases are included.
K2: 100 % (13003 of 13003 matrix cases pass, 0 fail).
KR1: passed (`pnpm test:replica` on the local hot standby).
KR2: target met: 50,000 rows, main p50 6165.2 ms, reporting p50 6305.1 ms, +2 % (at most 20 % slower).
K3: list p95 28.9 ms, grouped total 425.3 ms; start 25.2 ms and 458.2 ms (margins 36.5 ms and 622.8 ms). Target met, not worse.
K4: 0 failed of 5114 requests; 1534 job events, 0 lost, 0 run twice. Target met.
K5: signup 4.71 s; start 5.63 s. Target met, not worse.
K6: navigation p95 63.8 ms, shell 319.71 kB; start 54.5 ms and 319.71 kB (margins 73.1 ms and 320.21 kB). Target met, inside the margins.
K7: 100 % (69 of 69); start 100 % (69 of 69). Target met, not lower.
Browser suite: 190 passed, 0 failed, 0 flaky, 0 skipped, 0 not run; floor 190.
Frozen: `frozen:reviewed` pass and `e2e-gate:reviewed` pass.
Reviews: TS9AS01.review.md and TS9AS05.review.md exist and are not empty; so do TS9AS02, TS9AS03a, TS9AS04, TS9AS06, TS9AS07 and TS9AMERGE reviews. `findings.mjs --closed` exits 0; no open high or critical finding of TS9A.
For the chain session: (1) the faulty check above, in TS9AS08 and TS9AS09. (2) `pnpm verify` is over its 1000 s limit (the brief and `autobuild/COORDINATION.md` record that main alone is over it); `docs/acceptance/suites.json` keeps the earlier `verify` entry (fail, 1001.1 s), as the brief says. No test outside the track failed.

## Done when

- The checks of this step exit 0: NO, for check 6 only (above).
  - Run in attempt 2 and exit 0: review reports (0), `accept/run.mjs --floor` (`accept: floor ok`), `kpi/validate.mjs --pass K1 --pass K2` (`validate: autobuild/kpi.json ok`), findings closed (9), no open high finding (10), K3 to K7 against the start (13), fresh start readings (14), worktree (15), ports (16: `no server left running`), KPI_LOG rows (17), no change to code, tests or tools (19). Check 18 greps this report for its labels.
  - Run by attempt 1's gate and passed before it stopped at check 6: `accept:run --strict` (1), `kpi:k1 --gate` (2), typecheck, lint, check (3 to 5).
  - Run by attempt 1's builder, each exit 0, not repeated: `kpi:k3` to `k7 --gate` (11) and `perf:csv` (12). The gate has not reached them yet.
- `autobuild/reports/TS9AS08.kpi-start.json` holds K3, K5, K6 and K7 of commit 4a3dfb7e: yes (`start readings are fresh`).
- K3 to K7 at target and inside the margins, KR2 at most 20 % slower: yes (`K3 to K7 at target and not worse than at the track start`; KR2 +2 %).
- `docs/KPI_LOG.md` has the rows of step TS9AS08: yes, K1 to K7, KR1, KR2 and Browser suite (check 17 exit 0).
- No worktree `.tmp/ts9a-start` registered, no server running, no file outside "Owns" changed by me: yes (`git worktree list` shows only the root).

Deviations:
- Attempt 1 let the scripts write the K4, K5 and K6 rows with their default labels (S083, S066, S081), so check 17 would have failed too (`no TS9AS08 row for K4`). I corrected the step column of those three rows of this run and said so in each row (also in `docs/DECISIONS.md`). No reading changed. The gate's own runs of these scripts add further rows with the default labels; they do not affect the check.
- The long suites and KPI commands were not run again (same code, "each once"; line in `docs/DECISIONS.md`).
- Changed files: `docs/KPI_LOG.md`, `docs/DECISIONS.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json`, the kpi-start file and this report. `autobuild/state.json` and `autobuild/failed/` are the orchestrator's.

Skipped: none.

Searched or used (rule 14): nothing to search; this step writes no code.
