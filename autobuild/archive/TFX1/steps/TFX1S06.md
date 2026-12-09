# TFX1S06 · report.mjs: the build report gets its kpi:jobs suite row, and a test covers the check

## Outcome

`node tools/checks/report.mjs` and `node tools/checks/report.mjs --extras` print `report: ok`
and exit 0 (QFX1.3), because `docs/BUILD_REPORT.md` has the row the check looks for, and a test
covers how the check treats a suite id like `kpi:jobs`.

What was found while this plan was written: both commands print
`report: failed:` / `no row for suite kpi:jobs` and exit 1 (the finding said exit 0; it is not
part of `pnpm verify`, which is why nothing turned red). The cause is not the checker:
`docs/acceptance/suites.json` has had a reading for the suite `kpi:jobs` since track T02A
(`{ id: 'kpi:jobs', command: 'pnpm kpi:jobs --gate', result: 'pass', seconds: 415.4 }`), and
the table of the section `## Suites` of `docs/BUILD_REPORT.md` has no row whose first cell is
`kpi:jobs`. The check is right, so it stays exactly as it is.

1. **The row.** Add one line to the table under `## Suites` in `docs/BUILD_REPORT.md`, right
   after the row that starts `| kpi:fleet |`, in the shape of its neighbours:

   ```
   | kpi:jobs | `pnpm kpi:jobs --gate` | pass | 415.4 | <what it covers> |
   ```

   where the
   result and the seconds are read from the `kpi:jobs` entry of `docs/acceptance/suites.json` and
   "what it covers" is one sentence from the rows `KJ1` to `KJ3` of the same report (track T02A:
   no job lost or run twice while the worker is killed, p95 commit to handler start, p95 wait of
   one tenant beside another's queue). Nothing else in the report changes.
2. **The test**, in `tools/accept/test/accept.test.ts`, in its `describe('report checker', …)`,
   in the temporary folder the file already uses (never the repository's own files): a suite
   reading `kpi:jobs` without a row gives the error `no row for suite kpi:jobs`, and with a row
   `| kpi:jobs | … | pass |` gives none (a suite id with a colon is matched like any other). Do not
   add a case that runs `checkReport()` on the repository itself: it would turn every later
   track's `pnpm verify` red between its acceptance and its documents step, a change outside this
   track. Instead, write in your report, for the chain session: "run `node tools/checks/report.mjs`
   in every docs step".

Rule 14 of `autobuild/RULES.md` does not come into play: no generic code is written.

## Read

- `tools/checks/report.mjs` (all; do not change it)
- `tools/accept/test/accept.test.ts` lines 1 to 40 and 205 to 260
- `docs/BUILD_REPORT.md` lines 76 to 110 (the Suites table) and the rows `KJ1` to `KJ3`
  (`grep -n '^| KJ' docs/BUILD_REPORT.md`)
- `docs/acceptance/suites.json`: the entry `kpi:jobs` (`node -e` it; the file is long)

## Owns

- `docs/BUILD_REPORT.md`: the one added row
- `tools/accept/test/accept.test.ts`: the added cases

## Do not change

- `tools/checks/**` (among them `report.mjs`: the check is right), `tools/accept/run.mjs`,
  `tools/accept/suites.json`, `docs/acceptance/**`, `tools/kpi/**`: a reading or a check made to
  fit would loosen it.
- Everything under `packages/`, `apps/`, `e2e/`; frozen contract files; any other line of
  `docs/BUILD_REPORT.md`.

## Interfaces

- Consumes: `checkReport({ root, extras })` of `tools/checks/report.mjs`.
- Provides: for TFX1S08, in your report, one sentence on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- `node tools/checks/report.mjs && node tools/checks/report.mjs --extras` prints `report: ok`
  twice and exits 0.
- `pnpm test tools/accept/test` passes, the new cases included.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S06 && node autobuild/steps/tfx1-proof.mjs loosen TFX1S06 && node autobuild/steps/tfx1-proof.mjs kept TFX1S06` exits 0.
- `git diff --numstat` of `docs/BUILD_REPORT.md` shows 1 added line and 0 removed.
- The report says what the cause was, that the checker was not changed, and has the line for
  the chain session above.

## Out of scope

- The track's own section of the build report (TFX1S08).
- Other suites or KPI rows of the report, even if they look stale: name them for the chain session.
