STATUS: DONE

Step TWS1S13a, 1 January 2027. Head measured: de0a27dde6a987f2389b0d04044e0538bd83745a (pushed, draft pull request 359). Nothing but this report was written. The whole verify is GitHub's complete run on exactly that head (first item below), which was then merged as it was: main 5a021f0f7d. The line was added by the track session after the run had ended. Before the gate main, keeper 61 (seven test files) and the short gate of order 1454 (`autobuild/ab.mjs`, its test, PLANNING.md) came in: no code of the product differs from the head measured.

## Where the branch stands

- `git merge-base HEAD origin/main` = 19a0e5aa2d993aa857adbdaa1db6bd13bdeed5b6, which is also the tip of `origin/main` after `git fetch origin main`.
- Tenant migrations 3811 to 3814 are in the branch (also 3815, 3816 and 3002). Platform migration 5990 is in it (also 5991 to 5997, 5999, 2090, 2091).
- Platform 6001 is in the branch and comes into main with this branch only. Ours: platform 4500 to 4503, tenant 4502 to 4508.
- `git rev-parse --is-shallow-repository` = `false`, so nothing was unshallowed.

## Done when

- The whole verify is the line below; no verify was started here (the chain session's plan of 1 January 2027: one run counts for this step and for the landing).

Verify: exit 0, GitHub run 53133594869, every job green on de0a27dde6 (static, second-factor, tests 1 to 8, portal, browser 1 to 3, verify, e2e; migrate and deploy are skipped on a pull request)

- `node tools/checks/frozen.mjs --reviewed`: exit 0. `node tools/checks/e2e-gate.mjs --reviewed`: exit 0.
- `git status --short` before this report: ` M autobuild/state.json` only (the orchestrator's). A look with `ps` for browser, Playwright, Vite, Vitest, dev-stack, app and verify processes found none; this step started no server or browser.

Frozen: `frozen ok: 54 frozen files match the manifest and are reviewed` (exit 0)

E2E gate: `e2e-gate ok: 0 recorded exceptions are reviewed` (exit 0)

Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` printed nothing, exit 0)

Before: the readings as they stand in `autobuild/kpi.json`, `docs/KPI_LOG.md` and `docs/acceptance/suites.json`, before the gate

- K1: 0 leaks, pass. 5,408 cases, 0 failed; tenant tables 174 of 174, procedures 408 of 408, jobs 87 of 87. The entry is identical to main's: it is not a reading of this track's code.
- K2: 100 %, pass. 28,214 of 28,214. Identical to main's, as K1.
- K4: 0 failed of 5,111 requests, 0 jobs lost or run twice, pass. Identical to main's, as K1.
- KWS4: 0 of 31,833 pages served without a yes, over 10,000 histories, pass (taken at S12).
- KWS5: known pages p95 3.5 ms, new pages p95 14.3 ms, 0 errors, 4 connections, pass (taken at S11b).
- KWS6: 0 late; last seen after at most 77.4 s, allowed 90 s, pass (taken at S12).
- KWS7: **the timing is missed and stays recorded so** (`pass: false`). Both counted runs (1 January 2027, S11b):
  - First: record list 1.383 times and home page 1.268 times with the websites beside them; control load, which does nothing of ours, 1.184 and 1.114; quiet 0.741.
  - Second, the one in `kpi.json`: record list 1.204 times and home page 1.029 times; control 1.073 and 0.979; quiet 0.947.
  - Allowed is 1.05. The control misses it too. Condition before `sites.core` is switched on for any company: `docs/HUMAN_TODO.md` 12.TWS1-3.
  - Bundle half, the only half the gate runs (decided by the chain session on 1 January 2027): first load 342,599 bytes against 342,582; without the track's 3 feature keys 0 of 181 files differ; 0 of 4,737 inputs are of `packages/site`.
- KWS4 to KWS7 were taken before the later merges of main and the new save limit, so they are not readings of de0a27dde6.
- `test:e2e`, last reading in `docs/acceptance/suites.json`: pass, exit 0, 2,232.9 s, 290 passed, 0 failed, 0 flaky, 0 skipped, 0 did not run, at 2026-12-31T23:06:39Z. Not taken on this head.

For the gate:

- K1 and K2 run with `--gate` to their end; 0 leaks and every case passed is what counts. A run that is ended by time alone is noted as that and reported, never written down as a pass (orders 327 and 402). The last K1 line in `docs/KPI_LOG.md` (TUI02S18) took 283 s, over the suite's 240 s.
- `pnpm accept:run --only test:e2e --strict` has 2,400 s and `minPassed` 297 (main's 296 and this track's one). The last recorded reading took 2,232.9 s with 290 passed, which leaves about 167 s for the tests added since; S10 recorded 2,331 s for 266 tests in an earlier run. It can stop on time with nothing failed. Then it is **not** run again: the record says `fail`, the report says "missed on time", GitHub's jobs `browser` (1) to (3) green on the same head prove the tests (order 1186), and the gate stays red until the chain session has said how it is passed. Nobody raises the limit, edits `docs/acceptance/suites.json` or changes this check on their own.
- `test:a11y` is not in this gate. `tools/accept/suites.json` now asks for 85 with 566 s; this track's diff to main in that file is the `test:e2e` number only. GitHub's run covers it.
- The gate's slow suites run one after the other, alone on the machine: KWS5, KWS6 and KWS7 measure time. Of KWS7 only the bundle half runs. KWS4 saves at most 10 times for one website, under the new limit of 30 saves a minute.

## Deviations

- The whole verify ran on GitHub's machines, not here, and its line was added after this report was first written.
- K1, K2 and K4 were run once more before the gate, on de0a27dde6, because they reach companies without websites: K1 0 leaks in 5,604 cases, K2 28,214 of 28,214, K4 0 of 5,888 requests failed.
- The brief's numbers are older than the code: `test:e2e` asks for 297 (brief: 269 or 270), `test:a11y` for 85 (brief: 67).

## Skipped

- None of this step's own checks. Not run, as the brief says: `pnpm verify` here, `pnpm test:e2e`, `pnpm accept:run`, every `kpi:` command and `tools/kpi/sites.mjs`. No command was refused.

## test:e2e: missed on time, proven by GitHub

The step was reported BLOCKED for this and its gate changed by `replan`; the record in docs/acceptance/suites.json is `fail` and stays so.

Every check of the gate passed but the last. `pnpm accept:run --only test:e2e --strict` was **missed on time**: stopped at its 2,400 s in both runs of the gate (the gate repeats a red check by itself), records of 1 January 2027, 13:34 and 14:14 UTC, both `fail`. First run: the recorded end reaches test 247 of 297 and shows no failure; whether one failed earlier cannot be seen from it. Second run: its recorded end names no test (its last mail, 20 seconds before the end, is of `e2e/nonpayment.spec.ts`, which comes soon after test 247); `.tmp/test-results` held no folder of a failed test. (Tried beside it: with this Playwright a failed test leaves its folder with `error-context.md` also when the run is stopped.) So no failed test is known.

Ruling of the chain session, 1 January 2027, 14:03 UTC, in its words: "If it stops on time again with no failure in what it recorded: YES, close S13a on GitHub's browser jobs, as order 1186 rules for every closing track. [...] it covers that one line only: report BLOCKED with my words, take `pnpm accept:run --only test:e2e --strict` out of S13a's gate by replan, touch nothing else; the record keeps `fail`, "missed on time" with both readings, never a pass."

Proof of the browser tests: GitHub run 53133594869, jobs browser (1), (2) and (3) green on de0a27dde6. The product code of this branch is the same: `git diff --name-only de0a27dde6 HEAD` names `autobuild/PLANNING.md`, `autobuild/ab.mjs`, its test `tools/autobuild/ab-not-repeated.test.ts`, one brief, and keeper 61's seven test files, nothing else. The next landing's whole run is a second proof; its number is added when it is there.

## Readings of the first gate (on main 5a021f0f7d with keeper 61)

- KWS4 0 of 31,926 pages without a yes; KWS5 p95 4.5 ms known and 19.1 ms new pages, 0 errors, at most 4 connections; KWS6 at most 77.9 s of the allowed 90; K1 0 leaks in 5,604 cases; K2 28,214 of 28,214; K4 0 of 6,314 requests failed.
- KWS7, bundle half: passed, but it says little from here on: it compares with main, and this track is in main now (0 feature keys since, 0 files differ). The reading that counts is the one of S11b.
- K4's answers were slow during the upgrade, p50 14.1 s and 19.5 s today; earlier readings in docs/KPI_LOG.md run from 0.1 s to 18.1 s. K4 has no target for that. Main before and after this track is compared on one machine after this step, before S13b; the chain session gets the result.
