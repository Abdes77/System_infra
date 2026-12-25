# TUI01: merge of 17a03fcde (main 1d977f9e2 and pull request 244), 25 December 2026, after part A was closed

Parents: the branch of TUI01 at `1a78a5e8c` and `17a03fcde`, the head of pull request 244, which holds main `1d977f9e2` with 243, 246, 247, 248 and 251; merge base `0f415bde3`. Made in a side worktree, not pushed by who made it. **Not reviewed yet; no full verify and no whole browser suite ran on it** (see the end).

"Main" below is the other parent.

## The twelve conflicts

| File | Resolution |
| --- | --- |
| `apps/client/src/router.tsx` | Our structure. Main's three new routes (`/settings/legal-entities`, `/settings/currencies`, `/settings/imports`) are found by file now (below). `chunkPending` comes from `page-chunk.tsx`, where main moved it. |
| `apps/client/test/page-data-settings.test.tsx` | Both: our `withShell`, `compileAppFirst` and `vi.waitFor`; main's features, its three pages and every case. |
| `packages/blocks/src/blocks/list/Component.tsx` | Our title-row button, white card and table head; main's `ConvertGate`, `TotalsFooter` and note under the totals inside the card. The cell of the note has the card's `px-3`, as the cells above it. |
| `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md` | Both sides, main's lines first. `docs/BUILD_REPORT.md`, "Suites": main's row `kpi:k1`; ours for the same reading is dropped. Two paragraphs of TUI06 (ARCHITECTURE, HOWTO) that described the removed file `data-in-pages.tsx` now say where the pages stand. |
| `docs/DECISIONS.md` | Both sides, ours first: our two lines belong to the section above main's new headings. One line for this merge added. |
| `autobuild/kpi.json` | Main's readings. |
| `docs/acceptance/suites.json` | Main's, but `test:a11y` is ours (33 passed against 31). `test:e2e` passed 216 on both sides: main's. |
| `tools/accept/suites.json` | Main's; the floor of `test:a11y` is the larger number, 33 (main 31). `test:e2e` is 216 on both sides. |

## Brought over to our list

| Key | Feature | Right | Before (main) | After |
| --- | --- | --- | --- | --- |
| `legal-entities` (Settings, "Company", order 42) | `money.entities` | `customize` | A route; the page checks feature and grant itself (`views/settings/data-in-access.ts`). Opened by address only, no menu entry. | `screens/settings.legal-entities.tsx`; entry in `packages/server/src/procedures/money.ts`. |
| `currencies` (Settings, "Currencies", order 44) | `money.currencies` | `customize` | the same | `screens/settings.currencies.tsx`; entry in `money.ts`. |
| `imports` (Settings, "Imports", order 92) | `imports.scheduled` | `config.edit.workflows` | the same | `screens/settings.imports.tsx`; entry in `packages/server/src/procedures/import-schedules.ts`. |

Exactly what TUI06 asked for (`autobuild/archive/TUI06/SPEC.md`, "Never touched"). Who may open a page or call a procedure is as before; **new is that they see it listed in Settings**. A member who holds only `config.edit.workflows` now also sees "Imports". None is `soldApart`. Main added no other route, menu entry or user-menu entry. `views/settings/data-in-pages.tsx` is removed: its three addresses, chunks and loading texts are the three files of `screens/`.

## Joins repaired

1. `apps/client/test/shell-of.ts` and `packages/server/test/shell/entries.test.ts` know the three new entries (each feature on, off and alone; each grant alone; label, address and icon).
2. The comment of `views/settings/data-in-access.ts` pointed to the removed file.
3. `docs/HUMAN_TODO.md` said that no menu entry leads to the three pages: it says now that they are in Settings. The same remark in `autobuild/UI_DEFERRED.md` (T14E) and in TUI06's part of `docs/BUILD_REPORT.md` is that track's record and stays.

