# TUP1S07 · Drawing it: menu, page, drawer, modal, and the other browser

## Outcome

The user sees the menu and every page in their own order, on all three ways a page is shown. What decides which pages open, and what is printed, exported or done, does not know the layer. A second browser of the same user follows within the feed's time; a colleague's hears nothing.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S06, TUP1S06a, TUP1S07 and TUP1S08, on the commit that closes TUP1S08, and the last gate of TUP1S09 asks for it. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S07: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Where the track starts", Q47.102, Q47.110, "Decisions taken by default"; docs/design/part-47.md section 6
- packages/runtime/src/AppRuntime.tsx, render/context.tsx, render/PageView.tsx, render/DrawerHost.tsx, render/ModalHost.tsx, render/reach.ts, nav/RuntimeShell.tsx, nav/menu.ts whole, nav/toNav.ts, nav/prefetch.ts; autobuild/archive/TUI01A/steps/TUI01A-DESIGN.md section 4, point 5 (`own` of the menu was made for this track)
- apps/client/src/views/shell.tsx lines 125 to 300 (`useConfigFollows`, `<AppRuntime config={config.data.config} ..>`), apps/client/src/page-data.ts lines 80 to 110, docs/DECISIONS.md the line `TUP5S05a` (each part by its own key), apps/client/src/api.ts near line 322 (the query `['config']`)
- packages/runtime/test/render/helpers.tsx, nav/shell.test.tsx; apps/client/test/shell-personal.test.tsx; packages/server/test/personal/settings-feed.test.ts
- docs/HOWTO.md: "Add a part of the personal layer", the part "A screen" (what the client keeps follows the user)

## Owns

