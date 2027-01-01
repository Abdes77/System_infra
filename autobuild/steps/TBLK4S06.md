# TBLK4S06 · Pages that ship with the app

## Outcome

A page of the app can be a file: the page format of the configuration, with its texts as catalog keys, drawn by the `PageView` that draws every page. It is loaded when it is opened, and it says so when it cannot be. The rules every file is held to are TBLK4S06b. No page is shipped yet but a made-up one in the tests.

## Read

- autobuild/SPEC.md Q60.64, Q60.68; docs/design/part-60.md 2 D10, 4.7, 4.9
- packages/runtime/src/render/{PageView,DrawerHost,ModalHost,AnswerScreen,context,OpenPageProvider,reach,location}.ts(x); src/nav/prefetch.ts; packages/runtime/package.json
- packages/config/src/format/schema.ts lines 50 to 70 and 200 to 300 (`localizedTextSchema`, the page body), src/format/document.ts from line 246 (`parseConfigDoc`); packages/blocks/src/Boundary.tsx lines 195 to 230
- apps/client/src/{page-chunk.tsx,page-data.ts,screens.tsx}; packages/module-registry/src/catalogue.ts
- tools/checks/blocks-first.mjs line 325 (`StandardPage` counts when it is imported from `@erp/runtime` or a path under it)

## Owns

- packages/runtime/src/standard/** (new) and its entry `./standard` in packages/runtime/package.json; `page?` in `PageViewProps`; `ours?: true` in `RuntimeShared`; packages/runtime/test/standard/** (new)
- apps/client/src/pages/index.ts (new, an empty list); texts in the namespace `modules`, part `page`; docs/DECISIONS.md

## Do not change

- what any page of today draws or asks; docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4.sh

## Interfaces

**A file** `apps/client/src/pages/<name>.json`: `{ "name", "pages": [page, …drawers and dialogs] }`, each with `id`, `key`, `title`, `params`, `vars`, `root`. Wherever the format takes a map of languages, the file says `{ "key": "<namespace>:<path>" }`. `<name>` matches `^[a-z][a-z0-9_]{0,33}$`, so that `x_std_<name>` fits into the 40 characters of a key.

**`<StandardPage pages={STANDARD_PAGES} name params back? links? />`** from `@erp/runtime/standard` (its own entry: nothing of it in the first load). `pages` is the app's own list of names with their loaders (`apps/client/src/pages/index.ts`, a dynamic import per file, so one chunk per page). `params` come from the route, never from the query. `back` and `links { label, items }` are what a settings page has around it and no page can know: the way back and the row of neighbouring pages the server answered for this person; drawn above the page, 44 px high on a phone.
- `loadStandardPage(pages, name, …)` for a route's `loadData`: file, code of its blocks and what they read first, so that the router keeps the page before on screen.
- Texts become `{ en, <language on screen> }` through the catalog, with the part of the catalog loaded first (`useNamespacesOf`); a change of language draws anew. Then the page is checked as a page of the configuration, through `parseConfigDoc` of `@erp/config` around it (the `pageSchema` the design names does not exist, and packages/config stays untouched: every package stands on it), then drawn.
- `PageView` takes the page itself (`page`) in place of an id, and `params?`: what the route gives wins over the query, name by name (`/settings/modules/shell?module=assistant` shows `shell`); every other caller stays as it is. `StandardPage` hands its tree a `RuntimeShared` of its own (as `AnswerScreen` does): `config.pages` and `openable` are the company's **and** the file's, so a record link in a shipped page still finds the company's page of that type (`useRecordOpener`), and `ours: true`. TBLK3 reads `ours` before an operation runs: it is set here and nowhere else, never from a file or the configuration.
- **Drawers and dialogs of the file:** `AppRuntime` has its `DrawerHost` and `ModalHost` outside this tree, and they do not know the file's ids. Each host is judged for itself: our own `DrawerHost` is mounted only while `drawer` names a page of the file, our own `ModalHost` only while `modal` does. An id of the company stays with the app's host, so nothing is drawn twice, and what the app's host draws is not `ours`. Mixed addresses (the file's drawer with the company's dialog, and the other way) show both, each once; Escape closes the dialog first as today.
- **The key.** A shipped page is ours: the general blocks in it draw also while the workspace lacks `blocks.general` (the tree sees that one key more; the server is asked nothing with it). Every other block keeps its own key.
- **States:** loading: the title when it is known, else the pending view of the route; a chunk, a text or a check that fails: "This page could not be opened" with *Try again*, never a blank page; an unknown name: the same, with a warning that names it.

## Done when

- packages/runtime/test/standard/page.test.tsx: a made-up page with a drawer and a dialog: drawn in two languages; params of the route before the query; drawer over the address opened, closed, focus back; a record link in it opens the company's page of the type; the key: with and without `blocks.general`
- packages/runtime/test/standard/hosts.test.tsx: the four mixtures of a drawer and a dialog, the file's or the company's: each drawn once, `ours` checked on each
- each state above, with *Try again* that succeeds
- a page asks for one file of its own; what two pages share is loaded once a session, so a second page asks only for its own file; a page of today makes the same requests (packages/runtime/test/modules/cost.test.tsx passes unchanged)
- the report has `Shell:` (before, after)
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace packages/i18n packages/ui and the tests elsewhere that read the text catalogs`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Ship a page of your own with a drawer and break its file, its texts and its chunk: is the page never blank? Does a page of the configuration draw, ask or load anything else than before? Can a file or an address make something `ours`?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The rules over all files (S06b); a company's own version (S07); the builder (S08); the first real page (S09); standard pages in the staff app (TBLK11).

## Agreed with the chain session on 1 January 2027

- A person's own arrangement of a page (part 47) is drawn inside that page's `RuntimeCtx`, so it stands inside `ours` once a shipped page sets it. Today it can only reorder, hide and add own fields, and nothing follows from that. Condition, to be written where `ours` is defined: if such an arrangement can ever hold an action, `ours` must not reach it. Write the comment; add a test that an arrangement holds no action, if an existing test file makes it cheap.
