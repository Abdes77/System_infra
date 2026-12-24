# TUI01, merge 1: second repairs (review of 03c3a6f30, findings 1, 2, 4, 6 and 7)

24 December 2026, on top of 03c3a6f30. Changed: `apps/client/src/views/shell.tsx`, `apps/client/test/page-data-pages.test.tsx`, `packages/server/test/shell/module.test.ts`, one name in `docs/DECISIONS.md` (TDSNS15). Finding 3 (`docs/DECISIONS.md:9694`, `autobuild/FINDINGS.md:322`) and note 5 were not part of this task and are still open.

## Cause

`shownHref` must answer "what is on screen" while the next route loads. It took that from `ahead` (the page the runtime opened last) or from the router's resolved address. Neither is that. A navigation that another one replaces before it has loaded never resolves, so after Back `ahead` still named the page the user had left, and the resolved address still named the state before.

## Change

One reference, `shown`, holds the address drawn last: set after every render, and by the runtime's own navigation right before it changes the address (only for an address the runtime draws, `drawnByRuntime`, so "Settings" still never says "Page not found"). While a route loads, `shown` stays. `ahead`, its comparison with the current address and its clearing in `onResolved` are gone, so nothing has to be cleared for any order of clicks, Back and Forward.

The repair tried in the review (clear `ahead` in `onBeforeNavigate` when the target is already drawn) was run too: it repairs S1 and S2, but not the drawer test below, because there the wrong address comes from the router's resolved address.

`ahead === location.href` could not simply stay beside `shown`: the router rewrites a query (`?from=a/b` becomes `?from=a%2Fb`), so the two differ for such an address. The last test below failed on that version.

One difference: menu to B, Back, then Forward to B, all while the first load is pending, now keeps A until B's route is ready. Before, B was drawn at once. Back and Forward always go through the route's loader (TDSNS15).

## Tests

New in `page-data-pages.test.tsx`. "03c3a6f30" is the old `shell.tsx` with the new tests. Faults were planted one at a time in the new `shell.tsx` and taken back.

| Test | Seen failing with |
| --- | --- |
| a page left with Back does not come back while "Settings" loads (S1) | 03c3a6f30; G1; G2; G3; F1 |
| a page left with Back does not come back with another Back (S2) | 03c3a6f30; G1; G2; G3 |
| a drawer closed with Back does not open again while "Settings" loads | 03c3a6f30; the review's repair; G1; G2 |
| Forward to a page the side menu opened before waits for its route (finding 2) | F6 in a first version that still had `ahead`; G1 |
| a page opened with parameters is drawn with its address, a path under a page once its route is there (finding 4) | F7; F8; F1; G2; G3 |

- G1: what is drawn is not noted (what F6 was: the runtime's last page is never forgotten). G2: the resolved address in place of `shown`. G3: the runtime's navigation does not set `shown`.
- F1: `drawnByRuntime` always true; also fails the three earlier tests of the "Page not found" repair. F6: `onResolved` does not clear `ahead`. F7: `pageIdOf(href)` with the query; it differs only when the query has a bare `/`, so the test's address has one. F8: any `/p/` path.
- The earlier test '"Settings" right after a page ...' uses the shared helpers now; its assertions are the same.
- `module.test.ts`: `told` reads the module through `ask`, which asserts status 200. No fault was planted for it.

## Ran

| Command | Result |
| --- | --- |
| `pnpm test apps/client/test/page-data-pages.test.tsx --maxWorkers=1`, three times | 22 passed each time |
| `pnpm test apps/client/test/page-data- apps/client/test/navigation apps/client/test/shell- apps/client/test/offline packages/runtime/test/nav --maxWorkers=2` | 14 files, 188 passed |
| the review's scenarios S1 to S8, copied in and removed again | 8 passed |
| `pnpm test packages/server/test/shell/module.test.ts --maxWorkers=1`, once | 13 passed |
| `pnpm --filter ./apps/client typecheck` | exit 0 |
| `pnpm exec biome check` on the three changed code files | exit 0 |

## Not verified

`pnpm verify`, any browser suite, a real browser, the rest of `apps/client/test`. This change has not been reviewed independently.
