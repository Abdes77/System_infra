STATUS: DONE

# TIMPKS11 · Acceptance run and documents

The package was measured again and the documents describe it. KIMP2b is missed on the fresh tables (right fields
and right types); that is recorded as measured and nothing was repaired.

KIMP2a: 100 % (606 of 606 columns), held-out 100 % (218 of 218); target 95 %; met
KIMP2b: all tables right 76.4 % (282 of 369), wrong 0 % (0), type 81.9 % (50 of 61); held-out right 75.1 % (103 of 137), wrong 0 % (0), type 80.9 % (17 of 21); within the limits (60, 2, 80 %). As a whole missed, because of the fresh tables (`pass: false` in autobuild/kpi.json)
KIMP2b fresh: missed on the fresh set: right fields 45.2 % (57 of 126, limit 60 %) and right types 61.9 % (13 of 21, limit 80 %); wrong 0 % (0, limit 2 %)
KIMP9: 0 exceptions and 0 bad shapes over 5,000 generated rows and 2,000 generated tables; met
K6: start (`git show origin/main:autobuild/kpi.json`) navigation p95 80.3 ms, shell 319.71 kB; now navigation p95 67.8 ms, shell 319.71 kB; target met, the shell is the same
Deploy: nothing (no variable, start-up check or migration)

## The run

1. `pnpm test packages/intake/ tools/kpi/test/intake.test.ts`: exit 0, `Test Files 26 passed (26)`, `Tests 2057 passed (2057)`.
2. `pnpm accept:run --only check:selftest --strict`: exit 0, `selftest ok: 203 fixtures of 37 checks`. `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 53 frozen files match the manifest and are reviewed`. `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, `0 recorded exceptions are reviewed`.
3. `pnpm exec tsx tools/kpi/intake.ts --step TIMPKS11 --gate` (once): exit 0; `MISSED KIMP2b fresh right: 45.2 %, limit 60 %`, `MISSED KIMP2b fresh type: 61.9 %, limit 80 %`; `READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":76.4,"wrong":0,"type":81.9},"KIMP2bHeldOut":{"right":75.1,"wrong":0,"type":80.9},"KIMP2bFresh":{"right":45.2,"wrong":0,"type":61.9},"KIMP9":0}`.
4. `K6_STEP=TIMPKS11 pnpm kpi:k6 --gate` (once, in the background): exit 0, `K6: navigation p95 67.8 ms ...; shell 319.71 kB gzip (production build); target met`. `pnpm test:e2e` was not run, as the brief says.

## Done when

- `pnpm verify` exits 0: the lines at the end of this report.
- Commands of points 1 to 4 exit 0; `autobuild/kpi.json` has passing KIMP2a, KIMP9 and K6 and KIMP2b with `pass: false`, called missed here and in docs/BUILD_REPORT.md: the step check that compares them exits 0.
- No line removed from docs/ARCHITECTURE.md, docs/HOWTO.md, docs/DECISIONS.md, docs/KPI_LOG.md against `git merge-base HEAD origin/main` (869ea4c4d): the `git diff --numstat` check exits 0.
- Outside `autobuild/` only the track's own files differ: that check exits 0.
- The section `## 6j.` of docs/ARCHITECTURE.md names all 13 public functions, and `node tools/checks/report.mjs` prints `report: ok`.

Step checks: all pass; the three that read this report ran against its draft before `pnpm verify`, and the check of the line `Verify: exit 0` holds once that line stands below.

Deviations:

- docs/BUILD_REPORT.md got one row outside this track's section: `kpi:ai` in the Suites table. `node tools/checks/report.mjs` failed on `origin/main` itself (`no row for suite kpi:ai`, a reading of T13C and T13F without a row), and "Done when" asks for exit 0. T15VS10 did the same for other suites. It is an added line, and no row of this track's section starts with another track's id (docs/DECISIONS.md).
- The library section is `## 6j.`, because `6i` is taken (advertising signals, TADN).
- docs/BUILD_REPORT.md names `pnpm verify` without a result, because the section is written before the run; the result is here.
- The step table of docs/BUILD_REPORT.md also lists TIMPKS09, which ended blocked and was replaced.

Skipped: none (no live check in this step). UI deferred: none. Existing code (rule 14): documents only; nothing generic was written, so no search.

For the chain session:

- Full names in one column stay open: the rules do not split them (TIMPP or TIMPA).
- KIMP2b, every missed figure: fresh tables, right fields 45.2 % (limit 60 %) and right types 61.9 % (limit 80 %). Both fell from 49.2 and 66.6 % when the review of TIMPKS10 limited H7 to columns without a header, which also took the wrong fields from 1.6 to 0 %. The limits of O1 are not to be tuned against the fresh tables again.
- Foreign tables that got a type (`sale`): payments `Customer, Date, Amount, Status` and `Kund, Datum, Belopp, Status`; short invoices `Name, Customer, Date, Amount, Status`; short stock list `Name, Status, Amount`, the last with nothing open. The person sees the type before the import; TIMPA or TIMPS1 should keep that step.
- docs/design/part-40.md 14.3 no longer fits the code in two places no step may edit: map keys and choice values "compared after `normalizeHeader`" (signs such as `+` and `#`, currency signs and a minus count too); and the kind as a reason for a match, which holds only for a column without a header.
- Nobody may log the `path` of a `planSchema` error: it holds the key of an option map, which is a cell's text.
- A caller in a worker should know that 200 tables of 500 unknown headers against 50 large types took 62 s (measured in TIMPKS10); a changed plan must reach `applyPlan` as a copy.
- TIMPS adds `server` to the packages that may import `@erp/intake` (`.dependency-cruiser.cjs`).
- `node tools/checks/report.mjs` fails on `origin/main` for the row of `kpi:ai`; this track's row repairs it when it merges. Another track may add the same row; keep one.

## Full verify

`pnpm verify`, the last run of this step, after every document and reading: `Test Files 1601 passed | 26 skipped (1627)`, `Tests 64309 passed | 48 skipped (64357)`, `verify: ok in 1006.3 s`. None of the skips was added by this step.

Verify: exit 0
Verify time: 1006 s
