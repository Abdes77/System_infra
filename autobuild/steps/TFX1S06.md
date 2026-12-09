# TFX1S06 · Documents: the track's section in the build report and the waiting rules in e2e/README.md

## Outcome

The documents say what track TFX1 repaired and what it measured, in added lines only, so the
pull request and the next builders can rely on them.

**1. `docs/BUILD_REPORT.md`:** the section `## Final build, track TFX1` at the very end, in the
shape of the section `## Final build, track TSEC1`:

- one paragraph: which tests were flaky and where they were seen (`autobuild/SPEC.md`, "The
  tests"), that each is now repaired by its cause without a longer timeout, a sleep, a retry or
  a skip, that `units.test.ts` keeps its 30 s limit and all its cases, and whether anything
  visible in the app changed (only if a product bug was repaired: name it);
- the step table `| Step | Title | Status |`, TFX1S01 to TFX1S06, titles from
  `autobuild/plan.json`, status from the reports (`done`, or `blocked` or `not run` with one
  sentence why; this step is `done`);
- a table `| Test | Cause | Repair | 20 runs in a row |`, one row per test:
  `e2e/blocks-board.spec.ts` (:68 and :88), `e2e/builder-page.spec.ts`, `ping.test.ts`,
  `units.test.ts` (with its duration before and after), `isolation-probe.test.ts`,
  `leak.test.ts`, `cron.test.ts`, and `report.mjs` and `kpi:jobs` (the missing suite row);
- a table `| Command | Result |` from the `Readings` of `autobuild/reports/TFX1S05.md`
  (verify, the browser suite with its count, the 20-run commands, K1, K2, the report check),
  each with exit code and date; the words "20 runs in a row" appear in it;
- a paragraph that starts `Not verified` (from TFX1S05's report; at least GitHub's checks of the
  pull request, and that a flake rarer than 1 in 20 runs is not ruled out by 20 runs);
- a paragraph that starts `Left to the chain session`: every item under "For the chain session"
  in TFX1S05's report; that `autobuild/FINDINGS.md` lines of these tests can be marked repaired
  (by the chain session, not here); `e2e/blocks-actions.spec.ts:61` stays with track TK4.

In your tables the first cell is never a bare suite, KPI or requirement id (`verify`,
`test:e2e`, `kpi:jobs`, `K1`, `R1`): write the command or the words in full (for example
`` `pnpm verify` ``, "the suite row of `kpi:jobs`"). The report check takes the first row that
starts with such an id.

**2. `e2e/README.md`:** for each browser test whose cause was a race of a kind other tests can
meet (the reports of TFX1S01 give one sentence each), one added rule line in the list at the
top, in the voice of the lines already there, ending with `(track TFX1)`; for example how to
wait for a drag's save or for the board's totals before a drag. At least one line.

**3. `docs/ARCHITECTURE.md`:** one added line at the end of the section that describes the
code, only if TFX1S01 to TFX1S03 changed product code (`packages/*/src`), saying what changed
and why, ending with `(track TFX1)`; otherwise nothing.

**4. `docs/DECISIONS.md`:** a line `- TFX1S06: …` at the very end, only if you decided something.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (titles)
- `autobuild/reports/TFX1S01.md` to `TFX1S05.md` and the `.review.md` files
- `docs/BUILD_REPORT.md` from the line `## Final build, track TSEC1` to its end (the shape)
- `e2e/README.md` lines 1 to 20

## Owns

- `docs/BUILD_REPORT.md` (the new section at the end only), `e2e/README.md` (added lines),
  `docs/ARCHITECTURE.md` (one added line, if any), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Everything under `packages/`, `apps/`, `templates/`, `tools/`; the test files under `e2e/`;
  `docs/acceptance/**`; `docs/HUMAN_TODO.md`; `autobuild/FINDINGS.md` (the chain session marks
  it); any line other tracks wrote in a shared document.

## Interfaces

- Consumes: the reports of TFX1S01 to TFX1S05.
- Provides: the section the track's pull request is written from.

## Done when

- `pnpm verify` exits 0.
- The last `## ` heading of `docs/BUILD_REPORT.md` is `## Final build, track TFX1`, and the
  section names `TFX1S05`, the seven test files, `kpi:jobs`, "20 runs in a row", `Not verified`
  and `Left to the chain session` (the plan's check).
- `e2e/README.md` has at least one added line containing `TFX1`.
- `git diff --numstat` from the plan commit shows 0 removed lines in `docs/BUILD_REPORT.md`,
  `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/KPI_LOG.md` and `e2e/README.md`.
- `node tools/checks/report.mjs`, `node tools/checks/report.mjs --extras` and
  `node tools/checks/findings.mjs --report` exit 0.

## Out of scope

- Any repair or new measurement; `autobuild/FINDINGS.md`; the pull request (the track session's).
