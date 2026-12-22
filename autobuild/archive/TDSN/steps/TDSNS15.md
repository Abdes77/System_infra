# TDSNS15 · The `/` home redirect and the `/p/` pages keep the previous content while their data loads (QDSN.8)

## Outcome

Track TNAV2 made every client page keep the previous page on screen until the next page's data is
ready, except two it had to leave (its rule forbade any change near sign-in): `/` with a home page
draws nothing and redirects from an effect (`apps/client/src/views/home.tsx`), and a `/p/<pageId>`
page draws its title at once while its blocks show their own loading texts (for example
`packages/blocks/src/blocks/list/Component.tsx` around line 267). See `docs/DECISIONS.md`, the
`- TNAV2S05:` lines, and `docs/BUILD_REPORT.md` "Final build, track TNAV2". QDSN.8
(`autobuild/SPEC.md`, "Added on resume") closes both: neither flashes an empty content area or a
loading text after an in-app navigation.

**Sign-in redirects, guards and contracts stay exactly as they are.** Every `beforeLoad` of
`apps/client/src/router.tsx` (`loginRoute`, `authRoute`) and `hasSession` stay byte for byte; no
route gets a new `beforeLoad`; the unauthenticated handling in `views/root.tsx`, the locked
workspace's way to `/billing` and the sign-out paths in `views/shell.tsx`, the API link
(`src/api.ts`), the host rules (`src/host.ts`) and every contract are untouched. The second check of
this step compares the guards with the commit the step started from and refuses any line naming
`beforeLoad`, `hasSession`, `UNAUTHENTICATED`, `locked`, `'/login'` or `'/billing'` changed in
`router.tsx`, `views/shell.tsx` or `views/home.tsx` (also in comments: leave such lines alone).

