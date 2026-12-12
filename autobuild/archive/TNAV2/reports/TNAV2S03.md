STATUS: DONE

TNAV2S03: the organisation, staff access, device and billing routes load their data (and, for organisation, the page's chunk) in their route loaders, after `beforeLoad`, only for a user the page lets in.

## Done when

- `pnpm verify`: `verify: ok`, `VERIFY EXIT 0` (790 test files passed, 15 skipped; 30764 tests passed, 25 skipped).
- The focused command (`pnpm test apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/device-settings.test.ts apps/client/test/device.test.ts`): 5 files, 39 tests passed, 11.6 s. `page-data-settings.test.tsx` alone: 12 tests, about 11 s (4 of them wait the 1000 ms pending delay on purpose, one per page). The title and `PAGES` check (plan check 1, with the four paths and no skip/only) exits 0.
  - Sanity: with the staff access and device `loader` lines removed, 6 of the 12 cases fail; the lines are back.
- The QNAV2.2 guard (check 3) and the pending grep (check 4) exit 0.
- `pnpm bundle:report`: `shell 298.28 kB (ceiling 298.55 kB)`; `shellKb` 298.28 (main 297.79). `organisation.tsx` stays its own chunk.
- `pnpm test:e2e e2e/org-units.spec.ts e2e/a11y/org-units.spec.ts e2e/device/settings.spec.ts e2e/support.spec.ts e2e/nonpayment.spec.ts e2e/seats.spec.ts e2e/a11y/client.spec.ts e2e/signin.spec.ts`: `29 passed (7.5m)`, `E2E EXIT 0`. No server left running.
- Checks of the step in `plan.json`: 1 (titles), 2 (tests), 3 (guard), 4 (pending grep), 5 (bundle) and 6 (browser) all run and exit 0.

## The four pages

All four routes set `gcTime: 0` (every visit waits), no `pendingMs`/`pendingMinMs`, and a `pendingComponent` that draws the page's loading text with the same catalog key, element and classes. A loader reads `me` only through `cachedMe()` (`apps/client/src/page-data.ts`, `getQueryData` of what `authRoute.beforeLoad` cached; none on the app host, so nothing loads there) and awaits with `prefetchQuery` / `prefetchInfiniteQuery` (never throw). `loadFresh` removes a query that answered `UNAUTHENTICATED`. Pages: `retryOnMount: false`, `refetchOnMount: false`, so no second request.

| Page | Loader | Check copied | Loading text no longer shown at first paint |
| --- | --- | --- | --- |
| `/settings/organisation` | `loadOrganisationPage` (`org-pages.tsx`): `OrganisationChunk.load()` (the `pageChunk` holder replacing `React.lazy`) and fresh `['org','units']` together | `features.includes('org.units')` and `grants.manageMembers === true` (OrgGate's) | `shell:organisation.loading` (the Suspense fallback and `organisation.tsx` line 288); route pending: `OrganisationPending` |
| `/settings/staff-access` | `loadStaffAccessPage` (`staff-access.tsx`): `prefetchInfiniteQuery` of `['staff-access']`, one shared `infiniteQueryOptions` | `grants.manageMembers === true` | `shell:staffAccess.loading`; `StaffAccessPending` |
| `/settings/device` | `loadDevicePage` (`device.tsx`): `prefetchQuery` of `['device','settings']` | `features.includes('device.copy')` and `grants.customize === true` | `device:loading`; `DevicePending` |
| `/billing` | `loadBillingPage` (new `views/billing/billing-data.tsx`): `prefetchQuery(billingStatusQuery())` | none (needs `me` in the cache; it is the page a locked workspace opens) | `billing:page.loading`; `BillingPending` (same `<p role="status" className="text-muted-foreground">`) |

Check lines, `NotFound`, guards and each route's `component` line are unchanged (the staff access helper block sits after the page so the diff does not move the `allowed` line).

## Tests (`apps/client/test/page-data-settings.test.tsx`)

The eight exact titles, each looping over the pages it applies to, plus four per-page cases proving the pending view appears only after the 1000 ms delay with the page's own text, element and classes. They check: the previous page and shell stay (organisation also while only the chunk is held); a `MutationObserver` sees data on every state from the first one without the previous page, and no loading text; refused users (organisation feature/grant, staff access, device feature/customize) fetch nothing and see NotFound; signed-out, app-host and locked-workspace users fetch nothing (a locked one sent to `/billing` gets only `billing.status`, one call); error states; one call per query and `me.get` not again; a second visit after `removeQueries()` waits; a cold start with `UNAUTHENTICATED` ends at `/login`.

## Findings and deviations

- The pages sit inside the shell's `AppRuntime`, whose data provider has a query client of its own, not the app's `queryClient` where loaders put data. So the data query of each page now passes `queryClient` as second argument (as `home.tsx` does for the same reason). Device's `setQueryData` after save goes to the app's client; the organisation page invalidates the units in the app's client and also in the runtime's when it differs (member pages read that key there). In `billing.tsx` the status `useQuery` took `queryClient` as second argument plus `refetchOnMount: false` and `retryOnMount: false` (the brief allowed only options; a second argument is the same kind of change and is needed). `useEffect` and every `locked` line stay. Recorded in `docs/DECISIONS.md`.
- New files: `apps/client/src/page-data.ts` (shared `cachedMe`, `loadFresh`), `views/billing/billing-data.tsx` (billing loader and pending view, because `billing.tsx` may change only its query options). The text of the billing pending view is thus written twice.
- The guard words are not named in any added line (checked by the plan's check).

## Loading texts after the first paint (out of scope)

Still drawn as before: `organisation.loading` in `organisation.tsx` when the units are missing (only without a loader), dialogs of `organisation.tsx`, `member-org.tsx`, the saving label of the device form, and the read-only banner's `billing-status` read (`read-only-banner.tsx`, its own query in the runtime client).

## Existing code (rule 14)

Installed code only: TanStack Router (`loader`, `gcTime`, `pendingComponent`), TanStack Query (`prefetchQuery`, `prefetchInfiniteQuery`, `queryOptions`, `infiniteQueryOptions`) and TNAV's `pageChunk`. No package, nothing copied.

Skipped: none (no live check).

UI deferred: none; no new screen, no catalog text; the pending views reuse existing loading texts.
