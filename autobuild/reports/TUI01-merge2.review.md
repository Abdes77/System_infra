One change made; the merge is otherwise as it should be.

# TUI01: review of the merge of main (430cb984c; parents e0b7e7212 and 25691b4a5; base f1fd90d20)

Independent review, 25 December 2026. The reviewer did not see the work. `autobuild/handoff/TUI01/MERGE2.md` was read as claims and checked against the code.

## What I changed

| File | Change | Why | Seriousness |
| --- | --- | --- | --- |
| `e2e/navigation.spec.ts` | The clean-up at the end of the first test puts the navigation back also when a company could not be removed (the removal is in a `try`, the reset in its `finally`). | The merge added the removal of the twelve companies before the reset, each with an `expect`. One failed removal would have left the gallery with the bottom bar for every spec that runs after it. No assertion was removed or loosened. | Low |

Not run in a browser (nothing may be). `biome check` on the file: clean. Typecheck of the file alone: no error in it.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) differs from main; the merge changed none.

## Verdict: permissions, sign-in and tenant isolation

**Approved.**

- Server, against main (`git diff 25691b4a5 430cb984c`): `procedures/builder.ts`, `members.ts`, `org.ts`, `index.ts`, `me.ts`, `billing.ts`, `shell/settings.ts` differ only by what the track built (the registration of entries, `shellOf` in `buildMe`, the procedure `shell`, the staff-only setting). No check of main is gone or changed. Against the track (`git diff e0b7e7212 430cb984c`): `shell/**`, `me.ts`, `procedures/shell.ts` are byte for byte the reviewed state; `builder.ts` and `members.ts` differ only by main's own lines. `assistant/screen-refs.ts` is unchanged on both sides.
- The new entry `scheduling` (`procedures/schedule.ts`): feature `schedule.core`, right `customize`, place `settings`, order 95, not sold apart. The same as the contract's administrator procedures (`api-contract/src/contract/schedule.ts`: feature `schedule.core`, grant `customize`) and as the page's own check (`mayOpen` in `views/settings/scheduling.tsx`), which still runs after the gate. Main's route had no check of its own beyond the page's. Both read the published grants. Who may open the page or call a procedure is unchanged; new is only that a holder of `customize` in a workspace with the feature sees "Meeting hours" in Settings. No other entry key or order collides.
- `apps/client/src/api.ts` is main's file unchanged: `followOwner(...)`, then `onOtherUser((now) => leaveTo(queryClient, now))`. `views/shell.tsx`: `useOwnerOf(queryClient)` stands before `const me = useMe()`, `key={me.data.user.id}` is on `LockedLayout`, the runtime keeps `key={tenant user}`. Everything the track added that holds something of a person (the Ask panel, the search box, the menu, the texts of the entries) is drawn from `me` or stands under one of the two keys. `page-data.ts` has main's `createRuntimeQueryClient({ owner: me })` and the track's locked check.
- `gate.ts`, `screens.tsx`, `router.tsx`: unchanged by the merge but for one comment line; the scheduling page goes through the same gate as the other screens. The sign-in views are untouched by the merge.
- A page without `roles` (Today) is dropped for the customer portal by main's rule in `packages/config/src/resolve.ts`; main's read-ahead does nothing for a locked entry, whose address is `/module/<key>`.

## Dropped lines and deleted files

- For each of the 39 code files both sides changed, every line main added since the base and every line the track added was looked for in the merged file. What is absent is replaced on purpose: main's two long Tailwind builds (by `packages/ui/tailwind.ts`), main's route for the scheduling page (by `screens/settings.scheduling.tsx`), the track's own repair of `kpi.test.ts` (main's later form holds it and asserts more), re-indented or re-worded lines. The four shared documents lose no line of either side; the line for this merge is at the end of `docs/DECISIONS.md`.
- `git diff --diff-filter=D --name-only 25691b4a5 430cb984c`: empty. Against the track five files are gone; all five were removed by main, untouched by the track, and nothing refers to them.

## Tests and checks

- No test was removed, skipped or given more time compared with either parent (counted per file: tests, `skip`/`only`, time limits). `navigation.spec.ts` keeps every assertion of the track and main's check that the gallery is as seeded; `design-pickers.spec.ts` is main's with the track's way to the page; `warm.test.tsx` and `crm-template-reach.test.ts` hold both sides' tests; `kpi.test.ts` is main's whole.
- `design-tokens.test.ts`: main's test "draws the classes that only the builder uses" now asks for `lg:grid-cols-[14rem_1fr]` and `ms-6`. Both are used in `packages/builder/src` only, so the test proves what its name says (`ps-5` did not: a page of main's uses it too).
- Tests of main that list the CRM menu got "Today" and nothing else.

## Meaning

- Typecheck, one package at a time, no error: client, admin, server, runtime, blocks, builder, ui, server-admin, config, i18n, blocks-staff.
- The heights of the inbox conversation were recalculated by hand from `AppShell` and `PageHeader` and agree: 8.75rem above the block on a desktop (bar 3.5, edge 2, title 2.25, gap 1), 2rem below; with the floating bar 6.5rem + 2px + the safe area; on a phone with the bottom bar 4.875rem + 1px + the safe area, and 3.875rem + 1px + the safe area for the reply that sticks. The classes were compiled with the project's own build: each rule is made, and the later ones win in the right order. Not seen in a browser.
- Both Tailwind builds read every package main listed: computed from `styleSources`, client = blocks, builder, runtime, ui, client; admin = blocks, blocks-staff, builder, runtime, ui, admin. The pattern that finds class names is main's, plus the track's second one.
- JSON files both sides changed parse and hold no key twice.

