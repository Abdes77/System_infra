No changes needed.

# Review of TUP3S01

Ran: `pnpm test packages/runtime/test/personal/pages.test.ts packages/runtime/test/nav/menu.test.ts packages/runtime/test/nav/shell.test.tsx` -> 3 files, 45 tests passed, 21 of them titled `own pages`; the same with `packages/runtime/test/render/nav.test.tsx` and `prefetch.test.tsx`, which also draw `RuntimeShell` -> 5 files, 57 tests passed. Typecheck, lint, check, K1 and K2 were not run by this review: it changed no code. `pnpm verify` was not run (TUP3S02 does).
Planted: all 6 of the brief turned a test red: pages in front of the modules (11 failed), sort by title (3), a new array for no pages (2), the role's entry dropped for an own page of the same key (1), `active` by `startsWith` (2), `openInApp` without the own addresses (1). 7 of my own, all red: any `/my/<id>` taken into the app (1), equal positions left as given (1), the input changed (3), a made `main` put at the end (1), keys inside a branch not looked at (1), the id not encoded in the address (1), the shell not handing on the path (2). Each was taken back; `git diff --stat` is what it was before.
Callers: `withOwnPages`, `ownPageIdOf` and `OwnPageEntry` are used by `packages/runtime/src/nav/RuntimeShell.tsx` only; `ownPageHref` by `withOwnPages` only; all four are exported from `packages/runtime/src/index.ts`. `RuntimeShell` is drawn by `apps/client/src/views/shell.tsx`, which gives no `ownPages`, so its menu is the very object it was and its clicks behave as before. `applyPersonalNav` exists nowhere yet; only the comment names it.
Read: the brief, Q47.306, Q47.307 and the common rules of `autobuild/SPEC.md`, the whole diff, `RuntimeShell.tsx`, `menu.ts`, `location.ts`, `NavItem`/`NavGroup` and the uses of `key` and `onNavigate` in `app-shell.tsx`, `in-app-link.ts`, `packages/config/src/personal/`, both test files, the builder's report.

## Findings

1. Low, no change: `withOwnPages` does not remove a page given twice in `pages` (two entries of one key). The brief does not ask for it. TUP3S05 must hand over each page once.
2. Low, no change: the builder's report lists five of the brief's six planted faults; the missing one (the role's entry dropped for an own page of the same key) was planted here and is caught.

## Checked and right

- Interfaces, order, place before `admin`, the made group `main`, the same object for no pages, and the comment about `applyPersonalNav` are as the brief says. Titles go out as plain text.
- The shell takes only addresses of given pages into the app, from the menu only, as the brief says. A link to `/my/<id>` in the content area still loads the document.
- The changes to `RuntimeShell.tsx` are single lines. No frozen file and no path the builder may not change is touched. No code was copied and no package added.
- The line in `docs/DECISIONS.md` (keys inside a branch count too, no empty `main` is made) matches the code and is tested.
