No changes needed.

What I checked (diff 83c0dc2c..276f47d9; the working tree holds no edit of mine):

- The loader's condition matches the page's own check on every page. `loadOrganisationPage` uses `features.includes('org.units') && grants.manageMembers === true`, which is `OrgGate`'s check. `loadStaffAccessPage` uses `grants.manageMembers === true`, which is the page's `allowed`. `loadDevicePage` uses `features.includes('device.copy') && grants.customize === true`, which is the page's `allowed`. `loadBillingPage` has no check and only needs `me` in the cache. Every loader reads `me` only through `cachedMe()`, which is `getQueryData` and never fetches. On the app host `me` is never cached (`hasSession` fetches `tenants.mine` there), so nothing loads.
- Redirected and locked users: `authRoute.beforeLoad` throws its redirect before any child loader runs, so a signed-out user, or a locked workspace on any path other than `/billing`, fetches nothing. The test checks that a locked workspace gets exactly one `billing.status` call.
- Guards: I ran the QNAV2.2 grep against the base commit, not HEAD (HEAD already contains the step). No removed line names a guard word, and no added line names `beforeLoad`, `redirect`, `hasSession`, `isAppHost` or `pendingMs`. The `beforeLoad` and `hasSession` blocks, each route's `component` line, `NotFound` and the `locked` lines are unchanged. The pending grep exits 0.
- API errors: no loader throws one. They use `prefetchQuery` and `prefetchInfiniteQuery`, and the app client's default is `retry: false`. `loadFresh` removes a query that answered `UNAUTHENTICATED`. The page's query then fetches again on mount, because it has no data and `refetchOnMount: false` does not stop the first fetch, and the app goes to the sign-in page. Other errors stay in the cache and the page draws them (`retryOnMount: false`). Only a failed organisation chunk fails the route, which is the `pageChunk` design from TNAV2S02.
- Pending views: each one copies the page's own loading text with the same catalog key, element and classes. I compared `organisation.tsx` line 288, `staff-access.tsx`, `device.tsx` line 100 and `billing.tsx` (`role="status"`). There is no `pendingMs` or `pendingMinMs`. All four routes set `gcTime: 0`, so every visit waits; the test removes the cached queries and checks that the second visit waits again.
- Query client: the pages run inside `AppRuntime`, which has its own query client, so each page's data query now passes the app's `queryClient` explicitly (as `home.tsx` does) to read what the loader stored. I checked the side effects of this switch:
  - The device save now writes the result into the app client.
  - The organisation save refreshes the units in both clients, because `member-org.tsx` reads `['org','units']` from the runtime client.
  - Nothing else uses the keys `['staff-access']` or `['device','settings']`.
- `billing.tsx`: only the options of the status `useQuery` changed, plus its second argument. That deviation is recorded in DECISIONS and is needed. The `useEffect` and every `locked` line are unchanged. The 5 s poll goes on.
- Low, left as is: `read-only-banner.tsx` reads `['billing-status']` from the runtime client, while the billing page now reads it from the app client. For a workspace that is read-only but not locked, the page's poll no longer refreshes the banner's copy (only the payer line, which rarely changes). The banner's visibility comes from `me`, so nothing breaks. Fixing it would mean changing `read-only-banner.tsx` or other lines of `billing.tsx`, which this step does not own.
- Tests (`apps/client/test/page-data-settings.test.tsx`):
  - They use the real router and shell, with gates on the fake API calls and on the organisation chunk.
  - The `PAGES` table names all four paths, and all 8 exact titles are present.
  - There are no skipped or focused cases.
  - The assertions are real: call counts, previous-page visibility, `MutationObserver` states, and `NotFound` for refused users.
  - Four extra cases check that the pending view appears only after the 1000 ms delay, with the page's own text, element and classes.
- Scope and licences: no frozen contract file changed (nothing under `packages/*/test/contract/**` or `docs/contracts/**`). Nothing is copied, so `THIRD_PARTY.md` needs no row. `organisation.tsx` and the out-of-scope pages are untouched. DECISIONS only has lines appended at its end.

Commands run:
- `pnpm verify`: `verify: ok`, exit 0 (790 files, 30764 tests passed).
- Focused `pnpm test` with the 5 files of "Done when": 5 files, 39 tests passed, 12.4 s.
- `pnpm bundle:report`: `shellKb` 298.28, at most 298.55.
- `pnpm test:e2e` with the 8 specs of "Done when": 29 passed (7.5 min), exit 0. No server left running.
- Plan checks 1 (titles, paths, no skip or only) and 4 (pending grep), and check 3 run against the base commit: all pass.
