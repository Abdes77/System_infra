STATUS: DONE

# TNAV2S01: admin pages load their data before they show

## What was built

`apps/admin/src/router.tsx` has one new helper, `loadFresh(options)`. It awaits
`queryClient.fetchQuery(options)` inside a catch, so it resolves in every case. An API error stays
in the query cache. When the call answers `UNAUTHENTICATED`, the helper removes that query
(`removeQueries({ queryKey, exact: true })`). A second helper, `loadAll`, awaits several loads with
`Promise.all`. Four routes get `gcTime: 0` and a `loader`. No `beforeLoad`, `hasSession` or
component changed.

| Page | Route | What its loader loads (in parallel) | Use site |
| --- | --- | --- | --- |
| staff-roles | `/staff/roles` | `staffRolesQuery()` | `roles`: `refetchOnMount: false, retryOnMount: false` |
| staff-users | `/staff/users` | `staffUsersQuery()`, `staffRolesQuery()` | `users` and `roles`: both flags (`me` unchanged) |
| tenant | `/tenants/$tenantId` | `tenantQuery(id)`, `overridesQuery(id)`, `plansQuery()` | `tenant`: both flags (`me` unchanged) |
| tenant-plan | tab of the tenant page | `overridesQuery`, `plansQuery` (tenant loader) | unchanged: default flags (rule 4) |
| tenant-billing | tab of the tenant page | `overridesQuery` (tenant loader) | unchanged: default flags (rule 4) |
| template | `/templates/$templateId` | `templateQuery(id)`, `templateVersionsQuery(id)` | `template` and `versions`: both flags (`me` unchanged) |

How rules 1 to 4 were applied:
1. All four routes set `gcTime: 0`. The router keeps no finished match, so every visit waits for
   the loader.
2. Each loader awaits every query its page draws at first paint, in parallel. Those use sites say
   `refetchOnMount: false`, so each query is asked once per navigation. Each page keeps its own
   `useQuery`. `staff.me` is in no loader: the `beforeLoad` sign-in check has just cached it, and
   it stays fresh for 30 s.
3. No loader throws. The error stays in the cache, and the page-level queries say
   `retryOnMount: false`, so the page's own failure, forbidden or not-found state draws at once.
   On `UNAUTHENTICATED` the loader removes the query. The page then asks again once `Root`
   listens, and the app goes to `/login`. This also works on a cold start (proven by test).
4. The plan and billing tabs keep the default `refetchOnMount` and `retryOnMount`. They draw the
   loader's data at once and refresh in the background. A tab reopened after an error asks again.
5. There is no `pendingMs`, `pendingMinMs` or pending component anywhere.

All six rules (rules 1 to 5, plus the tenant loader's three parallel reads) are recorded as
`- TNAV2S01:` lines at the end of `docs/DECISIONS.md`.

Out of scope and left as they are: the other admin pages (`/tenants`, `/templates`,
`/templates/$id/edit`, `/upgrades`, `/upgrades/review`, `/email`, `/connectors`, `/operations`,
`/credits`, `/credits/$month`) and the tenant's other tabs (members, configuration, audit, usage).

## Done when

- `pnpm verify` ran in the background and exited 0. Last lines: `Test Files  787 passed | 15 skipped (802)`,
  `Tests  30738 passed | 25 skipped (30763)`, `verify: ok`.
- `pnpm test apps/admin/test/page-data.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/src/views/shell.test.tsx`
  printed `Test Files  3 passed (3)` and `Tests  21 passed (21)`. `page-data.test.tsx` holds the 9
  titles from the brief and the `PAGES` table with `'staff-roles'`, `'staff-users'`, `'tenant'`,
  `'tenant-plan'`, `'tenant-billing'` and `'template'`. The file runs in about 6 s (vitest
  printed `Duration 6.20s` for the file alone). Each test loads the router once, except the
  cold-start test, which loads it once per route (four times, by its nature).
- I ran the QNAV2.2 guard command from the brief: exit 0. The pending grep: exit 0.
- `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/extras/admin-audit-usage.spec.ts e2e/support.spec.ts`
  (after `pg_ctlcluster 16 main start` and `pnpm db:setup`, as the plan's check command does)
  printed `45 passed (3.3m)` and exited 0.
- Every command of the step's `checks` in `autobuild/plan.json` ran: the title and `PAGES` grep,
  the vitest command, the guard, the pending grep and the e2e suite. All exited 0.
- The tests catch a removed rule. I made temporary changes in the scratchpad copy and put the
  files back afterwards. Without the change, 4 tests fail. Without `gcTime: 0`, "keeps the
  previous page…" and "waits again…" fail. Without `refetchOnMount: false` on roles, "asks the
  API once…" fails. Without `retryOnMount: false` on roles, "shows the page's own error state…"
  fails. Without the `UNAUTHENTICATED` removal, the cold-start test fails.
- Also ran: `biome check apps/admin/src apps/admin/test` is clean, and
  `tsc --noEmit -p apps/admin` exits 0.

Existing code used (rule 14): only installed code. That is TanStack Router's route `loader` and
`gcTime`, and TanStack Query's `fetchQuery`, `removeQueries`, `refetchOnMount` and
`retryOnMount`. No search, no package, nothing copied.

## Deviations

- The fake API in the test answers after one macrotask (`setTimeout 0`), as a network answer
  does. When it answered synchronously, the page's own fetch rejected inside the child's
  subscribe effect, before `Root`'s parent effect had registered its listener. A browser cannot
  do that. The fake also calls the app's `emitUnauthenticated` on an `UNAUTHENTICATED` answer,
  because mocking `createORPCClient` bypasses the link interceptor that does this in the app.
- I used `fetchQuery` in a catch, not `prefetchQuery`, because the loader must see the error code
  to remove an `UNAUTHENTICATED` query. The brief allows either.
- The template page's `versions` query also gets both flags. It has no error state of its own,
  so on an error its table stays empty, as before, and the next visit asks again.
- In the "fetches no page data…" test, the user starts at `/login` and then opens each page
  in-app, so it is one router load. Only `staff.me` is ever called.

## Skipped

None.

## UI deferred

None. No screen was built.
