# TFX2S04 · Acceptance of track TFX2: verify, the browser suite, every 20-run proof under load, K1 and K2

## Outcome

Every acceptance command of the track passes with the repairs of TFX2S01, TFX2S02 and TFX2S03 in
the tree together, each on its first run. This step repairs nothing: the code of the earlier steps
was reviewed and is not yours to change.

**First:** run `node autobuild/steps/tfx2-proof.mjs accept-markers`. If it refuses (an acceptance
check of an earlier gate of this step failed and left a marker `.tmp/tfx2-accept-*.failed`), run
nothing else: report `STATUS: BLOCKED` with the marker's text and the last thirty lines of the
matching `.tmp/tfx2-accept-<name>.out` (or `.log`). A failed acceptance check is the finding; a
pass on a second try would not count.

The commands come in two kinds:

- **Short ones, which you run** (under "Done when"), one at a time, noting exit code, date and the
  summary line of each. If one fails, change nothing: report `STATUS: BLOCKED` with the command
  and the last thirty lines of its output. Never run a failing command again until it passes.
- **Long ones, which only the gate runs** after you (do not start them): `pnpm kpi:k1 --gate` and
  `pnpm kpi:k2 --gate` (their lines go to `.tmp/tfx2-accept-k1.log` and `-k2.log`), the proofs of
  every repaired test under the load of the whole vitest suite
  (`node autobuild/steps/tfx2-proof.mjs proof <name> --load …` with the names `accept-nrd`,
  `accept-queue-stats`, `accept-jobs-overview`, `accept-search`, `accept-f14`,
  `accept-support-audit`, `accept-corpus`) and the full browser suite against its `minPassed`
  floor (`… e2e-accept`). Each writes its summary line to `.tmp/tfx2-<name>.log` (for example
  `.tmp/tfx2-accept-nrd.log`, `.tmp/tfx2-accept-e2e.log`), which TFX2S05 reads; a failure leaves a
  marker keyed to the tree, so a pass on the gate's rerun does not count. The exact commands are
  this step's `checks` in `autobuild/plan.json`.

`tfx2-proof.mjs flaky` refuses when a proof, or the browser suite, of a TFX2 step passed only on
its rerun; other rerun passes (a K1 or K2 run, a guard, `pnpm verify` of TFX2S01 to TFX2S03) are
printed as reported: list each under `Not verified`. A rerun pass of this step's own checks is
read from `autobuild/state.json` by TFX2S05.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` ("KPIs of this track")
- `autobuild/plan.json`: the `checks` of this step
- `autobuild/reports/TFX2S01.md`, `TFX2S02.md`, `TFX2S03.md` and their `.review.md` files: status,
  the per-test lines, product bugs, deviations, anything listed for the chain session

## Owns

- Nothing but your report.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; the documents
  (TFX2S05's); `docs/acceptance/**` (run no `pnpm accept:run`); frozen contract files.

## Interfaces

- Consumes: everything the track built.
- Provides: the report TFX2S05 writes from, with these five headings (the plan's check reads them):
  - `## Readings`: one line per command you ran, with the numbers.
  - `## Per test`: one line per key (`no-record-data`, `queue-stats`, `jobs-overview`, `search`,
    `f14`, `support-audit`, `corpus-browser`, each named exactly so): the file and case, reproduced
    (natural, forced or no), cause, repair, product bug yes or no, from the step reports and reviews.
  - `## Independent reviews`: the output of `node autobuild/steps/tfx2-proof.mjs sensitive` and,
    for each step it lists, the review report that served as the independent review.
  - `## Not verified`: at least GitHub's checks of the pull request; every key a step reported as
    not reproduced ("not reproduced, not verified", with its 100-run command); every rerun pass
    `flaky` printed; that 20 runs cannot rule out a flake rarer than about 1 in 20; the long
    commands, which the gate runs after this report.
  - `## For the chain session`: every item the step reports and their reviews left for it, other
    flaky tests seen, anything you saw.

## Done when

Before the commands: `pg_ctlcluster 16 main start`.

- `node autobuild/steps/tfx2-proof.mjs accept-markers` exits 0 (otherwise BLOCKED, see above).
- `pnpm verify` exits 0.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S04 && node autobuild/steps/tfx2-proof.mjs flaky && node autobuild/steps/tfx2-proof.mjs loosen --track && node autobuild/steps/tfx2-proof.mjs kept --track && node autobuild/steps/tfx2-proof.mjs sensitive`
  exits 0.
- `node tools/checks/report.mjs` and `node tools/checks/report.mjs --extras` print `report: ok`;
  `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- No migration was added by the track (the plan's check).
- The report has the five headings, and `node autobuild/steps/tfx2-proof.mjs report TFX2S04` exits 0.

## Out of scope

- Any repair, even of a one-line problem: report it.
- K1, K2, the long proofs and the browser suite (the gate's), the documents (TFX2S05),
  `autobuild/FINDINGS.md` (the chain session marks it).
