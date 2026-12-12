No changes needed.

Reviewed: git diff 993a187c..045f316e. That covers:

- `page-chunk.tsx` and `router.tsx`
- `members.tsx`, `groups.tsx`, `domain.tsx`, `email.tsx`, `email/domains.tsx`, `connections.tsx` and `org-deps.ts`
- the new `apps/client/test/page-data-chunks.test.tsx`
- `e2e/pwa/pwa.spec.ts`
- the line in `docs/DECISIONS.md`
- the step report

No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` are untouched). Nothing was copied, so `THIRD_PARTY.md` needs no new row.

What I checked:

- **Each loader's condition matches its page's check.** In every case the loader returns early on the same condition that makes the page show `NotFound`:
  - members: `grants.manageMembers === true`
  - groups: `org.units` and `manageMembers` (`GroupsPage`, around line 436)
  - domain: `domains.custom` and `customize`
  - email: `email.domains` and `customize` (`EmailPage`, line 41)
  - connections: `connectors.core` and `config.edit.workflows`

  The page check lines and the route `component` lines are unchanged.
- **The guards are untouched (QNAV2.2).**
  - I ran the guard's grep for removed and added lines against the step's base commit, not HEAD. Nothing was found.
  - The `beforeLoad` blocks and `hasSession` are unchanged.
  - The pending grep exits 0. No route uses `pendingMs` or `pendingMinMs`.
- **No data is fetched for a redirected, locked, app-host or refused user.**
  - The loader runs after `authRoute.beforeLoad`, which sends a signed-out user to `/login` and a locked workspace to `/billing`.
  - `me` is read only from the cache through `cachedMe()`. The app host never caches `me`, so nothing loads there.
  - The tests cover each of these cases for all five pages, with each part of each check turned off. They count data calls, chunk requests and `me.get`.
- **API errors.**
  - `loadFresh` (and the copy in `groups.tsx`, which goes through `deps.errorCode`) leaves an error in the cache for the page to draw.
  - It removes `UNAUTHENTICATED`, so the page asks again and the app goes to `/login`. This is tested from a cold start.
  - The page queries set `refetchOnMount: false` and `retryOnMount: false`. The email domains tab keeps the default `retryOnMount`, as the brief asks, and this is tested.
- **The two query clients stay in step.**
  - The pages now read their lists from the app's client, where the loader put them. The page runtime has a client of its own.
  - Every mutation that wrote to a list key now refreshes the app's client, plus the runtime's client where that one also holds the key: groups and `member-org`'s `['org']`, the connections calls panels, and the email senders and domains.
  - No `setQueryData` or `invalidateQueries` on these keys was left on the wrong client.
  - members reads `configQuery` from the app's client, as the shell and home already do.
- **`page-chunk.tsx` still works the old way.**
  - The one-argument form used by `builder.tsx` and `org-pages.tsx` behaves as before.
  - The data loader export is looked for with `'loadData' in mod` and read with `Reflect.get`, so the module mocks in `navigation.test.tsx` pass unchanged.
  - A chunk that cannot be loaded still raises `refresh-required` and resets, so the next visit tries again.
- **Every visit waits.** Each of the five routes has `gcTime: 0`. The default `staleTime` is 0, so `prefetchQuery` always fetches. The second-visit case covers it.
- **The pending views match the pages.** Each `pendingComponent` uses the page's own catalog key, `<p className="text-sm text-muted-foreground">` and the same namespace.
- **The tests are honest.**
  - They use the real router, shell and page modules. Only the module import and the data calls are held.
  - A `MutationObserver` records every screen state.
  - All five pages are looped in every case. There are no skipped or focused cases.
- **The PWA spec change stays in scope.** Only the one builder assertion changed. It is scoped to `[data-slot="refresh-prompt"]` and still checks that the prompt is visible, has `role="alert"` and contains "A new version is available". The `/p/` part is untouched.

Commands run:

- `pnpm verify`: `verify: ok`, exit 0. 791 test files passed and 15 skipped; 30773 tests passed.
- The step's focused `pnpm test …` command: 6 files, 65 tests passed.
- Plan checks 0, 3 and 4:
  - Check 0 (titles, paths, no skip or only): exit 0.
  - Check 3 (the pending grep): exit 0.
  - Check 4 (`pnpm bundle:report`): `shellKb` 298.45, ceiling 298.79.
- The QNAV2.2 grep against the base commit, as described above: nothing found.
- I did not run the browser suites (`test:pwa`, `test:e2e`) again, because I changed no code. The builder reports them passing: 9 passed and 24 passed.
