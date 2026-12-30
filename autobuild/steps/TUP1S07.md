# TUP1S07 · Drawing it: menu, page, drawer, modal, and the other browser

## Outcome

The user sees the menu and every page in their own order, on all three ways a page is shown. What decides which pages open, and what is printed, exported or done, does not know the layer. A second browser of the same user follows within the feed's time; a colleague's hears nothing.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json: report lines, `surface`, typecheck, lint, check, and the tests under "Done when". **You do not start `pnpm verify` and wait for none**: after your reviewer has finished, the track session starts a whole run for this step alone, detached (`tup1-checks.mjs verify TUP1S07`, which writes autobuild/reports/TUP1S07.verify.md); the gate reads that file. Then nothing may change in the tree until it is over.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Run tests by naming their files, never a whole package. Start independent slow commands side by side in one call (test files of different packages; typecheck beside a test), at most two heavy ones at once. Never two at the same moment that create databases: `pnpm db:setup` and every `node tools/verify.mjs --only ..` do.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S07: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: "Where the track starts", Q47.102, Q47.110, "Decisions taken by default"; docs/design/part-47.md section 6
- packages/runtime/src/AppRuntime.tsx, render/context.tsx, render/PageView.tsx, render/DrawerHost.tsx, render/ModalHost.tsx, render/reach.ts, nav/RuntimeShell.tsx, nav/menu.ts, nav/toNav.ts
- apps/client/src/views/shell.tsx lines 125 to 300 (`useConfigFollows`, `<AppRuntime config={config.data.config} ..>`), apps/client/src/api.ts near line 322 (the query `['config']`)
- packages/runtime/test/render/helpers.tsx, nav/shell.test.tsx; apps/client/test/shell-personal.test.tsx; packages/server/test/personal/settings-feed.test.ts
- docs/HOWTO.md: "Add a part of the personal layer", the part "A screen" (what the client keeps follows the user)

## Owns