Single test files run here, all green (232 + 106 tests): client `design-tokens`, `style-sources`, `shell-entries`, `page-data-settings`, `page-data-chunks`, `page-data-warm-start`, `shell-other-user`, `another-user`, `shell-feed`, `sign-out`, `scheduling`, `scheduling-calendly`, `members-roles`; admin `style-sources`; runtime `nav/warm`, `inbox/template-pages`, `inbox/whole-page`, `inbox/conversation-reply`; config `templates`, `crm-inbox-pages-upgrade`, `nav-icons` (these three through a configuration without the database set-up).

## Findings outside the merge

| No. | Area | Seriousness | Finding |
| --- | --- | --- | --- |
| 1 | main, client, Settings page Scheduling | Low | Outside this track; the details went to the chain session, which passes them to whoever repairs it. |
| 2 | Inbox conversation on a phone | Low, nothing wrong today | The reply that sticks to the lower edge keeps the bottom bar free, not the bar of a page's main button, which the track's frame can draw in the same place. The page Conversation has no main button, so nothing overlaps. Whoever gives that page one must add its height. |
| 3 | The merger's account | Note | MERGE2.md lists files of the node side (config, `tools/seed/gallery`, server `shell/registration`, `assistant/screens`) as run "without a database". Every node project of `vitest.config.ts` names `tools/db/global-setup.mjs`, which checks and migrates the test databases. Either they ran through another configuration or the database was touched; the account does not say which. |

## Not run

- `pnpm verify`, `pnpm check` and each single check of it, `pnpm check:licences`, the bundle size.
- Every test that needs a database: `packages/server/test/shell/**`, `crm-template-reach.test.ts`, `assistant/screens.test.ts`, `billing-stage/matrix.test.ts`, `inbox/ai/kpi.test.ts`, `packages/server-admin/test/crm-upgrade-today.test.ts`, and the rest of the node side.
- Every browser test and every picture: first `e2e/navigation.spec.ts` (changed here and by the merge; it now makes and removes twelve companies in the gallery), `e2e/design-pickers.spec.ts`, `e2e/inbox.spec.ts`, `e2e/a11y/inbox.spec.ts`, `e2e/two-users.spec.ts`, `e2e/device/says-offline.spec.ts`, then the track's own specs on acme, which main's seed now gives the inbox, the meetings and their menu entries.
- Typecheck of the packages not named above.
- No server was started, no database command was given, nothing was committed.

## Second merge (0f415bde3)

Commit d8510afde (parents da469ef68 and 0f415bde3, pull request 243: the builder's permissions repair TUI02-F1). Reviewed alone, on 25 December 2026, by the same reviewer. `No changes needed.`

**Verdict: approved.**

- Everything of 243 is there unchanged. Of its thirteen files, eleven are byte for byte main's (`git diff 0f415bde3 d8510afde` is empty for `packages/config/src/server/{contract,object-store,tenant-store}.ts`, `packages/server/src/config-edit-rules.ts`, `packages/server/src/ai/builder-help.ts` and the six test files: `last-held.test.ts`, `builder-help.test.ts`, `block-roles.test.ts`, `builder-access-rules.test.ts`, `builder-last-known.cases.ts`, `builder-portal-roles.test.ts`).
- `packages/server/src/procedures/builder.ts` differs from main only by our side's entry: the import of `CONFIG_GRANT_KEYS`, the import of `registerShellEntries` and the one call that registers `builder` (place `user`, feature `builder`, right `CONFIG_GRANT_KEYS`). No line of 243 in it is changed or moved.
- Nothing of our side goes round the new rule. Every server file in which our side differs from main was read (`git diff --name-only 0f415bde3 d8510afde`): in main's handler files it adds a registration of an entry and its import and nothing else; its own files (`shell/**`, `procedures/shell.ts`) write nothing to the draft, to roles or to the database (they read, and keep two maps in memory). Our side has no caller of `applyDraftOps` and no other way to a draft. Its three browser specs that change a draft (`e2e/home.spec.ts`, `e2e/device/wipe.spec.ts`, `e2e/builder-gates.spec.ts`) do it through `builder.draftApply`, which passes the rule, in workspaces the seed gives `builder.role_apps`.
- `docs/DECISIONS.md`: the only conflict; both sides are kept whole, our section "The shared shell" and after it main's "Repair TUI02-F1" with its seven lines. Compared line by line, one line of main is not in the merged file as main has it: TDSNS15, "the runtime's own navigations", where main (as the merge base) says `ahead` in `TenantShell` and the merged file says `shown`. That is our side's deliberate wording, not a loss: commit 6c6024bf3 of the track ("a page the user has left does not come back while the next one loads") renamed that value in `views/shell.tsx` and corrected the one word in the line; main never changed the line, and no `ahead` is left in the file. Nothing else of the line differs. (It is an edit of an old line of a shared document, made by the track before this merge; it is true to the code.)

Checked here: typecheck of `packages/server` with the merged code, no error. Not run: every test of 243 (all need the database), `pnpm verify`, `pnpm check`, any browser test.
