STATUS: DONE

# TDSNS15: the `/` home redirect and the `/p/` pages keep the previous content while their data loads (QDSN.8)

## Done when

1. `pnpm verify` exits 0.
   - Ran `pnpm verify` in the background after the last code change: `verify: pnpm test ok in 865.2 s`, `verify: ok in 865.4 s`, exit 0.

2. `pnpm test apps/client/test packages/runtime/test` passes, with `page-data-pages.test.tsx` proving (a) to (f).
   - `Test Files  51 passed (51)`, `Tests  556 passed (556)`.
   - `apps/client/test/page-data-pages.test.tsx` (new, 9 tests). It renders the real router of `src/router.tsx` with the real shell and the standard list block. The fake API holds each record read behind a gate, one gate per record type. The host is a flag. A `MutationObserver` records every screen state.
     - (a) From `/p/A` to `/` with home page B: page A, its rows and the shell stay while B's read is held, including after 200 ms. B then draws with its rows. No recorded state has an empty content area, the welcome text or the list's loading text. `window.history.length` is one more than before (the `/` entry was replaced), and back returns to A. A second test covers a first load of `/` with a home page: every state that has the shell already shows the home page with its rows.
     - (b) `/` with no home page shows the welcome text, both on a first load and coming from a page, and reads no page data. On the app host, even with a home page set, it shows the picker and reads no page data and no `me`.
     - (c) Router navigation from `/p/A` to `/p/B`: A (title and rows) stays while B's read is held, also past the router's 1000 ms pending delay. B then draws with its rows and no loading text. Its first state already has data, the shell element is the same, and going back to A has no gap. Two more tests use a sidebar link, which is the runtime's own `navigate`:
       - The address and the page stay on A until B has its data. They then change together: no state shows B under A's address, or A under B's.
       - With two quick clicks, only the last one opens.
     - (d) A failed read for B: A stays while the read is held. B then shows the list's own error text ("The records could not be loaded."), never the app error view. Every state keeps the shell and one page's title.
     - (e) For `/` and for `/p/A`: a signed-out visitor ends at `/login` and a locked workspace ends at `/billing` (the billing page is drawn). Neither reads any page data, and the locked workspace reads no configuration.
     - (f) `/p/<hidden>` (in the configuration but it does not open) and `/p/no-such-page` show `PageNotFound` inside the shell and read nothing, also on a first load.
   - I checked that the tests can fail. With the shell back on `s.location.href`, (a), (c) and (d) fail. With the loaders removed, (a), the cold-start test of (a), (c) and (d) fail.
   - `packages/runtime/test/nav/load-page.test.tsx` (new, 8 tests) covers `loadPage`:
     - It resolves only after the declared reads have answered, and the answers are under the hooks' keys for the given `me`.
     - It waits for the block's code.
     - It never rejects: a failed read stays a failed query and a failed chunk is swallowed.
     - It reads nothing for a page that does not open, for another address, or with no user.
     - It falls back to the client's `me` when none is given.
     - It skips a block whose feature is off.
     - It does not wait for an answer that is already cached. A stale one is refreshed without waiting.
     - `prefetchPage` still starts the same work and returns nothing.
   - The existing tests pass unchanged: TNAV, TNAV2, `home.test.tsx`, `prefetch.test.tsx` and TDSNS02 to TDSNS12.

3. The guard check of this step passes.
   - I ran the step's second check command exactly as it appears in `autobuild/plan.json`. Output: `sign-in guards unchanged: 3 blocks`, exit 0. No changed line in `router.tsx`, `views/shell.tsx` or `views/home.tsx` names `beforeLoad`, `hasSession`, `UNAUTHENTICATED`, `locked`, `'/login'` or `'/billing'`. No route got a `beforeLoad`.

4. The browser specs, `pnpm test:pwa` and K6.
   - `pnpm test:e2e e2e/home.spec.ts e2e/signin.spec.ts e2e/crm.spec.ts e2e/blocks-list.spec.ts`: `11 passed (47.0s)`, exit 0, run after the last code change.
   - `pnpm test:pwa`: `9 passed (24.8s)`, exit 0, run after the last code change.
   - I ran the step's K6 check command exactly (`K6_STEP=TDSNS15`). Output: `K6 main {"navP95Ms":57,"shellKb":297.79} now {"navP95Ms":56.4,"shellKb":302.74}`, exit 0.
     - Navigation p95 is 56.4 ms. The limit is main + 15 ms, which is 72 ms.
     - The shell is 302.74 kB. The limit is main + 5 kB, which is 302.79 kB. The step's starting commit builds a 302.14 kB shell, so this step adds about 0.6 kB gzip and leaves only 0.05 kB of headroom.
     - The run wrote `autobuild/kpi.json` and one row in `docs/KPI_LOG.md`. I deleted the row an earlier run wrote for an intermediate version of the code.

