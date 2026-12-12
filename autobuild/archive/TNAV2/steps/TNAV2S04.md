# TNAV2S04 · The chunk settings pages load chunk and data in their route loaders, with tests

## Earlier attempts (rescue replan, 11 December 2026)

Two earlier attempts built this step; their code is saved in `autobuild/failed/TNAV2S04.patch`
and their `- TNAV2S04:` lines are already in `docs/DECISIONS.md` (keep them, do not add them
twice; replace the last one, about the failing PWA case, with a line saying how it was fixed).
Start with `git apply autobuild/failed/TNAV2S04.patch` and check the result against this brief.
Everything passed except one case of `pnpm test:pwa`: `e2e/pwa/pwa.spec.ts`, the builder part of
"a chunk that cannot be loaded shows the prompt, and a block chunk its placeholder" (about line
218). Since TNAV2S02 the `/builder` loader waits for the builder chunk, so a failed chunk shows the
route's `ErrorView` in the content area as well as the refresh prompt; both have `role="alert"`,
and the unscoped `builderPage.getByRole('alert')` matches two elements (Playwright strict mode).
This step may change that one assertion, and nothing else under `e2e/`: scope it to the refresh
prompt (`[data-slot="refresh-prompt"]`, `apps/client/src/pwa/refresh-prompt.tsx`) and keep it
asserting that the prompt is visible, has `role="alert"` and contains "A new version is
available". Do not skip, loosen or remove the case, and do not touch the `/p/` part of it. Then
run every "Done when" item, `pnpm test:pwa` included, and write the report.

## Outcome

In the client app, going to `/settings/members`, `/settings/groups`, `/settings/domain`,
`/settings/email` or `/settings/connections` keeps the previous page on screen until the page's
chunk and its fresh data are both loaded, on every visit. The page then draws with its data on
its first paint, without its loading text. These pages are their own chunks; since TNAV their
route loaders await the chunk through `pageChunk`, which TNAV2S02 moved to
`apps/client/src/page-chunk.tsx`. Now the loader also loads the page's data, after
`authRoute.beforeLoad` and only for a user the page lets in. Spec: `autobuild/SPEC.md`, QNAV2.1
to QNAV2.4.

The pattern is TNAV2S02's (`autobuild/reports/TNAV2S02.md`) under "The rules" of
`autobuild/steps/TNAV2S01.md`: `gcTime: 0` on each of the five routes; fresh data awaited; `me`
read only from the cache (none: load nothing, which leaves out the app host without a new
`isAppHost()`); the page's check copied; API errors left to the page, `UNAUTHENTICATED` removed
from the cache; `refetchOnMount: false` and `retryOnMount: false` on the page-level queries; a
`pendingComponent` (in `router.tsx`) drawing the page's existing loading text, same catalog key,
element and classes; no `pendingMs`/`pendingMinMs`.

| Route | File | Page's check (unchanged) | Data its first paint needs | Loading text |
| --- | --- | --- | --- | --- |
| `/settings/members` | `members.tsx` | `grants.manageMembers === true` | `members.list` (`KEY` `['members']`, `membersQuery`); `configQuery` is cached | line 253 |
| `/settings/groups` | `groups.tsx` | feature `org.units` and `manageMembers` | `org.groupsList` (`GROUPS` `['org','groups']`) | line 286 |
| `/settings/domain` | `domain.tsx` | feature `domains.custom` and `grants.customize` | `domains.list` (`KEY` `['domains']`) | line 174 |
| `/settings/email` | `email.tsx` | feature `email.domains` and `grants.customize` | the first tab's `emailDomains.list` (`DOMAINS_KEY`, `email/domains.tsx`) | `email/domains.tsx` line 163 |
| `/settings/connections` | `connections.tsx` | feature `connectors.core` and `grants['config.edit.workflows']` | `connections.list` (`KEY`), `connections.types` (`TYPES_KEY`) | line 951 |

The email domains list is a tab (rule 4): `refetchOnMount: false` (no second request after the
loader) but the default `retryOnMount`, so reopening the tab after an error asks again; after a
loader error its first paint may show the loading text before the error (accepted, record it).
Email's other tabs load when opened (not a navigation) and keep their loading text; name them.

Constraints specific to this step:

- K6: the data loader of a chunk page lives in that chunk (if `router.tsx` imported a page's query
  options, the page would move into the shell). The page module exports, for example,
  `loadData(me, queryClient)`; `pageChunk` gets an optional second argument or reads the export
  once the chunk is in. Extend `page-chunk.tsx` only backward-compatibly: `builder.tsx` and
  `org-pages.tsx` use it and are protected here. `groups.tsx` gets its data layer as the `deps`
  prop (`org-deps.ts`): a chunk that imported `api.ts` or TanStack Query itself once grew the shell
  past K6's 1 kB (`docs/DECISIONS.md`, T12BS06, T12BS07); give its loader `orgDeps`. Ceiling:
  `shellKb` at most 298.79. If it is above and your own additions are not the cause, report
  BLOCKED with the growth of each step (TNAV2S02, S03, yours) measured with `pnpm bundle:report`.
- Vitest module mocks throw on a missing export (only a `get` trap): `navigation.test.tsx` (TNAV,
  protected) mocks each page module with only its page export and a fake API without these
  procedures. The holder tests for the data loader with `'loadData' in mod` (or `Reflect.has`) and
  never reads or destructures a missing export; that test passes unchanged.
