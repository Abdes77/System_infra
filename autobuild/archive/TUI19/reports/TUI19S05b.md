STATUS: DONE

# TUI19S05b · Upgrades in waves: the page of one upgrade with its report

Verify: exit 0

## What was built

- Route `/upgrades/waves/$rolloutId?state=&wave=`, marker `care-page:wave`, in `apps/admin/src/views/care/routes.tsx` (with `TARGET_STATES` and `validateWaveSearch`).
- `apps/admin/src/routes/waves/wave/{page.tsx,wave-view.tsx,targets-view.tsx,words.ts}`; `apps/admin/src/routes/waves/control/index.tsx` (the state in words, nothing else).
- `waveQuery`, `waveTargetsKey`, `waveTargetsQuery` in `routes/waves/queries.ts`; `admin.wave` in `en.json` and the generated `ar-XB.json`; three lines in `docs/DECISIONS.md`.
- `apps/admin/test/wave.test.tsx`.

## The two full runs of `pnpm verify`

`erp_test` was dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate`) before each, with no test run or server of this container running.

1. First run: exit 1 after 1549 s. One red suite and no red case: `packages/db/test/isolation-probe.test.ts`, `role "isoprobe_erp_test_owner" cannot be dropped because some objects depend on it` (in its `dropScratch`). 1806 test files passed, 27 skipped. It is not caused by this step (the step changes nothing under `packages/db`); `autobuild/FINDINGS.md` line 130 records this failure as a race between two test files. Run alone three times: 11 of 11 passed each time. Kept: `.tmp/TUI19S05b-verify-run1.log`, `.tmp/TUI19S05b-vitest-run1.json`, `.tmp/TUI19S05b-isoprobe-alone{1,2,3}.log`.
2. Second run: exit 0 after 1511 s; 1807 test files passed, 27 skipped; 72860 tests passed, 50 skipped, 0 failed. No code changed after it began. Log `.tmp/TUI19S05b-verify.log`, record `.tmp/TUI19S05b-vitest.json`.

## Done when

- **Full verify as the gate note says**: the line above, from the second run.
- **The checks of the step** (run before the full runs):
  - `pnpm test --project browser apps/admin/test/wave.test.tsx apps/admin/test/waves.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n` → `Test Files 5 passed (5)`, `Tests 76 passed (76)`.
  - `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/waves` → `3 views get everything by props`.
  - `node autobuild/steps/tui19-checks.mjs lazy wave` → `1 marks outside the first load; first load of the console: 34 files, 457.8 kB gzip`.
  - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` → each ok.
- The other items, each in `wave.test.tsx` (16 tests):
  - `planning` with a count and no total, read again every 5 s and not in a hidden window; `empty`; `ready`.
  - Counts per state; filter by state and wave in the address; "Load more".
  - Each code of `targetReason`; an unknown code and issue as they are; words for every configuration issue code.
  - A failed customer with its message, and the sentence that failed customers are not tried again, with its link.
  - Wave 0 named as the own workspace; `name` and `subdomain` null.
  - Not found (`NOT_FOUND`, `VALIDATION`); without `upgrades.run` no call of `rollouts`; without `templates.read` the template by its id, with the reason.
- **Guards of the S02a review**: point 5 (a failed refresh is silent): the page says it, and the test goes red with the line taken out. Point 4 (double call of `ConfirmDialog`): the page has no dialog, so there is nothing to guard. A second test goes red without the re-reading of the customers when the state changes.
- **`fc.assert`**: the `git grep` of the gate note, filtered for lines without `await`, `return` or `=>`, listed none.

## Existing code

Nothing generic is in this step, so no package was searched for and no file was copied.

## Skipped

No live check. A browser test is out of scope (S10a), so the page has not been looked at in a real browser.

## Closing block

Deviations:
- The list of states is `TARGET_STATES` in `views/care/routes.tsx` and reaches the views as the prop `states`: a view may not import that file's router.
- The words for whom an upgrade is (`whomTexts` in `wave/words.ts`) repeat a few lines of the row in `waves-view.tsx` of S05a, which was not changed.
- Beyond the brief: the report shows the upgrade's settings and per wave the upgraded and failed customers; an `empty` upgrade with blocked customers says that nobody is upgraded instead of "Nobody needs this version" (`docs/DECISIONS.md`).

Plan changes needed:
- none

Browser seconds:
- none

For the chain session:
- `page-parts.tsx` and `e2e/plan-pages.ts` are unchanged.
- For S06: `<WaveControl rollout={...} />` in `routes/waves/control/index.tsx` gets a `RolloutDetail` and is handed to the view by `page.tsx` as `control`, so it may use the api. `targetReason`, `waveName` are in `wave/words.ts`; `Read`, `Stale`, `Cell` are exported by `wave/targets-view.tsx`. The page reads the customers again whenever the upgrade's state changes; its own 5 s reading runs only while `planning`.
- For S10a: the page is `/upgrades/waves/<id>`, marker `care-page:wave`.
- `packages/db/test/isolation-probe.test.ts` failed once in this step's first full run (see above). Several `erp_isoprobe_t11a_*` databases are left on the local cluster; they were not touched.
- `autobuild/state.json` shows as modified; this step did not edit it.
