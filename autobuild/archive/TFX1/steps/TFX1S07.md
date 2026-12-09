# TFX1S07 · Acceptance of track TFX1: verify, the browser suite, every 20-run proof under load, K1 and K2

## Outcome

Every acceptance command of the track passes with all repairs of TFX1S01a, TFX1S01b, TFX1S01c and
TFX1S02 to TFX1S06 in the tree together (TFX1S01 was replaced by replan with TFX1S01a and TFX1S01b;
its report stays as the blocked first attempt; a later replan added TFX1S01c, which applied the fix
TFX1S01a's third review had parked, and gave TFX1S01b `e2e/crm.spec.ts:81`). This step repairs nothing: the code of the earlier steps was reviewed and is not yours
to change.

The commands come in two kinds:

- **Short ones, which you run** (under "Done when"), one at a time, noting exit code, date and
  the summary line of each. If one fails, change nothing: report `STATUS: BLOCKED` with the
  command and the last thirty lines of its output. Never run a failing command again until it
  passes: a test that needs a second chance is still flaky, and that is the finding.
- **Long ones, which only the gate runs** after you (do not start them): the 20-run proofs of
  every repaired test under load (`node autobuild/steps/tfx1-proof.mjs proof accept-… --load …`),
  the full-suite timing of `units.test.ts` (`… units-full accept-units-full`), the whole-file
  browser proof, the proof of `e2e/crm.spec.ts:81` (`accept-crm81`) and the full `pnpm test:e2e`. Each writes its summary line to
  `.tmp/tfx1-accept-<name>.log`, which TFX1S08 reads; a failure leaves a marker, so a pass on the
  gate's rerun does not count. The exact commands are this step's `checks` in `autobuild/plan.json`.

**TK4 and `e2e/blocks-actions.spec.ts:61`.** Run `git fetch origin main` (read only) and find
whether track TK4 is merged into `main` (`git log --oneline origin/main --grep TK4`) and whether
`main` changed `e2e/blocks-actions.spec.ts` since this track's plan commit
(`git log --oneline origin/main -- e2e/blocks-actions.spec.ts`). If TK4 is merged and that test was
not changed (TK4's QK4.6 not done), say so under "For the chain session": the test is then this
track's to repair in a follow-up.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` ("KPIs of this track")
- `autobuild/plan.json`: the `checks` of this step
- `autobuild/reports/TFX1S01.md` (the blocked first attempt), `TFX1S01a.md`, `TFX1S01b.md`,
  `TFX1S01c.md` and `TFX1S02.md` to `TFX1S06.md`, and their `.review.md` files: status, deviations, product bugs,
  anything listed for the chain session

## Owns

- Nothing but your report. `autobuild/kpi.json` and `docs/KPI_LOG.md` are written by the KPI
  commands themselves.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; the documents (TFX1S08's);
  `docs/acceptance/**` (run no `pnpm accept:run`); frozen contract files.

## Interfaces

- Consumes: everything the track built.
- Provides: the report TFX1S08 writes from, with these headings: `Readings` (one line per command
  you ran, with the numbers), `Per test` (one line per repaired test: cause, repair, product bug
  yes or no, from the step reports; `e2e/builder-page.spec.ts:30` with both draft-store repairs,
  TFX1S01a's and TFX1S01c's; for `e2e/crm.spec.ts:81` and `e2e/blocks-board.spec.ts:88` TFX1S01b's
  outcome per test, which can be "not reproduced, not verified"), `Not verified` (at least: GitHub's
  checks of the pull request; :88 when TFX1S01b says `Reproduced 88: no`, crm :81 when it says
  `Reproduced crm81: no`; that 20 runs cannot rule out a flake rarer than about 1 in 20; the long proofs, which
  the gate runs after this report), and `For the chain session` (every item the reports of TFX1S01,
  TFX1S01a, TFX1S01b, TFX1S01c and TFX1S02 to TFX1S06 and their reviews left for it, the TK4 finding above, anything you saw).

## Done when

Before the commands: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0.
- `node autobuild/steps/tfx1-proof.mjs flaky && node autobuild/steps/tfx1-proof.mjs loosen --track && node autobuild/steps/tfx1-proof.mjs kept --track`
  exits 0 (no TFX1 check passed only on a rerun; nothing loosened; every case kept).
- `node tools/checks/report.mjs` and `node tools/checks/report.mjs --extras` print `report: ok`;
  `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- No migration was added by the track (the plan's check: no file added under `packages/db/migrations`).
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- The report has the four headings of "Interfaces", filled in, and the TK4 finding.

## Out of scope

- Any repair, even of a one-line problem: report it.
- The long proofs (the gate's), the documents (TFX1S08), `autobuild/FINDINGS.md` (the chain session marks it).
