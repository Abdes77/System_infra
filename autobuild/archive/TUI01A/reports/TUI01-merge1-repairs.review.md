VERDICT: CHANGES NEEDED

Independent review of `git diff 311d568d6 03c3a6f30 -- apps packages docs`, 24 December 2026. One MUST (a small regression in `shell.tsx`, a few lines to repair), two SHOULD, the rest notes. The repair of "Page not found" itself, the test hooks and the server half hold.

## Findings

### 1. MUST: `apps/client/src/views/shell.tsx:53`: a page the user has already left comes back on screen
`return ahead ?? (s.resolvedLocation ?? s.location).href` assumes that `ahead` is what was on screen. It is not after Back: `ahead` is cleared only by `onResolved` (line 140), and a navigation that is replaced by another never resolves.

Scenario (S2, regression): the user is on `/settings/staff-access`, then opens page A. `me` is older than 30 s, so the next route waits for `me.get`. They click page B in the menu (B is drawn at once, `ahead` = B), press Back (A is drawn, correct), and press Back again. The address is `/settings/staff-access` and **page B** is on screen until that route is ready.
- With `shell.tsx` of 311d568d6: page A stays (correct).
- With this change but the old last line of `shownHref`: page A stays.

Scenario (S1): on A, click B, Back, then "Settings". The address is `/settings` and **B** is on screen, not A, until the settings chunk has loaded. The old code showed "Page not found" here; `drawnByRuntime` alone repairs it, and the `ahead ??` fallback breaks it again.

How likely: B, Back and the next click must fall inside one `me.get` round trip. While the change feed runs, `me` is polled every 5 minutes and is stale after 30 s, so most navigations do wait for that round trip. The wrong page then stays for the whole load of the next route. It ends by itself, and it is a page the user may open; no right or data is lost.

Tried in the worktree and taken back: clear `ahead` when the router goes to an address that is already drawn.
```ts
router.subscribe('onBeforeNavigate', ({ toLocation }) => {
  const drawn = router.state.matches[router.state.matches.length - 1]?.pathname;
  if (toLocation.pathname === drawn && toLocation.href !== ahead.current) ahead.current = null;
})
```
With it S1, S2, my other scenarios, `page-data-pages` and `navigation` pass (30 tests). S1 and S2 should become tests. They are in `/tmp/claude-0/s/435450244891/scratchpad/rb-zz-review.test.tsx.txt`.

### 2. SHOULD: `apps/client/src/views/shell.tsx:140`: no test holds the clearing of `ahead`
Planted fault F6 (`onResolved` no longer clears `ahead`) passes all 374 client tests. Since this change the clearing matters more, because `ahead` is now also a fallback. Without it: A, B (loaded), Back to A (loaded), "Settings" shows B. My test S9 fails with F6 and passes with the code as it is.

### 3. SHOULD: `docs/DECISIONS.md:9694` and `autobuild/FINDINGS.md:322`: the money consequence is not said
Read, not run. Staff's override `false` removes a feature from whatever plan the workspace has (`packages/db/migrations/platform/0003_platform_api.sql:73-81`). A billing user on a non-public plan who is told "Not in your plan" for a module staff switched off is offered public plans with it. If they buy one, the override still removes the module, and the lock then disappears (`lockOf` answers null). They pay and get nothing. The same holds on a public plan that lacks the module while an override is `false`; that is older than this diff and has a test (`locks.test.ts`, "The plan lacks it anyway"). The behaviour is not new, but the open finding should name this, because it sets the priority of the repair.

### 4. NOTE: `apps/client/src/views/shell.tsx:39-41`: two more faults no test catches
- F7: `pageIdOf(href)` without cutting off the query passes all 374 tests. A page opened with parameters (`/p/x?id=…`, what an action on a row opens) would then wait for its route instead of being drawn with its address. My S10 fails with it.
- F8: `href.startsWith('/p/')` instead of `pageIdOf` passes too. The effect is small: `/p/x/more` says "Page not found" a moment early, which is also its final state.

