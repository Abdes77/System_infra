STATUS: DONE

# TUI05: merge of main 5067f0a71 into the track (87c950dfa), and S19, S26, S27, S29 on top

Verify: shared run, not run yet

Merge base 55ff2d86d. Main brings 1,070 commits and 1,965 files; 46 files were changed by both sides, 21 were in conflict. The merge is one commit; the four steps are one commit each above it, none sharing a file under `packages`, `apps`, `tools` or `e2e`.

## The conflicted files

| File | How it was joined |
| --- | --- |
| `packages/server/src/workflows/draft-policy.ts` | main's, whole. It is this track's function with the repair of TUI05-F1 and F2; name, arguments and meaning are the same, so no caller changed. `procedures/formulas.ts` equals main's; `procedures/workflows.ts` keeps S11c's `draftHolder`, which passes the feature `builder` |
| `packages/server/test/procedures/formulas-draft-types.test.ts` | main's, whole: every case of ours is in it. Main turned two expected names round (the repair) and hooks `draftStackOf` |
| `packages/builder/src/forms/ExprEditor.tsx` | the track's editor over `ConditionLines` with `omit` and the waiting amount; main's language in reading, writing and the reset. Main's named controls and its line about two readings now stand in `ConditionLines`, for both editors |
| `packages/builder/src/forms/expr-rules.ts` | both: never a guessed currency (track), the decimal sign of the language (main). `rawOf` exported, `lang` with the default `en` like its neighbours |
| `packages/builder/src/forms/SettingsForm.tsx`, `forms/index.ts` | both sides' pickers, providers and exports |
| `packages/builder/src/Builder.tsx` | the track's source with the features; main's words for a refused publish passed to `useDraftStore` |
| `packages/blocks/src/blocks/list/FilterEditor.tsx` | the track's unit picker as the value of a unit rule; main's `named` in place of the track's own label component; main's line about two readings |
| `packages/builder/test/forms/expr-editor.test.tsx`, `test/puck/visual-mode.test.tsx` | tests and imports of both |
| `packages/i18n/test/i18n.test.ts`, `tools/bundle/test/blocks-side-effects.test.ts` | both sides' entries |
| `packages/i18n/locales/en.json` | joined key by key: 3,875 in the base, 4,306 ours, 4,527 main's, 4,958 joined; no key changed by both, none lost |
| `packages/i18n/locales/ar-XB.json` | made by `pnpm i18n:test-language` |
| `e2e/org-units.spec.ts`, `e2e/a11y/org-units.spec.ts` | see "The organisation tests" |
| `docs/BLOCKS.md` | 17 block types: main's `module_panels`, ours `datasource.table` and `timeline` |
| `docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `e2e/README.md` | both sides. F1 and F2 are marked as repaired; the README says which tests run on `nordic` and which on `basic` |

`autobuild/kpi.json`: main's in the merge. `block-catalogue.json` made by `pnpm ai:catalogue` (17 types), in the merge only. `pnpm contract:record`: nothing to record. `pnpm-lock.yaml`: unchanged by `pnpm install`.

## The organisation tests

Both sides had taken the change of plan (30 s, twice) out by a seeded workspace: the track on `nordic`, main on `basic`. Main's new assertion, `expectBasicPlan`, only holds on `basic`, whose plan has exactly three features. So the tests run on `basic` with that assertion, as fast as on `nordic`, and move between pages with the track's `openSettings` instead of a new load. The page Groups without the feature is still opened by its address. `nordic` stays for roles, access, the network list and the audit log.

## Joined without a conflict, and corrected by hand

- **The condition editor and the decimal sign.** Main made `lang` a needed argument of `majorToMinor` and `minorToMajor`. `condition/model.ts` (`fromLines`, `toLines`) and `condition/words.ts` (`sentenceOf`) take it now, last, `en` by default; `ConditionEditor`, `ConditionLines` and `ConditionWords` pass the person's. When the language changes while lines are open, `linesIn` writes the amounts anew and keeps unfinished lines; the caller hears of it only when a text became readable or no longer is.
- `moneyWithTwoReadings` (`blocks/src/fields/format.ts`, main's) also looks into the list of "is one of", and not at the value left in a rule "is empty".
- The value controls of a condition carry a `title` beside their label, as main's test asks of every control.
- `blocks/form/money.tsx`: `readAgain` writes and reads the amount in one fixed language; nobody sees that text.

## Tests changed

- `packages/server/test/workflows/check-draft-rights.test.ts` (S11c): with the feature `builder` off, the fields only the draft has (four cases) are now asked for as "does not exist". That is main's repair of F1 and F2, which the same function brings to `workflows.check`. Staff still see them.
- `packages/blocks/test/form-block-formula.test.tsx`: main hides a field whose default reads a hidden field, not its default alone (`docs/contracts/configuration.md` §5.5). The person of that test sees `title` only; the rules over the hidden fields are still left to the store.
- `packages/builder/test/forms/expr-editor.test.tsx`: main's test counts seven controls; this editor also has the switch "Not", which is asked for by its seen label and left out of the seven.
- `packages/blocks/test/form/money.test.tsx`: the stand-in input passes a language.
- New: `packages/builder/test/condition/language.test.tsx`; more cases in `packages/blocks/test/fields/money-text.test.ts`.

## Lines of main that are gone

Every line main added since 55ff2d86d was looked for in the joined files. Missing are only:

- `ExprEditor.tsx`: main's own `QueryBuilder` with its fields, texts and controls; `ConditionLines` draws them. `FilterEditor.tsx`: main's value control, now behind the unit picker. `expr-rules.ts`: the head of `rawOf` (exported here).
- `expr-editor.test.tsx`: one selector, see above. `org-units`: three `page.goto`, now `openSettings`. `BLOCKS.md`: one line of the list of types.

No file of main is missing. `packages/server/test/isolation/world.ts` equals main's. `packages/runtime/src/data/timeline.ts` keeps `OwnCache`, `maySend` and `readAfterRefusal`.

## The four steps: every change against the original commit

| Step | Original | Changed by hand |
| --- | --- | --- |
| S19 | 65f8733fa8 | `docs/DECISIONS.md` (a heading and blank lines before its lines) and `docs/KPI_LOG.md`: added after main's. `kpi.json` as in the original: S19's reading of K6, everything else main's |
| S26 | 5e317d1310 | nothing |
| S27 | f5cb8e23e8 | `packages/blocks/src/fields/index.ts`: main's `named` beside the new line for `modes.ts`. All other added and removed lines are the original's |
| S29 | 8468ce3642 | `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md`: its sections after main's |

**`packages/builder/src/store.ts` in S27** came together without a conflict and was read by hand: every line of S27 is the original's, and main's part stands. A refused publish loads the draft again and then says main's words about the field, with the names of the draft just loaded; a refused edit or operation says the plain error, as on main. `useDraftStore` now also translates one text itself (`draftMoved`).

## What a reviewer must read first

1. `packages/builder/src/condition/ConditionEditor.tsx`, the effect for another language, with `linesIn` in `model.ts`.
2. `packages/builder/src/forms/ExprEditor.tsx`: an amount with two readings shows both main's sentence and the track's "not saved yet".
3. `packages/server/src/procedures/workflows.ts` with main's `draftPolicy`, and the changed cases of `check-draft-rights.test.ts` (permissions).
4. `packages/builder/src/store.ts` after S27: `publish`.

## Not certain

- The example in the empty amount of a condition reads "100.00 EUR" in every language; there is one catalog text for it.
- Known and left: S19's assertion on the last column of the preview (`autobuild/handoff/TUI05/last-column-assertion.patch`) is not applied.
- K6 was not measured; only the shell was.

## The shell (`pnpm bundle:report`)

| Tree | Shell, gzip | Change |
| --- | --- | --- |
| main 55ff2d86d | 344.15 kB | |
| main 5067f0a71 | 344.25 kB | +0.10 |
| the track before this merge, 87c950dfa | 348.28 kB | |
| this merge | 348.36 kB | +0.08 |
| with the four steps | 347.74 kB | -0.62 |

By the method of the table "Shell" in `TUI05S19.md` (before and after the merge, on this branch) main added 0.08 kB. `tui05-checks.mjs` was not touched. The limit is 350 kB.

## Commands

At the tip, through `tui05-checks.mjs heavy bash tui05-iso.sh`, unless said otherwise.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | lock file unchanged; run without the wrapper |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | 45 checks with their self-test |
| `turbo run typecheck` at the merge and after each of S19, S26, S27 | 0 each | 57 packages; in a second worktree |
| `pnpm test packages/{builder,blocks,runtime,ui,config,i18n}` | 0 | 9,476 passed |
| `pnpm test apps/client apps/admin tools` | 0 | 6,191 passed |
| `pnpm test packages/server/test/{workflows,ai,assistant}` and the files on the builder, drafts, formulas and publishing in `procedures/` | 0 | 3,572 passed, 2 skipped |
| `pnpm test:e2e` with `org-units`, `a11y/{org-units,views,formulas,ai-builder,template-assist}`, `crm` | 0 | 19 passed |
| at the merge alone, before the picks: `pnpm test packages/{builder,blocks,runtime,i18n} packages/server/test/{procedures,workflows} tools/{bundle,ai}` | 1 | 9,309 passed, 7 failed in 3 files, all of this join: two tests of ours against main's stricter rules, see "Tests changed", and a call at the top of `FilterEditor.tsx`, which `blocks-side-effects` refuses. Mended; the three files and their neighbours passed after that (2,010) |
| `pnpm bundle:report` on five trees | 0 each | above; in a second worktree |

After these runs only a test (`money-text.test.ts`, green alone), `docs/DECISIONS.md` and this report were changed.

## Skipped

None. The full `pnpm verify` is the orchestrator's.
