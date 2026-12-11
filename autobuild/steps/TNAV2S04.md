# TNAV2S04 · The chunk settings pages load chunk and data in their route loaders, with tests

## Outcome

In the client app, going to `/settings/members`, `/settings/groups`, `/settings/domain`,
`/settings/email` or `/settings/connections` keeps the previous page on screen until the page's
chunk and its data are both loaded. The page then draws with its data on its first paint,
without its loading text. These five pages are each their own chunk. Since TNAV their route
loaders already await the chunk (TNAV's `pageChunk` holder; TNAV2S02 may have moved it into a
module of its own, see its report). Now the loader also loads the page's data, after
`authRoute.beforeLoad` and only for a user the page lets in. Spec: `autobuild/SPEC.md`, QNAV2.1
to QNAV2.4.

The pattern is TNAV2S02's (read `autobuild/reports/TNAV2S02.md`):

- `me` is read only from the cache that `authRoute.beforeLoad` filled, never fetched. Without
  it, load nothing; that is how the app host is left out without a new `isAppHost()` call.
- The loader copies the page's check and fetches nothing for a user the page refuses.
- It never throws an API error; it leaves the failure in the cache for the page's error state.
- No second request on mount, and no error shown as loading again (`retryOnMount`). Do it at the
  page's use site, recorded in DECISIONS.
- No pending component and no `pendingMs`.

The five pages (verify, do not trust blindly):

| Route | File | Page's check (unchanged) | Data its first paint needs | Loading text |
| --- | --- | --- | --- | --- |
| `/settings/members` | `members.tsx` | `grants.manageMembers === true` | `members.list` (`KEY` `['members']`, `membersQuery`); `configQuery` is already cached | line 253 |
| `/settings/groups` | `groups.tsx` | feature `org.units` and `manageMembers` | `org.groupsList` (`GROUPS` `['org','groups']`) | line 286 |
| `/settings/domain` | `domain.tsx` | feature `domains.custom` and `grants.customize` | `domains.list` (`KEY` `['domains']`) | line 174 |
| `/settings/email` | `email.tsx` | feature `email.domains` and `grants.customize` | the first tab's `emailDomains.list` (`DOMAINS_KEY` in `email/domains.tsx`) | `email/domains.tsx` line 163 |
| `/settings/connections` | `connections.tsx` | feature `connectors.core` and `grants['config.edit.workflows']` | `connections.list` (`KEY`) and `connections.types` (`TYPES_KEY`) | line 951 |

Email's other tabs load when opened (not a navigation) and keep their loading text; name them.

Constraints that are specific to this step:

- K6, the shell size. The data loader of a chunk page must live in that chunk. For example, the
  page module exports a function that, given `me` and the query client, loads what the page
  needs, and the holder hands it to the route's loader once the chunk is in. If `router.tsx`
  imported the page's query options from the page module, the page would move into the shell.
  `groups.tsx` gets its data layer as the `deps` prop (`org-deps.ts`): a page chunk that imported
  `api.ts` or TanStack Query itself once grew the shell past K6's 1 kB (`docs/DECISIONS.md`,
  T12BS06, T12BS07). Keep it that way, and give the groups loader the same `orgDeps`. A check
  requires `shellKb` at most 298.79.
- TNAV's holder behaviour stays. A chunk that cannot be loaded raises `refresh-required` and fails
  the route's load (`ErrorView` in the content area), and the next visit tries again. There is no
  document reload, and each page stays its own chunk.
- `apps/client/test/navigation.test.tsx` (TNAV, protected) mocks each page module with only its
  page export, through a fake API that has no `members`, `org`, `domains`, `emailDomains` or
  `connections` procedures. It must pass unchanged, so a module without a data loader is simply
  not preloaded.
