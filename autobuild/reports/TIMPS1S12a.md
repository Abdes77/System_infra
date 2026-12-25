STATUS: DONE

# TIMPS1S12a: acceptance and documents, with two repairs

The work of TIMPS1S12 (commit 27e80fea0) holds against its evidence. No code was changed. One sentence of `docs/HOWTO.md` was corrected.

## What I compared

- **The whole `pnpm verify`.** Not run again, as the brief says. `.tmp/timps1-verify-TIMPS1S12.json`: `success` true, 116,622 tests, 116,559 passed, 0 failed, 63 pending. `.tmp/s12-verify.log` ends `verify: ok in 3104.7 s`; `.tmp/s12-verify-run1.log` shows the first, red run (1 of 116,621, `tools/tenant-restore/test/cli.test.ts`), as the report says. The only file of `packages`, `tools` or `templates` newer than the copy is `packages/server/package.json` (put back with the same content; `timps1-exports.mjs`: exactly the two lines of `exports`).
- **The tests named in S12, inside the copy:** restore 19 files, 190 passed; `server/test/intake` 50 files, 2,181 passed; `isolation/intake.test.ts` 74 passed; the restore command's test 23 passed; none failed or skipped.
- **The logs of `.tmp/s12-*.log`** against the report's readings (K1 to K7, KIMP17, the first run of 3 failed of 2,833): they agree. The report's "54 passed" for the two restore files after the fix is in no log I found (the copy has 31 tests in `swap` and `other-tenants`); both pass in the whole run.
- **Documents.** ARCHITECTURE (the track's section, the 6k sentence), HOWTO, HUMAN_TODO, BUILD_REPORT, DECISIONS, KPI_LOG, FINDINGS TIMPS1-F3 to F5 against the S12 report and the review. "Before" readings against `kpi.json` at the merge base 1d977f9e2: they agree. Checked in the code: the file names under `intake/`, the three job registrations, the two registries, `RUN_JOBS`, the one caller of `isQuiet` (`workflows.trigger`), the restore's `intake.stop` entry, `files_not_configured`.
- **The isolation review.** SHOULD 1 and 2 are repaired, with tests; SHOULD 3 to 5 are recorded as F3 to F5, F5 also under `For the chain session:`.

## What I corrected

- `docs/HOWTO.md`, "Add a source of an import", point 4: it said a run of a kind without a job "is ended at once". That holds for a cancel; the sweep ends such a run only after 8 days (`askOrEndStuck`, `packages/server/src/jobs/intake-sweep.ts`).

## Done when: the checks of the plan

All 19, run one after another after the correction; each exit 0.

| Check | Output |
| --- | --- |
| `timps1-exports.mjs`; `timps1-gate.mjs verify TIMPS1S12`, `fences`, `deleted`, `report TIMPS1S12 ...` | exit 0 each |
| shallow clone test; the `grep` of the named sections and rows | exit 0 |
| `pnpm test` of `restore/intake.test.ts` and `swap.test.ts` | 2 files, 52 passed |
| `pnpm kpi:k2 --gate` | 24,015 of 24,015 |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| `pnpm kpi:k3 --gate` | list p95 34.3 ms, grouped total 746.4 ms |
| `pnpm kpi:k4 --gate` | 0 failed of 5,102 requests |
| `pnpm kpi:k5 --gate` | signup 7.1 s, provisioning 1.12 s |
| `pnpm kpi:k6 --gate` | navigation p95 63.9 ms, shell 326.92 kB |
| `pnpm kpi:k7 --gate` | 70 of 70 |
| `ERP_SLOW_TESTS=1 pnpm test .../mark.slow.test.ts` | 4 passed; `KIMP17 runs=0 setsOff=1000 byHand=1000` |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

The KPI and acceptance commands rewrote `autobuild/kpi.json` and `docs/acceptance/suites.json` and added rows to `docs/KPI_LOG.md`. The documents keep the dated readings of S12. K6 is again above the 56.6 ms of the branch's start (63.9 ms) and at its target; K1 was not run again (214 s and 0 of 4,169 in S12; the gate of this step does not name it).

## What is not verified

- Nothing was tried on a hosted system, with a real bucket, scanner or AI provider.
- A machine with one core, and the memory of a real worker (measured: the peak of the whole test process).
- How long the swap of a restore takes with very many staged tables.
- `pnpm test:e2e` was not run (out of scope).
- Nothing in the server writes the ledger yet: the mark, settling and the links are tested with rows the tests made.
- Staging of 250,000 rows (16.5 s, TIMPS1S06d) was not measured again.
- Whether K6 is worse than `main`: the two were not measured side by side.
- Each single condition of `keepSends` was not taken out alone; a matrix of 8 cases holds it.
- The builder of S12 did not see the two tests of `settled.test.ts` red, and I did not either; I made no trial of taking a condition out. That is the reviewer's (`git diff 556afb7fa HEAD -- . ':!autobuild'`).
- Findings TIMPS1-F3, F4 and F5 are by reading, not tried and not repaired.

Deviations: the plan sets `skip_verify`, and the brief lets the copy of S12's run count, so no new whole `pnpm verify`.

Skipped: none. No live check belongs to this step.

Rule 14: nothing searched; the step writes no code.
