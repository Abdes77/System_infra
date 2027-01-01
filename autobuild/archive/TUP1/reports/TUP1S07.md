STATUS: DONE

# TUP1S07: drawing it: menu, page, drawer, modal, and the other browser

The menu and every page are drawn in the user's own order, on all three ways a page is shown. `rt.config` stays the role's, so what decides which pages open, and what is printed, exported or done, does not know the layer. A second browser of the same user follows by the feed; a colleague's hears nothing.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/runtime/test/personal/personal.test.tsx 'root=5' 'menu=6' 'drawn=6' 'prefetch=3' 'unchanged=6'`: `26 cases .. passed; root=5, menu=6, drawn=6, prefetch=3, unchanged=6`.
- `.. cases apps/client/test/personal-layout.test.tsx 'client=8'`: `9 cases .. passed; client=8` (`client 9` is one more: a page is loaded without the reading of what the user hid).
- `.. cases packages/server/test/personal/layout-feed.test.ts 'feed=3'`: `3 cases .. passed; feed=3`.
- `pnpm test packages/runtime/test/render packages/runtime/test/nav packages/runtime/test/print apps/client/test/shell-personal.test.tsx apps/client/test/another-user.test.ts`: `Test Files 29 passed (29)`, `Tests 333 passed (333)`, twice on the final code.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after the other: `verify: ok in 41.3 s`, `ok in 19.0 s`, `ok in 104.3 s`.
- `node autobuild/steps/tup1-checks.mjs shell`: `the shell went from 341.95 kB (ac70546eec) to 342.84 kB gzip`.
- `node autobuild/steps/tup1-checks.mjs surface TUP1S07`: `27 path(s) changed by TUP1S07, none it must not touch; no test loosened, no new environment read`; `lines TUP1S07 ..`: `3 line(s) in the report`. Both ran on this report before this line was filled in.
- Beside these: packages/runtime/test/personal and test/device, the client's tests of device, page-data, shell, home, navigation and signin-chunks, packages/builder/test/preview and tools/bundle/test: `Test Files 33 passed (33)`, `Tests 592 passed (592)`. As the brief says, `pnpm verify` was not run whole.

Rule 14: the layer is read by `applyPersonalNav` and `applyPersonalPage` of `@erp/config` alone, no second reading of a layout; platform-specific code, so no package was searched, none was added and no file was copied.

Interfaces kept: `AppRuntimeProps.personal` and `RuntimeShared.personal` as the brief types them; `personalRoot`, `personalMenu` and `withPersonalLayout` in usePersonal.ts; `MenuOptions.laid`, asked after the marks over the full navigation, and without it `menuOf` makes the same calls as before; `PageSource.rootOf`; `openablePages`, `toNavItems`, `recordPageOf`, record-page.ts, AnswerScreen.tsx, warm.ts and in packages/runtime/src everything under print, data, device, offline and share and actions.ts are unchanged. The contracts and the server are unchanged.

Readers of config: by the grep of the brief. CHANGED: PageView.tsx, DrawerHost.tsx and ModalHost.tsx draw `personalRoot(page)` in place of `page.root`; nav/prefetch.ts walks `rootOf(page)` where it is there, because it must read what the drawn blocks read; RuntimeShell.tsx still hands `config.navigation` to `menuOf`, now with `personalMenu`. STAY: AppRuntime.tsx `useRecordOpener` and apps/client views/search.tsx (which page shows a record must not depend on what the user hid); render/record-page.ts (their common part); PageView.tsx `openablePage` and render/reach.ts (which page opens); nav/landing.ts (the home page is the company's); nav/warm.ts (which pages are warmed; how one is read comes by `rootOf`); render/AnswerScreen.tsx (a screen of the assistant, its own root); print/printPage.ts (print has the company's order, by the page of `OpenPageProvider`); apps/client device.ts `preloadStartScreen` (loads the code of blocks, reads nothing; it now loads the code of the layer beside it); apps/client views/settings/personal.tsx (the admin chooses among the company's items); share/form.ts, data/unpublished.ts and the comment in nav/menu.ts are only matches of the text, not the configuration.

Also changed: apps/client/src/device.ts: a start from the device copy loads the code of the layer beside that of the blocks, so that its first render already has the user's order.
Also changed: apps/client/test/device-preload.test.ts: one case is added that proves this, and that nothing is loaded for a user who arranged nothing.

## Faults planted, each restored

| Fault | Red |
| --- | --- |
| `DrawerHost` draws `page.root` | `drawn 4`, `client 8` |
| `ModalHost`, `PageView` the same | `drawn 5`; `drawn 3`, `drawn 6`, `prefetch 2`, `unchanged 3`, `4`, `6` |
| `rt.config` replaced by the laid configuration | `unchanged 1`, `2`, `3`, `4`, `6`, `drawn 4`, `drawn 5` |
| the open page given the laid root | `unchanged 3`, `unchanged 6` |
| the layer without the feature in `me` | `client 2`, `client 4` |
| fields by the key of the layout | `client 4` |
| `laid` before the marks | `menu 6`, two cases of nav/menu.test.ts |
| `startPage` walks `page.root` | `prefetch 1`, `prefetch 2`, `client 9`, a case of nav/warm.test.tsx |
| the loader without `rootOf` | `client 9` |
| a page laid at every drawing; a layer made at every drawing | `root 3`, `client 8`; `client 8` |
| the feed row for the whole tenant | `feed 2` |
| the layer of the user before kept | `client 4` to `client 7` |
| the start does not wait for the code; the device start does not load it | `code 1`; the new case of device-preload.test.ts |

These ran before the last change of usePersonal.ts, which only took own pages alone out of the waiting (`isSeen`, `code 4`).

Deviations:

- The code that lays a layer is a chunk of its own (packages/runtime/src/personal/laying.ts), loaded only for a user who has something of their own. The brief did not plan it. Imported directly it took the shell from 341.95 to 351.88 kB, over the 2 kB of the step and the 350 kB of K6, because `nodesOf` comes from packages/config/src/format/refs.ts, which brings `@erp/permissions` and `@erp/workflow` along. That package is protected here, and by my measurement a repair there alone would still leave about 2.35 kB. The consequence: a user with a layer loads one more file at the start. The page loader and the device start wait for it; any other first drawing waits at most 3 s; if it cannot be loaded, the role's app is drawn. packages/runtime/test/personal/code.test.tsx has four cases for it.
- TUP3 has to extend `isSeen` in usePersonal.ts: own pages alone do not make the start wait today, because nothing is drawn for them yet.
- `RuntimeShared` has two optional members, `personal` and `rootOf`. By the second the root reaches hovering, focus and warming without a line in warm.ts.
- PageView, DrawerHost, ModalHost have two lines each beside the import, the hook and its use, because a hook may not be called behind a condition.
- personal-answer.json keeps the whole menu, since the layout of the menu belongs to `personal`, and only the role held: the workspace of the tests has a role that is not of the template. How it was made stands at the head of personal-layout.test.tsx, for TUP1S08. The recorder was a test file of one run and is deleted.
- Open: the blocks inside a tab the user hid are still read ahead and waited for, as those of a tab behind a missing feature are today. They are not drawn. In docs/DECISIONS.md.
- autobuild/reports/TUP1.shell.json was written by the `shell` check itself.

Skipped: none.