- packages/runtime/src/personal/usePersonal.ts (new), index.ts (exports), AppRuntime.tsx, render/context.tsx (one optional member each), nav/RuntimeShell.tsx, render/PageView.tsx, render/DrawerHost.tsx, render/ModalHost.tsx (one line each beside an import)
- apps/client/src/views/shell.tsx (one line: the property handed on)
- packages/runtime/test/personal/personal.test.tsx, apps/client/test/personal-layout.test.tsx, packages/server/test/personal/layout-feed.test.ts (new); packages/runtime/test/render/helpers.tsx; docs/DECISIONS.md (`- TUP1S07:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. render/reach.ts, nav/menu.ts, nav/toNav.ts, everything under print, data, device, offline, share, actions.ts. Another track changes RuntimeShell.tsx at the same time: one line there.

## Interfaces

**The code differs from the spec in four places; the brief follows the code:** the menu is built by `menuOf(rt.config.navigation, ..)`, and entries of modules (`me.shell.menu`) are put behind the company's items there; the answer of `config.resolved` lives in the query client of apps/client, so `AppRuntime` must be handed the layer; the reading anew on the feed's subject `personal` exists (`useConfigFollows`, TUP5S05a) and is proved here, not built again; and what an own page is called comes only with track TUP3.

- `AppRuntimeProps` and `RuntimeShared` get one optional member `personal?: Pick<PersonalAnswer, 'layouts' | 'fields' | 'pages'>` (types only from the contract). apps/client hands it over **only when `me.features` holds `personal.layout`** and the answer has `personal` with `can.layout`. `me` and `config.resolved` may come from two processes and disagree for a moment: without either the role's app is drawn, and nothing throws.
- usePersonal.ts:
  - `personalRoot(page: ResolvedPage): BlockNode` as `usePersonal().personalRoot`, **the one way** PageView, DrawerHost and ModalHost get the root they hand to `BlockTree`: `applyPersonalPage(page, layouts[page.id] ?? {}, own).root`, remembered by page object and layer. Without a layer it answers `page.root` itself.
  - `personalNav(items)`: `applyPersonalNav(items, layouts.navigation ?? {}, own)`, used at the first argument of `menuOf` in RuntimeShell.tsx. `own` is made from `fields` and `pages` of the answer.
  - `withPersonalLayout(answer, target, layout)`: a pure function giving the kept answer of `config.resolved` with the layout a change answered (`target` null: none left), for `setQueryData(['config'], ..)`. The editor and the assistant will call it (track TAS6); today only the test does. Say so in its comment.
- `OpenPageProvider` keeps the page of the configuration; `rt.config` is never replaced. **Everything else still reads `config`**: `openablePages`, prefetch, warming, print and printPage, reports, export, share, actions, the search of apps/client, the device copy (which keeps the whole answer, so the layer is there at a warm start). The report's line `Readers of config:` lists each reader found by `grep -rn "config.navigation\|config.pages\|\.root" packages/runtime/src apps/client/src` and says why it stays or changed. A page drawn elsewhere with a context of its own (the assistant's answer screen, the builder's preview, print) gets no layer.
- A hidden page still opens by its address (design D15). The home page stays the company's.
- An entry of a module cannot be arranged yet: it is not part of the configuration. Write the DECISIONS line; TUP1S10 puts it into autobuild/UI_DEFERRED.md. When a company item points to a page of a module the workspace has not, the menu may show the module's entry in its place: a hidden item must not come back this way; when it does and nav/menu.ts would have to change, it is a finding in the report.
- No editor, no button, no text, no new screen. The client shell grows by at most 2 kB gzip: `Shell before:` and `Shell after:` in the report, each `<n> kB`, read from `pnpm bundle:report` ("Client shell (entry and static imports), gzip"), before by `git stash` of your change or from the last commit.
- Rule 14: the functions of `@erp/config`; no second reading of a layout.

## Tests (titles `<name> <n>: ..`)

- packages/runtime/test/personal/personal.test.tsx: `root` 5 (no layer gives `page.root` itself; order; the same object at a second drawing; a layer of another page; own column), `drawn` 6 (menu; a group emptied; page; drawer; modal; the mobile bottom bar), `unchanged` 6 (**one case for each**: `openablePages` of a page the user hid; its address opens; print gets the company's order; an action inside a hidden container's page; the assistant's answer screen; the breadcrumbs or title of the page).
- apps/client/test/personal-layout.test.tsx: `client` 6 (drawn at start; not without the feature in `me`; not without `personal` in the answer; `withPersonalLayout` changes the menu without a request; the feed's subject `personal` reads `config` anew and draws it; another user who signs in in the same browser gets nothing of it).
- packages/server/test/personal/layout-feed.test.ts: `feed` 3 (after `personal.layout.change` the user's second session gets one entry `personal`; the colleague's and the other tenant's none; after `personal.admin.reset` the member's session gets it, the admin's none).

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/runtime/test/personal/personal.test.tsx 'root=5' 'drawn=6' 'unchanged=6'` passes
- `node autobuild/steps/tup1-checks.mjs cases apps/client/test/personal-layout.test.tsx 'client=6'` and `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-feed.test.ts 'feed=3'` pass
- `pnpm test packages/runtime/test/render packages/runtime/test/nav packages/runtime/test/print apps/client/test/shell-personal.test.tsx apps/client/test/another-user.test.ts` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S07` and `node autobuild/steps/tup1-checks.mjs shell TUP1S07` pass
- The report has `Rule 14:`, `Interfaces kept:`, `Shell before:`, `Shell after:` and `Readers of config:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S07` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `DrawerHost` draws `page.root`; `rt.config` replaced by the laid configuration (then `openablePages` loses a hidden page); the layer drawn without the feature in `me`; `applyPersonalPage` called at every drawing; the feed row sent to the whole tenant; the layer of the user before kept after a new sign-in.

Ask: does any code that decides what opens, is asked of the server or is printed read the layer? Does a user without a layer draw the very same objects as before this step? Is there a fourth place that draws a page?

## Out of scope

- The editor ("Arrange") and the admin's button: rows in autobuild/UI_DEFERRED.md. Own pages with their title and address (TUP3). Browser tests.