No test was red after the join. Looked at and found in order: the 29 files changed on both sides (every line main added is there, but those named above); `SCREEN_REFS` (`convertMoney` of figure, chart, board and list is there; our side changed no block setting); `packages/runtime/src/nav/prefetch.ts` is main's; main's new browser specs find the language switch and the buttons in our frame; `CsvTools.tsx` has main's dialog and our button height; no exact menu list of a browser spec is touched, since no entry of the menu was added.

Left as it is: `views/settings/parts/PageFrame.tsx` (TUI06) draws its own title, 26 px, and its main button beside it, not with `PageHeader` and `MainAction` of the shell. It works; for the look it is TUI06's or part B's.

## For the reviewer: permissions and sign-in

- `packages/server/src/procedures/money.ts`, `import-schedules.ts`: the three entries; compare feature and right with `data-in-access.ts` and with the procedures' own `meta`. `git diff 17a03fcde HEAD -- <file>` shows only the import and the entries.
- `packages/server/src/procedures/builder.ts`, `members.ts`, `billing.ts`, `me.ts` merged by themselves: `git diff 17a03fcde HEAD -- <file>` must show only our entries, `payerOf` and `priceView` (`billing.ts`) and `shell` (`me.ts`). `customerFeatures` stays on `features` of `me.get` and of `billing.plans`. Look at `packages/server/src/shell/`: it reads features on the server and answers entries, plan names and texts, not the list of features.
- `apps/client/src/screens/settings.{legal-entities,currencies,imports}.tsx`: no `entry` and no `access`, so each follows the entry with its address; the page's own check stays behind it.
- `apps/client/src/gate.ts`, `screens.tsx`, `views/shell.tsx`: unchanged by the merge.

## Checked, on the merged code

- `pnpm typecheck`: 53 tasks, no error. `pnpm lint`: exit 0. `node tools/verify.mjs --only check`: ok (41 checks with their self-tests).
- `pnpm db:setup`, `pnpm db:migrate`: ok, nothing left to apply.
- One vitest call over `apps/client/test packages/ui packages/blocks/test packages/builder packages/i18n packages/runtime/test/{render,nav} packages/server/test/{shell,procedures}`, `crm-template-reach`, `assistant/screens`, `billing-stage/matrix`: 301 files, 4,686 tests passed.
- A second one over `tools/bundle tools/seed packages/runtime/test/{inbox,data,money}`, `packages/server/test/settings-module`, `packages/config/test/nav-icons.test.ts`, `packages/server-admin/test/crm-upgrade-today.test.ts`: 71 files, 1,459 tests passed.
- `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs --extras`: ok. `findings.mjs --report --write` changed nothing that is open.
- `pnpm bundle:report`: the first load of the client is **343.51 kB** of 350 (ours 339.76, main 325.57).
- In a browser, because only there the server's new entries, the gate and TUI06's pages meet our frame: `e2e/money-settings.spec.ts`, `e2e/data-from-outside.spec.ts`, `e2e/a11y/data-in.spec.ts` (both directions, 1280 and 390 px), `e2e/navigation.spec.ts`: 5 passed.

## NOT run

- `pnpm verify` as a whole, the whole browser suite, `pnpm test:a11y` as a whole, `pnpm test:pwa`, any KPI (`kpi.json` holds main's readings; K1 and K6 were touched by this track and are to be taken again), any picture.
- Afterwards, as CHAIN.md asks: the track's suites with `pnpm accept:run --only <suite>`, then `node tools/accept/run.mjs --floor --raise`: main's and our new browser tests together are more than either floor. The time limit of the browser suite is to be watched: both sides added tests.

## Second step: 215b525ba (pull request 254, keeper's repairs 10 to 12)

- `apps/client/test/navigation.test.tsx`: both sides compile the app before the first test; ours (`compileAppFirst`) stays, the other hook goes, by the chain session's ruling.
- `autobuild/FINDINGS.md`: both sides; TUI06-close-12, 13 and 14 stood twice, the repaired lines stay.
- `docs/BUILD_REPORT.md`: both sides' sections.
- Everything else merged by itself.
