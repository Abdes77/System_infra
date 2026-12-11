# TNAV2S01 · Admin pages load their data before they show (route loaders after beforeLoad), with tests

## Outcome

In the admin app, going to one of the six pages the spec lists keeps the previous page on screen
until that page's fresh data is in the query cache, on every visit. The page then draws with its
data on its first paint, never empty. The six: `/staff/roles` (`staff/roles.tsx:59`),
`/staff/users` (`staff/users.tsx:66`), `/tenants/$tenantId` (`tenants/detail.tsx:38`) with its
plan tab (`tenants/plan.tsx:89`) and billing tab (`tenants/billing.tsx:66`), and
`/templates/$templateId` (`routes/templates/detail.tsx:45`). Sign-in and permission checks are
unchanged; errors and refusals show the page's own states, as today. This step also fixes the
rules every later step of the track follows (section "The rules"). Spec: `autobuild/SPEC.md`,
QNAV2.1 to QNAV2.4.

What the planner confirmed in the installed source (verify, do not trust blindly):

- `apps/admin/src/router.tsx` has no loader. `authRoute.beforeLoad` runs `hasSession()`
  (`queryClient.fetchQuery(meQuery())`, staleTime 30 s) and redirects to `/login` without a
  session. Router-core 1.172 runs every matched `beforeLoad`, then the loaders; a redirect stops
  them. Admin has no `errorComponent`: a throwing loader shows TanStack's default "Something
  went wrong", so a loader never throws an API error.
- Second visits (router-core `src/load-client.ts`, about lines 790-870 and 1650-1680): a left
  match with a loader stays in the router's cache for `gcTime` (default 300 000 ms). Coming back
  within it, a stale success match reloads **in the background** and the page commits at once with
  old data, or with none if TanStack Query dropped it. With `gcTime: 0` on the route nothing is
  cached and every visit waits for the loader.
- Pending (`offerPending`, about line 1470): a pending component shows only when one is set, after
  `pendingMs` (router default 1000 ms, `pendingMinMs` 500). Admin pages have no loading text of
  their own (they draw `null`), so admin sets no pending component (it would be new UI).
- Query-core 5.108: `prefetchQuery`/`fetchQuery` fetch when the data is stale (staleTime 0 here:
  always), `prefetchQuery` never throws. A `useQuery` that mounts on a stale query fetches again
  unless `refetchOnMount: false`. On a query in error with no data it fetches again and reports
  `pending` without the error meanwhile, unless `retryOnMount: false` (`shouldLoadOnMount`).