5. Blocks whose data is not declared, and the cold start.
   - These reads are not declared, so a block may still show its own "pending" state after the first paint:
     - **chat**: `data: () => []`; it reads its conversation itself.
     - Owner and relation names: `useLabels` and `usePeopleNames` in `fields/FieldValue.tsx` and `UserPicker.tsx` are not declared by any block. Until they answer, list, board, detail and form cells show the raw id or a placeholder.
     - **text**, **button** and **tabs** read no data.
   - Every other standard block declares its data: list (list and totals), board (list and totals), calendar (list), chart and figure (totals), detail and form (the record). Calendar ranges and page parameters come from the scope at loader time. A declaration that depends on `now` can still miss the key the block computes a moment later; this is unchanged from the hover prefetch.
   - Cold start: a first load of `/p/<id>`, or of `/` with a home page, draws the page with its declared data at first paint. The loader runs after `authRoute.beforeLoad` and before the shell mounts. It reads into the runtime's client using the `me` that the sign-in check cached. The runtime still asks `me.get` itself before it draws, as before. This is proven by the cold-start test of (a) and recorded in a `- TDSNS15:` line in `docs/DECISIONS.md`.

## What was built

- `@erp/runtime`:
  - `loadPage(rt, client, href, me?)` in `nav/prefetch.ts` is the awaitable form of `prefetchPage`. It uses the same work (`startPage`) and the same keys, and never rejects. A read that already has an answer in the cache is refreshed without being waited for.
  - `prefetchPage` behaves as before. It is now exported, together with `loadPage`, `PageSource`, `PrefetchMe` and `PREFETCH_STALE_MS`.
  - `openablePage` now takes only `config` and `openable`.
- `@erp/blocks`: `loadBlock(def)` in `Boundary.tsx` is an awaitable `preloadBlock` that never rejects. It is exported from `src/index.ts`. Nothing else in the package changed.
- `apps/client/src/page-data.ts`:
  - `runtimeClient(me)` returns the single runtime query client of the signed-in tenant and user. `holdRuntimeClient` keeps it while `TenantShell` is mounted.
  - `loadRuntimePage(registry, href)` is the `/p/` loader. It uses the cached configuration and `me`, and does nothing on the app host, without a cache, or for a locked workspace.
  - `homePageId()` returns the home page from the cached configuration.
  - `navigateWhenLoaded`: the runtime's own navigations load the next page first.
- `router.tsx`:
  - `indexRoute` has a `loader` that throws `redirect({ to: '/p/$pageId', params, replace: true })` when the cached configuration has a home page.
  - `pageRoute` has `loader: ({ location }) => loadRuntimePage(registry, location.href)`.
  - Both routes have `gcTime: 0` and no pending component or pending options.
- `views/shell.tsx`, which decides how the runtime gets its location and its client:
  - `AppRuntime` gets `queryClient={runtimeClient(me)}`.
  - Its `location` follows `shownHref`: the current address once the router has drawn its route, otherwise `resolvedLocation`. While a runtime navigation is opening a page (`ahead`), it uses that page's address.
- `views/home.tsx`: only a comment changed. `Home`'s effect is unchanged and remains the fallback.
- `docs/DECISIONS.md`: five `- TDSNS15:` lines covering how the route reaches the runtime's client and shared state, the location the runtime follows, the runtime's navigations, cached reads, and the cold start.

## Deviations

- **`views/shell.tsx`: the runtime's `navigate` changed too, not only its location and client.**
  - With only the router loader plus `resolvedLocation`, the address changed at the click while the previous page stayed on screen. K6's browser test (`e2e/perf/navigation.spec.ts`, protected) times a click until the first block of the page at the new address has content. On a first visit it recorded the previous page's block, and then failed with "no content after 10 s".
  - The fix: the runtime's own navigations (sidebar links, actions, drawers) now call `navigateWhenLoaded`. It loads the next page into the runtime's client, then runs `history.push` and `history.flush`, and the shell draws that page in the same render as the new address (`ahead`). A newer navigation drops an older one that is still loading.
  - Back, forward, `router.navigate` and the `/` redirect still go through the route loader and `shownHref`.
  - None of the changed lines touch a guard; the guard check passes.
- **The runtime follows `shownHref`, not plain `resolvedLocation`.** TanStack Router commits the new matches one render before it sets `resolvedLocation`. Coming from `/` (Home), that render briefly drew `PageNotFound` in the new `/p/` match. `shownHref` uses the current address once the last drawn match is that address's, and `resolvedLocation` otherwise.
- **`loadPage` does not wait for reads that already have an answer in the cache.** The block draws the cached answer at first paint, as before. Without this, every visit to a page whose data was older than 10 s would wait for the network, and K6's visited navigations would get slower.
- **The runtime client's lifetime.** The runtime's query client is now created by the client app (`createRuntimeQueryClient`), keyed by tenant and user, and handed to `AppRuntime`. It is released when `TenantShell` unmounts, so a later shell starts with an empty cache, as before. `RuntimeDataProvider` still registers it, so `clearRuntimeCache` and the `me` checks still reach it.
- **Extra background read on mount, as after a hover prefetch.** A block's own read on mount still refreshes the answer the loader read, because the runtime client's `staleTime` is 0. It does so in the background, without a loading text.
- No `/p/` `loaderDeps`: a query-string change on the same page (a drawer, a modal, page parameters) does not wait for data.

## Skipped

- None. Every check was run locally. No account or key was needed.

## Rule 14 and rule 16

- Rule 14: nothing generic to search for. The work uses the installed TanStack Router (`loader`, `redirect`, `resolvedLocation`, `matches`, `history.flush`, `subscribe('onResolved')`) and TanStack Query (`prefetchQuery`, `prefetchInfiniteQuery`). No package was added and nothing was copied.
- Rule 16: no new screen, page or text. Nothing goes to `autobuild/UI_DEFERRED.md`.
