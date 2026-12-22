# TDSNS14c · Acceptance of track TDSN on a full clone (replaces TDSNS14b): verify, the browser suite unchanged and green, K1, K2, K6, K4, the design KPIs and QDSN.8, the documents, the build report section

## Why this step exists

TDSNS14b was blocked for one reason only: `node tools/checks/frozen.mjs --reviewed` (its check 2)
could not find the merge commits named by three old CONTRACT lines of `docs/DECISIONS.md`
(lines 1281, 1442 and 1646), because the checkout was shallow (`autobuild/reports/TDSNS14b.md`).
Every other command it ran passed. The track session has since fetched the full history
(`git rev-parse --is-shallow-repository` prints `false`), and `frozen.mjs --reviewed` now prints
`frozen ok: 52 frozen files match the manifest and are reviewed`. This step is TDSNS14b again:
the same brief (below), the same checks and limits, plus a first check that the checkout is not
shallow. Its id is TDSNS14c; wherever the brief below says TDSNS14b, read TDSNS14c, and the
build report section names both (TDSNS14b blocked on the shallow checkout, TDSNS14c accepted).

**Start from TDSNS14b's work.** Run `git apply autobuild/failed/TDSNS14b.patch` first: it holds
TDSNS14b's `## Final build, track TDSN` section of `docs/BUILD_REPORT.md` and its K1, K2 and K6
readings in `autobuild/kpi.json` and `docs/KPI_LOG.md`. Keep that section, correct what your own
runs change (readings, the line about TDSNS14b, the verify time), and keep it the last `## `
section of the file. Add one `- TDSNS14c:` line to `docs/DECISIONS.md` that says the acceptance
was repeated on a full clone after TDSNS14b was blocked on the shallow checkout. If the first
`pnpm verify` fails on a test that passes when run again (TDSNS14b saw one deadlock in the cleanup
of `packages/server/test/record-jobs/fields-reconcile.test.ts`), say so in the report and in the
build report's "Not verified" part; you still repair nothing.


## Outcome (the brief of TDSNS14b)

This step measures the track's acceptance and writes it down. You write the track's section of
`docs/BUILD_REPORT.md` and run the short acceptance commands. You repair nothing: code, tests,
checks and the documents of TDSNS13 are protected. **If any command you run fails, write
`STATUS: BLOCKED` with its output.** A retry cannot change protected code; the track session decides.

**This step replaces TDSNS14, which was blocked.** TDSNS14 found that the three T13A tests of
`e2e/device/warm-start.spec.ts` failed: the `/p/` loader of QDSN.8 (TDSNS15) waited for the
page's reads on a start from the device copy (`autobuild/reports/TDSNS14.md`). TDSNS14a repaired
the loader, and its gate ran that spec green (`autobuild/reports/TDSNS14a.md`). The spec is now
expected green in the full browser suite too; if it is not, that is a failure like any other.

**The gate's runs are the measurement.** After your report the gate runs this step's checks in this
order, cheap first:

1. the build report text;
2. `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed`;
3. the browser suite unchanged since the last merge of `main` into the track (main itself changed
   `e2e/pwa/pwa.spec.ts` and `tools/accept/suites.json` before that merge);
4. the documents of TDSNS13;
5. the design tests and `apps/client/test/page-data-pages.test.tsx` (KDSN1, KDSN2, KDSN4);
6. `pnpm kpi:k1 --gate`;
7. `pnpm kpi:k2 --gate`;
8. `pnpm kpi:k6 --gate` against main;
9. `pnpm kpi:k4 --gate`;
10. `pnpm test:pwa`;
11. the full `pnpm test:e2e`, last: at least `minPassed` of `tools/accept/suites.json` passed,
    nothing failed, flaky or skipped, the Playwright summary at most 35.0 minutes, log in
    `.tmp/tdsn-e2e-gate.log`.

K1, K2, K6 and K4 write their readings to `autobuild/kpi.json` and `docs/KPI_LOG.md`.

**What you run yourself**, one at a time, after `pg_ctlcluster 16 main start`:

