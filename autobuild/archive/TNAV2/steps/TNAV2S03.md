# TNAV2S03 · Organisation, staff access, device and billing pages load their data in their route loaders, with tests

## Outcome

In the client app, going to `/settings/organisation`, `/settings/staff-access`,
`/settings/device` or `/billing` keeps the previous page on screen until that page's fresh data
(and, for the organisation page, its chunk) is loaded, on every visit. The page then draws with
its data on its first paint, without its loading text. Each loader follows TNAV2S02's pattern
(read `autobuild/reports/TNAV2S02.md` first) and "The rules" of `autobuild/steps/TNAV2S01.md`:
`gcTime: 0`; fresh data awaited; `me` read only from the cache `authRoute.beforeLoad` filled (none:
load nothing); the page's own check copied, nothing fetched for a user it refuses; API errors left
to the page (`retryOnMount: false` at page level), `UNAUTHENTICATED` removed from the cache; no
second request (`refetchOnMount: false`); a `pendingComponent` that draws the page's existing
loading text (same catalog key, element and classes); no `pendingMs`/`pendingMinMs`. Spec:
`autobuild/SPEC.md`, QNAV2.1 to QNAV2.4.

The four pages (verify, do not trust blindly):

- `/settings/organisation`: `apps/client/src/views/settings/org-pages.tsx`. `OrgGate` lets in a
  user only with `features.includes('org.units')` and `grants.manageMembers === true`, else
  `NotFound`. `OrganisationData` reads `useQuery({ queryKey: ['org', 'units'], queryFn: () =>
  api.org.unitsList() })` (`member-org.tsx` uses the same key and function). `organisation.tsx`
  is a `React.lazy` chunk drawn with `organisation.loading` while it or `units` is missing
  (`organisation.tsx` line 288). The loader loads the chunk through `pageChunk` of
  `apps/client/src/page-chunk.tsx` (TNAV2S02 moved it there; it replaces `React.lazy` here) and
  the units through one shared query-options function in `org-pages.tsx`.
- `/settings/staff-access`: `staff-access.tsx`. `allowed = me.data?.grants.manageMembers === true`;
  `useInfiniteQuery` with key `['staff-access']` and `api.staffAccess.list` (loading text line
  57). The loader uses `prefetchInfiniteQuery` (or `fetchInfiniteQuery` in a catch) with the same
  options, through one shared `infiniteQueryOptions` function.
- `/settings/device`: `device.tsx`. Allowed with `features.includes('device.copy')` and
  `grants.customize === true`; reads `api.device.settingsGet()` under its `KEY` (line 83).
- `/billing`: `views/billing/billing.tsx` has no check of its own; it is the one page a locked
  workspace opens (`authRoute.beforeLoad` returns early there and sends every other path of a
  locked workspace here). It exports `billingStatusQuery()` (loading text line 44). Its loader
  still needs `me` in the cache (none on the app host). In `billing.tsx` only the status
  `useQuery`'s options may change; the `useEffect` and every `locked` line stay. It polls every
  5 s (`refetchInterval`); the first request of a visit is the loader's.
- K6: `org-pages.tsx`, `staff-access.tsx`, `device.tsx`, `billing.tsx` are in the shell; do not
  pull `organisation.tsx` into it. This step's ceiling: `shellKb` at most 298.55. Report it.

## Read

- `autobuild/SPEC.md`; `autobuild/steps/TNAV2S01.md` ("The rules", "Done when");
  `autobuild/reports/TNAV2S02.md` and `autobuild/reports/TNAV2S02.review.md`
- `apps/client/src/router.tsx`, `apps/client/src/page-chunk.tsx`
- `apps/client/src/views/settings/org-pages.tsx`, `organisation.tsx` (255-300),
  `staff-access.tsx` (1-70), `device.tsx` (1-90), `apps/client/src/views/billing/billing.tsx` (1-50)
