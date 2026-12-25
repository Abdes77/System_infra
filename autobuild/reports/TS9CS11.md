STATUS: DONE

# TS9CS11 · Acceptance: the suites and the full verify

All commands ran one at a time on 25 December 2026, after the last change of code (commit 7a424b3f5). No code, test, tool or limit was changed. The full `pnpm verify` was the last command.

## Done when

Verify: exit 0

Whole suite: 2,626 test files passed and 34 skipped (2,660); 114,402 tests passed, 63 skipped, 0 failed (114,465); 3,390 s (`verify: ok in 3390.2 s`, `TS9C-EXIT 0` in .tmp/ts9c-verify.log; .tmp/verify/vitest.json says success). This is over the 1,000 s of suite `verify` in the acceptance suites, so it was not run as that suite.

K1: 0 leaks (3972 cases, 0 failed; tenant tables 133 of 133, tenant procedures 316 of 316, tenant jobs 69 of 69). `pnpm kpi:k1 --gate`, exit 0, 250 s.

K2: 100% (24026 of 24026 matrix cases pass, 0 fail). `pnpm accept:run --only ... kpi:k2`, pass, 83.2 s.

Browser suite: `pnpm accept:run --only test:e2e --strict` pass, exit 0, 2,231.9 s of 2,400 s; 212 passed, 0 failed, 0 flaky, 0 skipped, 0 did not run.

Over its limit:
- `kpi:k1`: ended on its limit of 240 s with no failing test in the output; run directly to its end in 250 s, exit 0 (finding TS9C-11-1).
- `test:legacy`: ended on its limit of 225 s with no failing test in the output; `pnpm test:legacy` run directly to its end in 501 s, exit 0: 211 files passed and 1 skipped, 8,892 tests passed and 4 skipped, `MATCH` 0 differences in 42,984 pairs (finding TS9C-11-2).

Not verified:
- A reporting copy behind an address that spreads over several servers (TS9C-R3), and a difference between the clocks of app and database (TS9CS09).
- The export job run to its end with a really too large report: the tests call `exportReport`; that `report_too_large` fails the row at once was read, not run (TS9CS09).
- Open findings not examined or repaired here: TS9C-R1 for printed documents and e-mails, TS9C-R2 to R9, and findings 4 and 5 of TS9CS09.
- TS9B-KT3 and KT4 keep their earlier readings; TS9B-KT1 and the K3 comparison are those of TS9CS08. The cause of the higher K5 signup and K6 navigation readings of TS9CS10 was not investigated.
- What TS9CS09 left to this step is done: `kpi:totals` and K3 to K7 in TS9CS10, `test:legacy` and the browser suite here. `test:a11y` was not run: this step does not ask for it and the track adds no screen.

Deploy: nothing (no migration, no variable a process needs, no start-up check). `git diff origin/main...HEAD --stat` over migrations, `.env.example` and env sources shows only one line of `.env.example`; TS9CS09 found it to be a comment.

Other items:
- `pnpm accept:run --only test:rollups,test:replica,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0. `test:rollups` 109.1 s, `frozen:reviewed` 2.1 s, `e2e-gate:reviewed` pass, `test:replica` 40.8 s (the local standby ran). With `test:e2e` these passes are in docs/acceptance/suites.json, all newer than the last change of code.
- `node tools/checks/findings.mjs --closed TS9CS11`: exit 0.
- `check:selftest`: pass, 20.7 s, 219 fixtures of 41 checks.
- docs/DECISIONS.md has the line `- TS9CS11: ...` with the verify's exit code and time.
- No server is running: a process search for vitest, playwright, dev stack, next, tsx and node servers found none. PostgreSQL was left running.

Reused: the existing commands `accept:run`, `kpi:k1`, `test:legacy`, `verify` and `tools/checks/findings.mjs`; no code written.
Deviations: `git fetch --unshallow origin` answered that the repository is already complete; nothing else.
Skipped: none.