- `pnpm verify`;
- the report-text, reviewed, unchanged-suite, documents and design-test checks (copy them from
  `autobuild/plan.json`);
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm kpi:k6 --gate` (a few minutes each), so the
  report can quote readings. This duplicates the gate's K1, K2 and K6 runs, which is accepted: the
  report needs the readings before the gate runs.

Do not run `pnpm kpi:k4`, `pnpm test:pwa` or `pnpm test:e2e` yourself (long; the gate's runs are the
readings). The report names them as measured by the gate, with their target, the log file and the
`kpi.json` key the track session quotes.

K6 against main: `git show <last merge of main>:autobuild/kpi.json` holds main's reading (57 ms,
297.79 kB at the merge of 15 December 2026). The gate accepts navigation p95 up to main + 15 ms
(run-to-run noise) and the shell up to main + 5 kB gzip.

The first track commit is `first=$(git log --reverse --format=%H --grep='^autobuild: plan for
erp-final-TDSN' | head -1)`. The last merge of main is `git log --merges --first-parent --format=%H
-n 1 $first..HEAD` (the first track commit when there is none). The checks compute both themselves.

Write `## Final build, track TDSN` as the last section of `docs/BUILD_REPORT.md`, in the style of the
sections before it. **There is exactly one such section.** If the blocked TDSNS14 left one (its
uncommitted work may have been parked by the replan), replace it with yours. Do not add a second.
The section holds:

- **What the track adds:**
  - design packs as data, `@erp/config/design`, the two packs;
  - the provider, the shell layouts;
  - the `design-colors` check;
  - `design.packs` and the four procedures, `design.manage`, the `/api/design/default` routes;
  - QDSN.8, added on resume: TDSNS15's loaders of `/` and `/p/`, with TDSNS14a's repair (a start
    from the device copy waits for no read, so the stored rows show again before `me.get` and
    `config.resolved`).
- **What changes for people using the app:**
  - no look changes until staff choose another default or a workspace with `design.packs` chooses
    a pack;
  - no new screen;
  - `/` with a home page and the `/p/` pages keep the previous page until their data is there,
    instead of an empty area or the blocks' loading texts;
  - a start from the device copy draws the stored rows at once, as before.
- **A table of the KPIs** with target, reading and verdict:
  - KDSN1, KDSN2, KDSN4, K1, K2, `pnpm verify`;
  - K6, with main's reading beside it;
  - K4, `pnpm test:pwa` and the browser suite as "measured by the gate", with their targets.
- **The steps done** (TDSNS01 to TDSNS13, TDSNS15, TDSNS14a and this step), and that TDSNS14 was
  blocked on the warm-start spec and replaced by TDSNS14a and TDSNS14b.
- **The independent reviews:** TDSNS10, with its findings, including the merge's isolation lines;
  and the review of TDSNS14a.
- **A line `Not verified:`**, with at least: the look of `compact-dark-topbar` in a real browser,
  since no browser test was added; the pickers, deferred.
- **A line `Left to the chain session:`**: the Fable second look of TDSNS10, quoting the gate's K4,
  PWA and browser-suite results.

Add `- TDSNS14b:` lines to `docs/DECISIONS.md` for any reading you had to interpret. Leave the
earlier `- TDSNS14:` lines as they are; one `- TDSNS14b:` line says that the warm-start failure they
record was repaired by TDSNS14a.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` (KPIs); `autobuild/plan.json` (`kpis`, this step's `checks`)
- The reports `autobuild/reports/TDSNS*.md` (Deviations, Skipped); `autobuild/reports/TDSNS10.md`
  (findings); `autobuild/reports/TDSNS14.md` (the blocked attempt); `autobuild/reports/TDSNS14a.md`
  and `autobuild/reports/TDSNS14a.review.md` (the repair)
- The last TPERF-style section of `docs/BUILD_REPORT.md` (`## Final build, track TVSP` or
  `## Final build, track TPERF`) for the style; `autobuild/reports/TDSNS15.md` (QDSN.8: cold
  start, blocks left with their loading text)
- `docs/HOWTO.md` "Commands" (what each KPI command does)

## Owns

- `docs/BUILD_REPORT.md` (the one last section `## Final build, track TDSN` only)
- `docs/DECISIONS.md` (`- TDSNS14b:` lines)
- `autobuild/kpi.json` and `docs/KPI_LOG.md` (written by the KPI commands themselves)
- `.tmp/`

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`:
  - all code, tests and checks (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`);
  - frozen contract files;
  - the documents of TDSNS13 and the other shared documents;
  - the owner's documents.

## Interfaces

- Consumes: everything TDSNS01 to TDSNS13, TDSNS15 and TDSNS14a built.
- Provides: the readings in `autobuild/kpi.json` and the build report section, which the track
  session quotes.

## Done when

- `pnpm verify` exits 0.
- The commands you run (listed above) pass, or the report is `STATUS: BLOCKED` with their output.
- `docs/BUILD_REPORT.md` ends with the one `## Final build, track TDSN` section, holding the KPI
  table, `TDSNS14a`, `Not verified:` and `Left to the chain session:`.

## Out of scope

- Repairs; the documents of TDSNS13; running K4, `test:pwa` and the full browser suite yourself.
