STATUS: DONE

Merge of main e7da8fba17 (TUI08) into claude/final-build-tui19-e-a, in the working tree, resolved and staged, not committed. Every comparison is against MERGE_HEAD (e7da8fba17), not against the later main.

## Conflicted files
- `apps/admin/src/views/page-parts.tsx`: TUI08's file whole; it already held our `children`, `confirmDisabled`, `destructive` and the maximum height. `TOUCH` comes from `views/touch.ts` (one source), with TUI08's exception for radio buttons. New: `PageState` takes `ownNotice` (the page says a failed refresh itself, with the time); the type `Send` is exported. Lines of ours that vanished are the older forms of what TUI08 rewrote.
- `apps/admin/src/views/tenants/detail.tsx`: TUI08's state (clicked tab drawn at once, new address wins, a failed refresh keeps the page, NOT_FOUND and FORBIDDEN take it away) over the joined list of tabs (seven and `careTenantTabs` with permission and Suspense). From us: overview without `?tab=`, another tab drops `days` and `run`, no scroll, title that takes the focus. Dropped: TUI08's narrower `validateTenantSearch`, and its 44 px class on the tab list (`TOUCH` around the page gives it); our phone-only wrapping of the list (TUI08's wraps at every width).
- `apps/admin/src/router.tsx`: both sets of routes; one `validateTenantSearch` (`views/care/tenant-tabs.tsx`), typed. Dropped: TUI08's cast to `object`, not needed.
- `apps/admin/src/views/shell.tsx`: only the comment was in conflict; both sets of menu entries.
- `e2e/plan-pages.ts`: TUI08's helper (`scan` first, then quick; the window's box; sizes) and our `Reading` parameter on `scanEverywhere`, `scanOpen`, `scanTwice`. Both journeys use it. Stronger than either side: all of any `main` is measured, and a page without `main` is a finding for our journeys too. Dropped: our exception for the frame's header (the frame has no outer `main` any more).
- `packages/builder/test/forms/settings-form.test.tsx`: both imports, main's new cases and our case of the Markdown text.
- `packages/i18n/locales/en.json`, `ar-XB.json`: joined key by key from the parsed files: ours 5,927, main 5,975, joined 7,121 texts. No key in two versions. Missing from ours: the 12 texts of `admin.billingTab` that main deleted; nothing uses them. `pnpm i18n:test-language` changes nothing.

## Files changed on both sides without a conflict
Read line by line (added lines lost, deleted lines revived): `.dependency-cruiser.cjs`, `.env.example`, `apps/admin/src/api.ts`, `routes/upgrades/page.tsx`, `apps/client/src/views/login.tsx`, `docs/BLOCKS.md`, `e2e/db.ts`, `package.json`, `SettingsForm.tsx`, `forms/schema.ts`, `packages/i18n/src/init.ts`, `i18n.test.ts`: nothing lost. `apps/admin/test/page-parts.test.tsx` and `staff-page.tsx`: main's, which hold every case of ours in a stronger form. `docs/acceptance/suites.json` and `tools/accept/suites.json` were settled before me and not touched.

## Repaired because of the join
- Failed refresh said twice (TUI08's line and ours): alerts, isolation checks, catalogue (3), change set, wave, its customers, take back, past restores, restore run keep the line with the time; `PageState` is silent there. The change set's line got "Try again". An empty list now says it too.
- A failed "Load more" is said at its button only (waves, customers of a wave, take back, change sets).
- Our own single-send guards removed where TUI08's cover them: `ConfirmCare`, the form "Take a business out". Kept in the forms of a new wave and a new change set: our test showed that the drawer takes a second save after a successful one.
- "Take a business out": Save did nothing after its question was left with Escape; the drawer now counts as busy while the question is open.
- "Restoring was switched off" is answered as FORBIDDEN; the run and the past restores that were read stay drawn.
- The client app's sign-in page had no `main`: it has one now, with controls of 44 px on a phone.
- First load of the client: joined 350.30 kB, over the limit of 350 (main alone 350.00). The invitation page and the workspace picker are chunks of their own now: 349.77 kB (`pnpm bundle:report`, no KPI command).

## Tests changed
- `wave.test.tsx`: the FORBIDDEN half of "says that a later read failed while the old answer stays" is a case of its own with the opposite expectation: by TUI08's rule (which wins by the ruling) the old answer is taken away. This is the one expectation that was reversed.
- `staff-offline.test.tsx` (main's): set-up only, the page stands in a router because of our tabs.
- New: tab drawn at once with our tabs, `ownNotice`, Save after Escape. A comment in `workspace.spec.ts` that was no longer true is gone.

## Commands
| Command | Exit | Result |
|---|---|---|
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | 0, 0, 0 | |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0, 0, 0 | 58 packages; no error; 46 checks, 276 fixtures; no contract record asked for |
| Component tests: admin, workspace, blocks-staff | 0 | 56 files, 1,528 passed |
| Component tests: client, i18n, builder, ui | 0 | 196 files, 5,230 passed |
| `pnpm test:e2e` with the five files asked for, and a11y/client, picker, members, signin, two-users | 0 | 36 passed; staff journey 36.6 s (limit 52), workspace 15.4 s (limit 22) |
| `e2e/a11y/shell.spec.ts` | 0 | 3 passed, in the run before the two client chunks were split off; not run again after |

First red runs on the way: 3 component cases, then 1 (focus after "Try again" of a wave), and the workspace journey (no `main`); all repaired in the code except the one reversed expectation above.
No server left running.

## Open points
1. Not run: `pnpm verify`, `accept:run`, KPI commands, server tests, `test:pwa`, whole `test:e2e`.
2. The sign-in page, the invitation page and the workspace picker changed (landmark, sizes, loading only). CLAUDE.md asks an independent review for sign-in changes: not done.
3. Main's rule that a form is sent only by the person who opened it (`useSameStaff`), and that a loop over many customers stops when somebody else signs in, is not in our pages; "take back" of a wave is such a loop. Not broken by the join, so not built here.
4. The first load has 0.23 kB of room; the next main may use it up.
5. "Close with a note" (S15a) and the comparison of the alert words with TUI08's runbook are still owed.

NOT FROM BLOCKS: none new.
