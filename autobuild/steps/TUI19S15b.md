# TUI19S15b · Acceptance: the suites this track can reach, the KPIs

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. It replaces TUI19S15 (rescue of 30 December 2026: every check passed, the full verify was red in one test of main). Nothing it asked for was dropped; where SPEC says (S15), this step is meant.

Depends on: TUI19S15a, TUI19S14, TUI19S10c, TUI19S14b.
Requirements: QU19.1 to QU19.18, QU19.20, QU19.21, QU19.22.

## Gate note

This step changes no code, so it rests on the one whole run of TUI19S15a and starts none: the same content is not verified twice (START_29DEC.md). The gate holds that in two checks: `report ... --if-code`, and the comparison of the code with the last commit of TUI19S15a.

1. First of all: `c=$(git log -1 --format=%H --grep='^TUI19S15a:'); git diff --stat "$c" HEAD -- . ':!autobuild' ':!docs' ':!*.md' ':!tools/accept'`. It prints nothing: the report has exactly one line `Verify: not run, no code changed`, and in a sentence that does not begin with "Verify" it says which run stands for this content: its log (`.tmp/TUI19S15a-verify.log`, or `.tmp/TUI19S15a-review-verify.log` when the review changed code), its last line, its seconds, its number of tests, and the line as TUI19S15a's report or review has it.
2. It prints a file (main was merged since): the run no longer stands for the content. Do everything else first, write the report without a line that begins with "Verify" and end with "full verify owed". The coordinator runs it (`start TUI19S15b`, log `.tmp/TUI19S15b-verify.log`) on the quiet machine and adds the line, after the rules of TUI19S15a's gate note.

You never wait for a full verify and never start one.

The checks of this step:
- `node autobuild/steps/tui19-checks.mjs report TUI19S15b --if-code`
- `c=$(git log -1 --format=%H --grep='^TUI19S15a:'); test -n "$c" || { echo 'no commit of TUI19S15a'; exit 1; }; ! grep -qxF 'Verify: not run, no code changed' autobuild/reports/TUI19S15b.md || git diff --quiet "$c" HEAD -- . ':!autobuild' ':!docs' ':!*.md' ':!tools/accept' || { echo 'code changed since TUI19S15a was verified: the full verify is owed'; exit 1; }`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S15b-care-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/staff-care.spec.ts --reporter=list,json`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; mkdir -p .tmp && PLAYWRIGHT_JSON_OUTPUT_FILE=.tmp/TUI19S15b-workspace-browser.json flock /tmp/erp-e2e.lock pnpm test:e2e e2e/a11y/workspace.spec.ts --reporter=list,json`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; flock /tmp/erp-e2e.lock pnpm test:e2e e2e/admin e2e/device e2e/smoke.spec.ts e2e/signin.spec.ts e2e/support.spec.ts e2e/builder-page.spec.ts`
- `grep -qF 'Browser suite: not run whole locally' autobuild/reports/TUI19S15b.md || { echo 'the report lacks the line Browser suite: not run whole locally'; exit 1; }`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm accept:run --only test:a11y --strict`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm accept:run --only test:pwa --strict`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm accept:run --only check:selftest --strict`
- `node tools/accept/run.mjs --floor`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm kpi:k1 --gate`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm kpi:k2 --gate`
- `pg_ctlcluster 16 main start >/dev/null 2>&1; K6_STEP=TUI19S15b pnpm kpi:k6 --gate`
- `node autobuild/steps/tui19-checks.mjs catalog`
- `node tools/checks/frozen.mjs --reviewed`
- `node tools/checks/e2e-gate.mjs --reviewed`
- `node autobuild/steps/tui19-checks.mjs pictures 3000 alerts alerts-close change-sets change-set waves waves-new wave tenants health restore restore-start restore-run wave-take-back catalogue workspace-sign-in workspace-note`

