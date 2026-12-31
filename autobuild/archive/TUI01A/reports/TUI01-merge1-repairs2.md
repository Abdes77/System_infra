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

# Second look: the shown page follows an address spelled in another way

On top of 1d1acb11a. Changed: `apps/client/src/views/shell.tsx`, `apps/client/test/page-data-pages.test.tsx`.

## Cause

`shownHref` left `shown` only when the path of the router's last match equalled the path of the address. The router spells a match its own way: `/p/B` for `/p/B/`, and the part that exists for a path that does not (`/p/B` for `/p/B/more`). For those addresses the two were never equal, and since 1d1acb11a no resolved address took over, so the page before stayed for good.

## Change

- `if (s.status === 'idle') return s.location.href;`, the review's line. Read in `load-client.ts` (router 1.171.0): `pending` is set in one batch with the new address, and `idle` in one batch with the resolved address, after the new matches are committed and rendered, and only by the navigation that is still the current one. So `idle` never comes before the new route is drawn. The "Page not found" tests pass with it.
- That line alone comes one render late: between the commit and `idle` a path with a slash at its end still counted as not drawn. Back from Settings to `/p/B/` then said "Page not found" for a moment (seen with the review's line alone; 03c3a6f30 has the same gap by reading, not run). So the two paths are also compared without the slash at the end, with the router's own `trimPathRight`.

## Tests

| Test | Seen failing with |
| --- | --- |
| a path that does not exist, under one that does, takes the page before it away with its drawer and its mark in the menu (T1) | 1d1acb11a; without the `idle` line |
| a page whose address ends with a slash comes back with Forward, and with Back from another route (T3, and the moment above) | 1d1acb11a; the `idle` line alone |
| an open drawer stays while "Settings" loads, then goes with its page (finding 2) | H6: `shown` noted without its query |

Page parameters are held by the same test as the drawer: both are the query of `shown`. `idle` taken as always true fails 13 tests. The faults G1 and G2 above still fail 4 and 5 tests. In "a drawer closed with Back ..." the helper now looks for the drawer's own element, not for its title in the text of the document; its assertions are the same.

## Ran

| Command | Result |
| --- | --- |
| `pnpm test apps/client/test/page-data-pages.test.tsx --maxWorkers=1` | 25 passed |
| the review's second file (S1 to S8, T1 to T3, U1, U2, the random walk plain and strict), copied in and removed again | 15 passed |
| `pnpm test apps/client/test/page-data- apps/client/test/navigation apps/client/test/shell- apps/client/test/offline packages/runtime/test/nav --maxWorkers=2` | 14 files, 191 passed |
| `pnpm --filter ./apps/client typecheck` | exit 0 |
| `pnpm exec biome check` on the two changed code files | exit 0 |

Not verified: as above. The random walk is a sample and has no address with a slash at its end. This second change has not been reviewed independently.
