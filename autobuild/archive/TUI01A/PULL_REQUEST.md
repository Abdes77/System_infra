# Final build, TUI01 part A: the shared shell

Deploy: nothing to set; `pnpm seed:templates` publishes a new version of the template crm (page Today); existing workspaces get it when staff upgrade them; the job `record-index-fill` fills `task.assignee` and `deal.owner`. No migration, no new variable, no start-up check.

## What it adds

- One frame for every page, as the mock-ups show it: side menu and bottom bar apart for desktop and phone, page tabs, right to left.
- The menu, the user menu and Settings are one list that the server answers; a module adds its line with `registerShellEntries`. An entry without the right is not in the answer, and a page opened by its address is checked again.
- A module that is not in the plan stands in the menu with a lock; its page says what it does and costs and leads who may buy to the plans.
- After sign-in a user lands on Today, a page of blocks with one's own tasks and deals. "Ask" is on every page.
- Small numbers at menu items through one interface; on a phone the main button stands above the bottom bar.
- One style build for both apps that reads every package that draws.
- How a screen track uses all this: `docs/HOWTO.md`, "Add a screen to the shell"; pictures of every state with `pnpm test:pictures`.

## What changes for people using the app

- `/` opens Today, not a welcome text. Settings entries moved from the user menu to the page Settings.
- On a phone the search is a button, the main button sits in the lower bar, messages appear at the top.
- Buttons, fields and icon sizes of `@erp/ui` changed for every screen, the staff app included.

## Readings (on the branch with main 0f415bde3 merged)

| Check | Reading | Target |
| --- | --- | --- |
| `pnpm verify` | exit 0, 114,643 passed, 0 failed | exit 0 |
| `pnpm test:e2e` | 216 of 216, 2,292 s | all, 2,400 s |
| Accessibility | 33 passed | no serious finding |
| K1 isolation | 0 leaks, 3,982 cases | 0 |
| K2 permissions | 100 % of 23,864 | 100 % |
| K6 navigation p95, first load | 88.7 ms, 339.76 kB | 150 ms, 350 kB |
| `pnpm test:pwa` | 9 of 9 | all |