- TNAV's holder behaviour stays: a chunk that cannot be loaded raises `refresh-required`, fails the
  route's load (`ErrorView`), the next visit tries again; no document reload; each page its own
  chunk. Each page keeps its check, query and states (`email-page.test.tsx` and
  `connections.test.tsx` render pages directly and pass unchanged).

## Read

- `autobuild/SPEC.md`; `autobuild/steps/TNAV2S01.md` ("The rules", "Done when");
  `autobuild/reports/TNAV2S02.md` and its `.review.md`
- `apps/client/src/router.tsx`, `apps/client/src/page-chunk.tsx`, `apps/client/src/pwa/chunk-errors.ts`
- `members.tsx` (30-45, 125-140, 245-256), `groups.tsx` (30-35, 255-300, 390-405), `domain.tsx`
  (25-110, 165-176), `email.tsx`, `email/domains.tsx` (20-35, 100-165), `connections.tsx` (45-50,
  870-890, 945-953), `org-deps.ts`, all under `apps/client/src/views/settings/`
- `apps/client/test/navigation.test.tsx` (its module mocks), `apps/client/test/page-data-builder.test.tsx`

## Owns

- `e2e/pwa/pwa.spec.ts`: only the one builder assertion described under "Earlier attempts".

- `apps/client/src/router.tsx` (these five routes: `gcTime`, `loader`, `pendingComponent`),
  `apps/client/src/page-chunk.tsx` (backward-compatible extension only)
- In `members.tsx`, `groups.tsx`, `domain.tsx`, `email.tsx`, `email/domains.tsx`,
  `connections.tsx`: the exported data loader, shared query options and their use sites; not the
  check lines
- `apps/client/test/page-data-chunks.test.tsx` (new); lines at the end of `docs/DECISIONS.md`
  (`- TNAV2S04: …`)
- `apps/client/src/views/settings/org-deps.ts`: adding the app's `queryClient` to `orgDeps` (the
  groups loader needs it; the earlier attempts did this)

## Do not change

- QNAV2.2, the same guard as TNAV2S01; each route's `component` line (it names `isAppHost` and
  `NotFound`) keeps its holder's name. If a page cannot be fixed without such a change, leave it,
  add a `- TNAV2S04:` line and name it in the report.
- `org-pages.tsx`, `organisation.tsx`, `staff-access.tsx`, `device.tsx`, `billing/**`,
  `member-org.tsx`, `builder.tsx`, `packages/builder`, `apps/admin/**`, `api.ts`, `host.ts`,
  `shell.tsx`, `root.tsx`, `pwa/**`; the tests of TNAV and TNAV2S01-S03 and the existing client
  tests. No new screen, restyling, catalog text, browser test or dependency; frozen contract
  files; `tools/**`; shared documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router, TanStack Query, `pageChunk`. No package, nothing copied.

## Tests (QNAV2.4; vitest with happy-dom, set up as `page-data-builder.test.tsx`)

`apps/client/test/page-data-chunks.test.tsx`: the real client router and shell; each page
module's import held by a gate (`vi.doMock` of the page module awaiting the gate and returning
`vi.importActual`, so its real data loader runs); the fake API's calls held by gates; gates
released within the 1000 ms pending delay. A `PAGES` table writes out the five paths (grepped);
every case loops over all five. Keep it fast; give its duration. Exact titles:

- `keeps the previous page visible until the next page's chunk and data have loaded` (held
  chunk, then held data: the previous page stays in both phases)
- `draws each settings page with its data on first paint, without a loading text` (`MutationObserver`)
- `fetches no page data for a user the page refuses, and still shows NotFound` (each part of
  each check turned off)
- `fetches no page data for a signed-out user, on the app host or for a locked workspace`
- `shows the page's own error state when its data cannot be loaded`
- `asks the API once for each query of a navigation`
- `waits again for the data on a second visit` (visit, leave, `queryClient.removeQueries()`, back
  with the calls held: the previous page stays)
- `asks again when the email domains tab is reopened after an error`
- `sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED`

No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm for each of the five pages that its data loader's condition equals the page's own check;
nothing fetched for a redirected, locked, app-host or refused user; guards and check lines
unchanged; chunk errors still raise `refresh-required`; `page-chunk.tsx` stays
backward-compatible; every visit waits; the shell size.

## Done when

- `pnpm verify` exits 0 (12 to 14 minutes: run it in the background and wait).
- `pnpm test apps/client/test/page-data-chunks.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/email-page.test.tsx apps/client/test/connections.test.tsx apps/client/test/device.test.ts`
  passes with the titles and paths above.
- The QNAV2.2 guard and the pending grep of TNAV2S01's "Done when" exit 0.
- `pnpm bundle:report` gives `shellKb` at most 298.79; each page still its own chunk (sizes in
  the report).
- `pnpm test:pwa` exits 0.
- `pnpm test:e2e e2e/members.spec.ts e2e/connections.spec.ts e2e/email-settings.spec.ts e2e/org-units.spec.ts e2e/extras/domains.spec.ts e2e/seats.spec.ts e2e/a11y/email-settings.spec.ts e2e/a11y/connections.spec.ts e2e/a11y/client.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- Before reporting, run every command of this step's `checks` in `autobuild/plan.json` except the
  browser suites (the `node -e` line of TNAV2S01 with `TNAV2S04`) and fix what fails.
- Your report has one line per page: loader, copied check, data, loading text no longer shown.

## Out of scope

- TNAV2S03's four pages, the builder, the admin pages, the documents.
- Tabs and dialogs after the first paint (email's other tabs, `member-org.tsx`, the connection
  calls panel): name them in the report.
