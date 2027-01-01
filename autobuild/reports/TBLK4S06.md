STATUS: DONE

A page of the app can be a file: `<StandardPage>` of `@erp/runtime/standard` loads it when it is opened, takes its texts from the catalog, checks it as a page of the configuration and draws it with `PageView`. `apps/client/src/pages/index.ts` is an empty list; only made-up files in the tests are drawn.

## Done when

1. **packages/runtime/test/standard/page.test.tsx** holds: two languages (what was done on the page stays), params of the route before the query, the drawer over the address with the focus given back, a record link that opens the company's page of the type, the key with and without `blocks.general`.
2. **packages/runtime/test/standard/hosts.test.tsx** holds the four mixtures, each from a cold address and opened in both orders: each layer drawn once, `ours` checked on page, drawer and dialog, Escape closes the dialog first.
3. **Each state, with *Try again* that succeeds:** packages/runtime/test/standard/states.test.tsx. Pending view of the route, title while texts load; file, catalog, code of the periods and check that fail (11 ways a file is wrong, and no file at all); four unknown names with the warning that names them. An unknown name cannot succeed by itself: one case adds the name to the list, then *Try again* opens it.
4. **Requests:** the case "one file of its own; what two pages share is loaded once a session" counts imports of files, code of blocks and reads of the catalog. packages/runtime/test/modules/cost.test.tsx is unchanged (`git diff` empty) and passes.
5. **Shell:** line below.
6. **Commands.** On the final files: `pnpm test packages/runtime/test/standard packages/runtime/test/modules/cost.test.tsx packages/runtime/test/personal/personal.test.tsx`: `Test Files 5 passed (5)`, `Tests 81 passed (81)`; `bash autobuild/steps/tblk4.sh static`: `typecheck, lint and check: green`.

Shell: before 328.94 kB, after 329.08 kB (main 328.15; 0.93 over it, at most 2.0). Both measured in this step with `tblk4.sh shell`.
Rule 14: nothing searched, the step is platform-specific. Reused: `PageView`, both hosts, `parseConfigDoc`, `nodesOf`, `loadPeriods`, `inAppHref`, `ownCache`, the prefetch of a page.
NOT FROM BLOCKS: none

## What else ran

- All of packages/runtime, packages/i18n, packages/blocks, tools/bundle and two tests of tools/checks: `Test Files 355 passed (355)`, `Tests 6897 passed (6897)`.
- apps/client, apps/workspace, apps/portal, apps/admin, packages/builder, packages/site, packages/blocks-staff, packages/ui, and some catalog-reading tests of packages/config and packages/server: `Test Files 492 passed (492)`, `Tests 14002 passed (14002)`.
- Not run: the other tests of packages/server and packages/server-admin that read the catalog, and `pnpm verify` (the brief says so).
- Six guards were taken out one at a time (Escape over another host's dialog, `only`, the shared id, the extra key, `ours` off in `AnswerScreen`, the end of the session); each time at least one case failed.
- No browser was opened: no page is shipped, so there is none to open. Height on a phone is proven by class name, accessibility by `accessProblems` on the drawn page and on the failed one.

Deviations:
- **Hosts stay mounted.** The brief mounts our `DrawerHost` and `ModalHost` only while the address names a page of the file. A host notes the focus before it opens, so then it could not give it back, which "Done when" asks for. They are always mounted and get the ids they may open (`only`).
- **An id both have:** when a page of the company that opens for this person has the id of a page of the file, the company's is drawn, once, and is not `ours`.
- **Not `useNamespacesOf`:** it reads only members named `...Key`, and i18next never asks again for a part that failed once, so *Try again* could not succeed. `reloadResources` is used.
- **Outside "Owns", to wire it in:** `readParams` takes what the route gives; prefetch.ts has `loadPageBlocks`, split out of `startPage`; `DrawerHost` closes a dialog of another host first on Escape; `AnswerScreen` takes `ours` off, because the assistant wrote that screen.
- **More is refused than the format refuses:** unknown members, `roles` and `feature` at a page, `roles` at a block, another file's name.
- **The arrangement of a person:** the condition stands where `ours` is defined; the case "root 6" in packages/runtime/test/personal/personal.test.tsx shows that a layer brings no action in.

For TBLK4S06b, S07 and S09:
- `loadStandardPage(pages, name, { source, client, me, params?, query? })`; without the third argument only the file and its texts are loaded. `source` is what `loadPage` takes. apps/client/src/page-data.ts does not hand out the configuration it has cached, so S09 needs a small function there.
- A line of the list is `<name>: () => import('./<name>.json')`. `pagesOf` and `textNamespaces` are in packages/runtime/src/standard/file.ts and are not exported from the entry.
- An `openPage` action that names a page of the file leads to `/p/<id>`, which is "Page not found": only `openDrawer` and `openModal` reach a file's pages. S06b may want to refuse it.

Skipped: none that needs an account or a key.
