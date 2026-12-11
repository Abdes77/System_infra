# TDSNS12 · Acceptance of track TDSN: verify, the browser suite unchanged and green, K1, K2, K4, K6, the design KPIs, the build report section

## Outcome

The track's acceptance is measured and written down. You run the acceptance commands, quote their
results and write the track's section of `docs/BUILD_REPORT.md`; you repair nothing (code, tests and
checks are protected; a failure is reported, not fixed here).

Run, one at a time (browser suites share ports and a database; start the database first with
`pg_ctlcluster 16 main start`), and quote the result of each:

1. `pnpm verify`.
2. The design KPIs: `pnpm test packages/config/test/design packages/ui/test
   apps/client/test/design-tokens.test.ts apps/client/test/design-switch.test.tsx
   apps/admin/test/design-switch.test.tsx` (KDSN1 token snapshot and compile test; KDSN2 switching
   without reload or remount).
3. The browser suite unchanged: no file under `e2e/`, no `playwright*.config.ts` and no
   `tools/accept/suites.json` differs from the track's first commit; then `pnpm test:e2e` (about
   35 minutes: run it in the background and wait) passes with at least `minPassed` of
   `tools/accept/suites.json` and nothing failed, flaky or skipped.
4. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` (the track touched permissions and a tenant table).
5. `pnpm kpi:k4 --gate` (the track added migrations: `autobuild/CHAIN.md`, "A track is finished when").
6. `pnpm kpi:k6 --gate`, and K6 against `main`: `git show <first track commit>:autobuild/kpi.json`
   holds main's reading (about 58 ms, 296.14 kB); the shell may not grow by more than 5 kB gzip.
7. `node tools/checks/frozen.mjs --reviewed && node tools/checks/e2e-gate.mjs --reviewed`.

The first track commit is `git log --reverse --format=%H --grep='^autobuild: plan for erp-final-TDSN'
| head -1`.

Write `## Final build, track TDSN` as the last section of `docs/BUILD_REPORT.md`, in the style of the
sections before it: what the track adds (design packs as data, `@erp/config/design`, the two packs,
the provider, the shell layouts, the `design-colors` check, `design.packs` and the four procedures,
`design.manage`), what changes for people using the app (nothing until staff choose another default
or a workspace with `design.packs` chooses a pack; no new screen), a table of the KPIs with target,
reading and verdict (KDSN1, KDSN2, K1, K2, K4, K6 with main's reading beside it, `pnpm verify`, the
browser suite), the steps done and anything blocked, the independent review (TDSNS09, its findings),
a line `Not verified:` (at least: the look of `compact-dark-topbar` in a real browser, since no
browser test was added; the pickers, deferred) and a line `Left to the chain session:` (the Fable
second look of TDSNS09, the `UI_DEFERRED.md` rows). Add `- TDSNS12:` lines to `docs/DECISIONS.md`
for any reading you had to interpret.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md` (KPIs); `autobuild/plan.json` (`kpis`); the reports `autobuild/reports/TDSNS*.md`
  (Deviations, Skipped); `autobuild/reports/TDSNS09.md` (findings)
- The last section of `docs/BUILD_REPORT.md` (`## Final build, track TDEP`) for the style
- `docs/HOWTO.md` "Commands" (what each KPI command does)

## Owns

- `docs/BUILD_REPORT.md` (the new last section only), `docs/DECISIONS.md` (`- TDSNS12:` lines),
  `autobuild/kpi.json` and `docs/KPI_LOG.md` (written by the KPI commands themselves)
- `.tmp/` scratch logs

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: all code, tests and checks
  (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`), frozen contract files, the other shared
  documents (TDSNS13 writes them), the owner's documents.

## Interfaces

- Consumes: everything TDSNS01 to TDSNS11 built.
- Provides: the readings in `autobuild/kpi.json` and the build report section, which TDSNS13 and the
  track session quote.

## Done when

- `pnpm verify` exits 0.
- Every check of this step in `autobuild/plan.json` passes (the gate runs them again after you).
- `docs/BUILD_REPORT.md` ends with `## Final build, track TDSN` holding the KPI table, `Not verified:`
  and `Left to the chain session:`.

## Out of scope

- Repairs (a failing command is reported with its output); the documents of TDSNS13.
