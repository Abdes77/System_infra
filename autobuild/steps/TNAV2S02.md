# TNAV2S02 · The builder opens ready: the `/builder` loader loads the chunk and the draft, with tests

## Outcome

In the client app, going to `/builder` keeps the previous page on screen until the builder's
code and the tenant's draft are both loaded. The builder then draws with the draft on its first
paint. There is no "Loading" text, neither `builder.tsx`'s `Suspense` fallback nor the builder's
own `store.status === 'loading'` text (`packages/builder/src/Builder.tsx` line 90). It does this
only for a user whom the page lets in: the feature `builder` and one of the five `config.*`
grants. Anyone else fetches nothing and sees `NotFound` as today. This is the client exemplar of
the track: TNAV2S03 and TNAV2S04 follow the pattern you set, so describe it in your report. Spec:
`autobuild/SPEC.md`, QNAV2.1 to QNAV2.4.

What the planner found in the code (verify it, do not trust it blindly):

- `apps/client/src/router.tsx`: `authRoute.beforeLoad` fetches `meQuery()` (staleTime 30 s). It
  redirects a signed-out user to `/login` and a locked workspace to `/billing`, then fetches
  `configQuery()`. On the app host (`app.<domain>`) it fetches `myTenantsQuery()` instead and
  never `me`. So a loader under `authRoute` that reads `me` only from the cache
  (`queryClient.getQueryData(meQuery().queryKey)`) finds it exactly on a workspace host. With no
  `me` it loads nothing. That gives the app-host rule without a new `isAppHost()` call (a check
  counts them against HEAD). Never fetch `me` in a loader.
- TanStack Router runs every `beforeLoad`, then the loaders; a redirect stops them. Without a
  pending component the current page stays until they resolve. Add none, and no `pendingMs`.
- `apps/client/src/views/builder.tsx`: `BuilderPage` checks
  `me.data.features.includes('builder') && canOpenBuilder(me.data.grants)` (`builder-access.ts`).
  It then renders a `React.lazy` `@erp/builder` inside `<Suspense fallback={loading text}>`. A
  `React.lazy` suspends on its first render even when the module is already loaded, so a
  loader-side import alone still flashes the fallback. Use a holder like TNAV's `pageChunk` in
  `router.tsx` (lines 34-62): the loader awaits the import and the page draws the loaded
  component synchronously. You may move `pageChunk` into a small module of its own and reuse it;
  keep its behaviour (`refresh-required` on `isChunkLoadError`, a retry on the next visit, no
  document reload). TNAV2S04 extends it.
- K6: `builder.tsx` and `router.tsx` are in the shell. Reach anything from `@erp/builder` only
  through the dynamic import, or the builder moves into the shell. A check requires `shellKb`
  at most 298.79 (main at the plan commit: 297.79).
- `Builder` (`packages/builder/src/Builder.tsx`) gets `source?: DraftSource`; without it,
  `tenantSource(api)`. `useDraftStore` (`packages/builder/src/store.ts` lines 105-170) starts at
  `status: 'loading'` and loads in a mount effect. That effect guards against stale loads and
  React's double mount by `rev`. To draw ready at once, the store needs an optional,
  already-loaded draft that `DraftSource` can carry, for example `initial?: DraftState`. When it
  is there, the store starts `ready` with it (`stateRef` and `baseRef` set as `adopt` sets them)
  and the mount effect does not load again. Without it, nothing changes. The admin app's template
  editor and tenant configuration tab pass their own sources and must behave exactly as before.
  `builder.tsx` passes a source made from `tenantSource(api)` plus the draft its loader got (the
  loader awaits the chunk, then `tenantSource(api).load()`). A preloaded draft is used only for
  the mount that follows its navigation.
- Errors: the loader swallows a failed draft load. The builder then loads as today and shows its
  own `loadFailed` text. A chunk that cannot be loaded fails the route's load, so the client's
  `defaultErrorComponent` (`ErrorView`) shows in the content area with the shell kept, and
  `refresh-required` is raised as `pageChunk` does.
- Out of this step: `Builder`'s own `api.me.get()` for its feature list. Name it in the report.

## Read

- `autobuild/SPEC.md`; `autobuild/archive/TNAV/reports/TNAVS02.md`
- `apps/client/src/router.tsx`, `apps/client/src/views/builder.tsx`, `apps/client/src/views/builder-access.ts`,
  `apps/client/src/api.ts` (lines 100-135), `apps/client/src/pwa/chunk-errors.ts`
- `packages/builder/src/store.ts` (lines 1-60, 100-175), `packages/builder/src/source.ts` (lines 60-130),
  `packages/builder/src/Builder.tsx` (lines 35-100), `packages/builder/test/store/stale-load.test.tsx`
- Test technique: `apps/client/test/navigation.test.tsx`, `apps/client/test/device.test.ts` lines 1-60

