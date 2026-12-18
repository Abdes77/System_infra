# TDSNS15 review

## Problems found

1. **A late runtime navigation could take the user away from where they had gone (correctness, medium).**
   `navigateWhenLoaded` (`apps/client/src/page-data.ts`) waits for the next page's data before it pushes the address. It dropped an older runtime navigation only when a newer *runtime* navigation came. Any other change of the address while it waited was not checked: back or forward, a router link such as the user menu's Builder or Members, or the shell's own payment-page redirect. When the held read answered, the stale page was still pushed, which yanked the user back to it.
   - Fix: `navigateWhenLoaded` takes a `where()` getter. `TenantShell` passes `router.history.location.href`. The push now happens only if the address is still the one it was when the navigation started.
   - Test: a new `(c)` case in `apps/client/test/page-data-pages.test.tsx`. It clicks a sidebar link whose read is held, goes to `/` through the router, releases the read, and expects to stay on `/` with the welcome text. Without the fix this test fails (checked); with it, it passes.
   - Recorded as a `- TDSNS15 (review):` line at the end of `docs/DECISIONS.md`.

No other problems found.

## What I checked

- **Guards:** every `beforeLoad`, `hasSession`, and every line naming `UNAUTHENTICATED`, `locked`, `'/login'` or `'/billing'` in `router.tsx`, `views/shell.tsx` and `views/home.tsx` is unchanged. `home.tsx` gained comments only. My edit touches none of these lines.
- **Loaders:**
  - The `/` loader redirects only from `/`, with `replace: true`, and only when a cached configuration names a home page. It does nothing on the app host.
  - The `/p/` loader reads nothing when signed out (the guard redirects first), on a locked workspace (`me.locked`), without a cached configuration, or for a page that does not open. It never throws.
- **Runtime client:**
  - There is one runtime client per tenant and user (`runtimeClient`/`holdRuntimeClient`). The client is released when the shell unmounts, so sign-out still starts the next shell with an empty cache.
  - `RuntimeDataProvider` registers the client, so `clearRuntimeCache` and the `me` checks still reach it. There is no second cache and no copy of record data.
- **Shared code:**
  - `loadPage` and `prefetchPage` share `startPage`, and `prefetchPage` behaves as before.
  - The runtime client has `retry: false`, so a failed read settles at once rather than after retries.
  - `loadBlock` never rejects.
  - `@erp/blocks` changed only by the awaitable preload and its export.
- **`shownHref`:** it keeps the previous page while the next `/p/` route loads, and follows query-string-only changes at once.
- **Tests:**
  - `page-data-pages.test.tsx` proves (a) to (f) with real gates and a `MutationObserver`.
  - `packages/runtime/test/nav/load-page.test.tsx` asserts real waiting, cache keys, failures, and the unchanged `prefetchPage`.
  - No existing test was changed or weakened.
- **Frozen files and copies:** no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- **Checks run:** `pnpm vitest run apps/client/test/page-data-pages.test.tsx` passes (10 tests). `pnpm verify` exits 0 after the fix (32621 passed, 30 skipped).
