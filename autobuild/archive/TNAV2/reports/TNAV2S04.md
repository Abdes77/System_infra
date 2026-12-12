STATUS: DONE

TNAV2S04: the five settings pages that are their own chunks (members, groups, domain, email and connections) now load both their chunk and their fresh data in their route loaders. I started from `autobuild/failed/TNAV2S04.patch`, applied with `git apply` and checked against the brief. Then I fixed the one failing PWA assertion as the replan allows. I also replaced the last `- TNAV2S04:` line in `docs/DECISIONS.md` (the one about the failing PWA case) with a line saying how it was fixed. The other `- TNAV2S04:` lines are kept and none were added twice.

## The PWA fix

The failing case was in `e2e/pwa/pwa.spec.ts`: "a chunk that cannot be loaded shows the prompt, and a block chunk its placeholder", the builder part.

- **Before:** `await expect(builderPage.getByRole('alert')).toContainText('A new version is available')`. Since TNAV2S02 this matches two alerts, the route's `ErrorView` and the refresh prompt, which is a Playwright strict-mode violation.
- **After:** `const prompt = builderPage.locator('[data-slot="refresh-prompt"]')`, followed by three assertions:
  - `toBeVisible()`
  - `toHaveAttribute('role', 'alert')`
  - `toContainText('A new version is available')`
- The `/p/` part and every other case are unchanged. Nothing is skipped or loosened.

## Done when

- **`pnpm verify` exits 0.** I ran it in the background and waited:
  - `Test Files 791 passed | 15 skipped (806)`
  - `Tests 30773 passed | 25 skipped (30798)`
  - `verify: ok`, `EXIT 0`
- **The named test files pass.** I ran `pnpm test apps/client/test/page-data-chunks.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/email-page.test.tsx apps/client/test/connections.test.tsx apps/client/test/device.test.ts` (plan check 1): `Test Files 6 passed (6)`, `Tests 65 passed (65)`.
  - The new file alone ran with `--reporter=verbose`: `Tests 9 passed (9)`, duration 7.16 s.
  - The nine exact titles, with time per case:

    | Case | Time |
    | --- | --- |
    | keeps the previous page visible until the next page's chunk and data have loaded | 867 ms |
    | draws each settings page with its data on first paint, without a loading text | 526 ms |
    | fetches no page data for a user the page refuses, and still shows NotFound | 810 ms |
    | fetches no page data for a signed-out user, on the app host or for a locked workspace | 850 ms |
    | shows the page's own error state when its data cannot be loaded | 555 ms |
    | asks the API once for each query of a navigation | 411 ms |
    | waits again for the data on a second visit | 1684 ms |
    | asks again when the email domains tab is reopened after an error | 171 ms |
    | sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED | 312 ms |

  - The `PAGES` table names all five paths, and every case loops over all five.
  - Plan check 0 (titles, paths, no skip or only) exits 0.
- **The QNAV2.2 guard and the pending grep exit 0.** Plan checks 2 and 3 both exit 0.
- **`pnpm bundle:report` (plan check 4):** `shell 298.44 kB (ceiling 298.79 kB)`. Each page is still its own lazy chunk:

  | Chunk | Bytes | Gzip bytes |
  | --- | --- | --- |
  | `members-DP0FEtCd.js` | 9671 | 3108 |
  | `groups-BI6tId6R.js` | 7670 | 2493 |
  | `domain-DoHrEm6R.js` | 7023 | 2282 |
  | `email-Xd36ECOl.js` | 24688 | 5724 |
  | `connections-CiqHXqa-.js` | 20636 | 5903 |

- **`pnpm test:pwa` exits 0 (plan check 5).** `9 passed (19.3s)`, `EXIT 0`, including `pwa.spec.ts:193` "a chunk that cannot be loaded shows the prompt, and a block chunk its placeholder" (2.0 s).
- **The e2e suites exit 0 (plan check 6).** I ran `pnpm test:e2e e2e/members.spec.ts e2e/connections.spec.ts e2e/email-settings.spec.ts e2e/org-units.spec.ts e2e/extras/domains.spec.ts e2e/seats.spec.ts e2e/a11y/email-settings.spec.ts e2e/a11y/connections.spec.ts e2e/a11y/client.spec.ts` after `pg_ctlcluster 16 main start` and `pnpm db:setup`: `24 passed (7.5m)`, `EXIT 0`.
- **Every plan check passes.** Checks 0 to 6 all exit 0, the browser suites included.

