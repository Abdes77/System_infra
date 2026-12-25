# TUI06S17a review

The documents are right in nearly everything I held against the code. One statement for go-live was wrong, four were
imprecise; all five are corrected. Five `FINDINGS:` lines of the builder's report are out of date: **apply the corrected
lines below, not those**. I did not edit `autobuild/reports/TUI06S17a.md` (rule 11).

## Problems found

1. **Medium, corrected. `docs/HUMAN_TODO.md` 11.TUI06-1** said that no connector signs in with OAuth yet. Seven do since
   main was merged: `google-calendar`, `microsoft-calendar`, `google-ads`, `meta-ads`, `microsoft-ads`, `tiktok-ads` and
   `linkedin-ads` (`packages/server/src/connectors/types/`, all `flow: 'code'`). The sentence came from TUI06S14a's
   report, true on its day. The entry now says to check "Connect" with the first of them that has its client id and
   secret, and points to 12.TSCH2-1 and 12.TSCH2-2.
2. **Medium, not corrected in place: five `FINDINGS:` lines of the report** (next section).
3. **Low, corrected. `docs/BLOCKS.md`**: "ask `hasMoneyRates()` before anything mounts `useMoney`" contradicted
   `MoneyControl`, which calls `useMoney` in every workspace. The text now speaks of what converts and names the exception.
4. **Low, corrected. `docs/ARCHITECTURE.md`**: "Show errors" also needs `records.csv` (`ScheduleRow.tsx`); and
   `TABLE_HEAD_CLASS` is not on the Connections page, whose older table has plain heads.
5. **Low, corrected. `docs/BUILD_REPORT.md`**: "the two new counters" now names the limits `datasources.calls_month` and
   `imports.schedules`.
6. **Low, corrected. `docs/HOWTO.md`**: says that `FormDrawer` gives the focus back itself.

## Corrections to the lines for the track session

Read against this branch and `origin/main` 8a8fd3a7.

Drop these two, both repaired:
- `TUI06S10`, `tailwind.ts`: both apps read `packages/builder/src` since fe9a4e236, which is in this branch and in main.
- `TUI06S16`, `experiments.test.ts` "TAB1 attack 6": main now passes over scratch schemas that are gone (42P01).

Replace these three (the `TUI06S15a` layout row, the row of tests red under load, the `connections.oauth.status` row):

FINDINGS: | 25 Dec 2026 | TUI06S15a | `packages/ui/src/layout`, `DialogTitle` of `@erp/ui` | the shell lets a wide page widen the window (this track's pages hold themselves back: `contain: inline-size` in `parts/PageFrame.tsx` and on the Connections page); `leading-none` crowds a long dialog title | TUI01 |
FINDINGS: | 25 Dec 2026 | TUI06S15a | `packages/db/test/migrate/invalid-index.test.ts` | red once under the whole suite's load and green alone (5 s limit; cause inferred); `totals-tenant-parallel.test.ts` and `rollup/store-answer.test.ts`, red the same way, were changed for it on main (15db2044a, 923ea823c) | keeper |
FINDINGS: | 25 Dec 2026 | TUI06 closing (D6) | `connections.oauth.status` | no member says whether an outside account can renew itself; the page infers it from the flow | the next track that changes the OAuth connections (calendar and advertising connectors use them) |

The other rows stand. The `not_before` row is still open on main: `tick.ts` is unchanged there and only the test's set-up
moved. The ready message should name only `invalid-index.test.ts` as red under load and not yet repaired.

The `UI_DEFERRED:` lines: each of the 14 quoted starts finds exactly one row. Row 67 is right: main's staff app offers
neither limit by name. `registerShellEntries` is not in main 8a8fd3a7. The four commits of `FABLE_OWED:` exist. The report
has five `For the track session:` lines where the brief asks for one; each is complete.

## Not a problem, checked

- D1 to D7 are the spec's words. K1, K2, K6, accessibility, verify, own specs, browser seconds and import timing agree
  with `kpi.json`, `suites.json`, the gate's log and the step reports.
- The rows copied from main into `docs/BUILD_REPORT.md` stand in main too.
- No line of a shared document was removed against the step's base (`git diff --numstat`: 0 in all six). The track changed
  no migration, no variable, no feature key and no API contract.

No product code, test, frozen contract file or check was changed. The paths the prompt lists are as they were (faults planted there were taken out).

## Ran

- `pnpm test` on `import-jobs.test.tsx`, `use-import-jobs.test.tsx`, `tools/bundle/test`, `import-reasons.test.ts`: 6 files,
  76 passed. These hold statements of the new section; the step has no tests of its own.
- Four planted faults, each caught:
  - a start allowed after somebody else signed in (`use-import-jobs.ts`): 2 tests red
  - an effect on import (`tableHead.ts`): 1 test red
  - the reason `no_rows` without a text (`imports/reasons.ts`): 1 test red
  - the first `kpi:k1` row saying `pass`: `report.mjs --extras` exit 1
- Taking them out: my backup copies had failed (the name was taken in the scratch folder), so I wrote the three code files
  back from `HEAD`, which they equalled before, and put the one word in `BUILD_REPORT.md` back by hand.
  `git diff apps packages tools` is empty, and the three test files pass again (16 passed).
- After the last change: `pnpm check` exit 0; `node tools/checks/report.mjs --extras` exit 0; `owner-docs.mjs` exit 0;
  `findings.mjs --schema` exit 0. A script looked for every source path named in the three guides: all exist.
- Not run: the full `pnpm verify` (the brief says so), and no browser suite.

## Read

- Whole: the brief, the diff, the builder's report, reports TUI06S15c and S16a, `closing-notes.md`; `data-in-pages.tsx`,
  `parts/*`, `oauth-accounts.tsx`, `MoneyControl.tsx`, `MoneyValue.tsx`, `ConvertGate.tsx`, `import-jobs.ts`,
  `use-import-jobs.ts`, `TryPanel.tsx`, `tableHead.ts`, `tools/checks/report.mjs`, `blocks-side-effects.test.ts`,
  `apps/client/tailwind.ts`, `apps/admin/tailwind.ts`.
- In part: `autobuild/SPEC.md` 6 to 9, `cache.ts`, `RuntimeDataProvider.tsx`, `hooks.ts`, `api.ts`, `imports.tsx`,
  `Runs.tsx`, `ScheduleRow.tsx`, `UsedCurrencies.tsx`, `sections.ts`, `connections.ts`, `SourceForm.tsx`, `manual-rates.ts`,
  `screen-refs.ts`, `csv.ts`, `records-import.ts`, `tick.ts`, `features.ts`, the contracts of connections and import
  schedules, `connectors/types/`, `import-reasons.test.ts`, `import-effects.ts`, `kpi.json`, `suites.json`,
  `UI_DEFERRED.md`, `FINDINGS.md`, `FABLE_OWED.md`, `docs/OPEN_QUESTIONS.md`, and main's changes since f4948a84c to the
  files the findings name.
- By search only: the other TUI06 reports.
- Not checked again: the causes behind the findings on `store.ts`, `builder.tsx`, `csv-import.ts` and the 2,246 of 4,000
  probe; I took those from the step reports.