- Each page keeps its check, query and states, so it works without the loader
  (`email-page.test.tsx`, `connections.test.tsx` render pages directly; unchanged, they pass).

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TNAV2S02.md` and its `.review.md`
- `apps/client/src/router.tsx` (and the holder module if TNAV2S02 made one), `apps/client/src/pwa/chunk-errors.ts`
- The five pages, around the lines above: `members.tsx` lines 30-45 and 125-140, `groups.tsx`
  lines 30-35 and 255-300 and 390-405, `domain.tsx` lines 25-110, `email.tsx`, `email/domains.tsx`
  lines 20-35 and 100-115, `connections.tsx` lines 45-50 and 870-890; `org-deps.ts`
- `apps/client/test/navigation.test.tsx` (its module mocks) and `apps/client/test/page-data-builder.test.tsx` (set-up to copy)

## Owns

- `apps/client/src/router.tsx` (holder, loaders of these five routes); TNAV2S02's holder module
- In `members.tsx`, `groups.tsx`, `domain.tsx`, `email.tsx`, `email/domains.tsx`,
  `connections.tsx`: the exported data loader and the shared query options with their use sites.
  Not the check lines.
- `apps/client/test/page-data-chunks.test.tsx` (new)
- One line at the end of `docs/DECISIONS.md` per choice (`- TNAV2S04: …`)

## Do not change

- QNAV2.2, checked as in TNAV2S01: the `beforeLoad` blocks and `hasSession` stay as at HEAD; no
  removed or changed line may name sign-in, host, permission or refusal code (each route's
  `component` line, which names `isAppHost` and `NotFound`, keeps its holder's name); no added guard or
  pending line; the `isAppHost()` count is unchanged. If a page cannot be fixed without such a
  change, leave it, add a `- TNAV2S04:` line, and name it in the report.
- `org-pages.tsx`, `organisation.tsx`, `staff-access.tsx`, `device.tsx`, `billing/**` (TNAV2S03),
  `member-org.tsx`, `builder.tsx`, `packages/builder`, `apps/admin/**`, `api.ts`, `host.ts`,
  `shell.tsx`, `root.tsx`, `pwa/**`. The tests of TNAV, TNAV2S01 to TNAV2S03 and the existing
  client tests. No new screen, restyling, catalog text, browser test or dependency. Frozen
  contract files. `tools/**`. The shared documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader`, TanStack Query and TNAV's holder. No package,
nothing copied. Say so in the report.

## Tests (QNAV2.4; vitest with happy-dom, set up as `page-data-builder.test.tsx`)

`apps/client/test/page-data-chunks.test.tsx` uses the real client router and shell. Each page
module is held back by a gate (as in `navigation.test.tsx`, but the mocked module keeps its real
data loader, or the real module is used with its chunk gated, as you prefer; say which). The
fake API's calls are held by gates too. A `PAGES` table writes out the five paths (a check greps
them), and every case loops over all five. Exact titles:

- `keeps the previous page visible until the next page's chunk and data have loaded`: held
  chunk, then held data. The previous page stays visible in both phases.
- `draws each settings page with its data on first paint, without a loading text`: use a
  `MutationObserver` on the content area. No state shows the page's loading text, and the first
  state without the previous page shows the data.
- `fetches no page data for a user the page refuses, and still shows NotFound`: for each page,
  each part of its check turned off.
- `fetches no page data for a signed-out user, on the app host or for a locked workspace`
- `shows the page's own error state when its data cannot be loaded`
- `asks the API once for each query of a navigation`

No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm for each of the five pages that its data loader's condition equals the page's own check,
that nothing is fetched for a redirected, locked, app-host or refused user, that guards and
check lines are unchanged, that chunk errors still raise `refresh-required`, and the shell size.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test/page-data-chunks.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/email-page.test.tsx apps/client/test/connections.test.tsx apps/client/test/device.test.ts`
  passes with the titles and paths above.
- The QNAV2.2 checks pass, and neither app names a pending component or `pendingMs`.
- `pnpm bundle:report` gives `shellKb` at most 298.79. Each of the five pages is still its own
  chunk (name the chunk sizes in the report).
- `pnpm test:pwa` exits 0.
- `pnpm test:e2e e2e/members.spec.ts e2e/connections.spec.ts e2e/email-settings.spec.ts e2e/org-units.spec.ts e2e/extras/domains.spec.ts e2e/seats.spec.ts e2e/a11y/email-settings.spec.ts e2e/a11y/connections.spec.ts e2e/a11y/client.spec.ts`
  exits 0. Run it after `pg_ctlcluster 16 main start` and `pnpm db:setup`, in the background,
  then wait.
- Your report has one line per page: its loader, the check it copies, the data, and the loading
  text it no longer shows.

## Out of scope

- TNAV2S03's four pages, the builder, the admin pages.
- Tabs and dialogs that load after the first paint (email's other tabs, `member-org.tsx`, the
  connection calls panel). Name them in the report.
- The documents (TNAV2S05).