1. **`/` (workspace host).** A `loader` on `indexRoute`, which runs only after `authRoute.beforeLoad`
   passed (that guard already fetched `me` and the configuration into the app's `queryClient`),
   reads `homePageId` from the cached configuration and, when there is one, throws the router's
   redirect to `/p/$pageId` with `replace: true` (the back button does not return to `/`). This is
   the home redirect moved into the route, not a sign-in redirect. The previous content (or, on a
   cold start, nothing yet) stays until the target page is ready; no frame shows an empty content
   area for `/`. On the app host, without a home page, or without a cached configuration, the
   loader does nothing and `Home` shows the picker or the welcome text as today. No loop (only `/`
   redirects). Keep `Home`'s own effect as it is: `apps/client/test/home.test.tsx` pins it, and it
   stays the fallback.
2. **`/p/<pageId>` (workspace host).** A `loader` on `pageRoute` waits until the page's blocks have
   their code and the data they declare (`BlockDefinition.data`), read into **the runtime's own query
   client** under the keys the blocks' hooks read: what `prefetchPage`
   (`packages/runtime/src/nav/prefetch.ts`) starts today without waiting. Add an awaitable form in
   `@erp/runtime` beside it (the existing function and its tests stay); an awaitable block preload
   may be added to `packages/blocks/src/Boundary.tsx` (and exported from `src/index.ts`), nothing
   else in `@erp/blocks`. The loader never throws for data: a failed read is left to the block,
   which shows its existing error state; a page that does not open shows `PageNotFound` as today
   and reads nothing. Blocks still get their data only through the hooks of `@erp/blocks` (no data
   passed to a block another way, no second cache, no copy of record data).
   - The runtime lives inside `AppRuntime` (`TenantShell`, `apps/client/src/views/shell.tsx`), with
     its client created by `RuntimeDataProvider` (`queryClient` prop, `createRuntimeQueryClient`,
     `registerRuntimeClient` in `packages/runtime/src/data/cache.ts`). Design how the route reaches
     that client and the runtime's shared state (configuration, registry, openable pages) without a
     second client; write the choice as a `- TDSNS15:` line.
   - `TenantShell` hands the runtime `useRouterState({ select: (s) => s.location.href })`, which
     changes when a navigation starts, so the open `PageView` would switch to the new page before the
     loader finished. Make the open page follow the route that finished loading (for example the
     router's `resolvedLocation`), so the previous page stays until then.
   - Cold start (a first load of `/p/<id>`, no runtime mounted yet): no previous content exists.
     Draw the page with its declared data at first paint if the plumbing allows it; otherwise the
     page behaves as today. Say which in the report and in a `- TDSNS15:` line.
3. **Pending view.** Keep the router's default pending delay (no `pendingMs`/`pendingMinMs`). If a
   pending component is set, it reuses an existing catalog text (no new text, no new screen); with
   none, the previous content stays.
4. **Tests** (component, TNAV2's style: the real client router of `src/router.tsx` rendered with the
   real shell, a fake API whose calls wait for gates the test opens, the host a flag; copy the set-up
   of `apps/client/test/page-data-settings.test.tsx`): a new file
   `apps/client/test/page-data-pages.test.tsx` proves (a) from another page to `/` with a home page:
   the previous page and the shell stay, then `/p/<home>` draws with its declared data at first
   paint, the history entry replaced, no loading text and no empty content area seen by a
   `MutationObserver`; (b) `/` without a home page shows the welcome text, and on the app host the
   picker, with no page data read; (c) from one `/p/` page to another: the previous page (its
   title and blocks) stays until the next page's declared reads answered, then the next page draws
   with data and none of the blocks' loading texts; (d) a failed read leaves that block's existing
   error state, never a blank page; (e) a signed-out visitor and a locked workspace read no page
   data and end at `/login` and `/billing` exactly as before; (f) a page that does not open reads
   nothing and shows `PageNotFound`. Runtime unit tests for the awaitable prefetch go under
   `packages/runtime/test/`. NO new browser test; the existing ones stay unchanged (fourth and
   fifth checks).

Rule 14 of `autobuild/RULES.md`: installed code only (TanStack Router `loader`, `redirect`,
`resolvedLocation`; TanStack Query `prefetchQuery`/`prefetchInfiniteQuery`); no package added.

## Read

- `apps/client/src/router.tsx`, `apps/client/src/views/home.tsx`, `apps/client/src/views/shell.tsx`
  lines 1 to 120, `apps/client/src/page-data.ts`, `apps/client/src/page-chunk.tsx`
- `packages/runtime/src/nav/prefetch.ts`, `packages/runtime/src/AppRuntime.tsx` lines 1 to 130,
  `packages/runtime/src/data/cache.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` lines 515
  to 600, `packages/runtime/src/render/PageView.tsx`; `packages/blocks/src/Boundary.tsx` lines 60 to 110
- `apps/client/test/page-data-settings.test.tsx` lines 1 to 200 (the set-up to copy),
  `apps/client/test/home.test.tsx`; `packages/runtime/test/render/prefetch.test.tsx`
- `docs/DECISIONS.md`: the `- TNAV2S05:` lines; `autobuild/archive/TNAV2/SPEC.md`

## Owns

- `apps/client/src/router.tsx` (a `loader`, and pending options if any, on `indexRoute` and
  `pageRoute` only), `apps/client/src/page-data.ts`, `apps/client/src/views/shell.tsx` (only how the
  runtime gets its location and client), `apps/client/src/views/home.tsx` (comments only)
- `packages/runtime/src/**`; `packages/blocks/src/Boundary.tsx` and `packages/blocks/src/index.ts`
  (the awaitable preload only)
- `apps/client/test/page-data-pages.test.tsx` (new); new files under `packages/runtime/test/`
- `docs/DECISIONS.md`: `- TDSNS15:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files
  (`test/contract`, `docs/contracts`), the browser suite, the server, database and contract packages,
  the design work in `packages/ui/src` and `packages/config/src`, the blocks' components and hooks,
  the admin app, the sign-in files of the client (`api.ts`, `host.ts`, `device.ts`, `views/root.tsx`,
  `views/login.tsx`), the tests of TNAV, TNAV2, `Home`, the prefetch and TDSNS02 to TDSNS12, the
  owner's documents. A test of those that fails points at a fault in your change.

## Interfaces

- Consumes: `configQuery`, `meQuery`, `queryClient` (`apps/client/src/api.ts`, read only);
  `prefetchPage`, `openablePage`, `RuntimeDataProvider` (`@erp/runtime`); `preloadBlock` (`@erp/blocks`).
- Provides: the loaders of `/` and `/p/`, an awaitable page prefetch in `@erp/runtime`, and
  `apps/client/test/page-data-pages.test.tsx`, which TDSNS13 documents and TDSNS14 runs again.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test packages/runtime/test` passes, with `page-data-pages.test.tsx` proving
  (a) to (f) above.
- The guard check of this step passes (every `beforeLoad` and `hasSession` unchanged, no guard line
  touched).
- The browser specs `e2e/home.spec.ts`, `e2e/signin.spec.ts`, `e2e/crm.spec.ts`,
  `e2e/blocks-list.spec.ts` and `pnpm test:pwa` pass unchanged; the K6 check passes (navigation p95
  at most main + 15 ms, shell at most main + 5 kB gzip).
- The report lists any block whose data is not declared (and so may still show its loading text),
  and the cold-start behaviour.

## Out of scope

- Design packs (TDSNS01 to TDSNS12); the admin app; any new screen or catalog text; the blocks'
  own loading texts after the first paint (a refetch, a later page of a list).