- packages/runtime/src/personal/usePersonal.ts (new), index.ts (exports), AppRuntime.tsx, render/context.tsx (one optional member each), nav/RuntimeShell.tsx, render/PageView.tsx, render/DrawerHost.tsx, render/ModalHost.tsx (one line each beside an import), nav/menu.ts (**the one change named below**), nav/prefetch.ts (one optional member)
- apps/client/src/views/shell.tsx (the property handed on) and page-data.ts (the same, for a page read ahead)
- packages/runtime/test/personal/personal.test.tsx, apps/client/test/personal-layout.test.tsx, apps/client/test/personal-answer.json, packages/server/test/personal/layout-feed.test.ts (new); packages/runtime/test/nav/ (cases added), packages/runtime/test/render/helpers.tsx; docs/DECISIONS.md (`- TUP1S07:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. render/reach.ts, nav/toNav.ts, everything under print, data, device, offline, share, actions.ts. Another track changes RuntimeShell.tsx at the same time: one line there.

packages/runtime/src/render/record-page.ts stays as it is too.

## Interfaces

**The code differs from the spec in four places; the brief follows the code:** the menu is built by `menuOf(rt.config.navigation, ..)`, and entries of modules (`me.shell.menu`) are put behind the company's items there; the answer of `config.resolved` lives in the query client of apps/client, so `AppRuntime` must be handed the layer; the reading anew on the feed's subject `personal` exists (`useConfigFollows`, TUP5S05a) and is proved here, not built again; and what an own page is called comes only with track TUP3.

- `AppRuntimeProps` and `RuntimeShared` get one optional member `personal?: Pick<PersonalAnswer, 'layouts' | 'fields' | 'pages'>` (types only from the contract). apps/client hands it over **part by part**: `layouts` only when `me.features` holds `personal.layout` and `can.layout` is true, `fields` by `personal.fields` and `can.fields`, `pages` by `personal.pages` and `can.pages`; a part that is not on is empty. One pure function makes it, for shell.tsx and page-data.ts. `me` and `config.resolved` may come from two processes and disagree for a moment: without either the role's app is drawn, and nothing throws.
- usePersonal.ts:
  - `personalRoot(page: ResolvedPage): BlockNode` as `usePersonal().personalRoot`, **the one way** PageView, DrawerHost and ModalHost get the root they hand to `BlockTree`: `applyPersonalPage(page, layouts[page.id] ?? {}, own).root`, remembered by page object and layer. Without a layer it answers `page.root` itself.
  - `personalMenu`: what RuntimeShell hands to `menuOf`: `own`, the entry `root` of `layouts.navigation` (this is what `MenuOptions.own` was made for), and `laid`, below. `own.fields` and `own.pages` come from the answer.
  - `withPersonalLayout(answer, target, layout)`: a pure function giving the kept answer of `config.resolved` with the layout a change answered (`target` null: none left), for `setQueryData(['config'], ..)`. The editor and the assistant will call it (track TAS6); today only the test does. Say so in its comment.
- **The menu, and the one change of nav/menu.ts.** `menuOf` puts a locked module's entry in the place of the company's item that opens its page (`standsIn`), and learns of such items only while it draws them. An item taken out **before** `menuOf` would let the module's entry come back at the end of the menu, at any depth. So: `MenuOptions` gets `laid?: (items: readonly ResolvedNavItem[]) => readonly ResolvedNavItem[]`, the deeper containers as the member arranged them. `menuOf` marks over the company's full navigation first, as now, and then draws the items `laid` answers; the top level stays the work of `own` and `arrange`. `laid` is `applyPersonalNav` with the layout **without `root`**. Without `laid` the function does what it did, call for call. A group emptied by hiding is left out also here.
- `OpenPageProvider` keeps the page of the configuration; `rt.config` is never replaced. **Everything else still reads `config`**: `openablePages`, warming, print and printPage, reports, export, share, actions, the search of apps/client and the record opener of the blocks (`useRecordOpener` in AppRuntime.tsx; both through `recordPageOf` of render/record-page.ts, which must still find a page whose detail block the user hid: the `unchanged` case on `openablePages` checks this too), the device copy (which keeps the whole answer, so the layer is there at a warm start). The report's line `Readers of config:` lists each reader found by `grep -rn "config.navigation\|config.pages\|\.root" packages/runtime/src apps/client/src` and says why it stays or changed. A page drawn elsewhere with a context of its own (the assistant's answer screen, the builder's preview, print), and a block drawn without a page (`/chat`, the Ask panel), get no layer.
- **Reading ahead** (nav/prefetch.ts): `PageSource` gets one optional function, `rootOf?(page): BlockNode` (warming calls `prefetchPage` too, nav/warm.ts: it must read by the same root as the shell, so `rootOf` reaches it through what the two share, not by an argument in RuntimeShell.tsx alone; a line there is an `Also changed:`), and `startPage` walks `rootOf(page)` in place of `page.root` when it is there; which page opens stays the work of `openable` on `config`. Without it the page would wait for the reads of blocks the user has hidden, and a list whose columns with a total were moved would be asked twice, since the totals query is made from the columns in their order.
- A hidden page still opens by its address (design D15). The home page stays the company's.
- An entry of a module cannot be arranged yet: it is not part of the configuration. Write the DECISIONS line; TUP1S10 puts it into autobuild/UI_DEFERRED.md.
- No editor, no button, no text, no new screen. The client shell is at most 2 kB gzip above that of the `main` merged last: `node autobuild/steps/tup1-checks.mjs shell` builds both sides and compares (the first time it needs a minute or two; you measure nothing by hand and stash nothing).
- Rule 14: the functions of `@erp/config`; no second reading of a layout.

## Tests (titles `<name> <n>: ..`)

- packages/runtime/test/personal/personal.test.tsx:
  - `root` 5: no layer gives `page.root` itself; order; the same object at a second drawing; a layer of another page; an own column.
  - `menu` 6: the order of the top level, with a module's entry among it; a hidden item; order and hiding inside a group; a group emptied; **a hidden top item of a locked module does not come back as the module's entry**; the same for an item inside a group.
  - `drawn` 6: the menu; the mobile bottom bar; a page; a drawer; a modal; a page with tabs and sections.
  - `prefetch` 3: a hidden block's read is neither sent nor waited for; a list with totals whose columns were moved is asked once, under the key the block reads; without a layer the same requests as before.
  - `unchanged` 6 (**one case for each**): `openablePages` of a page the user hid; its address opens; print gets the company's order; an action inside a hidden container's page; the assistant's answer screen; the breadcrumbs or title of the page.
- apps/client/test/personal-layout.test.tsx: `client` 8: drawn at start; not without the feature in `me`; not without `personal` in the answer; **each part by its own key** (fields stay when `personal.layout` goes, and the other way round); `withPersonalLayout` changes the menu without a request; the feed's subject `personal` reads `config` anew and draws it; another user who signs in in the same browser gets nothing of it; **page and drawer drawn from the stored answer** apps/client/test/personal-answer.json.
- personal-answer.json is a real answer of `config.resolved` after `personal.layout.change` on a page with a list and on a page that opens in a drawer, taken once from the test server and cut to those pages, their record types and `personal`. It holds nothing but ids and labels of the template. TUP1S08 checks it against the server.
- packages/server/test/personal/layout-feed.test.ts: `feed` 3 (after `personal.layout.change` the user's second session gets one entry `personal`; the colleague's and the other tenant's none; after `personal.admin.reset` the member's session gets it, the admin's none).

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/runtime/test/personal/personal.test.tsx 'root=5' 'menu=6' 'drawn=6' 'prefetch=3' 'unchanged=6'` passes
- `node autobuild/steps/tup1-checks.mjs cases apps/client/test/personal-layout.test.tsx 'client=8'` and `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-feed.test.ts 'feed=3'` pass
- `pnpm test packages/runtime/test/render packages/runtime/test/nav packages/runtime/test/print apps/client/test/shell-personal.test.tsx apps/client/test/another-user.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S07` and `node autobuild/steps/tup1-checks.mjs shell` pass
- The report has `Rule 14:`, `Interfaces kept:` and `Readers of config:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S07` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `DrawerHost` draws `page.root`; `rt.config` replaced by the laid configuration (then `openablePages` loses a hidden page); the layer drawn without the feature in `me`, or fields by the key of the layout; `laid` applied before the marks are made; `startPage` walking `page.root`; `applyPersonalPage` called at every drawing; the feed row sent to the whole tenant; the layer of the user before kept after a new sign-in.

Ask: does any code that decides what opens, is asked of the server or is printed read the layer? Does a user without a layer draw the very same objects as before this step? Is there a fourth place that draws a page?

## Out of scope

- The editor ("Arrange") and the admin's button: rows in autobuild/UI_DEFERRED.md. Own pages with their title and address (TUP3). Browser tests.
