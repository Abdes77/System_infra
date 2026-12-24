# Review of TIMPL1S07: Acceptance and documents

The sections were read sentence by sentence against the code and the logs. One statement was not supported by the logs and is corrected; four
gaps are filled. Only documents were changed: no code, test, check or configuration. The builder's full `pnpm verify` therefore stands and was not run again.

## Found and changed

1. **Medium, a claim the logs do not support.** The decision line on the acceptance run said that the logs of the two stopped runs hold
   the last lines of their output and that no failed test stands in them. `accept-1.log` and `accept-2.log` hold no output of `verify` at all, only the verdict
   and the time. `docs/acceptance/suites.json` keeps the last 20 lines of a run, and the second run overwrote those of the first. So it is not known
   whether a test had failed in either run before the limit. `docs/DECISIONS.md` and `docs/BUILD_REPORT.md` now say so. The proof that the tests pass is the plain full run
   (exit 0, 1,886.1 s, 76,303 passed, 50 skipped, 0 failed; counted again in its JSON).
   The line `Verify over the limit:` in the builder's report `autobuild/reports/TIMPL1S07.md` still has the old wording; I do not edit that file. Its line `For the chain session:` does not repeat the claim.
2. **Low, failures of earlier steps were left out of the build report.** Added under "What failed or was run again": the first full verify of TIMPL1S04 (one failure, `cross-cutting.test.ts`),
   the pause in the middle of that step, and the two failures of `alert-rules.test.ts` in its review. The missed K4 run and the two stopped acceptance runs are named there too.
3. **Low, K4 readings.** The build report named two runs, while `docs/KPI_LOG.md` had three rows. The two runs of 24 December (gate: 0 of 5,109; this review: 0 of 5,116) are added.
4. **Low, `docs/ARCHITECTURE.md`.** Two lines added: `RESTORE_OUTSIDE` names the table of offers only, not both tables; and the L4 rule that no two headers of a table may become equal
   once normalized is not in this code, so TIMPL has to bring it.
5. **Low, build report.** Added the command that drops a half-built index of `4032`, and under "Not verified" that backups and dead rows were not examined for deleted texts (TIMPL1S06 said so).

## The change to `autobuild/steps/timpl1-checks.mjs`

The new rule is right. It lets the track correct its own rows `| CF-8 (TIMPL1Sxx) |` of the threat model, which the review of S06 did, and matches no row of another track. Like the older
two patterns it would also let such a row be deleted without a replacement. One limit remains: in `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` the check counts a changed line of the track's own new section as
"of others". My first wording of point 4 was refused for that; I added lines instead. I did not edit the file.

## Checked without a finding

- Architecture: both table rows, the four functions, the limits, the lock and its order (withdrawal, four staff changes, deletion), the permission, the audit, the order of `checkPublish`, the format and its codes, against migrations 4030 to 4032 and the source.
- Runbook: every procedure, input, answer, refusal code, reject reason and what a withdrawal does.
- Build report: models and attempts against `state.json`, the plan and the commits; every reading against its log. The failed request came 31 s after the migrations and 17 s after the switch to build B, while the online steps ran.
- That attempt 1 failed by the orchestrator's own change, and that no builder ran, is said in the build report, the decisions and the builder's report.
- Nothing was copied from elsewhere, so no row in `THIRD_PARTY.md` is due. No screen, no stub, no secret.

## Checks run

The step's gate, every command, after K4 and on the final documents where they matter: `report`, `accepted`, `docs`, `validate.mjs --pass K1 --pass K2 --pass K4`, no deleted file, `packages/intake` unchanged against 21abb65dc,
`frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `static`, `check:selftest`, the two KIMP54 files (70 passed), and `K4_STEP=TIMPL1S07 pnpm kpi:k4 --gate` (0 failed of 5,116, 1,535 job events, 0 lost, 0 twice).
All pass. `docs` failed once, on my own wording (above), and passes now. K4, `check:selftest` and the KIMP54 files ran before the last edits of the documents. `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.
K1 and K2 were not measured again; their logs were read.

## For the orchestrator

- `origin/main` has moved from 21abb65dc to 0f71ee659 since the builder's report, which still names the old head. Nothing of it was merged or tested here.
- I could not check the statement that the permission system refused an hourly check-in.

Frozen files changed: none.
