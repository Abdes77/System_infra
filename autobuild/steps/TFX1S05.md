# TFX1S05 · Acceptance of track TFX1: verify, the browser suite, every 20-run proof, K1 and K2

## Outcome

Every acceptance command of the track passes on this machine with all repairs of TFX1S01 to
TFX1S04 in the tree together, and your report holds every result, so TFX1S06 can write the
track's section of the build report from it. This step repairs nothing: the code of the earlier
steps was reviewed and is not yours to change.

**Run** the commands under "Done when", one at a time, and note each result: exit code, date,
duration, and the summary line (Playwright's `N passed`, the vitest loop's last line, the
duration of the 500-operation case). If one fails, change nothing: report `STATUS: BLOCKED` with
the command and the last thirty lines of its output. Never weaken a test or a check, and never
run a failing command again until it passes: a test that needs a second chance is still flaky,
and that is the finding.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` ("KPIs of this track")
- `autobuild/plan.json`: the `checks` of this step (they are the commands below, exactly)
- `autobuild/reports/TFX1S01.md` to `TFX1S04.md` and their `.review.md` files: status,
  deviations, product bugs, anything listed for the chain session

## Owns

- Nothing but your report. `autobuild/kpi.json` and `docs/KPI_LOG.md` are written by the KPI
  commands themselves.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; `docs/**` (the
  documents are TFX1S06's); `docs/acceptance/**` (run no `pnpm accept:run`); frozen contract files.

## Interfaces

- Consumes: everything the track built.
- Provides: the report TFX1S06 writes the build report's section from. Give it these headings:
  `Readings` (one line per command below, with the numbers), `Per test` (one line per repaired
  test: cause, repair, product bug yes or no, taken from the step reports), `Not verified`, and
  `For the chain session` (every item the reports of TFX1S01 to TFX1S04 and their reviews left
  for the chain session, plus anything you saw).

## Done when

Before the commands: `pg_ctlcluster 16 main start`. The browser runs take up to half an hour
each: start them in the background with their output in a file under `.tmp/`, and wait for
them; the gate runs every command again.

- `pnpm verify` exits 0.
- `pnpm test:e2e` exits 0 with at least the `minPassed` of `test:e2e` in
  `tools/accept/suites.json` passed and 0 failed, flaky, skipped or not run (the plan's check).
- `pnpm test:e2e e2e/blocks-board.spec.ts e2e/builder-page.spec.ts --repeat-each 20` exits 0,
  0 failed, 0 flaky.
- The vitest loops of the plan's checks pass 20 of 20 each: `packages/db/test/ping.test.ts`,
  `packages/permissions/test/org/units.test.ts` (each run under 15 s for the 500-operation case),
  `packages/db/test/isolation-probe.test.ts`, `packages/server/test/connectors/leak.test.ts`,
  `packages/server/test/background/cron.test.ts`; and in a full
  `pnpm test --reporter=json --outputFile=.tmp/tfx1-all.json` the 500-operation case of
  `units.test.ts` passes in under 15,000 ms.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- `node tools/checks/report.mjs` and `node tools/checks/report.mjs --extras` print `report: ok`;
  `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- The plan's checks for no migration, no loosening and the unchanged limits of `units.test.ts`
  and `ping.test.ts` pass.
- The report has the four headings of "Interfaces", filled in.

## Out of scope

- Any repair, even of a one-line problem: report it.
- The documents (TFX1S06), `autobuild/FINDINGS.md` (the chain session marks it).
