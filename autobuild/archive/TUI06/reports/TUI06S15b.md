STATUS: DONE

**Replanned once.** The first attempt ended BLOCKED on three points; its work was put back into the tree unchanged. What the track session changed in the plan (`autobuild/PLAN_REVIEW.md`, last section):

1. **Size.** The check "at most 1 kB over main" compared with a recorded reading (319.73 kB) that the merge-base does not build to (321.27). This step is held to 324 kB; the limit of 1 kB over main stands unchanged in the new step TUI06S15c, after the merge of main, and in TUI06S16. **It is not met yet**: this branch is 4.16 kB over the recorded base.
2. **Frozen check.** The clone was shallow and is whole now; the check exits 0 here.
3. **"Add rate".** The server half (`manual-rates.ts`, `docs/design/part-14.md`) and `screen-refs.ts` went to TUI06S15c. This step has the drawer's half.

Run again after the replan: every check of the plan but `pnpm kpi:k6 --gate` and the full verify. Those two, the browser runs and the planted faults are of the first attempt. The track session says it compared `packages`, `apps`, `e2e`, `tools`, `docs` and `autobuild/kpi.json` with the verified tree and found them identical, and then added one line to `docs/DECISIONS.md`; I did not repeat that comparison.

Menu entries: open. `git fetch origin main` in this step, read again after the replan: `origin/main` is `b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26` (at the first attempt `dcf8366bcb758e4d68cc3dce9c4e85591602bea1`). `git grep registerShellEntries` in `packages apps` finds nothing in HEAD and nothing there; the function was at the first attempt only on the unmerged branch `origin/claude/final-build-tui01` (7c5d249eb). So nothing is registered, and the three pages open by address only. To be entered once TUI01 is in main, in its form (`registerShellEntries({ key, place: 'settings', labelKey, icon, opens: { route }, feature, right, order })`):

| Address | Label | Feature | Grant | Files |
|---|---|---|---|---|
| `/settings/legal-entities` | `money:entities.menu` | `money.entities` | `customize` | `packages/server/src/procedures/money.ts`, `apps/client/src/screens/settings.legal-entities.tsx` |
| `/settings/currencies` | `money:currencies.menu` | `money.currencies` | `customize` | `packages/server/src/procedures/money.ts`, `apps/client/src/screens/settings.currencies.tsx` |
| `/settings/imports` | `imports:menu` | `imports.scheduled` | `config.edit.workflows` | `packages/server/src/procedures/import-schedules.ts`, `apps/client/src/screens/settings.imports.tsx` |

Address, label, feature and grant stand in `apps/client/src/views/settings/data-in-pages.tsx` only.

Shell gzip: base 319.73 kB, now 323.89 kB
Browser seconds: 57.8
Verify: exit 0 in 1865.6 s

## Done when

