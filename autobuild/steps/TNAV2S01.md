# TNAV2S01 · Admin pages load their data before they show (route loaders after beforeLoad), with tests

## Outcome

In the admin app, going to one of the six pages the spec lists keeps the previous page on screen
until that page's data is in the query cache. The page then draws with its data on its first
paint, never empty. The six: `/staff/roles` (`staff/roles.tsx:59`), `/staff/users`
(`staff/users.tsx:66`), `/tenants/$tenantId` (`tenants/detail.tsx:38`) with its plan tab
(`tenants/plan.tsx:89`) and billing tab (`tenants/billing.tsx:66`), and `/templates/$templateId`
(`routes/templates/detail.tsx:45`). Sign-in and permission checks are unchanged. Errors and
refusals show the page's own states, as today. Spec: `autobuild/SPEC.md`, QNAV2.1 to QNAV2.4.

What the planner found in the code (verify it, do not trust it blindly):

- `apps/admin/src/router.tsx` has no loader. `authRoute.beforeLoad` runs `hasSession()`
  (`queryClient.fetchQuery(meQuery())`) and redirects to `/login` without a session, so `me` is
  cached (staleTime 30 s) before any child loader runs. TanStack Router 1.171 runs every matched
  `beforeLoad` first, then the loaders; a `redirect` in a `beforeLoad` stops them all.
- No pending component is set, so the router keeps the current matches on screen until the
  loaders resolve (TNAVS02 checked `offerPending` in router-core's `load-client.ts`). Add none,
  and no `pendingMs` (a check refuses both).
- No `errorComponent` either: a loader that throws shows TanStack's default "Something went
  wrong", not the page's state. So a loader never throws an API error (`prefetchQuery` never
  throws; `ensureQueryData` in a catch) and leaves the failed query in the cache for the page.
- Query options: `tenantQuery`, `staffRolesQuery`, `staffUsersQuery`, `plansQuery`, `meQuery` in
  `apps/admin/src/api.ts` (protected: it holds sign-in); `overridesQuery`
  (`views/tenants/overrides-query.ts`, both tabs); `templateQuery`, `templateVersionsQuery`
  (`routes/templates/queries.ts`). Reuse them so loader and page share the keys.
- Defaults are `retry: false`, `refetchOnWindowFocus: false`, and every option but `meQuery` has
  `staleTime` 0: a query the loader just filled is stale, and the page's `useQuery` fetches it
  again on mount. Prevent that second request at the page's use site (a `staleTime`, or
  `refetchOnMount` with the loader revalidating); record the choice in DECISIONS.
- TanStack Query 5 refetches an errored query without data when a `useQuery` mounts
  (`retryOnMount`), reporting `pending` meanwhile, so the page draws `null` before its error;
  `retryOnMount: false` at the use site keeps the loader's error (the next loader asks again).
- The plan and billing tabs are tabs of `TenantPage` (local state; Radix draws only the open
  tab), not routes. So the tenant route's loader also loads `overridesQuery(tenantId)` and
  `plansQuery()`, in parallel with `tenantQuery(tenantId)`; the tabs then draw at once.
- `UNAUTHENTICATED` in a loader is handled: the RPC link emits the event, `Root` goes to `/login`.

## What to build

- In `apps/admin/src/router.tsx`, a `loader` on `staffRolesRoute`, `staffUsersRoute`,
  `tenantRoute` and `templateRoute` (use `params`), filling the queries its page reads, in
  parallel, through `queryClient` of `../api`. Loaders only add lines: no route's `beforeLoad`
  or component changes.
- The six page files change only where their queries are read (the use-site options). Their
  states, each `if (!data) return null` (the safety net when a page is drawn without its loader),
  the forbidden, failed and not-found branches and the permission conditions stay as they are.

## Read

- `autobuild/SPEC.md`; `autobuild/archive/TNAV/reports/TNAVS02.md` ("What was built", "Known gap")
- `apps/admin/src/router.tsx`, `apps/admin/src/api.ts` (lines 50-95), `apps/admin/src/views/root.tsx`
- `apps/admin/src/views/staff/roles.tsx` (lines 1-70), `apps/admin/src/views/staff/users.tsx` (lines 1-75),
  `apps/admin/src/views/tenants/detail.tsx`, `apps/admin/src/views/tenants/plan.tsx` (lines 50-110),
  `apps/admin/src/views/tenants/billing.tsx` (lines 30-100), `apps/admin/src/views/tenants/overrides-query.ts`,
  `apps/admin/src/routes/templates/detail.tsx` (lines 1-60), `apps/admin/src/routes/templates/queries.ts`
- Test technique: `apps/client/test/navigation.test.tsx`, `apps/admin/test/shell-navigation.test.tsx`

## Owns

- `apps/admin/src/router.tsx` (the four `loader`s and their imports only); the query use sites in `apps/admin/src/views/staff/roles.tsx`, `staff/users.tsx`,
  `tenants/detail.tsx`, `tenants/plan.tsx`, `tenants/billing.tsx`, `routes/templates/detail.tsx`