## One line per page

Every route has `gcTime: 0` and a `pendingComponent` built by `chunkPending` in `router.tsx`. That component draws the page's own catalog key in `<p className="text-sm text-muted-foreground">`. No route uses `pendingMs` or `pendingMinMs`.

- **`/settings/members`**
  - Loader: `MembersPage.load()`, which runs `loadData` in `members.tsx`.
  - Copied check: `me.grants.manageMembers === true`.
  - Data: `members.list` (`KEY ['members']`, `membersQuery`). `configQuery` is read from the app's client, where it is already cached.
  - Loading text no longer shown at first paint: `shell:members.loading`.
- **`/settings/groups`**
  - Loader: `LazyGroups.load(orgDeps)`, which runs `loadData(me, client, deps)` in `groups.tsx`. That file imports no `api.ts` and no TanStack Query (K6).
  - Copied check: feature `org.units` and `grants.manageMembers === true`.
  - Data: `org.groupsList` (`GROUPS ['org','groups']`).
  - Loading text no longer shown at first paint: `shell:userGroups.loading`.
- **`/settings/domain`**
  - Loader: `DomainPage.load()`, which runs `loadData` in `domain.tsx`.
  - Copied check: feature `domains.custom` and `grants.customize === true`.
  - Data: `domains.list` (`KEY ['domains']`).
  - Loading text no longer shown at first paint: `shell:domain.loading`.
- **`/settings/email`**
  - Loader: `LazyEmailPage.load()`, which runs `loadData` in `email.tsx`, which calls `loadDomains` in `email/domains.tsx`.
  - Copied check: feature `email.domains` and `grants.customize === true`.
  - Data: the first tab's `emailDomains.list` (`DOMAINS_KEY`).
  - Loading text no longer shown at first paint: `email:loading`. After a loader error the tab may still show it before the error (accepted, recorded).
- **`/settings/connections`**
  - Loader: `ConnectionsPage.load()`, which runs `loadData` in `connections.tsx`.
  - Copied check: feature `connectors.core` and `grants['config.edit.workflows'] === true`.
  - Data: `connections.list` (`KEY`) and `connections.types` (`TYPES_KEY`), loaded together.
  - Loading text no longer shown at first paint: `connectors:loading`.

How the loaders work:

- `me` is read only from the cache (`cachedMe()`). With none, as on the app host, nothing is loaded.
- An API error stays in the cache for the page to draw. An `UNAUTHENTICATED` answer is removed from the cache.
- Page-level queries use `refetchOnMount: false` and `retryOnMount: false`. The email domains tab keeps the default `retryOnMount`, because it is a tab.
- A chunk that cannot be loaded still raises `refresh-required` and fails the route's load (`ErrorView`).

Left out, as the brief allows:

- Email's other tabs (senders, settings, log, suppressions) load when they are opened and keep their loading text.
- `member-org.tsx` (the members' "Units and groups" dialog) and the connection calls panel load after first paint.

## Deviations

- **`pageChunk` gained an optional second argument.** The call becomes `pageChunk(() => import(m), (m) => m.Page)`, and `load(deps)` then also awaits the module's `loadData(me, queryClient, deps)` when the module exports one. The export is found with `'loadData' in mod` and `Reflect.get`, and is never read when missing. The one-argument form used by `builder.tsx` and `org-pages.tsx` is unchanged.
- **A refused user still loads the chunk but no data.** This is TNAV's behaviour: the page draws `NotFound` itself.
- **Mutations refresh two query clients where needed.** They refresh the app's client and also the page runtime's client where it holds the same keys: groups' `['org']`, the connections calls panels, and email's senders.
- **`e2e/pwa/pwa.spec.ts`:** only the one builder assertion changed, as the replan allows.

## Skipped

None. No live check applies.

## Existing code (rule 14)

I used only installed code: TanStack Router, TanStack Query and `pageChunk`. Nothing was searched for or copied.

## UI deferred

None. No new screen was built.