## Owns

- `apps/client/src/router.tsx` (the builder route's loader, and `pageChunk` if you move it),
  `apps/client/src/views/builder.tsx` (not the lines of its check), a new module for the holder if you make one
- `packages/builder/src/store.ts`, `packages/builder/src/source.ts` (the optional preloaded draft only)
- `apps/client/test/page-data-builder.test.tsx`, `packages/builder/test/store/preloaded-draft.test.tsx`
  (new); one line at the end of `docs/DECISIONS.md` per choice (`- TNAV2S02: …`)

## Do not change

- QNAV2.2, checked as in TNAV2S01. The `beforeLoad` blocks and `hasSession` of both routers stay
  as at HEAD. No removed or changed line may name sign-in, host, permission or refusal code (the
  page's check line, `NotFound`, `canOpenBuilder` and the route's `component` line included). No added `beforeLoad`,
  `redirect(`, `hasSession`, `isAppHost` or pending option, and the count of `isAppHost()` in
  `router.tsx` stays the same. The loader copies the page's check (feature `builder` and
  `canOpenBuilder(me.grants)`); it does not move or change it. If the page cannot be fixed without
  such a change, leave it, add a `- TNAV2S02:` line, and name it in the report.
- `apps/admin/**` and `builder-access.ts`. `api.ts`, `host.ts`, `shell.tsx`, `root.tsx`,
  `views/settings/**`, `views/billing/**`. `packages/builder`'s existing tests. TNAV's tests and
  the existing client tests. No new screen, restyling, catalog text, browser test or dependency.
  Frozen contract files. `tools/**`. The shared documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader`, TanStack Query, React's `use`, TNAV's
`pageChunk`. No package, no loader framework; copy nothing under a licence rule 14 does not allow,
nothing from n8n or the projects of `docs/SPEC.md` section 4. Say what you used.

## Tests (QNAV2.4; vitest with happy-dom)

`apps/client/test/page-data-builder.test.tsx` uses the real client `router` and `TenantShell`,
set up as `navigation.test.tsx` does. `@erp/builder` is mocked by a module whose factory waits
for a gate. Its `Builder` draws the draft it is given or loads it through `tenantSource`, and its
`tenantSource` calls the fake `api.builder.draftGet` (or reuse the real package if that is
simpler; say which). The draft call is held by a gate. Exact titles:

- `keeps the previous page visible until the builder and its draft are ready`: from `/`, home
  stays visible while the chunk or the draft is held; once both are released, the builder shows.
- `draws the builder with its draft on first paint, without a loading text`: a `MutationObserver`
  on the content area records every state. No state shows the builder's or `builder.tsx`'s
  loading text, and the first state without the previous page shows the draft.
- `fetches nothing for a user without the feature or a config grant and still shows NotFound`:
  feature off with a grant, then feature on without any `config.*` grant. No chunk import, no
  draft call, and `NotFound` is shown.
- `fetches nothing for a locked workspace, a signed-out user or the app host`: locked ends at
  `/billing`, signed out ends at `/login`, the app host shows `NotFound`. No chunk import and no
  draft call in any of them.
- `shows the builder's own error when the draft cannot be loaded`.
- `shows the error view in the content area when the builder chunk cannot be loaded` (the shell
  stays, and `refresh-required` is raised for a chunk error).
- `asks for the draft once on a navigation`.

`packages/builder/test/store/preloaded-draft.test.tsx`:
`starts ready with a preloaded draft and loads nothing on mount` (StrictMode included) and
`loads the draft on mount when none was preloaded`. No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm: nothing is fetched (chunk or draft) for a redirected, locked, app-host or refused user;
the loader's condition equals `BuilderPage`'s check; guards and the check line are unchanged; the
store change leaves the admin sources and the existing builder tests' behaviour as before.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test/page-data-builder.test.tsx packages/builder/test/store apps/client/test/navigation.test.tsx apps/client/test/builder-access.test.ts apps/client/test/device.test.ts` passes with the titles above.
- The QNAV2.2 checks pass, and neither app names a pending component or `pendingMs`.
- `pnpm bundle:report` gives `shellKb` at most 298.79.
- `pnpm test:e2e e2e/builder-gates.spec.ts e2e/builder-flow.spec.ts e2e/builder-page.spec.ts e2e/builder-roles.spec.ts e2e/builder-permissions.spec.ts e2e/builder-preview.spec.ts e2e/admin/templates.spec.ts e2e/nonpayment.spec.ts e2e/skeleton.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- Your report describes the pattern: where the loader reads `me`, how it mirrors the page's
  check, how the chunk and the data reach the page, and how errors and a second request are
  handled. TNAV2S03 and TNAV2S04 follow it.

## Out of scope

- Admin pages (TNAV2S01); settings pages and `/billing` (TNAV2S03, TNAV2S04); documents (TNAV2S05).
