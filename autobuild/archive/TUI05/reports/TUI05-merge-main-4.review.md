# TUI05: independent review of the two merges with main (7368383903 and 334228801f), at b9da47be30

Verdict: the join is sound. No right is widened and no line or text is lost. Two repairs, neither in product code: a test of the
joined case, and a floor that counted one side only. They are uncommitted in the working tree.

## Findings

| No. | Severity | What | State |
|---|---|---|---|
| 1 | medium (proof missing, no fault found) | Nothing proved a shared or mailed screen of version 2 through the API: the helper `screenBlock` of the share suites writes `v: 1` for every block, and the generated proof (`generated.test.ts`) has both versions but calls `openShared` directly, never `screens.share`, a stored row or the copy | repaired: `packages/server/test/share/versions.test.ts`, 14 tests |
| 2 | low | `tools/accept/suites.json`: the floor of `test:a11y` was the larger of the two sides (58), not that of the joined suite. `playwright test e2e/a11y --list` gives 59 (the track's 58 and `shared-screens.spec.ts`), so the one browser test of sharing could have gone missing unseen | repaired: 59; the limit is untouched. 59 is from the list, not from a whole run |
| 3 | medium, open | The limit of `test:a11y` is main's, 566 s. The track's last whole run took 561 s for 58 tests; the joined suite has one more, 35 s in my run. On a machine as loaded as that one it goes over. Main's 46 tests took 361.7 s, so on a quiet one it should fit. Not raised here, the limits being main's | for the acceptance step |
| 4 | low, open | The readings do not belong to the joined tree. `docs/acceptance/suites.json`: `test:a11y` is main's (46 passed, below the floor of 59), `test:e2e` is the track's (18:18, timed out at 2,400 s), so the merge report's "main's" holds for the first only. `autobuild/kpi.json` is main's, K6 included | the acceptance has to measure again |
| 5 | low, open | `autobuild/archive/TUI05/steps/tui05-checks.mjs` and `tui05-iso.sh` find the repository two folders up, which since the archiving is `autobuild/archive`. `heavy pnpm ...` still works (pnpm looks upwards); `heavy node tools/...` ends with MODULE_NOT_FOUND. By reading, not tried: `tui05-iso.sh` would lay its copy over the wrong folder, and the other commands of `tui05-checks.mjs` would read the wrong paths | not changed (build files); I used `heavy bash -c "cd <repository> && ..."` and a corrected copy of the iso script |
| 6 | low, open, not of the join | `apps/client/test/shared-list.test.tsx`, "asks once at a visit, and once more at the next", failed once (4 calls for 3) while a browser suite ran beside it; alone it passed 6 of 6. The test and all of `apps/client/src` equal main's. Likely the timer that drops the cached answer (not proved) | for the keeper |

## What was checked

1. **Rights.** Read whole: the four `screen-*.ts`/`screens.ts` files, `share/{open,cut,copy,page,screen-types}.ts`, `procedures/screens-shared.ts`,
   `AnswerScreen.tsx`, `shared-screen.tsx`; in part: `share/send.ts`.
   - Every path goes through `judgeBlock`, which asks `readsVersion`, `lackedSettings` and `lacksColumns`: `screens.share` by `checkScreen`,
     `sharedGet` by `openShared` and `trimScreen`, the mailed copy by `cutForSender` and `trimScreen` before the paper is made, the card of the
     assistant by `checkScreen`. A block keeps its `v`; the client migrates it when it draws it.
   - `viewId` is `refused` in all four blocks, so it is neither stored nor opened. `createLabel` is a text and goes for everybody but the owner.
   - A condition made with a formula is stored as an ordinary `Expr` (`packages/records` equals main's), so its fields and values are judged as
     any other. A computed field over a hidden one is hidden by the policy.
   - The new test shares, opens and mails the four blocks in both versions with `convertMoney`, a hidden column, sum and sort, and a condition on a
     computed field. The colleague's answer and the paper of a sender without the amount hold nothing of it, and both versions give the same paper.
     Stored rows with a `viewId`, a future version, or without columns, grouping or measure lose those blocks.
   - The test can fail: on a private copy, taking away the older versions (4 red), `viewId` as `plain` (1), the lacked settings (1) and
     `createLabel` as `plain` (2) each turned it red.
2. **Joined code.** `procedures/formulas.ts`, `workflows/draft-policy.ts`, `caller-holder.ts` and `context.ts` equal main's; `workflows.ts` differs by
   the track's change only, and passes `draftPolicy` the same `builder` and `settled` as `formulas.ts`. Main's new `keepParsed` names only published
   template layers. In `config/src/index.ts`, `RuntimeDataProvider.tsx` and `i18n/src/init.ts` both sides' additions stand whole.
3. **Lost lines.** By script, for every file of both merges: a file changed by one side equals that side (but the two reports the merges added); in a
   file changed by both, no line of either side is missing but in the readings of finding 4, the floor, and commas in the catalogs. Every changed hunk of
   11 documents stands in one piece. `en.json` and `ar-XB.json`, key by key against the base: 4,979 and then 5,102 keys, none lost, none with an old wording;
   the two later commits changed the order only.
4. **Suites.** Against main only the floor of `test:a11y` differs, upwards; every limit is main's.

## Changed

- `packages/server/test/share/versions.test.ts` (new)
- `tools/accept/suites.json` (`test:a11y`, `minPassed` 58 to 59)

Changed frozen contract files: none by this review, and none in HEAD against main. The merge brought main's own changes of `docs/contracts/permissions.md`
and `docs/contracts/tenancy.md`. No file was copied from elsewhere.

## Run

| Command | Result |
|---|---|
| `vitest run` on `packages/server/test/share`, `assistant/screen*`, `workflows/check-draft-rights.test.ts`, `isolation-inputs`, without `*.slow.test.ts` | exit 0, 23 files, 1,017 passed; 5,000 pairs and 5,000 screens, 0 leaks |
| `vitest run packages/server/test/share/versions.test.ts` | 14 passed |
| `vitest run` on runtime (share, render, print, views, history), client `shared*`, i18n, config, blocks (text, chat), `tools/accept`, server `billing-stage` and `ai` | 150 files, 3,940 passed, 1 failed (finding 6) |
| `vitest run apps/client/test/shared-list.test.tsx`, six times alone | 41 passed each time |
| `playwright test` on `e2e/a11y/shared-screens.spec.ts` and `views.spec.ts`, on a private copy | exit 0, 3 passed |
| `vitest run tools/accept` and the new test, after the repairs | 51 passed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, after the repairs | exit 0 each |

Not run: the full `pnpm verify`, the whole browser suites, the KPI commands, the slow tests (`kill.slow.test.ts` among them). No server is left running.
