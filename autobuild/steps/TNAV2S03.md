# TNAV2S03 · Organisation, staff access, device and billing pages load their data in their route loaders, with tests

## Outcome

In the client app, going to `/settings/organisation`, `/settings/staff-access`,
`/settings/device` or `/billing` keeps the previous page on screen until that page's data (and,
for the organisation page, its chunk) is loaded. The page then draws with its data on its first
paint, without its loading text. Each loader follows the pattern of TNAV2S02 (read
`autobuild/reports/TNAV2S02.md` first). It reads `me` only from the cache that
`authRoute.beforeLoad` filled, never fetches it, and loads nothing without it. It copies the
page's own check and fetches nothing for a user the page refuses. Errors are left to the page's
own error state. Spec: `autobuild/SPEC.md`, QNAV2.1 to QNAV2.4.

The four pages (verify, do not trust blindly):

- `/settings/organisation`: `apps/client/src/views/settings/org-pages.tsx`. `OrgGate` lets in a
  user only when `features.includes('org.units')` and `grants.manageMembers === true`; otherwise
  `NotFound`. `OrganisationData` reads `useQuery({ queryKey: ['org', 'units'], queryFn: () =>
  api.org.unitsList() })` (`member-org.tsx` uses the same key and function). The page itself,
  `organisation.tsx`, is a `React.lazy` chunk, drawn with the loading text `organisation.loading`
  while it or `units` is missing (`organisation.tsx` line 288). The loader loads the chunk, the
  way TNAV2S02 loads the builder (a holder in place of `React.lazy`), and the units, through one
  shared query-options function in `org-pages.tsx`.
- `/settings/staff-access`: `staff-access.tsx`. `allowed = me.data?.grants.manageMembers === true`.
  It reads `useInfiniteQuery` with key `['staff-access']` and `api.staffAccess.list` (loading text
  line 57). The loader uses `prefetchInfiniteQuery` (or `ensureInfiniteQueryData`) with the same
  options, through one shared `infiniteQueryOptions` function.
- `/settings/device`: `device.tsx`. Allowed when `features.includes('device.copy')` and
  `grants.customize === true`. It reads `api.device.settingsGet()` under its `KEY` (loading text
  line 83).
- `/billing`: `views/billing/billing.tsx` has no check of its own. It is the one page a locked
  workspace opens: `authRoute.beforeLoad` returns early there, before the configuration, and
  redirects every other path of a locked workspace here. It already exports
  `billingStatusQuery()` (loading text line 44). Its loader loads that. In `billing.tsx` only the
  status `useQuery`'s options may change; the `useEffect` and every `locked` line stay.

Rules from TNAV2S01 and TNAV2S02 that apply here:

- Every page keeps its own check, query and states unchanged, so it still works when drawn
  without the loader (as in the existing tests). The loader only fills the same cache entries
  first.
- A loader never throws an API error; leave the failure in the cache. Avoid the second request on
  mount, and avoid a query in error being shown as loading again on mount (TanStack Query's
  `retryOnMount`). Do it at the use site, as TNAV2S01 and TNAV2S02 did, and record the choice.
- No pending component and no `pendingMs`. No new `isAppHost()`, `beforeLoad`, `redirect` or
  `hasSession`.
