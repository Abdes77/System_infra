# TUI18: fifth merge of main, 30 December 2026

Merged into `claude/final-build-tui18-f-a`: main e7da8fba1 (base 79c123d8e; 1,175 files; TUI05 and TUI08 among them). Written by the agent that made the merge; an independent review is still owed (section "Open").

Commits: 80497f212, the merge, no repair in it (typecheck was green at once); a777f81740, one line of `docs/BUILD_REPORT.md`; the last one, this report. The commit before the merge, edf0541dc, is a temporary diagnosis in `tools/build/test/chat-bytes.test.ts` and stands untouched.

## Conflicts (10 files)

| File | Resolved |
| --- | --- |
| `apps/client/src/router.tsx` | main's code and its comment that lists the pages, with our `/settings/ai-replies`, `/settings/channels` and `/settings/knowledge` |
| `packages/blocks/src/fields/index.ts` | both exports, `formatMoney` and `hasTwoReadings` |
| `packages/server/test/shell/entries.test.ts` | our rows with main's `usage` after `members` and `modules` after `navigation`. The server's own orders (20, 25, 30 to 50, 55, 60 to 90, 92, 92, 94, 95, 96, 98, 99, 100) give the same; `channels` and `imports` share 92, as before, and stand by key |
| `tools/accept/suites.json` | `test:e2e` 260, `test:a11y` 61, see below |
| `docs/acceptance/suites.json`, `autobuild/kpi.json` | main's file. Nothing was measured again |
| `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both, main first; a blank line of ours that cut the table of `KPI_LOG.md` in two is gone |

- **Floors.** `playwright --list` names 260 tests for `test:e2e` and 61 for `test:a11y`. Six and one of them are this track's, so main has 254 and 60. Main's own floors (217 and 59) are older than its tests; main's floor plus ours would have put `test:e2e` below the 241 this branch already had. The full suites were not run here.
- **Our readings left out** with main's `docs/acceptance/suites.json`: `test:e2e` 241 passed in 1,999.2 s and `test:a11y` 47 passed in 365.4 s, both on 30 December before this merge.
- **Catalogs** (merged by git without a conflict), compared by value: 6,889 keys in `en` and in `ar-XB`, 0 exceptions.
- **`pnpm-lock.yaml`**: main's with our 22 lines; `pnpm install` changed nothing. `pnpm contract:record` had nothing to record; `tools/contract-frozen.json` is main's.
- **`tools/test/count-baseline.json`**: main did not touch it since the last merge, so it is main's (3,334 files, 146,838 tests) with the 63 files that differ on this branch: 3,384 files, 148,570 tests, 86 skipped, counted anew. 62 of the 63 were changed by the track; `tools/test/vitest-projects.test.ts` was read anew at the fourth merge. None of the 456 files run here has fewer tests than the baseline says.

Compared afterwards by a script over all paths: 21,410 unchanged, 1,150 changed by main only and 289 by the track only, 0 exceptions. In the 25 files both changed, the lines missing from either side are those of the table above and no others.

## What no conflict showed

1. **Repaired** (a777f81740). `docs/BUILD_REPORT.md` said that the setting `ai.sends` has no screen. It has one since TUI08, `/settings/modules/knowledge`. The knowledge page does not lead there; that is written down, not built.
2. Looked at, nothing to repair: main's new entries (`usage` 25, `modules` 55) take no address, key or order of ours; the four modules on `/settings/modules` (shell, assistant, intake, knowledge) hold no setting that our three pages edit; the assistant's rules got `settings.module.list`, nothing about the inbox; `moneyWithTwoReadings` changed, `hasTwoReadings`, which we use, did not; the new import rule `blocks-formula-server` does not touch us; the seed keeps acme's keys of ours beside the new workspace `nordic`; `tenantOrigin` is unchanged. 10 migrations from main, none from us.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm contract:record` | exit 0 |
| `pnpm typecheck` | exit 0, 58 of 58 |
| `pnpm lint` | **exit 1**, one error: the formatting of `tools/build/test/chat-bytes.test.ts`, from the diagnosis commit edf0541dc |
| `node tools/verify.mjs --only check` | exit 0, 82.1 s |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/report.mjs --extras` | exit 0 each |
| `pnpm build:widget` | exit 0: KW2 8,127, KW3 15,124 bytes of 15,360 |
| `pnpm test` with `packages/inbox-widget-client`, `packages/inbox-widget-chat`, `packages/server/test/{inbox/widget,shell,assistant,billing-stage}`, `packages/server/test/isolation/{inbox,chat-script}.test.ts`, `packages/server/test/procedures/inbox-admin.test.ts`, `apps/client/test/{inbox-setup,settings-parts,reserved-client-names}`, `packages/i18n`, `packages/blocks/test`, `tools/{build,dev,accept}/test`, `tools/bundle` | exit 0: 232 files, 6,031 passed, 271 s |
| `pnpm test` with `apps/client/test`, `tools/test`, `packages/server/test/{procedures,knowledge}`, `packages/server/test/isolation/{regions,inbox}.test.ts` | exit 0: 252 files, 5,963 passed, 397 s |
| `pnpm test:e2e e2e/channels.spec.ts e2e/website-chat.spec.ts e2e/a11y/channels.spec.ts` | exit 0: 6 of 6 passed, 46.8 s |
| `node tools/accept/run.mjs --floor` | **exit 1**, see "Open" |

## First load (`pnpm bundle:report`)

- main e7da8fba1 alone, in a clean worktree (removed): **349.99 kB** (349.98 in the order; the build id moves it by 0.01 to 0.03)
- the branch: **350.60 kB**, 0.60 over the limit of 350. This track's share is **0.61 kB**.

What the share is, by building the branch without parts of it:

| Part | kB | Cause |
| --- | --- | --- |
| `index-*.js` | 0.36 to 0.37 | the build's list of files to load ahead for each lazy page (`__vite__mapDeps`): the three files `screens/settings.{channels,ai-replies,knowledge}.tsx` and the small files the build cuts out of what they share with others (`kinds`, `connections`, `routes`, `common`, `MoneyValue`, `MoneyControl`, `bottom-bar`, `return-focus`, `useMutationState`, `flask-conical`) |
| `ui-*.css` | 0.21 | 21 rules for class names that only our pages use, in the one style sheet of the app |
| the rest | 0.03 | `bindInbox` in `apps/client/src/api.ts`, and rounding |

No code of the pages, no catalog text and no feature name of ours is in the first load.

Nothing was changed, because no small and clean change helps. Tried in the worktree:

- one chunk for `views/settings/inbox-setup` by a group in `vite.config.ts`: 407.6 to 408.9 kB, because the group draws shared libraries into the first load;
- the three pages behind one lazy file, as `views/track-pages.ts` of TUI08 does: 350.48 kB, about 0.1 less, for one more round trip at each first opening;
- all three pages and their folder taken out: 350.03 kB. So even without our pages the branch would not be safely under the limit.

It goes under the limit with TUI08's pull request (10.55 kB out by its own account): about 340.1 kB.

## Open

- **Independent review** of this merge, by an agent that did not see the work.
- **K6** is over its limit by 0.60 kB until TUI08's pull request is in main and main is merged here again. The limit was not touched.
- **`pnpm lint`** is red until the diagnosis commit edf0541dc is taken out.
- `node tools/accept/run.mjs --floor` is red on the kept entries of main: its `test:e2e` stands as "fail" (stopped at 2,400 s; red on main alone too), and its `test:a11y` counts 59 where the floor is now 61. Recorded runs of both on this branch settle it. No check of `pnpm verify` asks for it.
- **Time of `test:a11y`.** Main's recorded run took 541.4 s of the suite's 566 s with 59 tests; it has 61 now, one of them ours (about 10 s). It may be stopped on time.

## Not verified

- The full `pnpm verify` and the full browser suites, so also the floors 260 and 61 as passed tests; `test:pwa`, `test:perf`, `test:second-factor`; the KPIs.
- The rest of `packages/server/test/isolation` and `packages/permissions`.
- Main's own new code beyond where it touches the track.
