# TUI01: merge of main (25691b4a5), 25 December 2026, before S08

Parents: the branch of TUI01 at `e0b7e7212` and main `25691b4a5`; merge base `f1fd90d20`. Made in a side worktree, not pushed by who made it. **Not reviewed yet, and no full verify, no browser and no database test ran on it** (see the end).

## The nineteen conflicts

| File | Resolution |
| --- | --- |
| `apps/admin/tailwind.ts`, `apps/client/tailwind.ts` | Ours (S05b): one build that reads the dependencies. It covers every package of main's lists: client = blocks, builder, runtime, ui, client; admin = the same, blocks-staff and admin. |
| `apps/client/test/design-tokens.test.ts` | Ours, plus main's test "draws the classes that only the builder uses". Its two classes are now `lg:grid-cols-[14rem_1fr]` (S05b wrote `lg:` for `md:`) and `ms-6`: `ps-5` is used by a page of main outside the builder too. |
| `apps/client/src/router.tsx` | Our structure. Main's one new route, `/settings/scheduling`, is found by file now (below). |
| `apps/client/src/views/shell.tsx` | Both: main's `useOwnerOf(queryClient)` before `useMe()` and `key={me.data.user.id}` on `LockedLayout`, our menu, Ask and gate. `apps/client/src/api.ts` is main's, unchanged. |
| `apps/client/test/page-data-chunks.test.tsx`, `page-data-settings.test.tsx` | Main's new page and its feature, our `withShell`. The screen file of the page is compiled beforehand, as for the other screens. |
| `packages/builder/src/Builder.tsx` | Main's file (`FormulaToolsProvider`) with our `list-disc` on the list of issues. |
| `packages/runtime/src/render/ModalHost.tsx` | Ours: it holds main's `rtl:translate-x-0` and our safe area. |
| `packages/runtime/test/nav/warm.test.tsx` | Both sides' tests. |
| `packages/server/src/procedures/builder.ts` | Only imports conflicted. Main's file with our import and the entry `builder`; no line of main's checks is gone or changed. |
| `packages/server/test/crm-template-reach.test.ts` | Both blocks of tests; main's stays last, because it switches features on. |
| `packages/server/test/inbox/ai/kpi.test.ts` | Main's file whole (it holds the repair of KINB9 in a later form). |
| `e2e/design-pickers.spec.ts` | Main's workspace (gallery, no override of a feature), our way to the page (`/settings`, then the link). |
| `e2e/navigation.spec.ts` | Main's workspace and its check that all is as seeded; every assertion of ours. The gallery has no companies, so the part about the main button makes twelve through the API and removes them at the end. |
| `autobuild/FINDINGS.md`, `autobuild/UI_DEFERRED.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` | Both sides, main's lines first. Compared line by line: nothing of either side is lost. One line for this merge added to `docs/DECISIONS.md`. |

`pnpm-lock.yaml` merged by itself; `pnpm install` changed nothing. `autobuild/kpi.json`, `docs/acceptance/suites.json`, `docs/BUILD_REPORT.md` and the floors in `tools/accept/suites.json` (199 and 30) are main's. No file of the frozen list differs from main.

## Brought over to our list

| Key | Feature | Right | Before (main) | After |
| --- | --- | --- | --- | --- |
| `scheduling` (Settings, "Meeting hours", order 95) | `schedule.core` | `customize` | A route in `router.tsx`; the page checks feature and grant itself. No menu entry: a member with `customize` came there by a link in the block `meetings`. | `apps/client/src/screens/settings.scheduling.tsx` and an entry registered in `packages/server/src/procedures/schedule.ts`. |

The page needs an entry, or our gate opens it for nobody. TUI17 had asked for exactly this one (its SPEC, section 7, point 1). Who may open the page or call a procedure is as before; **new is that they see it listed in Settings**. It is not `soldApart`, so nobody without the feature sees a lock. Main added no other route, menu entry or settings entry.

## Mismatches git did not show, repaired

1. `views/settings/scheduling/Calendly.tsx`: its typed link to `/settings/connections` no longer compiled (that page is found by file); written as in `members.tsx`.
2. `packages/blocks/src/blocks/inboxConversation/Component.tsx` and `ReplyBox.tsx`: the heights were calculated from the old frame (bar and title 7.25rem, edge 1rem, bottom bar 3.5rem). With ours the conversation would have been 40 px too high on a desktop, and the reply would have stood partly behind the phone's bottom bar. Now 8.75rem, 2rem (1rem on a phone) and 3.875rem, with the safe area. **Calculated from the classes, not seen in a browser**; `e2e/inbox.spec.ts` and `e2e/a11y/inbox.spec.ts` look at it.
3. Tests of main that list the CRM menu lacked "Today": `packages/runtime/test/inbox/template-pages.test.tsx`, `packages/config/test/templates/crm-inbox-pages-upgrade.test.ts`. Added, nothing else changed.
4. `packages/server/test/shell/entries.test.ts` and `apps/client/test/shell-of.ts` know the new entry (feature on, off and alone; each grant alone).