- K6: `org-pages.tsx`, `staff-access.tsx`, `device.tsx` and `billing.tsx` are already in the
  shell. Do not pull `organisation.tsx` into it. A check requires `shellKb` at most 298.79.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TNAV2S02.md` and `autobuild/reports/TNAV2S02.review.md`
- `apps/client/src/router.tsx`; the holder TNAV2S02 used (named in its report)
- `apps/client/src/views/settings/org-pages.tsx`, `organisation.tsx` (lines 255-300),
  `staff-access.tsx` (lines 1-70), `device.tsx` (lines 1-90), `apps/client/src/views/billing/billing.tsx` (lines 1-50)
- `apps/client/test/page-data-builder.test.tsx` (TNAV2S02's test: copy its set-up)

## Owns

- `apps/client/src/router.tsx` (the loaders of these four routes and their imports)
- `apps/client/src/views/settings/org-pages.tsx`, `organisation.tsx` (only if needed),
  `staff-access.tsx`, `device.tsx`: shared query options and their use sites, and the holder for
  the organisation chunk. Not the check lines.
- `apps/client/src/views/billing/billing.tsx`: only the options of the status `useQuery`
- `apps/client/test/page-data-settings.test.tsx` (new)
- One line at the end of `docs/DECISIONS.md` per choice (`- TNAV2S03: …`)

## Do not change

- QNAV2.2, checked as in TNAV2S01. The `beforeLoad` blocks and `hasSession` stay as at HEAD. No
  removed or changed line may name sign-in, host, permission or refusal code (`grants`,
  `features.includes`, `locked`, `NotFound` and each route's `component` line included). No added guard or pending line, and the
  `isAppHost()` count is unchanged. If a page cannot be fixed without such a change, leave it,
  add a `- TNAV2S03:` line, and name it in the report.
- The chunk pages `members.tsx`, `groups.tsx`, `domain.tsx`, `email.tsx`, `email/**`,
  `connections.tsx` (TNAV2S04). Also `member-org.tsx`, `org-deps.ts`, `builder.tsx`,
  `packages/builder`, `apps/admin/**`, `api.ts`, `host.ts`, `shell.tsx` and `root.tsx`. The tests
  of TNAV, TNAV2S01 and TNAV2S02, and the existing client tests. No new screen, restyling,
  catalog text, browser test or dependency. Frozen contract files. `tools/**`. The shared
  documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader`, TanStack Query (`ensureQueryData`,
`prefetchInfiniteQuery`, `queryOptions`, `infiniteQueryOptions`) and TNAV2S02's holder. No
package, nothing copied. Say so in the report.

## Tests (QNAV2.4; vitest with happy-dom, set up as `page-data-builder.test.tsx`)

`apps/client/test/page-data-settings.test.tsx` uses the real client router and shell, with the
fake API's calls held by gates. A `PAGES` table writes out `/settings/organisation`,
`/settings/staff-access`, `/settings/device` and `/billing` (a check greps them), and every case
loops over the pages it applies to. Exact titles:

- `keeps the previous page visible until the next page's data has loaded`
- `draws each page with its data on first paint, without a loading text`: use a
  `MutationObserver` on the content area. No state shows the page's loading text, and the first
  state without the previous page shows the data.
- `fetches no page data for a user the page refuses, and still shows NotFound`: organisation
  (feature off; grant off), staff access (no `manageMembers`), device (feature off; no
  `customize`).
- `fetches no page data for a signed-out user, on the app host, or for a locked workspace outside /billing`:
  a locked workspace sent from each of the three settings pages to `/billing` gets the billing
  data and none of the settings page's.
- `shows the page's own error state when its data cannot be loaded`
- `asks the API once for each query of a navigation`

No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm for each page that its loader's condition equals the page's own check (none for
`/billing`), that nothing is fetched for a redirected, locked (outside `/billing`), app-host or
refused user, that guards and check lines are unchanged, and that no loader throws an API error.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/device-settings.test.ts apps/client/test/device.test.ts`
  passes, with the titles and paths above.
- The QNAV2.2 checks pass, and neither app names a pending component or `pendingMs`.
- `pnpm bundle:report` gives `shellKb` at most 298.79.
- `pnpm test:e2e e2e/org-units.spec.ts e2e/a11y/org-units.spec.ts e2e/device/settings.spec.ts e2e/support.spec.ts e2e/nonpayment.spec.ts e2e/seats.spec.ts e2e/a11y/client.spec.ts e2e/signin.spec.ts`
  exits 0. Run it after `pg_ctlcluster 16 main start` and `pnpm db:setup`, in the background,
  then wait.
- Your report lists each page: its loader, the check it copies, and the loading text it no
  longer shows.

## Out of scope

- The chunk settings pages (TNAV2S04); admin pages (TNAV2S01); the builder (TNAV2S02).
- Loading texts inside a page that are not its first paint (dialogs, `member-org.tsx`). Name
  them in the report.
- The documents (TNAV2S05).