**One after the other:** every command here uses the database, the browser, `apps/client/dist` or measures a time. Run them in the order of the plan, long ones in the background with a log, never two at once, and nothing else beside them.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
Report: `autobuild/reports/TUI19S15b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check `seconds` prints them for the two records) and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

It is known, from runs and not from reports, that the track holds everything it promised and slows nothing down, on the content that goes to the pull request.

## Read

- autobuild/SPEC.md: sections 2, 3, 8 ("The whole suite is not run locally"), 10
- `autobuild/reports/TUI19S15.md`: the readings of the blocked attempt, the pattern for this report and the figures to compare with. None of them is taken over: every number of this report was measured now
- the blocks "Closing block" of the reports of all steps before this one, and the report and review of TUI19S15a
- docs/HOWTO.md: the part on `pnpm accept:run` and its floor; tools/accept/suites.json
- `autobuild/handoff/TUI19/HANDOVER.md`, "Where it stands": the commit the coordinator ran the whole `test:e2e` on

## Owns

- the lowest number of passed tests in tools/accept/suites.json, only upwards and only by `node tools/accept/run.mjs --floor --raise`; docs/acceptance/**, autobuild/kpi.json and the row of docs/KPI_LOG.md as the commands write them
- lines at the end of docs/DECISIONS.md, only where the gate note asks for one

## Do not change

- All code and tests. A defect is not repaired here: `STATUS: BLOCKED`, with the command, its output and the step it belongs to.
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report and what `kpi:*` writes.

## Interfaces

- One table in the report: requirement, what proves it (test or command), result; QU19.21 (catalogue) and QU19.22 (payment alerts, closing with a note) have their own rows.
- One table of the six KPIs: target, measured, S15's reading, command; beside K6 the line "Catalog growth:" of the check `catalog`, copied into the closing block for the chain session.
- **S15's readings, to compare with** (30 December 2026, commit b1e6959541, before TUI08 was merged). One that is worse is named with its likely cause; TUI08's and main's share is not ours and is said as such:

| Reading | S15 | Limit |
| --- | --- | --- |
| staff journey, workspace (sum of the tests) | 36.2 s, 19.1 s | 52, 22 |
| existing specs | 70 passed, 16.5 min | none red; the check stops at 30 min |
| `test:a11y` | 48 passed, 434.5 s | 566 s |
| `test:pwa` | 10 passed, 54.9 s (29.8 s before that) | 60 s |
| `check:selftest` | 275 fixtures of 46 checks, 30.1 s | 45 s |
| K1 | 0 leaks, 4643 cases | 0 |
| K2 | 100 %, 24545 cases | 100 % |
| K6 | 345.06 kB, p95 100.1 ms | under 350 kB, 150 ms |
| Catalog growth | 64.81 to 82.43 kB gzip, 17.62 more | reported |
| Pictures | 30, 2181 kB | 3000 kB |

- **The whole `pnpm test:e2e` is not run by this step** (SPEC section 8, board order 139). The coordinator has run it once, on the content of this step, before giving it out: `pnpm accept:run --only test:e2e --strict`; its entry stands in `docs/acceptance/suites.json`, its commit in the hand-over. The step runs in its place: our two files, each alone on a fresh database; the existing specs the track can reach, in one run; and `test:a11y`, whole.
- The row `test:e2e` says "not run whole locally" by this step, these runs with their numbers beside it, and the coordinator's run with its commit, count and seconds; never "met" or "passed"; KU1 likewise. The closing block holds the line `Browser suite: not run whole locally by this step; <n> tests of ours and <n> existing ones passed; run whole by the coordinator on <commit>, <n> passed; the rest is GitHub's e2e on the pull request`. The check looks for its first six words. If the coordinator's entry is not a pass, or is of other code, the report says that in place of the count: `--floor` is kept whole and is not narrowed, and the report quotes its red line. GitHub's `e2e` also needs `pnpm test:second-factor`, which is not part of `test:e2e`.
- **`test:pwa`**: over 45 s again, its cause is looked at, not only its number. Before the next command, with nothing beside it: the durations of its tests from its own output beside those of the entries of 9 and 30 December (`git log -p --follow -- docs/acceptance/suites.json`, and the entry S15 left in `autobuild/wip/TUI19S15/results.patch`), the time from the start to the first test (the build and the start of the stack), and one more run by `time pnpm test:pwa` for the spread. The report says where the seconds went: the build, the start, one test (the tenth, "no file of the build is lost on its way to the page", is new since 29.8 s), or the machine; and whose it is. No repair, no higher limit. The recorded entry is the one of `accept:run`.
- No higher limit, no filter, no skipped test. A red existing test is `STATUS: BLOCKED` with the test and the step it belongs to.
- `frozen.mjs --reviewed` needs the whole clone; it is here since S15 (`git fetch --unshallow` is done; `git rev-parse --is-shallow-repository` says `false`). In a new container: `git fetch --unshallow --no-tags origin`, the one fetch this step may do.

## Done when

- one whole green verify stands for exactly this content, as the gate note says. The exit 0 of "A track is finished when" is proven at the closing (`autobuild/CHAIN.md`, step 6)
- our two spec files pass, each alone on a fresh database, within 52 and 22 s; the existing specs named in the checks pass; the row `test:e2e` is as above
- `test:a11y`, `test:pwa` and `check:selftest` pass strict, with their seconds beside S15's. `accept:run` itself stops `test:a11y` at 566 s: nothing runs beside it, and that limit is not raised
- K1, K2, K6 hold
- the component tests run: `pnpm test --project browser --project browser-isolated apps/admin/test packages/blocks-staff/test apps/client/test/app-entry.test.tsx apps/workspace/test` (S15: 37 files, 877 tests); `pnpm check:markers`, `pnpm check:deploy-build`, the checks `views`, `lazy` and `scans` of tui19-checks.mjs on the two records
- the floor is raised to the new numbers of passed tests (`--floor --raise`), of `test:e2e` only from the coordinator's passing entry; `test:pwa` has no lowest number in the file, so the report gives its count; no limit is changed
- every one of the nine screens and the catalogue is listed with its address, who sees it and the paths of its pictures, `alerts-close` with the alerts
- `git status` shows nothing outside "Owns" and the report

## Out of scope

- Repairs. Documents (S16).

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.
This holds for the coordinator, should the gate note ask for a run here.

## Since this brief was written (chain A, 30 December 2026, 11:45 UTC)

Main c504fa1d67 is merged; the full verify that stands for this content is that of S15a's review (`.tmp/TUI19S15a-review-verify.log`, exit 0 in 4610 s, 163,002 passed, commit a0f1752ed7). The whole `test:e2e` ran on commit 47fd2d1354. Vitest uses all but one CPU now: never two heavy commands at once. The reviewer also reads a0f1752ed7 (one exception more in `apps/workspace/test/app-files.test.ts`: the website chat's script is not served by the staff workspace).

