# TDSNS14 · Acceptance of track TDSN: verify, the browser suite unchanged and green, K1, K2, K6, K4, the design KPIs and QDSN.8, the documents, the build report section

## Outcome

The track's acceptance is measured and written down. You write the track's section of
`docs/BUILD_REPORT.md` and run the short acceptance commands; you repair nothing (code, tests,
checks and the documents of TDSNS13 are protected). **If any command you run fails, write
`STATUS: BLOCKED` with its output** (a retry cannot change protected code; the track session
decides).

**The gate's runs are the measurement.** After your report the gate runs the checks of this step in
this order, cheap first: the build report text; `frozen.mjs --reviewed` and `e2e-gate.mjs
--reviewed`; the browser suite unchanged since the last merge of `main` into the track (main itself
changed `e2e/pwa/pwa.spec.ts` and `tools/accept/suites.json` before that merge); the documents of
TDSNS13; the design tests and `apps/client/test/page-data-pages.test.tsx` (KDSN1, KDSN2, KDSN4);
`pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k6 --gate`
against main; `pnpm kpi:k4 --gate`; `pnpm test:pwa`; the full `pnpm test:e2e` last (at least
`minPassed` of `tools/accept/suites.json` passed, nothing failed, flaky or skipped, the Playwright
summary at most 35.0 minutes, log in `.tmp/tdsn-e2e-gate.log`). K1, K2, K6 and K4 write their
readings to `autobuild/kpi.json` and `docs/KPI_LOG.md`.

**What you run yourself** (one at a time; `pg_ctlcluster 16 main start` first): `pnpm verify`; the
report-text, reviewed, unchanged-suite, documents and design-test checks (copy them from
`autobuild/plan.json`); `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `pnpm kpi:k6 --gate` (each
a few minutes) so the report can quote readings. This duplicates the gate's K1, K2 and K6 runs; that
is accepted: the report needs readings before the gate runs. Do not run `pnpm kpi:k4`,
`pnpm test:pwa` or `pnpm test:e2e` (long; the gate's runs are the readings): the report names them
as measured by the gate, with their target, the log file and the `kpi.json` key the track session
quotes. K6 against main: `git show <last merge of main>:autobuild/kpi.json` holds main's reading
(57 ms, 297.79 kB at the merge of 15 December 2026); the gate accepts navigation p95 up to
main + 15 ms (run-to-run noise) and the shell up to main + 5 kB gzip.

The first track commit is `first=$(git log --reverse --format=%H --grep='^autobuild: plan for
erp-final-TDSN' | head -1)`; the last merge of main is `git log --merges --first-parent --format=%H
-n 1 $first..HEAD` (the first track commit when there is none). The checks compute both themselves.

Write `## Final build, track TDSN` as the last section of `docs/BUILD_REPORT.md`, in the style of the
sections before it: what the track adds (design packs as data, `@erp/config/design`, the two packs,
the provider, the shell layouts, the `design-colors` check, `design.packs` and the four procedures,
`design.manage`, the `/api/design/default` routes; and QDSN.8, added on resume: TDSNS15's loaders
of `/` and `/p/`), what changes for people using the app (no look changes until staff choose another
default or a workspace with `design.packs` chooses a pack; no new screen; `/` with a home page and
the `/p/` pages keep the previous page until their data is there instead of an empty area or the
blocks' loading texts), a table of the KPIs with target, reading and verdict (KDSN1, KDSN2, KDSN4,
K1, K2, K6 with main's reading beside it, `pnpm verify`; K4, `pnpm test:pwa` and the browser suite
"measured by the gate" with their targets), the steps done (TDSNS01 to TDSNS15) and anything
blocked, the independent review (TDSNS10, its findings, including the merge's isolation lines),
a line `Not verified:` (at least: the look of `compact-dark-topbar` in a real browser, since no
browser test was added; the pickers, deferred) and a line `Left to the chain session:` (the Fable
second look of TDSNS10, quoting the gate's K4, PWA and browser-suite results). Add `- TDSNS14:`
lines to `docs/DECISIONS.md` for any reading you had to interpret.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` (KPIs); `autobuild/plan.json` (`kpis`, this step's `checks`); the reports
  `autobuild/reports/TDSNS*.md` (Deviations, Skipped); `autobuild/reports/TDSNS10.md` (findings)
- The last section of `docs/BUILD_REPORT.md` (now `## Final build, track TPERF`) for the style;
  `autobuild/reports/TDSNS15.md` (QDSN.8: cold start, blocks left with their loading text)
- `docs/HOWTO.md` "Commands" (what each KPI command does)

## Owns

- `docs/BUILD_REPORT.md` (the new last section only), `docs/DECISIONS.md` (`- TDSNS14:` lines),
  `autobuild/kpi.json` and `docs/KPI_LOG.md` (written by the KPI commands themselves), `.tmp/`

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: all code, tests and checks
  (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`), frozen contract files, the documents of
  TDSNS13 and the other shared documents, the owner's documents.

## Interfaces

- Consumes: everything TDSNS01 to TDSNS13 and TDSNS15 built.
- Provides: the readings in `autobuild/kpi.json` and the build report section, which the track
  session quotes.

## Done when

- `pnpm verify` exits 0.
- The commands you run (listed above) pass, or the report is `STATUS: BLOCKED` with their output.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TDSN` holding the KPI table, `Not verified:`
  and `Left to the chain session:`.

## Out of scope

- Repairs; the documents of TDSNS13; running K4, `test:pwa` and the full browser suite yourself.