- `apps/admin/test/page-data.test.tsx` (new); one line at the end of `docs/DECISIONS.md` per choice (`- TNAV2S01: …`)

## Do not change

- QNAV2.2. Three checks guard it. Every `beforeLoad` block and `hasSession` of both routers must
  match HEAD. No removed or changed non-comment line under `apps/*/src` or
  `packages/{runtime,ui,blocks,builder}/src` (tests excluded) may name `beforeLoad`, `redirect(`,
  `hasSession`, `isAppHost`, `locked`, `grants`, `features.includes`, `permissions.includes`,
  `canOpenBuilder`, `unauthenticated`, `NotFound`, `FORBIDDEN` or `NOT_FOUND`. No added line may
  name `beforeLoad`, `redirect(`, `hasSession`, `isAppHost` or a pending option. If a page cannot
  be fixed without such a change, leave it, add a `- TNAV2S01:` line and name it in the report
  (not BLOCKED).
- `apps/admin/src/api.ts`, `views/root.tsx`, `views/shell.tsx`, `views/login.tsx`; everything
  under `apps/client` and `packages/`. No new screen, no restyling, no new catalog text
  (`packages/i18n` is protected). No browser test, nothing under `e2e/`. No dependency.
  `tools/**`. The frozen contract files. The shared documents other than DECISIONS
  (TNAV2S05 writes them). TNAV's tests and the existing admin tests stay as they are.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader`, TanStack Query's `ensureQueryData` and
`prefetchQuery`. No package, no loader framework; copy nothing under a licence rule 14 does not
allow, nothing from n8n or the projects of `docs/SPEC.md` section 4. Say what you used.

## Tests (QNAV2.4; vitest with happy-dom, in the style of TNAV's)

`apps/admin/test/page-data.test.tsx`: the real `router` of `apps/admin/src/router.tsx`, modules
fresh per test, `@orpc/client` mocked so `createORPCClient` returns a fake `api` whose calls the
test holds with gates, rendered with `I18nextProvider`, `../src/api`'s `queryClient` and
`RouterProvider`. A `PAGES` table names `'staff-roles'`, `'staff-users'`, `'tenant'`,
`'tenant-plan'`, `'tenant-billing'`, `'template'` (grepped); every case loops over all six (a tab
entry opens the tenant page, then its tab). Visible means as `visible()` of the client test.

- `keeps the previous page visible until the next page's data has loaded`: from `/tenants`, with
  the page's calls held, the list stays visible; released, the page appears.
- `draws each page with its data on first paint, never empty`: a `MutationObserver` on the
  content area records every state from the navigation (or the tab click) on. From the first
  state without the previous page, every state shows the page's data (a role name, a user email,
  the tenant name, `[data-slot="plan-tab"]` with the plan, `[data-slot="billing-tab"]`, the
  template key). None is empty.
- `fetches no page data for a user who is sent to the sign-in page`: `staff.me` rejects with
  `{ code: 'UNAUTHENTICATED' }`; each path ends at `/login`, no page procedure was called.
- `shows the page's own error state when its data cannot be loaded`: one of the page's calls
  fails with `{ code: 'INTERNAL_SERVER_ERROR' }`. The page's own failure text shows in the content
  area, the shell stays, and TanStack's default error text never appears.
- `shows the forbidden and not-found states as before`: `FORBIDDEN` on the staff lists gives the
  `staffPage.forbidden` empty state. `NOT_FOUND` on `tenants.get`, `templates.get` and
  `overrides.get` gives the not-found texts.
- `asks the API once for each query of a navigation`: once things settle, each procedure of the
  page was called exactly once for the navigation, and `staff.me` not again. No `.skip`, `.todo`,
  `.only`, `.fails`, `xit` or `xdescribe` (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm that no page data is fetched for a user `authRoute.beforeLoad` sends to `/login`; that
the `beforeLoad` blocks, `hasSession`, `api.ts` and the pages' forbidden, failed and not-found
branches are unchanged; that no loader can throw an API error; and that the tests observe real
states (gates, the `MutationObserver`), not mocks of the thing they prove.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/admin/test/page-data.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/src/views/shell.test.tsx`
  passes, with the titles above and the `PAGES` names (the plan checks them by name).
- The three QNAV2.2 checks pass; neither app names a pending component or `pendingMs`.
- `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/extras/admin-audit-usage.spec.ts e2e/support.spec.ts`
  exits 0. Run it after `pg_ctlcluster 16 main start` and `pnpm db:setup`, in the background,
  then wait.
- Your report lists the six pages with what each loader loads, and how a second request and a
  lost error are avoided.

## Out of scope

- Client pages (TNAV2S02 to TNAV2S04); the documents (TNAV2S05). Other admin pages and the
  tenant's other tabs (members, configuration, audit, usage): name them in the report.