After the merges for the lane (pull requests 244 to 248, 250, 251, 254; `MERGE3.md` in the archive): first load **344.13 kB** of 350; K1 0 leaks in 4,116 cases; typecheck, lint, check, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` exit 0; the tests of the touched packages green. The whole verify and the browser suite on this tree run on GitHub.

K1 and K2 on the final code were read beside GitHub's run: see pull request 256.

**Also in this pull request**, so that the lane needs one run only:

- Keeper's repairs 13 (TUI02-F3, permissions): with `access.rules` off, platform staff are asked for the feature key at a rollback of a workspace's configuration too, as they already were at a change of the draft, and the refusal names the key. Reviewed independently (`autobuild/reports/TUI02F3.review.md`); contract clause 7.15 of `docs/contracts/configuration.md` has its record line. A row of the threat model for the tests with real visitors.
- Three repairs of tests that went red by chance on GitHub: `ads-pace.test.ts` (the seed runs without the table's triggers), `inbox-admin.test.ts` (one long case is four, every check kept), `lock-order.test.ts` and eight more files (they count only processes that wait for the rows they look at). No limit raised, no check dropped.
- Chain F's change of the checks (order 928): half of the CPUs stay free for PostgreSQL while tests run (4 CPUs: 2 workers, before 3), and the job `tests` runs in 8 parts instead of 5. Every test still runs once, no time limit is raised. A local `pnpm verify` most likely gets longer by it; chain F measures it.

New for people through these merges: Legal entities, Currencies and Imports (TUI06), Meeting hours (TUI17) and Voice (TAS3) have their entry in Settings, with the feature and right their pages ask. With the voice feature on, every member has "Settings" in the menu.

## Not met

- Closing the drawer does not give the keyboard focus back (in main before this track; repaired by TUI16 after it).
- A member with only a role the company made can press a row on Today and nothing opens: the template's detail pages are for the three CRM roles. A repair changes the block contract or who may open these pages.
- "Owner" shows an id instead of a name in lists and on the detail page (`FieldValue` of `@erp/blocks`; not this track's).

## Not verified

- A real iPhone's safe area; real Stripe prices; `pnpm test:perf` since step S05.
- No real module of the menu is locked yet (only the domain page in Settings), so the lock is proven with test data.
- The pictures were made before main 0f415bde3 was merged: they do not show Inbox and Meetings. The inbox conversation's new heights are proven by its browser tests, not by a look at pictures. Only the shell's screens were looked at after the change of buttons and fields.
- Opening Today goes over the limit `db.concurrent` (4) about three times; with limits enforced its reads would wait up to 2 s. Read, not measured.

## Reviews

Every step was reviewed by an agent that did not see the work. Every merge of main had an independent review of permissions, sign-in and dropped lines (`autobuild/archive/TUI01A/reports/TUI01-merge1*.review.md`, `TUI01-merge2.review.md`, `TUI01-merge3.review.md`): approved. For the last ones a second look is owed (`autobuild/FABLE_OWED.md`).

## Every changed existing test, with its reason

No test file of main is deleted, none is skipped, no time limit is raised, no frozen contract test or contract file differs from main.

| File | What changed in the existing assertions | Reason (step) |
|---|---|---|
| apps/client/test/navigation.test.tsx | `me` wrapped in `withShell`, feature `connectors.core` added; connections page mock moved to `screens/settings.connections.tsx`; `compileAppFirst()` added | The client draws the server's `shell` entries and finds screens by file (S04); compile hook (commit 03c3a6f30) |
| apps/client/test/page-data-chunks.test.tsx, page-data-settings.test.tsx | `withShell` fixtures; own screen files imported beforehand; one immediate assertion in each became `vi.waitFor`; in settings the `beforeAll` became `compileAppFirst(...)` | Screens are their own chunks, asked a moment later (S04, commit 03c3a6f30, MERGE1, MERGE2) |
| apps/client/test/design-switch.test.tsx, page-data-builder.test.tsx, shell-feed.test.tsx | Only `compileAppFirst(...)` added | First test ran out of time compiling on a cold cache (commit 03c3a6f30) |
| apps/client/test/design-tokens.test.ts | Sources come from `packages/ui/tailwind.ts` (`styleSources`, `candidates`) instead of a list of folders; probe classes `md:grid-cols-[14rem_1fr]`, `ps-5` became `lg:grid-cols-[14rem_1fr]`, `ms-6` | The style build moved to `packages/ui` and reads every drawing package (S05b); class names per MERGE2 |
| apps/client/test/home.test.tsx, page-data-pages.test.tsx | `/` without a home page now goes to Today or the first unlocked menu page; welcome only when no page opens; fixtures gained pages | Landing page after sign-in (S06) |
| apps/client/test/read-only-banner.test.tsx | `toastPlacement(lang)` became `toastPlacement(lang, false)`, same expected values; phone test added | Toasts at the top on a phone (S05) |
| apps/client/test/search-links.test.tsx, device-preload.test.ts, page-data-warm-start.test.tsx, offline-start.test.ts | Additions only (device-preload helpers take `resolved` and `me` parameters) | Phone search and preload of the landing page (S07); shell answer and runtime client held (track additions) |
| e2e/connections, members, email-settings, org-units, design-pickers, device/settings .spec.ts | User-menu entries replaced by links on `/settings` (`openSettings`, `settingsNames`; connections goes through side menu "All settings") | Settings entries left the user menu for the Settings page (S04) |
| e2e/home, signin, picker, seats, signup, nonpayment, skeleton, support, device/wipe, a11y/client, admin/tenants, builder-roles .spec.ts, e2e/helpers.ts | "URL is `/`" and "Welcome to <company>" replaced by `expectToday` / `expectLanded`; signin link count is `memberPages + 1`; builder-roles also gained checks for a company role | `/` leads to Today (S06) |
| e2e/crm.spec.ts | Sidebar list adds Today, with Inbox and Meetings from main; exact link list added | Today (S06); main's TUI17 entries (MERGE2) |
| e2e/builder-roles.spec.ts, builder-schema.spec.ts | "New record" is looked for in `main`, not inside the list block; builder-schema waits for the new page's URL | The list's main button stands in the title row (S05); Today has lists of its own (S06) |
| e2e/blocks-board.spec.ts | Measures the board's own `scrollLeft` instead of `window.scrollX`; adds "page does not scroll sideways" | The board scrolls inside itself (S05, review repair 1) |
| e2e/navigation.spec.ts, builder-gates.spec.ts, a11y/scan.ts, a11y/search.spec.ts, e2e/README.md | Additions (sizes, main button, plan offer, window and switch placement check, phone search); navigation `finally` now nests the old reset and check inside another `try` | S03, S05, S07, MERGE2 |
| packages/config/test/templates/templates.test.ts, crm-inbox-pages-upgrade.test.ts | "Today" added to expected menus; new test of the page | CRM template has the page Today (S06, MERGE2) |
| packages/server/test/crm-template-reach.test.ts, procedures/role-apps-unchanged.test.ts, csv/csv-record-index.test.ts | New Today tests; limited role now expects `['today']`, others more than 1 page; record index also lists `owner` | Today is for every role, and deal `owner` is indexed (S06) |
| packages/server/test/billing-stage/matrix.test.ts | `shell.module` added to the `read` procedures | New read procedure (S02) |
| packages/runtime/test/render/helpers.tsx | Helper gained an `around` option; no assertion | Tests of page buttons in the shell (S05) |
| packages/ui/test/app-shell.test.tsx | One comment | The sidebar inset is a `div` (S04) |
| packages/blocks/test/list/component, builder/test/preview/preview-bar, builder/test/puck/visual-mode, runtime/test/inbox/template-pages, runtime/test/nav/warm, runtime/test/render/page .test.tsx, i18n/test/i18n.test.ts | Additions only | Main button and block layout (S05), Today (S06, MERGE2), one request per catalog (S03) |

Places where an existing assertion changed its form (old and new lines: `autobuild/archive/TUI01A/changed-tests.md`):

- Entries of the user menu are now looked for on the page Settings. The helper `settingsNames` waits for "Settings" or "Page not found"; for a person without any setting the list is empty by design, and most of these tests also open the forbidden address (not found) and ask the server (refused).
- The keyboard walk through the user menu to "Data on devices" became a keyboard walk on the page Settings, because the entry moved there. Enter and Escape on the user menu are tested in `e2e/a11y/shell.spec.ts`; the arrow keys inside it, which the installed menu component gives, are not tested in a browser any more.
- "The address is `/` and the welcome text stands there" became "the page Today, with its heading and the company's name".
- Two immediate assertions wait for a screen's own chunk (`vi.waitFor`), and five test files compile the app in a `beforeAll` first: the limits of the tests are unchanged, but the compiling no longer counts against the first test.
- Changed by the last merges: `apps/client/test/voice-settings.test.tsx` (the not-found page has a page head of its own, only its slots are allowed), `e2e/a11y/voice.spec.ts` (opens the page through Settings, where its entry is now), `e2e/crm.spec.ts` (the exact menu with Inbox and Meetings), `e2e/signin.spec.ts` (a member of the workspace with voice has Settings beside Today, both by name, the count stays exact and Settings holds only Voice), `packages/server/test/shell/entries.test.ts` (this track's own, the new entries).
