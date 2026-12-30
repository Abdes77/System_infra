# Existing test files changed: main 0f415bde3 .. d715fbf47

## Table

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

## ATTENTION (removed, loosened, skipped, more time). Line numbers: old = 0f415bde3, new = d715fbf47

No `skip`, `fixme` or `only` was added. vitest and playwright config files are unchanged.

### Waits and time limits
1. apps/client/test/page-data-chunks.test.tsx old 550 `expect(fake.chunkRequests[spec.name], spec.name).toBe(1);` -> new 557 `await vi.waitFor(() => expect(fake.chunkRequests[spec.name], spec.name).toBe(1));` (immediate became polled, vitest default wait).
2. apps/client/test/page-data-settings.test.tsx old 491 `expect(fake.counts[spec.call], spec.name).toBe(1);` -> new 489 `await vi.waitFor(() => expect(fake.counts[spec.call], spec.name).toBe(1));` (same kind).
3. Compile hooks give time outside the tests' own limit: page-data-settings old 447 one `beforeAll(async () => {` -> new 450 `compileAppFirst(` (one hook per part, each with its own hook limit). New calls, where there was no hook: navigation.test.tsx 185, design-switch.test.tsx 143, page-data-builder.test.tsx 298, shell-feed.test.tsx 115.

### Removed or replaced assertions
4. e2e/device/settings.spec.ts: the keyboard walk of the user menu is gone. Old 35-55: wait for a focused `menuitem`, ArrowDown until "Data on devices", `await expect(item).toBeFocused();`. New 30-35: `page.goto(.../settings)`, `link.focus()`, `await expect(link).toBeFocused();`, Enter.
5. e2e/device/settings.spec.ts old 107-108 `await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();` / `...{ name: 'Data on devices' })).toHaveCount(0);` -> new 84 `expect(await settingsNames(page, ACME)).not.toContain('Data on devices');`
6. e2e/connections.spec.ts old 167-168 (Sign out visible; `Connections` count 0) -> new 169 `expect(await settingsNames(page, ACME)).not.toContain('Connections');`
7. e2e/email-settings.spec.ts old 103-104 (Sign out visible; `Email` count 0) -> new 100 `expect(await settingsNames(page, ACME)).not.toContain('Email');`
8. e2e/members.spec.ts old 105-106 (Sign out visible; `Members` count 0) -> new 111 `expect(await settingsNames(guestPage, ACME)).not.toContain('Members');`; old 190-191 -> new 194-195 `toEqual([])` and no "All settings" link.
9. e2e/org-units.spec.ts old 46-48 and 121-122 (`menuitem` checks) -> new 44-46 and 114-116 `toContain('Members')`, `not.toContain('Organisation' / 'Groups')`.
   Note for 5-8 and the viewer half of 8: `settingsNames` (e2e/helpers.ts) returns `[]` when `/settings` says "Page not found", so these pass in that case too. It reads the labels once, without waiting, after the heading is there. The "menu opened" proof (Sign out visible) has no counterpart in 5, 6, 7 and the guest case of 8; 9 keeps a positive check.
10. URL "exactly `/`" -> any page address `/p/<uuid>` plus a level-1 heading (`expectLanded`): skeleton old 40 -> new 41; support old 142 -> 142; device/wipe old 297 -> 297 `await expect(page).toHaveURL(\`http://${GALLERY}/\`);` -> `await expectLanded(page, GALLERY);`.
11. Same with heading "Today" and the company name in the brand (`expectToday`): signin old 45, 112, 125 -> new 45, 110, 123; picker old 21 -> 21; seats old 107 -> 107; admin/tenants old 51, 96 -> 51, 95; builder-roles old 175 -> 189; home old 104-105 `toHaveText(/^Welcome to /)` and `toHaveURL(\`http://${ACME}/\`)` -> new 104 `expectToday`.
12. Heading `Welcome to ${company}` removed, replaced by `expectToday`: signin old 47-49; seats old 82; signup old 64; admin/tenants old 52; a11y/client old 172; nonpayment old 37, 92, 107, 159, 181. Time limits 45_000 and 20_000 are passed on, but they now bound the URL wait only; the headings after it use the default.
13. e2e/admin/tenants.spec.ts old 96 `await workspace.waitForURL(...)` -> new 95 `expectToday(..., 'Acme', 30_000)` (explicit 30 s on the URL).
14. e2e/signin.spec.ts old 95 `toHaveCount(memberPages)` -> new 93 `toHaveCount(memberPages + 1)`.
15. e2e/builder-roles.spec.ts old 209 `await expect(list.getByRole('button', { name: 'New record' })).toBeVisible();` -> new 230-232 the same button looked for in all of `main` (wider scope). builder-schema old 197 click in `list` -> new 200 click in `main` (wider scope).
16. e2e/blocks-board.spec.ts old 179 `const scrollX = () => page.evaluate(() => window.scrollX);` -> new 180-184 sum of `scrollLeft` of the board and all its children; `scrolled` now means the board scrolled, not the page.
17. apps/client/test/design-tokens.test.ts old 232 `['md:grid-cols-[14rem_1fr]', 'ps-5']` -> new 214 `['lg:grid-cols-[14rem_1fr]', 'ms-6']`. Sources: old = fixed packages plus every `apps/*/src`; new = only apps that have a `tailwind.ts` (at least 2) and the packages they reach that draw.
18. apps/client/test/page-data-pages.test.tsx test (b): old 469 `await pageWithData(app, PAGE_A);`, old 473 `expect(pageReads()).toEqual([[READ_A, fake.counts[READ_A]]]);`, old 474 `expect(fake.counts[READ_B]).toBeUndefined();` -> new: "not found" text, then new 581 `expect(pageReads()).toEqual([]);` (READ_B line has no direct counterpart there).
19. Same file, late-page test: old 594-596 `pathname).toBe('/')`, `resolved()).toBe('/')`, `{ pageId: null, welcome: true }` -> now `/p/${PAGE_A}` and `{ pageId: PAGE_A, rows: true, welcome: false }`.
20. apps/client/test/home.test.tsx old 110 `host?.querySelector('h1')` -> narrower selector `[data-slot="page-header"] h1` with a pages fixture (not looser).
21. packages/server/test/procedures/role-apps-unchanged.test.ts old 136 `if (role !== 'limited') expect(...).toBeGreaterThan(0);` -> new 140-141 limited equals `['today']`, others `> 1` (stricter).

## Files of main deleted on the branch

None (`git diff --no-renames --diff-filter=D` is empty; no renames either).
