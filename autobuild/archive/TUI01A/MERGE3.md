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

## Third step: 55b4bd86f (pull request 250, bundle E1: nine tracks)

Not reviewed yet. Merge base `2301e79ba`. "Main" is again the other parent. Twelve conflicts:

- `apps/client/src/router.tsx`: our structure; main's one new route, `/settings/voice`, is found by file now.
- `apps/client/src/views/shell.tsx`: ours. The bundle added one thing to it, the user-menu entry `voice` (below).
- `packages/server/src/procedures/settings.ts`: both. Main's `refuseStaffOnRecordings` and its error mapping unchanged, our entry `navigation` kept.
- `autobuild/kpi.json`: main's.
- `autobuild/FINDINGS.md`: both, main's lines first; TUI06-close-12, 13 and 14 stand once, as we had them (repaired).
- `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`, `autobuild/UI_DEFERRED.md`: both sides, main's lines first. Compared line by line: nothing either side added is lost. One line for this merge added to `docs/DECISIONS.md`.

Brought over:

| Key | Feature | Right | Before (main) | After |
| --- | --- | --- | --- | --- |
| `voice` (Settings, "Voice", order 98) | `assistant.voice` | none: every member | A route, and an entry in the user menu for every member with the feature. | `apps/client/src/screens/settings.voice.tsx`; entry in `packages/server/src/procedures/voice.ts`, as TAS3's own brief wrote down for this case (`autobuild/archive/TAS3/steps/TAS3S06b.md`, "Where it hangs"). |

Who may open the page or call a procedure is as before. **New: with this feature every member has "Settings" in the menu**, also one who has no other setting; it lists "Voice" alone. It is the first entry in Settings without a right. The icon is `message-circle`: the list has no microphone, and none was added. The bundle has no other new route, menu entry or address of the client.

Joins repaired, and existing tests changed:

1. `packages/server/test/shell/entries.test.ts`, `apps/client/test/shell-of.ts`: the new entry, on, off and alone, for each role and each grant.
2. `apps/client/test/voice-settings.test.tsx`, "shows the not-found page and asks nothing when the feature is off": red, because our not-found page has a head with `data-slot`, and the test allowed none at all. It now allows those of that head only; the calls it forbids are as before.
3. `e2e/a11y/voice.spec.ts`: goes to the page through Settings (`openSettings`) in place of the user menu.
4. `docs/ARCHITECTURE.md`, "Browser headers and the page": where the entry stands.

For the reviewer: `procedures/voice.ts` (`git diff 55b4bd86f HEAD` shows only the import and the entry) and `procedures/settings.ts` (only the import and `navigation`); that an entry without a right is meant here, and that a support session, which also sees the entry, still gets neither the switch nor a recording (the page and the server refuse, unchanged). E1-F5 (the voice page does not write late answers through `ownCache`) came with the bundle and is open.

Checked on the merged code: `pnpm db:setup`, `pnpm db:migrate` (11 files applied); `pnpm typecheck`, `pnpm lint`, `node tools/verify.mjs --only check` (42 checks); `e2e-gate.mjs --reviewed`, `report.mjs --extras`; one vitest call over `apps/client/test packages/runtime/test/{nav,assistant} packages/i18n packages/server/test/{shell,assistant,voice}`, `procedures/settings-module`, `billing-stage/matrix`, `crm-template-reach` and `tools/bundle`: 115 files, 2,233 passed, 1 skipped, 1 red (number 2 above), which passes after its repair with the other voice test file (40 passed). In a browser, `e2e/a11y/voice.spec.ts` (changed) and `e2e/skeleton.spec.ts` (a member of gallery, who now has "Settings"): 5 passed. First load of the client: **344.12 kB** of 350.

`frozen.mjs --reviewed` looks for the merge commits that three record lines of the bundle name, so it can pass only once this merge is committed; it was run after the commit.

NOT run: the whole verify, the whole browser suite, `test:pwa`, any KPI.

## Last step: 996887cf2 (pull request 250's final head, with main 495fd1887 and pull request 245)

- Conflicts only in documents: `autobuild/FINDINGS.md`, `autobuild/kpi.json` (theirs, then K1 read again), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`: both sides' lines, sections that came by both ways once.
- All code merged by itself; it is the other side's own (staff side of large record types, the sound check, the contents of pull request 254 that were here already).

## Repairs 13 (b89c4fcc8d; TUI02-F3)

- Conflicts in two documents only: `docs/THREAT_MODEL.md` (both rows) and `autobuild/kpi.json` (the reading of this tree, 4,116 cases). No permission code conflicted.
- The join, read: `config-edit-rules.ts`, `tenant-config.ts` and `store.ts` of the builder are the repair's to the byte; `procedures/builder.ts` differs from it by our menu entry alone, which writes nothing.

## Workers and shards (e64a530f7, chain F, order 928)

- Conflict in `docs/DECISIONS.md` only: both sides' lines. Read before the merge: every shard of 8 runs, no test dropped, no limit raised.
