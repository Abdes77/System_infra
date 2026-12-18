# TDSNS14a · Repair: a start from the device copy shows the stored rows again under QDSN.8's `/p/` loader

## Outcome

The three T13A browser tests in `e2e/device/warm-start.spec.ts` pass again, unchanged, and QDSN.8
(TDSNS15) still holds: after an in-app navigation `/` and `/p/` keep the previous content until the
next page's data is there, with no flash of an empty area or a loading text. The client shell does
not grow; if you can, make it smaller.

**What broke (found by the blocked acceptance step TDSNS14, `autobuild/reports/TDSNS14.md`).** On a
warm start (T13A, `docs/design/part-13.md` 2.11 and 2.12), `apps/client/src/main.tsx` runs
`startDevice` before the router renders. With a stored profile that `device.open` confirmed, it
puts `me`, the configuration and the branding into the app's query client and keeps a `DeviceBoot`
(`apps/client/src/device.ts`). The shell hands that boot to `AppRuntime`, and
`RuntimeDataProvider` hydrates the stored rows of the last screen into the runtime's client before
its first render (`packages/runtime/src/data/RuntimeDataProvider.tsx` lines 526 to 531). Each test
holds back `records.list` (and in the first test also `me.get` and `config.resolved`), reloads
`/p/<company_list>`, and expects the stored rows, or in the third test at least the list block, at
once. TDSNS15 added `loader: ({ location }) => loadRuntimePage(registry, location.href)` to
`pageRoute` (`apps/client/src/router.tsx` line 150). `loadRuntimePage`
(`apps/client/src/page-data.ts` lines 73 to 79) awaits `loadPage` into `runtimeClient(me)`. On the
first load, that client is still empty: nothing has hydrated it, because the shell mounts only after
the route resolved. So `prefetchNeed` (`packages/runtime/src/nav/prefetch.ts` lines 65 to 77) finds
no cached answer and waits for the held `records.list`. The route never resolves, and
`[data-slot="list-block"]` never appears (3 of 3 failed, logs `.tmp/tdsns14-warm-start.log` and
`.tmp/tdsn-warm-start-alone.log`).

Hydrating the client in the loader first would not be enough. In the third test (a role change), the
boot exists (`device.open` answers `fresh: false`; `packages/server/src/procedures/device.ts`
lines 100 to 129), but the entries stored under the old `permissionsVersion` are dropped
(`packages/runtime/src/device/boot.ts` line 299). The page then has no stored rows, and any waiting
loader would still wait for the held read. Before TDSNS15, that page drew the list block at once
with its own loading state. So:

- **On a start from the device copy, the first `/p/` route load waits for no read.** This is the
  first page load of the document (no shell mounted yet, so there is no previous content to keep),
  with a device boot for the cached `me` (`deviceBootFor(cachedMe())` from `apps/client/src/device.ts`,
  read only). The loader may hydrate the runtime's client from the boot first (`boot.hydrate(client)`
  is once per client, so `RuntimeDataProvider`'s own call then does nothing), and it may start the
  page's reads without awaiting them (`prefetchPage`). Or it may simply return, as before TDSNS15.
  Choose the variant with the fewest shell bytes that keeps the tests green, and record it as a
  `- TDSNS14a:` line at the end of `docs/DECISIONS.md`.
- **Everything else stays as TDSNS15 built it.** A cold start without a boot still draws the page
  with its declared data at first paint (`page-data-pages.test.tsx`, the cold-start test of (a)).
  Every in-app navigation after the first page waits as before, also while a boot exists.
  The `/` loader (home redirect) waits for nothing itself. Check that a warm start on `/` with a home
  page reaches `/p/<home>` under the same rule, and make no other change to it.
- **Confirm the cause** by reading the code first. If the spec still fails after your change, find
  the real cause in the files you own (next suspect: `shownHref` in `views/shell.tsx`) and report it.
- **Hard limits.**
  - Every `beforeLoad` of `router.tsx` and `hasSession` stay byte for byte, and no route gets a
    `beforeLoad`. The guard check refuses any changed line naming `beforeLoad`, `hasSession`,
    `UNAUTHENTICATED`, `locked`, `'/login'` or `'/billing'` in `router.tsx`, `views/shell.tsx` or
    `views/home.tsx`, comments included. Leave such lines alone.
  - No contract change, no new browser test, no change to the spec or any of its assertions.
  - The boot's security rules stay as T13A built them: only rows `device.open` confirmed are ever
    shown (`hydrate`), and nothing stored under an old role.
  - No second query client and no copy of record data.