### 5. NOTE: `apps/client/src/router.tsx:182` (not in the diff): the module page has no loading text
`/module/$key` has no `pendingComponent`. With its chunk held for 3 s the old page stays under the address `/module/domain` without any sign (S7). It is not without an end: a chunk that fails gives the error view (S6), one that hangs keeps the page as long as the browser waits. The client report says only that `/p/` pages have no loading text.

### 6. NOTE: `apps/client/src/views/shell.tsx:51`: the first line of `shownHref` is now redundant
When `ahead` equals the current address, the two lines below give the same address. Harmless.

### 7. NOTE: `packages/server/test/shell/module.test.ts:134`: `told` does not assert that there is an answer
A 404 would pass "never names a plan" as well. For a plan that lacks the module the test does ask for a 200 separately; for the plan that holds it, it does not. Asserting status 200, or saying that both are allowed, would make it clear. I saw no leak.

## Question 1, other cases
| Case | Result |
| --- | --- |
| "Settings", Back, Forward, then loaded | correct (S3) |
| "Settings" pending, then page B; double click on "Settings" | B, then Settings; one history entry (S4) |
| Session gone while "Settings" is pending | `/login`, nothing of the page left (S5) |
| Workspace locks while B, then "Settings" are pending | `/billing`, nothing of the page left (S8) |
| Locked module from the menu and from an action | correct; the builders' tests catch F1 and F2 |
| Address that does not exist, a path under a page, a closed screen | "Page not found" (builders' test) |
| A right taken away | read: `PageView` looks the page up in the current configuration on every render, so an old `ahead` opens nothing |
| Drawer or modal on the same path | read: the path is already drawn, so the new address shows at once |
| Offline start | read: `drawnByRuntime` uses the cached `me`; an old copy without `shell` counts as "not locked", as before. The offline tests pass |

Callers of `navigateWhenLoaded`, `cachedMe`, `pageIdOf` and `lockedModuleOf` were followed; only `shell.tsx` changed its use of them. `new URL` in `drawnByRuntime` cannot throw first: `lockedModuleOf` parses the same address before it when there is a `me`.

## Question 2: tests
No test is weakened in a way that hides a fault.
- `page-data-chunks.test.tsx:503`: `vi.waitFor(... toBe(1))` still fails when the count is 2 at the first look. A second request that comes later is caught at lines 658 and 691, which assert exactly 1 at the end. For four of the five pages nothing changes, because `go` settles first. For connections the check "no data is asked for" now comes right after the request instead of some turns later; the loader is in the held chunk, so nothing can be missed.
- Hooks: no limit was raised, but each part has its own 10 s, so the total is larger. The report says so. Tests still load the modules afresh after `vi.resetModules`, and their own limit is unchanged.
- `page-data-settings`: the same imports as before, through the helper.
- The other changed lines add tests or fixtures; no assertion was removed or loosened.

## Question 5: server
Honest. `tenant_runtime` does apply the overrides before it answers, `plans_public` is the client role's only source of what a plan holds, and the trial case could be told apart without a migration, as the decision says. The wrong sentence is recorded as open, not called repaired. Of a non-public plan nothing is shown by `me.shell` or `shell.module`: `inForce` is looked up among the public plans only, so its price stays null.

## Planted faults (`shell.tsx`, one at a time, restored after each)
| Fault | Caught by the project's tests |
| --- | --- |
| F1 `drawnByRuntime` always true | yes, 4 tests |
| F2 without the locked-module condition | yes, 1 |
| F3 without `ahead ??` | yes, 1 |
| F4 the fallback is the new address | yes, 7 |
| F5 `ahead` never set | yes, 1 |
| F6 `ahead` never cleared | **no** (finding 2) |
| F7 query not cut off | **no** (finding 4) |
| F8 any `/p/` path | **no** (finding 4) |
| F9 first line of `shownHref` removed | no; same behaviour (finding 6) |

F1 to F5 and F9 ran against `page-data-pages`, `navigation` and `shell-entries`; F6 to F8 also against all of `apps/client/test`.

## Ran
| Command | Exit | Counts |
| --- | --- | --- |
| `pnpm test apps/client/test/page-data-pages.test.tsx --maxWorkers=1`, both caches moved aside | 0 | 17 passed, 11 s, quiet machine |
| `pnpm test apps/client/test packages/runtime/test/nav --maxWorkers=2` (one run, not split into groups) | 0 | 38 files, 426 passed |
| `pnpm test packages/server/test/shell --maxWorkers=1`, once | 0 | 7 files, 92 passed |
| my scenarios S1 to S8, code as it is | 1 | 2 failed (S1, S2), 6 passed |
| the same, `shell.tsx` of 311d568d6 | 1 | 2 failed (S1, S4: the old "Page not found" fault), S2 passed |
| the same, old last line of `shownHref` only | 0 | 8 passed |
| my scenarios, `page-data-pages`, `navigation`, with the repair of finding 1 | 0 | 30 passed |
| S9 and S10, code as it is | 0 | 2 passed |
| planted faults | see above | |
| `pnpm --filter ./apps/client typecheck` | 0 | |
| `pnpm exec biome check` on the 13 changed files | 0 | |

While my scenarios first ran, the server tests ran beside them (two test processes). The worktree has no change left.

Not run: `pnpm verify`, any browser suite, a real browser, the cold run on a slow machine, a purchase after finding 3.

## Read
CLAUDE.md; the whole diff; both builder reports; `apps/client/src`: `views/shell.tsx`, `gate.ts`, `page-data.ts`, `router.tsx`, `screens.tsx`, `page-chunk.tsx`, `views/home.tsx`; `packages/runtime/src`: `nav/RuntimeShell.tsx`, `render/location.ts`; TanStack router 1.171.0 `load-client.ts` (commit, `onResolved`) and `Transitioner.tsx`; `packages/server/src`: `shell/locks.ts`, `shell/plans.ts`, `shell/answer.ts`, `middleware/runtime.ts`, parts of `procedures/shell.ts`; `tenant_runtime` in migration 0003; parts of `locks.test.ts`, `module.test.ts`, `page-data-pages.test.tsx`, `page-data-chunks.test.tsx`; `docs/DECISIONS.md` lines on TUI01; `docs/REQUIREMENTS.md` section 23 (in part).

---

# Second look

VERDICT: CHANGES NEEDED

`git diff 03c3a6f30 1d1acb11a`, 24 December 2026. The faults of the first look are repaired, and `shown` is the better idea: the drawer claim against my `onBeforeNavigate` repair is right. The new code has one MUST: it can keep an old page without an end. One line repairs it.

## Findings

### 1. MUST: `apps/client/src/views/shell.tsx:49-52`: an old page stays for good when the router's drawn path is not spelled like the address
`shownHref` leaves `shown` only when the last match's `pathname` equals the address's. For some addresses that is never so, also when the route has loaded: the router's match is `/p/B` for the address `/p/B/`, and `/p/B`, `/settings` or `/module/x` for a path under them that does not exist. Up to 03c3a6f30 the resolved address took over once the route was loaded. Now `shown ??` hides it, so nothing ever does.

- **T3**: an entry or link opens `/p/B/` (slash at the end). B is drawn. Back shows A. Forward: the address is `/p/B/`, the router is idle, and **page A** is on screen, still after 2.5 s. 03c3a6f30 shows B.
- **T2**: the same when the router itself goes to `/p/B/` (`history.push`, as search and the user menu do): A stays.
- **T1**: from page A with its drawer open to `/p/B/more`, `/settings/nope`, `/module/x/y` or `/settings/members/x`: the content says "Page not found", but the **drawer of A stays open** over it and the menu still marks A. 03c3a6f30 closes the drawer and does not mark A.

How likely: the app's own addresses have no slash at the end, so this needs a link someone wrote (a text block, an entry) or a wrong address. It is a regression, and it does not end by itself.

Repair tried and taken back, as the first line of `shownHref`:
```ts
if (s.status === 'idle') return s.location.href;
```
With it T1, T2, T3, S1 to S8, the random orders below, and `page-data-pages`, `navigation` and `shell-entries` (45 tests) pass. T1 and T3 should become tests. The builders' test of "a path under a page" replaces that address before its route has loaded, and the older test of addresses that do not exist looks at the headings only, so neither sees this.

### 2. SHOULD: `apps/client/src/views/shell.tsx:141-143`: no test holds the query of `shown`
Planted fault H6 (the address noted without its query) passes `page-data-pages`, `navigation` and `shell-entries`. A page opened with parameters (`/p/x?id=…`), or with a drawer, would then lose them while the next route loads. The code is right today; one assertion would hold it: page A with a query, then "Settings" held.

### 3. NOTE: still open from the first look
Finding 3 (staff's override stays after a purchase) and note 5 (`/module/$key` has no loading text) were not part of this task, and the report says so.

## What was asked
| Question | Result |
| --- | --- |
| S1 to S8 | all pass |
| Every order of clicks with loads pending | A random walk over menu A, menu B, Settings, Back, Forward, drawer, window and close, with `me.get` held or released: 560 steps, 264 of them while a route was loading, no violation. Rule checked: what is on screen is what was there before or the address, never "Page not found", and the address once idle. The same walk finds the old fault in 03c3a6f30 (4 of 40 runs), so it can see it. Row actions were not in the walk; they use the same `navigate` |
| Not every order was tried | the walk is a sample; "every order" is not proven |
| "B, Back, Forward keeps A until B's route is ready" | Acceptable: every other Back and Forward waits the same way (DECISIONS, TDSNS15), and the wait ends with the route |
| Strict render | the same walk inside `StrictMode`: 560 steps, no violation |
| Dropped render | read: the layout effect does not run for a render that is dropped, and the selector runs again with `shown` at the next one. Not forced in a test |
| Sign-out | S5: `/login`, nothing left. The reference goes with `TenantShell` |
| Another user (key change) | U2: the open page of the first user goes when the second lacks it. `shown` outlives the key change, but it is only an address, looked up in the current configuration |
| Right lost while the page is kept | U1: page A is taken away while "Settings" waits: its rows go, "Page not found" until Settings is there |
| No wait without an end | **no**, finding 1 |

## Tests of the diff
Nothing weakened. The changed test '"Settings" right after a page …' has the same assertions through helpers. `module.test.ts` now asserts status 200 (note 7 of the first look); read, not run.

## Planted faults (one at a time, restored after each; against `page-data-pages`, `navigation`, `shell-entries`)
| Fault | Caught |
| --- | --- |
| H1 the drawn address is noted only once | yes, 4 tests |
| H2 the current address is noted, not the drawn one | yes, 9 |
| H3 the drawn match is ignored | yes, 11 |
| H4 `shown` set after `history.push` | no; I saw no difference in behaviour in these tests |
| H5 `useEffect` instead of `useLayoutEffect` | no; same |
| H6 noted without the query | **no** (finding 2) |

## Ran
| Command | Exit | Counts |
| --- | --- | --- |
| `pnpm test apps/client/test/page-data- apps/client/test/navigation apps/client/test/shell- apps/client/test/offline packages/runtime/test/nav --maxWorkers=2` | 0 | 14 files, 188 passed |
| S1 to S8, T1, T2 on 1d1acb11a | 1 | 8 passed; T1 and T2 failed |
| T1, T2 on `shell.tsx` of 03c3a6f30 | 0 | 2 passed |
| T3 on 1d1acb11a / 03c3a6f30 / with the line of finding 1 | 1 / 0 / 0 | |
| random walk, plain and strict, on 1d1acb11a | 0 | 2 passed |
| random walk, plain, on 03c3a6f30 | 1 | 4 of 40 runs show the old fault |
| U1, U2 | 0 | 2 passed |
| S1 to S8, T1, T2, U1, U2 and a thinner random walk (25 runs each) with the line of finding 1 | 0 | 14 passed |
| `page-data-pages`, `navigation`, `shell-entries` with that line | 0 | 45 passed |
| `pnpm --filter ./apps/client typecheck` | 0 | |

My tests are kept in `/tmp/claude-0/s/435450244891/scratchpad/rb-zz-review2.test.tsx.txt`. The worktree is clean at 1d1acb11a. Not run: server tests, `pnpm verify`, any browser.

## Read
The whole diff and `autobuild/reports/TUI01-merge1-repairs2.md`; `views/shell.tsx`; `packages/runtime/src/AppRuntime.tsx`, `render/DrawerHost.tsx`; TanStack `useRouterState.tsx` and `load-client.ts`; the changed DECISIONS line.

---

# Third look

VERDICT: APPROVED

`git diff 1d1acb11a 979b3eb00`, 24 December 2026. Both findings of the second look are closed. No new MUST or SHOULD.

## What was asked
| Question | Result |
| --- | --- |
| Finding 1 (an old page stays for good) | closed: T1, T2 and T3 pass, and the project now has tests for T1 and T3 |
| Finding 2 (the query of `shown`) | closed: fault H6, uncaught before, now fails "an open drawer stays while Settings loads" |
| Can `idle` be true before the new route is drawn? | No, by reading router 1.171.0. A navigation sets `pending` and the new address in one batch (`load-client.ts:2059-2062`). `idle` is set only after the new matches are committed and the render was awaited, and only by the navigation that is still current (1912-1925). The other two places are the start value and a page rendered by a server (2565), which this app does not use. A replaced navigation leaves the status `pending` for the next one |
| Trimmed paths | `/` stays `/` (`trimPathRight` leaves a path of one character). `/p/B` and `/p/B/` are the same route with the same page id, so nothing else opens. Only the comparison is trimmed; the address is handed on whole, with its query and drawer |
| Is the second comparison needed beside `idle`? | Yes: fault J3 fails the test of the slash address |

The random walk now also has addresses with a slash at the end (from the menu and from the router), a click on a row that opens a page, `/p/B/more` and `/settings/nope`. 560 steps plain and 560 in `StrictMode`, 595 of them while a route was loading: no violation. It reports violations for both 1d1acb11a and 03c3a6f30. It remains a sample.

The walk's first run reported 4 runs in which Settings was not there yet at the end. That was my limit, not a fault: after "Page not found" on a path under `/settings`, the router shows the loading text of Settings for at least 500 ms. It ends by itself (V1: idle after 495 to 498 ms), and with a longer wait at the end the walk passes.

## Planted faults (against `page-data-pages` and `navigation`, one at a time, restored after each)
| Fault | Caught |
| --- | --- |
| J1 without the `idle` line | yes, 1 test |
| J2 `idle` keeps what was shown | yes, 1 |
| J3 paths compared as spelled | yes, 1 |
| J4 a path under the drawn one counts as drawn | no (note below) |
| J5 the drawn path handed on without its query | no (note below) |
| J6 `idle` hands on the path without its query | yes, 3 |
| J7 `pending` taken for `idle` | yes, 13 |
| H6 `shown` noted without its query | yes, 1 |

NOTE, `apps/client/src/views/shell.tsx:62-65`: J4 and J5 change only what is shown until the router is idle; then the `idle` line gives the whole address. No repair asked.

Tests of the diff: nothing weakened. The `drawer` helper now looks for the drawer's own element, which is stricter than its title in the text.

Still open from the first look, not part of this task: finding 3 (staff's override stays after a purchase) and note 5 (`/module/$key` has no loading text).

## Ran
| Command | Exit | Counts |
| --- | --- | --- |
| `pnpm test apps/client/test/page-data- apps/client/test/navigation apps/client/test/shell- apps/client/test/offline packages/runtime/test/nav --maxWorkers=2` | 0 | 14 files, 191 passed |
| my scenarios S1 to S8, T1 to T3, U1, U2, with the wider walk, first run | 1 | 13 passed; the 2 walks failed on my short wait |
| the two walks with a longer wait at the end, and V1 | 0 | 3 passed |
| the wider walk on `shell.tsx` of 1d1acb11a and of 03c3a6f30 (with the short wait) | 1, 1 | 19 and 10 reports; some are the short wait, the others real |
| planted faults | see above | |
| `pnpm --filter ./apps/client typecheck` | 0 | |
| `pnpm exec biome check` on the two changed code files | 0 | |

My tests: `/tmp/claude-0/s/435450244891/scratchpad/rb-zz-review3.test.tsx.txt`. The worktree is clean at 979b3eb00. Not run: server tests, `pnpm verify`, any browser.

## Read
The whole diff with the new part of `autobuild/reports/TUI01-merge1-repairs2.md`; `views/shell.tsx`; TanStack router-core `load-client.ts` (start, commit, `idle`, hydration), `router.ts` (`update`), `stores.ts`, `path.ts` (`trimPathRight`).