Looked at and found in order: TUI17's read-ahead (`nav/prefetch.ts` is main's; the warm-up keeps main's argument and our landing page and locks); the page Today has no `roles`, and main's rules for the customer portal drop such a page; `SCREEN_REFS`: our side changed no block definition, so no entry was needed; the user menu in main's new browser tests (`two-users`, `says-offline`, `inbox`) is used only in ways that still hold.

## For the reviewer: permissions and sign-in

- `packages/server/src/procedures/schedule.ts`: the new entry; compare its feature and right with `mayOpen` in `views/settings/scheduling.tsx` and with the procedures' own grants.
- `packages/server/src/procedures/builder.ts` and `members.ts` (`members.ts` merged by itself): `git diff 25691b4a5 HEAD -- <file>` must show only our import and entry.
- `apps/client/src/views/shell.tsx`, `page-data.ts`: `useOwnerOf`, the two `key`s, `createRuntimeQueryClient({ owner: me })`, and our locked check before them.
- `apps/client/src/gate.ts`, `screens.tsx`: unchanged by the merge, but one more page goes through them.
- Order 250, main's lost lines: `git diff 25691b4a5 HEAD -- apps packages e2e tools`, the removed lines.

## Checked

- Typecheck, one package at a time: client, admin, server, runtime, builder, blocks, ui, config: no error. The two changed browser specs alone: no error.
- `biome check` on the changed files: clean.
- Single test files without a database, all green on the final code or on code that differs only elsewhere: client (page-data-settings, page-data-chunks, page-data-warm-start, design-tokens, style-sources, shell-other-user, shell-entries, another-user, members-roles, scheduling, scheduling-calendly, offline-start, navigation), admin style-sources, runtime (nav/warm, nav/ahead, render/prefetch, inbox/template-pages, inbox/whole-page, inbox/conversation-reply, meetings/upcoming), builder (page-editor, roles-editor/copy), ui (app-shell-navigation, page-actions), i18n, config (templates, crm-inbox-pages-upgrade), tools/seed/gallery, server shell/registration.
- `packages/server/test/assistant/screens.test.ts` (order 363) without a database: 312 passed, among them the comparison of `SCREEN_REFS` with the catalogue; its two groups that need a database did not run.

## NOT run

- `pnpm verify`, `pnpm check`, every test that needs a database, every browser test, any picture, the bundle size (main's shell grew too: compare with the limit).
- First to run: `packages/server/test/shell`, `packages/server/test/crm-template-reach.test.ts`, `packages/server/test/assistant/screens.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server-admin/test/crm-upgrade-today.test.ts`; then in a browser `e2e/navigation.spec.ts`, `e2e/design-pickers.spec.ts`, `e2e/inbox.spec.ts`, `e2e/a11y/inbox.spec.ts`, `e2e/two-users.spec.ts`, `e2e/device/says-offline.spec.ts`.
- Afterwards, as CHAIN.md asks: `pnpm db:setup` and `pnpm db:migrate` (main brings migrations); `node tools/checks/frozen.mjs --reviewed` (`pnpm contract:record` only if it asks); `node tools/checks/findings.mjs --report --write`; `pnpm accept:run --only <suite>` for the track's suites, then `node tools/accept/run.mjs --floor --raise` once the browser suite is green; `pnpm bundle:report`; the KPIs the track touched.

## Found by the whole browser suite

One test failed: `e2e/crm.spec.ts:81` (the salesperson's sidebar). Cause: main's track TUI17 brought the entries `nav_inbox` (order 15) and `nav_meetings` (order 35) for admin, sales and viewer; their pages need `inbox.core` and `schedule.core`, which the seed switches on for `acme`. The menu was right, the expected list from step S06 was out of date. Repair: the test now expects exactly Today, Dashboard, Inbox, Tasks, Meetings, Notes, still as an exact comparison. `pnpm test:e2e e2e/crm.spec.ts`: 2 passed. A search of the other specs found no exact menu list with the same gap.