- **Menu entries**: holds, above.
- **Shell size**: holds for this step (323.89 kB, at most 324; the plan's check exits 0). `pnpm kpi:k6 --gate` exited 0 in the first attempt with navigation p95 75 ms; not run again, so `autobuild/kpi.json` and `docs/KPI_LOG.md` still hold that reading. Only 0.11 kB is left to the limit.
- **Browser seconds**: holds as a median of five runs; one of them was 64.1 s, see "Time".
- **Lists in the report**: hold. **No MUST finding open**: I read the reviews of S01a to S15a and saw none open.
- **`node tools/checks/frozen.mjs --reviewed`**: exit 0, `frozen ok: 53 frozen files match the manifest and are reviewed`.
- **Plan's checks**, run again after the replan: the test list 26 files, 817 passed; `--only typecheck`, `lint` and `check` exit 0; the greps exit 0. Beside them `tools/bundle`, `money-seams.test.tsx` and `csv.test.tsx`: 12 passed.
- **Full verify**: `verify: ok in 1865.6 s`, 73,245 passed, 50 skipped, log `verify-TUI06S15b.log` of this step, after `erp_test*` was dropped and `pnpm db:setup`, `pnpm db:migrate` ran. After it only this report changed, and the track session's line in `docs/DECISIONS.md`; verify was not repeated.
- **`docs/DECISIONS.md`**: 10 lines `- TUI06S15b:` and the track session's line at its end.
- **Order 143**: in the four changed files of `e2e/` every statement on a page or locator is awaited (searched by script and read).

## Size

The merge-base was built again in a scratch copy: it really gives 321.27 kB, not the 319.73 its `kpi.json` says. So 320.73, the limit of the first attempt, lies below what the merge-base itself builds to.

| Tree | Shell |
|---|---|
| merge-base 507155d4f, built today | 321.27 kB |
| this branch before the repair | 329.20 kB |
| this branch now | 323.89 kB |
| `origin/main` dcf8366bc (main has moved since), built in the first attempt (its `kpi.json` says 319.4) | 319.62 kB |
| main with this track merged (scratch merge, conflicts joined for the build only) | 320.65 kB |

- Cause of most of the growth: `packages/blocks/package.json` did not say that its modules do nothing on import, so everything a lazy page used of `@erp/blocks` came into the first load. It says `"sideEffects": false` now, and `tools/bundle/test/blocks-side-effects.test.ts` holds that this stays true.
- What is left of ours, estimated: `import-jobs.ts` 1.1 kB, `data-in-pages.tsx` 0.8, `Progress` of `@erp/ui` with its Radix part 0.7, styles 0.6, `page-chunk.tsx` 0.4, the block `datasource.table` 0.2.
- Tried and not kept: shorter `data-in-pages.tsx` (0.03 kB); `import-jobs.ts` loaded later (this branch gets larger, 324.78; the merged tree falls to 320.19).
- **After the merge it is still tight**: 320.65 against 320.4 (main's recorded 319.4 + 1) and 1.03 kB over main as built. If the check is then red, `import-jobs.ts` loaded later gives the 0.46 kB.

## Time

Five runs of the four files together with the final specs, in seconds. The reading is the median; one run was over 60.

| File | Budget | 1 (median run) | 2 | 3 | 4 | 5 | alone |
|---|---|---|---|---|---|---|---|
| `e2e/money-settings.spec.ts` | 15 | 11.3 | 12.7 | 10.9 | 10.3 | 11.2 | 13.4 |
| `e2e/extras/csv.spec.ts`, the 1,000 rows | 14 | 13.3 | 15.7 | 15.1 | 13.1 | 13.0 | 17.9 (before the changes) |
| `e2e/data-from-outside.spec.ts` | 22 | 18.6 | 18.7 | 18.9 | 19.1 | 17.8 | 21.8 |
| `e2e/a11y/data-in.spec.ts` | 9 | 14.6 | 17.0 | 14.4 | 14.5 | 14.2 | 13.2 |
| Sum | 60 | 57.8 | 64.1 | 59.3 | 57.0 | 56.2 | 66.3 |

- Before the changes two runs gave 49.8 and 62.4. Because of the 62.4 one page load became a move inside the app and calls that do not need each other go side by side. The gain is small; most of the difference between runs is the machine.
- `data-in` is over its own budget of 9 in every run; it goes first and pays the sign-in and the cold start. No scan, test or limit was dropped or changed. Two tabs side by side were tried and gained nothing.
- Not counted: `e2e/dialog-place.spec.ts` (5 tests, 10.8 s together); it is TUI01's and in main already.

Repairs:
- Direct import without a clear answer: the dialog says it is not known whether rows were written, reads the list again, no longer says "nothing is saved yet", and asks before the same file is sent again, also after a change of the mode. 500 and 503 count as unclear too, since rows are written one by one.
- "Add rate": the drawer says which rate the day already has and that saving replaces it; an untouched note stays, an emptied one is cleared; a rate that appeared meanwhile is shown before anything is written.
- Company drawer: a failed read of the country's usual values is said, with "Try again"; a new company is not saved while they load; nothing typed is replaced.
- Import dialog: help for "Update or create by id" (an empty cell clears the stored value, a column left out changes nothing).
- Companies and imports no longer widen a window of 768 px (`PageFrame`).
- First load: `"sideEffects": false` of `@erp/blocks`, with its test.
- Seams: one `TABLE_HEAD_CLASS` instead of four, `formatDate` of `@erp/blocks` instead of a copy, one `goTo` in `e2e/journey.ts`.

Proof: 13 planted faults, one at a time, each caught by a test, the tree the same afterwards. The new states were looked at in Chromium: the pages at 1280, 768 and 390 px and 390 px in `ar-XB`, no page wider than the window; the drawers at the same widths and the import question at 1280 and 390 px, each scanned without a finding.
Order 330: a new company or rate sends what was typed, and saving an existing rate untouched keeps its note (tests in `legal-entities-pack.test.tsx`, `currencies.test.tsx`).

Open:
- **Server half of "Add rate"** (TUI06S15c, point 3): until then a caller of `money.rates.set` other than the page still erases the note when it leaves it out. `setRate` in `packages/server/src/money/manual-rates.ts`: a missing `note` keeps the stored one (`before?.note ?? ''`), `''` sent on purpose clears it, a new row stores `''`; the audit row then shows no change of the note. Tests on the real database for kept, cleared, new and the tenant's isolation; the rule in `docs/design/part-14.md` 4.2.
- Menu entries, above (TUI06S15c looks again). The first load against main's limit (TUI06S15c, point 5).
- Between reading a day's rate and setting it another person can still set one: only the server could close that.
- A real cure for a repeated direct import is a command id on `records.importCsv` (a change of the contract). The dialog forgets an unclear import when it is closed.
- An amount saved before `money.context` has answered is stored in USD (`packages/blocks/src/blocks/form/`, TUI09).
- When only the user changes within one tenant, record entries of the person before can stay in an open tab (`clearClient`; S07's review, read, not reproduced).
- `packages/server/src/procedures/csv-import.ts`: an empty cell of a new record suppresses the field's default (the chain session has it).
- Main is not in this branch (TUI06S15c, points 1 and 2): our lists of field types need `legalEntity`, and `packages/server/src/assistant/screen-refs.ts` needs `convertMoney: plain` for `figure`, `chart`, `list`, `board`.
- An open preview may make one outside call per saved edit; "Try it" refuses after an older store error; the apps' Tailwind does not read `packages/builder`.
- Of S15a: the shell lets a wide page widen the window, `DialogTitle` has `leading-none`, a plain select on the money page, plain heads in the Connections table, the account states were not seen in a browser.
- The class of a native select stands in `parts/controls.ts` and in the builder's `OperationInputs.tsx`. The builder's `IssueText.tsx` still prints path and code for issues of kinds other than data sources (older).

Plan changes needed:
- TUI06S15c: none in its brief; it holds what this step left. For its work: the size after the merge was tight in the trial (320.65 kB against 319.4 + 1), and main has moved from dcf8366bc to b069e2035 since, so those numbers must be taken again. The trial merge had conflicts in `api.ts`, `router.tsx`, `page-data-settings.test.tsx`, `Builder.tsx`, `source.ts`, `i18n/src/init.ts` and its test, both catalogs, `RuntimeDataProvider.tsx`, `csv.spec.ts`, `tools/seed/index.mjs` and nine documents or plan files.
- TUI06S16: none; it already copies its numbers from TUI06S15c.
- TUI06S17: the architecture section should also name `"sideEffects": false` of `@erp/blocks` with its test, and `TABLE_HEAD_CLASS`. The menu entries already come from TUI06S15c; what came of the server half of "Add rate" should too.

Deviations:
- The drawer keeps the note through `money.rates.list`, not through the server rule the certain repair names; that rule is TUI06S15c's now.
- `packages/blocks/package.json` and a test in `tools/bundle/test` were changed for the size; no brief names them.
- Main's repairs of the first load were not copied by hand: the brief leaves them to chain A and the merge to the track session.
- `autobuild/kpi.json` and one row of `docs/KPI_LOG.md` hold this step's K6 reading. `autobuild/state.json` was changed before the step; not mine.

Skipped: nothing that needs an account or a key. `pnpm test:a11y` was not run whole (S16's gate does); `data-in.spec.ts` ran in every run above.

Existing code (rule 14): searched in the repository and on `origin/main` only, since all of it is specific to the platform. The test of `@erp/blocks` follows main's own `tools/bundle/test/ui-side-effects.test.ts`; after the merge the two can share their reader.
