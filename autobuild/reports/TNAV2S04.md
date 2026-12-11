STATUS: BLOCKED

TNAV2S04: the five settings pages that are their own chunks (members, groups, domain, email and connections) now load both their chunk and their data in their route loaders. Every "Done when" item holds except `pnpm test:pwa`. One PWA case fails, and it fails on HEAD too, without this step's changes. The cause is TNAV2S02's builder loader together with a protected e2e locator (details below). The fix belongs in `e2e/pwa/pwa.spec.ts`, which is protected for this step.

## What is blocking

`pnpm test:pwa`: 8 passed, 1 failed. The failing case is `e2e/pwa/pwa.spec.ts:193`, "a chunk that cannot be loaded shows the prompt, and a block chunk its placeholder", at line 218:

```
Error: strict mode violation: getByRole('alert') resolved to 2 elements:
  1) <div role="alert" data-slot="refresh-prompt" ...>   (A new version is available.)
  2) <section role="alert" class="flex min-h-svh ...">   (ErrorView: Something went wrong / Sign out)
```

- **It fails on HEAD too.** I saved my nine changed source files, put their HEAD versions back, ran `pnpm test:pwa --grep "a chunk that cannot be loaded"` (same strict-mode failure, exit 1), then restored my files. `git diff --stat` matched before and after (11 files, +337/-57).
- **Cause.** Since TNAV2S02, the `/builder` route's loader (`loadBuilderPage` in `builder.tsx`) awaits the builder chunk. When that chunk cannot be loaded, the route's load fails. Two things then show, both as TNAV designed them (TNAV2S02 report, line 37):
  - the refresh prompt;
  - `ErrorView`, which is a `<section role="alert">`.
- **What is wrong with the protected file.** Line 218 uses an unscoped `getByRole('alert')` and now finds both elements. TNAV2S02's checks never ran `test:pwa`, so this was not caught.
- **The correction** (in `e2e/pwa/pwa.spec.ts:218`, protected here): scope the locator to the prompt, for example `builderPage.locator('[data-slot="refresh-prompt"]')` or `builderPage.getByRole('alert').filter({ hasText: 'A new version is available' })`.
- **Why I did not fix it in code.** The other possible fixes are `builder.tsx` (protected) or changing `ErrorView`/the builder route. Both are outside this step and would break TNAV's rule that a failed chunk fails the route with `ErrorView`.
- Recorded in `docs/DECISIONS.md` (last `- TNAV2S04:` line).

## Done when

- **`pnpm verify` exits 0.** Ran it in the background and waited: `Test Files 791 passed | 15 skipped (806)`, `Tests 30773 passed | 25 skipped`, `verify: ok`, `EXIT 0`.
- **The named test files pass.** `pnpm test apps/client/test/page-data-chunks.test.tsx apps/client/test/page-data-builder.test.tsx apps/client/test/navigation.test.tsx apps/client/test/email-page.test.tsx apps/client/test/connections.test.tsx apps/client/test/device.test.ts`: `Test Files 6 passed (6)`, `Tests 65 passed (65)`.
  - The new file alone: `Tests 9 passed (9)` in 7.19 s.
  - All nine exact titles are present. The `PAGES` table names `/settings/members`, `/settings/groups`, `/settings/domain`, `/settings/email` and `/settings/connections`, and every case loops over all five.
  - There are no skipped or focused cases. The title, path and skip grep (plan check 0) exits 0.
- **QNAV2.2 guard and pending grep exit 0.** I ran plan checks 2 and 3: both exit 0.
  - No `beforeLoad` or `hasSession` is changed.
  - No check line is removed.
  - The `isAppHost()` count is unchanged.
  - There is no `pendingMs` or `pendingMinMs`.
- **`pnpm bundle:report`: `shell 298.44 kB (ceiling 298.79 kB)`.** Each page is still its own lazy chunk (bytes / gzip bytes):

  | Chunk | Bytes | Gzip bytes |
  | --- | --- | --- |
  | `members-*.js` | 9671 | 3109 |
  | `groups-*.js` | 7670 | 2493 |
  | `domain-*.js` | 7023 | 2282 |
  | `email-*.js` | 24688 | 5725 |
  | `connections-*.js` | 20636 | 5903 |