- `apps/client/test/page-data-builder.test.tsx` (TNAV2S02's test: copy its set-up)

## Owns

- `apps/client/src/router.tsx` (these four routes: `gcTime`, `loader`, `pendingComponent`, imports)
- `apps/client/src/page-chunk.tsx` (use it; change it only backward-compatibly)
- `org-pages.tsx`, `organisation.tsx` (only if needed), `staff-access.tsx`, `device.tsx`: shared
  query options, their use sites, the organisation holder; not the check lines
- `billing.tsx`: only the options of the status `useQuery`
- `apps/client/test/page-data-settings.test.tsx` (new); lines at the end of `docs/DECISIONS.md`
  (`- TNAV2S03: …`)

## Do not change

- QNAV2.2, the same guard as TNAV2S01 (`grants`, `features.includes`, `locked`, `NotFound` and each
  route's `component` line included). If a page cannot be fixed without such a change, leave it,
  add a `- TNAV2S03:` line and name it in the report.
- The chunk pages `members.tsx`, `groups.tsx`, `domain.tsx`, `email.tsx`, `email/**`,
  `connections.tsx` (TNAV2S04); `member-org.tsx`, `org-deps.ts`, `builder.tsx`, `packages/builder`,
  `apps/admin/**`, `api.ts`, `host.ts`, `shell.tsx`, `root.tsx`. The tests of TNAV and TNAV2S01-S02
  and the existing client tests. No new screen, restyling, catalog text, browser test or
  dependency; frozen contract files; `tools/**`; shared documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router (`loader`, `gcTime`, `pendingComponent`), TanStack Query
(`prefetchQuery`, `prefetchInfiniteQuery`, `queryOptions`, `infiniteQueryOptions`), `pageChunk`.
No package, nothing copied. Say so in the report.

## Tests (QNAV2.4; vitest with happy-dom, set up as `page-data-builder.test.tsx`)

`apps/client/test/page-data-settings.test.tsx`: the real client router and shell, the fake API's
calls held by gates released within the 1000 ms pending delay. A `PAGES` table writes out
`/settings/organisation`, `/settings/staff-access`, `/settings/device` and `/billing` (grepped);
each case loops over the pages it applies to. Keep the file fast; give its duration. Exact titles:

- `keeps the previous page visible until the next page's data has loaded`
- `draws each page with its data on first paint, without a loading text` (`MutationObserver`)
- `fetches no page data for a user the page refuses, and still shows NotFound`: organisation
  (feature off; grant off), staff access (no `manageMembers`), device (feature off; no `customize`)
- `fetches no page data for a signed-out user, on the app host, or for a locked workspace outside /billing`
  (a locked workspace sent from each settings page to `/billing` gets only the billing data)
- `shows the page's own error state when its data cannot be loaded`
- `asks the API once for each query of a navigation`
- `waits again for the data on a second visit` (visit, leave, `queryClient.removeQueries()`, back
  with the calls held: the previous page stays)
- `sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED`

No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm for each page that the loader's condition equals the page's own check (none for
`/billing`), that nothing is fetched for a redirected, locked (outside `/billing`), app-host or
refused user, that guards and check lines are unchanged, that no loader throws an API error, that
the pending component reuses the page's own loading text, and that every visit waits.

## Done when

- `pnpm verify` exits 0 (12 to 14 minutes: run it in the background and wait).
- `pnpm test apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/device-settings.test.ts apps/client/test/device.test.ts`
  passes with the titles and paths above.
- The QNAV2.2 guard and the pending grep of TNAV2S01's "Done when" exit 0.
- `pnpm bundle:report` gives `shellKb` at most 298.55 (in the report).
- `pnpm test:e2e e2e/org-units.spec.ts e2e/a11y/org-units.spec.ts e2e/device/settings.spec.ts e2e/support.spec.ts e2e/nonpayment.spec.ts e2e/seats.spec.ts e2e/a11y/client.spec.ts e2e/signin.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- Before reporting, run every command of this step's `checks` in `autobuild/plan.json` except the
  browser suites (the `node -e` line of TNAV2S01 with `TNAV2S03`) and fix what fails.
- Your report lists each page: its loader, the check it copies, the loading text it no longer
  shows at first paint.

## Out of scope

- The chunk settings pages (TNAV2S04), admin pages (TNAV2S01), the builder (TNAV2S02), documents.
- Loading texts after the first paint (dialogs, `member-org.tsx`): name them in the report.