- Cold start (a hard load or reload on the page's address): the router commits the first matches
  only after the loaders resolve, so `Root`'s `onUnauthenticated` listener
  (`apps/admin/src/views/root.tsx` lines 17-23) is not mounted yet; an `UNAUTHENTICATED` answer
  inside a loader reaches nobody. During in-app navigation it does reach `Root`.
- Query options: `tenantQuery`, `staffRolesQuery`, `staffUsersQuery`, `plansQuery`, `meQuery` in
  `apps/admin/src/api.ts` (protected: it holds sign-in); `overridesQuery`
  (`views/tenants/overrides-query.ts`, both tabs); `templateQuery`, `templateVersionsQuery`
  (`routes/templates/queries.ts`). The plan and billing tabs are tabs of `TenantPage` (local
  state; Radix draws only the open tab), not routes.

## The rules (TNAV2S02 to TNAV2S04 follow them; record each in DECISIONS once, as `- TNAV2S01:`)

1. A route with a data loader sets `gcTime: 0`, so every visit waits for its loader.
2. The loader awaits fresh data (`prefetchQuery`, or `fetchQuery` in a catch) for every query
   the page draws at first paint, in parallel; the page's use site says `refetchOnMount: false`,
   so there is no second request. The page keeps its own `useQuery` (it still works without the
   loader, as in other tests).
3. A loader never throws an API error; the error stays in the cache and the page-level query
   says `retryOnMount: false`, so the page draws its own error at once (the next visit's loader
   asks again). On `UNAUTHENTICATED` the loader removes that query from the cache instead, so the
   page asks again once `Root` listens and the app goes to `/login` (cold start included).
4. Tabs and parts that mount after the first paint (here the plan and billing tabs) keep the
   default `refetchOnMount` and `retryOnMount`: they draw the loader's data at once, refresh in
   the background, and a tab reopened after an error asks again.
5. No `pendingMs` or `pendingMinMs` anywhere (the defaults apply); a pending component only on a
   client route whose page already has a loading text, drawing that same text.

## What to build

- In `apps/admin/src/router.tsx`, `gcTime: 0` and a `loader` on `staffRolesRoute`,
  `staffUsersRoute`, `tenantRoute` and `templateRoute` (use `params`). Loaders only add lines: no
  route's `beforeLoad` or component changes. The tenant loader awaits `tenantQuery`,
  `overridesQuery` and `plansQuery` together: the spec lists both tabs as pages that must never
  draw empty, and the three reads run in parallel, so the wait is the slowest of three, not
  their sum. Say so in DECISIONS.
- The six page files change only at their query use sites (rules 2 to 4). Their states, each
  `if (!data) return null`, the forbidden, failed and not-found branches and the permission
  conditions stay as they are.

## Read

- `autobuild/SPEC.md`; `autobuild/archive/TNAV/reports/TNAVS02.md` ("What was built")
- `apps/admin/src/router.tsx`, `apps/admin/src/api.ts` (lines 1-95), `apps/admin/src/views/root.tsx`
- `apps/admin/src/views/staff/roles.tsx` (1-70), `staff/users.tsx` (1-75), `tenants/detail.tsx`,
  `tenants/plan.tsx` (50-110), `tenants/billing.tsx` (30-100), `tenants/overrides-query.ts`,
  `apps/admin/src/routes/templates/detail.tsx` (1-60), `routes/templates/queries.ts`
- Test technique: `apps/client/test/navigation.test.tsx`, `apps/admin/test/shell-navigation.test.tsx`

## Owns

- `apps/admin/src/router.tsx` (the four routes' `gcTime` and `loader`, their imports); the query
  use sites of the six page files above; `apps/admin/test/page-data.test.tsx` (new); lines at
  the end of `docs/DECISIONS.md` (`- TNAV2S01: …`)

## Do not change

- QNAV2.2, guarded by the commands under "Done when". Every `beforeLoad` block and `hasSession` of
  both routers stays as at HEAD. No removed or changed line under the six source folders names
  guard or refusal code (`beforeLoad`, `redirect(`, `hasSession`, `isAppHost`, `locked`, `grants`,
  `features.includes`, `permissions.includes`, `canOpenBuilder`, `unauthenticated`, `NotFound`,
  `FORBIDDEN`, `NOT_FOUND`); no added line or new file names `beforeLoad`, `redirect(`,
  `hasSession`, `isAppHost`, `pendingMs` or `pendingMinMs`. Lines whose text starts with `//`,
  `*` or `/*` do not count; everything else does, so keep such words out of new comments too or
  start the comment line with `//`. If a page cannot be fixed without such a change, leave it,
  add a `- TNAV2S01:` line and name it in the report (not BLOCKED).
- `apps/admin/src/api.ts`, `views/root.tsx`, `views/shell.tsx`, `views/login.tsx`; everything
  under `apps/client` and `packages/`. No new screen, restyling or catalog text. No browser test,
  nothing under `e2e/`, no dependency, `tools/**`, frozen contract files, the shared documents
  other than DECISIONS. TNAV's tests and the existing admin tests stay as they are.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader` and `gcTime`, TanStack Query's `prefetchQuery`
and `fetchQuery`. No package, no loader framework; copy nothing under a licence rule 14 does not
allow, nothing from n8n or the projects of `docs/SPEC.md` section 4. Say what you used.

## Tests (QNAV2.4; vitest with happy-dom)

`apps/admin/test/page-data.test.tsx`: the real `router` of `apps/admin/src/router.tsx`, modules
fresh per test, `@orpc/client` mocked so `createORPCClient` returns a fake `api` whose calls the
test holds with gates (released well within the 1000 ms pending delay), rendered with
`I18nextProvider`, `../src/api`'s `queryClient` and `RouterProvider`. A `PAGES` table names
`'staff-roles'`, `'staff-users'`, `'tenant'`, `'tenant-plan'`, `'tenant-billing'`, `'template'`
(grepped). A tab entry opens the tenant page, then its tab: Radix switches tabs on `mousedown`
(button 0, no ctrl) or focus, not on `click`, so dispatch `mousedown`. Keep the file fast (one
router load per test); give its duration in the report. Exact titles, looping over all six
unless said otherwise:

- `keeps the previous page visible until the next page's data has loaded` (from `/tenants`).
- `draws each page with its data on first paint, never empty`: a `MutationObserver` on the content
  area records every state; from the first one without the previous page, each shows the data
  (a role name, a user email, the tenant name, `[data-slot="plan-tab"]`, `[data-slot="billing-tab"]`,
  the template key).
- `fetches no page data for a user who is sent to the sign-in page` (`staff.me` UNAUTHENTICATED).
- `shows the page's own error state when its data cannot be loaded` (`INTERNAL_SERVER_ERROR`;
  the page's failure text, the shell stays, TanStack's default error text never appears).
- `shows the forbidden and not-found states as before`, per page, not looped:

  | Page | Failing call | Expected |
  | --- | --- | --- |
  | staff-roles | `staffRoles.list` FORBIDDEN | `staffPage.forbidden` empty state |
  | staff-users | `staffUsers.list` FORBIDDEN | `staffPage.forbidden` empty state |
  | tenant | `tenants.get` NOT_FOUND | `tenant.notFound` with the link back |
  | tenant-plan | `overrides.get` NOT_FOUND | `tenant.notFound` in the plan tab |
  | tenant-billing | `overrides.get` NOT_FOUND | `billingTab.failed` (it has no not-found branch) |
  | template | `templates.get` NOT_FOUND | `templatesPage.notFound` |

- `asks the API once for each query of a navigation` (counted up to the tab's `mousedown` for
  tab entries; `staff.me` not again).
- `waits again for the data on a second visit`: open the page, leave it, `queryClient.removeQueries()`,
  come back with the calls held: the previous page stays until they are released.
- `asks again when a tab is reopened after an error` (plan and billing).
- `sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED`:
  mount with the address already on the page (`me` answers), the page's call answers
  UNAUTHENTICATED; the app ends at `/login`.

No `.skip`, `.todo`, `.only`, `.fails`, `xit` or `xdescribe` (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm: no page data for a user `beforeLoad` sends to `/login`; the guards, `api.ts` and the
pages' branches unchanged; no loader throws an API error; UNAUTHENTICATED in a loader still ends
at `/login` on a cold start; every visit waits for the loader; the tests observe real states.

## Done when

- `pnpm verify` exits 0 (12 to 14 minutes: run it in the background and wait).
- `pnpm test apps/admin/test/page-data.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/src/views/shell.test.tsx`
  passes with the titles and `PAGES` names above.
- The QNAV2.2 guard and the pending grep exit 0 (they are this step's checks; TNAV2S02 to S04
  run the same ones):


```sh
for f in apps/admin/src/router.tsx apps/client/src/router.tsx; do node -e "const {execSync}=require('child_process');const fs=require('fs');const f=process.argv[1];const blocks=(s)=>[...(s.match(/beforeLoad: (async )?\([^)]*\) => \{[\s\S]*?\n  \},/g)||[]),...(s.match(/async function hasSession\(\)[\s\S]*?\n\}/g)||[])];const a=blocks(execSync('git show HEAD:'+f,{encoding:'utf8'})),b=blocks(fs.readFileSync(f,'utf8'));if(a.length<2||JSON.stringify(a)!==JSON.stringify(b)){console.error(f+': a beforeLoad block or hasSession differs from HEAD (QNAV2.2: leave it, record it, report it)');process.exit(1)}" $f || exit 1; done && d=$(git diff -U0 HEAD -- apps/admin/src apps/client/src packages/runtime/src packages/ui/src packages/blocks/src packages/builder/src ':(exclude)*.test.*' | grep -E '^-[^-]' | grep -vE '^-[[:space:]]*(//|\*|/\*)' | grep -E 'beforeLoad|redirect\(|hasSession|isAppHost|locked|grants|features\.includes|permissions\.includes|canOpenBuilder|nauthenticated|NotFound|FORBIDDEN|NOT_FOUND'); test -z "$d" || { echo 'QNAV2.2: a removed or changed line names sign-in, host, permission or refusal code (leave the page, record it, report it):'; echo "$d"; exit 1; } && a=$(git diff -U0 HEAD -- apps/admin/src apps/client/src packages/runtime/src packages/ui/src packages/blocks/src packages/builder/src ':(exclude)*.test.*' | grep -E '^\+[^+]' | grep -vE '^\+[[:space:]]*(//|\*|/\*)' | grep -E 'beforeLoad|redirect\(|hasSession|isAppHost|[pP]endingM(s|inMs)'); test -z "$a" || { echo 'QNAV2.2: an added line names beforeLoad, redirect, hasSession, isAppHost, pendingMs or pendingMinMs:'; echo "$a"; exit 1; } && n=$(grep -c 'isAppHost()' apps/client/src/router.tsx) && h=$(git show HEAD:apps/client/src/router.tsx | grep -c 'isAppHost()') && test "$n" -eq "$h" || { echo 'apps/client/src/router.tsx: the number of isAppHost() calls changed'; exit 1; } && u=$(git ls-files --others --exclude-standard -- apps/admin/src apps/client/src packages/runtime/src packages/ui/src packages/blocks/src packages/builder/src ':(exclude)*.test.*'); if [ -n "$u" ]; then b=$(grep -nHE 'beforeLoad|redirect\(|hasSession|isAppHost|[pP]endingM(s|inMs)' $u | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*)'); test -z "$b" || { echo 'QNAV2.2: a new file names beforeLoad, redirect, hasSession, isAppHost, pendingMs or pendingMinMs:'; echo "$b"; exit 1; }; fi

! grep -rnE --exclude='*.test.*' '[pP]endingM(s|inMs)' apps/admin/src apps/client/src | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*)'
```

- `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/extras/admin-audit-usage.spec.ts e2e/support.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- Before reporting, run every command of this step's `checks` in `autobuild/plan.json` except the
  browser suites (print them with `node -e "for (const c of require('./autobuild/plan.json').steps.find((s) => s.id === 'TNAV2S01').checks) console.log((c.cmd ?? c) + '\n')"`)
  and fix what fails.
- Your report lists the six pages, what each loader loads, and how rules 1 to 4 were applied.

## Out of scope

- Client pages (TNAV2S02 to S04); documents (TNAV2S05). Other admin pages and the tenant's other
  tabs (members, configuration, audit, usage): name them in the report.