- **`pnpm test:pwa`: FAILS (exit 1).** 8 passed, 1 failed, and it fails on HEAD as well; see "What is blocking".
- **`pnpm test:e2e` with the nine named specs: `24 passed (7.5m)`, `EXIT 0`.** Ran after `pg_ctlcluster 16 main start` and `pnpm db:setup`.
- **Every plan check except the browser suites:** checks 0, 1, 2, 3 and 4 all exit 0.

## The five pages

Every route has `gcTime: 0` and `loader: () => <Chunk>.load()`. The groups route passes `orgDeps` instead: `LazyGroups.load(orgDeps)`. Each route's `pendingComponent` is built by `chunkPending` in `router.tsx` and draws the page's own text: same catalog key, `<p className="text-sm text-muted-foreground">`.

| Page | Data loader (export of the page's chunk) | Copied check | Data | Loading text no longer shown at first paint |
| --- | --- | --- | --- | --- |
| `/settings/members` | `loadData` in `members.tsx` | `me.grants.manageMembers === true` | `members.list` (`KEY ['members']`, `membersQuery`). The page reads `configQuery` from the app's client, where the sign-in check put it. | `shell:members.loading` (now the route's `MembersPending`) |
| `/settings/groups` | `loadData(me, client, deps: OrgDeps)` in `groups.tsx`. It imports no `api.ts` and no TanStack Query (K6). | feature `org.units` and `grants.manageMembers === true` | `org.groupsList` (`GROUPS ['org','groups']`) | `shell:userGroups.loading` (`GroupsPending`) |
| `/settings/domain` | `loadData` in `domain.tsx` | feature `domains.custom` and `grants.customize === true` | `domains.list` (`KEY ['domains']`) | `shell:domain.loading` (`DomainPending`) |
| `/settings/email` | `loadData` in `email.tsx`, which calls `loadDomains` in `email/domains.tsx` | feature `email.domains` and `grants.customize === true` | the first tab's `emailDomains.list` (`DOMAINS_KEY`) | `email:loading` (`EmailPending`) |
| `/settings/connections` | `loadData` in `connections.tsx` | feature `connectors.core` and `grants['config.edit.workflows'] === true` | `connections.list` (`KEY`) and `connections.types` (`TYPES_KEY`), together | `connectors:loading` (`ConnectionsPending`) |

How the loaders work:
- **`me`.** Read only with `cachedMe()`. When there is none (the app host), nothing is loaded.
- **Prefetching.** Data comes in with `prefetchQuery`, which never throws, through `loadFresh`. A query that answered `UNAUTHENTICATED` is removed from the cache. The groups loader does the same removal with `deps.errorCode`.
- **Page queries.** They read the app's `queryClient` with `refetchOnMount: false` and `retryOnMount: false`.
- **The email domains tab** keeps the default `retryOnMount`, because it is a tab. After a loader error, its first paint may show the loading text before the error; this is accepted and recorded.

Left out, as the brief allows:
- Email's other tabs (senders, settings, log, suppressions) load when they are opened and keep their loading text.
- `member-org.tsx` (the members' "Units and groups" dialog) and the connection calls panel load after first paint.

## Deviations

- **`pageChunk` gained an optional second argument.** The call becomes `pageChunk(() => import(m), (m) => m.Page)`, and `load(deps)` also awaits the module's `loadData(me, queryClient, deps)` when the module exports one. The export is found with `'loadData' in mod` and `Reflect.get`, never read when missing, so TNAV's mocks still pass. The one-argument form used by `builder.tsx` and `org-pages.tsx` behaves exactly as before.
- **A refused user still loads the chunk but no data.** This is TNAV's behaviour: the page draws `NotFound` itself.
- **`org-deps.ts` changed.** It is not listed under Owns, but it was needed to wire the work in: `orgDeps` gained the app's `queryClient`.
- **Mutations refresh two query clients where needed.** They refresh the app's client and, where the page runtime's client holds the same keys, that one too: groups' `['org']` for the members' dialog, connections' calls panels, and email's senders.

## Skipped

None. No live checks apply.

## Existing code (rule 14)

I used only installed code: TanStack Router, TanStack Query and `pageChunk`. Nothing was searched for or copied.

## UI deferred

None. No new screen was built.