- **Shell size (K6).** The shell is 302.75 kB gzip against a limit of 302.79 kB (main 297.79 kB
  + 5 kB): about 40 bytes of headroom. Measure before and after with `pnpm bundle:report` (it builds
  the client and writes `shellKb` to `apps/client/dist/bundle-report.json`). If the repair would
  cross the limit, win the bytes back in code you own without changing behaviour (first look at
  TDSNS15's additions in `page-data.ts`, `views/shell.tsx`, `nav/prefetch.ts`), never by moving
  guard code or loosening a check. Rule 14: installed code only; no package is added.

## Read

- `autobuild/reports/TDSNS14.md` (the failure), `autobuild/reports/TDSNS15.md` and
  `autobuild/reports/TDSNS15.review.md` (what QDSN.8 built and why)
- `e2e/device/warm-start.spec.ts` (the specification; read only)
- `apps/client/src/page-data.ts`, `apps/client/src/router.tsx` lines 94 to 152,
  `apps/client/src/views/shell.tsx` lines 26 to 160, `apps/client/src/main.tsx`
- `apps/client/src/device.ts` lines 1 to 60, 170 to 300 (`startDevice`, `deviceBootFor`,
  `preloadStartScreen`, `seed`)
- `packages/runtime/src/nav/prefetch.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` lines 515
  to 545, `packages/runtime/src/device/boot.ts` lines 95 to 130 (the `DeviceBoot` interface),
  `packages/runtime/src/device/live.ts` lines 340 to 390 (`hydrate`, `drawn`)
- `apps/client/test/page-data-pages.test.tsx` lines 1 to 200 (the set-up to copy); in
  `docs/ARCHITECTURE.md` the paragraph "The `/` and `/p/<pageId>` loaders (QDSN.8, TDSNS15)"

## Owns

- `apps/client/src/page-data.ts`; `apps/client/src/router.tsx` (the loaders of `indexRoute` and
  `pageRoute` and their comments only); `apps/client/src/views/shell.tsx` (only how the runtime
  gets its location, client and navigation)
- `packages/runtime/src/nav/**`, `packages/runtime/src/index.ts` (exports only)
- New tests: a new file such as `apps/client/test/page-data-warm-start.test.tsx`, and new test
  cases appended to `apps/client/test/page-data-pages.test.tsx` or
  `packages/runtime/test/nav/load-page.test.tsx`. These two files may only be extended: the check
  fails if any of their lines is changed or removed.
- `docs/ARCHITECTURE.md`: one or two sentences on the warm start in the QDSN.8 paragraph only.
- `docs/DECISIONS.md` (`- TDSNS14a:` lines at the end), `autobuild/kpi.json` and `docs/KPI_LOG.md`
  (written by the K6 command), `.tmp/`

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: the browser suite and its
configurations, `tools/accept`, `tools/checks`, `tools/kpi` (the specification and the
measurements); the frozen contract files; the server, database and contract packages; T13A's device
code and tests (`apps/client/src/device.ts`, `main.tsx`, `packages/runtime/src/device`,
`packages/runtime/src/data`, `apps/client/test/device*.test.ts`, `packages/runtime/test/device`);
the client's sign-in files (`api.ts`, `host.ts`, `views/root.tsx`, `views/login.tsx`,
`views/home.tsx`); the blocks; the design work and its tests; the tests of TNAV, TNAV2, `Home` and
the prefetch; the owner's documents. A test of those that fails points at a fault in your change.

## Interfaces

- Consumes: `deviceBootFor`, `currentDeviceBoot` (`apps/client/src/device.ts`, read only);
  `DeviceBoot.hydrate` (`@erp/runtime`); `loadPage`, `prefetchPage` (`@erp/runtime`);
  `cachedMe`, `runtimeClient`, `holdRuntimeClient` (`apps/client/src/page-data.ts`).
- Provides: the repaired `/p/` loader, which TDSNS14b runs again in the full browser suite.

## Done when

- `pnpm verify` exits 0.
- `pnpm test:e2e e2e/device/warm-start.spec.ts` passes 3 of 3 with the spec unchanged (about five
  minutes; run it on its own).
- `pnpm test apps/client/test packages/runtime/test` passes, every test of TDSNS15 unchanged, with a
  new component test (the style of `page-data-pages.test.tsx`) proving: (w1) a start from the copy
  with stored rows draws them at the first paint of `/p/<page>` while the list read is held, and the
  loader asks neither `me.get` nor `config.resolved`; (w2) a boot without stored rows for the page
  draws the page and its block at once while the read is held; (w3) after that first page, a
  navigation to another `/p/` page keeps the previous page until its read answers (QDSN.8).
- The guard check passes (every `beforeLoad` and `hasSession` unchanged, no guard line touched).
- `pnpm test:e2e e2e/home.spec.ts e2e/signin.spec.ts e2e/crm.spec.ts e2e/blocks-list.spec.ts` and
  `pnpm test:pwa` pass.
- The K6 check passes (navigation p95 at most main + 15 ms, shell at most main + 5 kB gzip); the
  report gives the `pnpm bundle:report` shell size before and after your change.
- `docs/DECISIONS.md` has a `- TDSNS14a:` line naming the cause (file and line) and the rule chosen.

## Out of scope

- The acceptance report and the full browser suite (TDSNS14b).
- The time `pnpm verify` takes.
- KI1 (`pnpm kpi:device`, `e2e/perf/warm-start.spec.ts`) is no check here; one optional run may
  show whether the warm start's timing came back (say so in the report).
- Any new screen, text or block change.
