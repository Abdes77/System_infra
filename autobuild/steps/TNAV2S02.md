# TNAV2S02 · The builder opens ready: the `/builder` loader loads the chunk and the draft, with tests

## Earlier attempt (rescue replan, 11 December 2026)

An earlier attempt built this step completely; its code is saved in
`autobuild/failed/TNAV2S02.patch` and its `- TNAV2S02:` lines are already in `docs/DECISIONS.md`
(keep them, do not add them twice). It passed every check except the K6 bundle check, whose
command had a JavaScript quoting bug (now fixed in `autobuild/plan.json`; with the fix the
earlier tree read `shell 297.99 kB`). Start with `git apply autobuild/failed/TNAV2S02.patch`,
check the result against this brief, run the step's checks as "Done when" says, and repair only
what fails. Then write the report.

## Outcome

In the client app, going to `/builder` keeps the previous page on screen until the builder's
code and a fresh draft are both loaded, on every visit. The builder then draws with the draft
on its first paint: no `builder.tsx` `Suspense` fallback and no `store.status === 'loading'` text
(`packages/builder/src/Builder.tsx` line 90). Only a user the page lets in (feature `builder` and
one of the five `config.*` grants) causes any fetch; anyone else sees `NotFound` as today. This is
the client exemplar: TNAV2S03 and TNAV2S04 follow it, so describe the pattern in your report.
Follow "The rules" of `autobuild/steps/TNAV2S01.md` (read that section). Spec: `autobuild/SPEC.md`,
QNAV2.1 to QNAV2.4.

What the planner found (verify, do not trust blindly):

- `apps/client/src/router.tsx`: `authRoute.beforeLoad` fetches `meQuery()` (staleTime 30 s),
  sends a signed-out user to `/login` and a locked workspace to `/billing`, then fetches
  `configQuery()`. On the app host it fetches `myTenantsQuery()` and never `me`. So the loader
  decides from `queryClient.getQueryData(meQuery().queryKey)` only: no `me` in the cache means
  load nothing (that is how the app host is left out without a new `isAppHost()` call). The
  loader never fetches `me` to decide. The draft load itself (`tenantSource(api).load()`, which
  calls `api.me.get()` for the grants, `packages/builder/src/source.ts` lines 122-129) is allowed:
  it is the builder's own load as today, run only after the decision passed. Do not edit
  `grantsNow` (its line names `grants`; the guard would refuse it).
- `BuilderPage` (`apps/client/src/views/builder.tsx`) checks
  `me.data.features.includes('builder') && canOpenBuilder(me.data.grants)` and renders a
  `React.lazy` `@erp/builder` in `<Suspense fallback={loading text}>`. A `React.lazy` suspends on
  its first render even when the module is loaded, so use TNAV's holder instead.
- **The holder moves (required).** Move `pageChunk` from `router.tsx` (lines 34-62) to
  `apps/client/src/page-chunk.tsx`, exported as `pageChunk`, behaviour unchanged
  (`refresh-required` on `isChunkLoadError`, a retry on the next visit, no document reload);
  `router.tsx` imports it. Builder and organisation pages use it from there (`router.tsx` cannot be
  imported by a page: it imports the pages). TNAV2S04 may extend it backward-compatibly only.
- K6: `builder.tsx`, `router.tsx` and `page-chunk.tsx` are in the shell. Reach `@erp/builder`
  only through the dynamic import. This step's ceiling: `shellKb` at most 298.25 (main 297.79;
  the track's 1 kB is staged over three steps). Report your reading.
- The store: `useDraftStore` (`packages/builder/src/store.ts` lines 105-170) starts `loading` and
  loads in a mount effect guarded by `rev` against stale loads and the double mount. Give
  `DraftSource` two optional fields, for example `initial?: DraftState` and `initialError?: string`.
  With `initial` the store starts `ready` (`stateRef` and `baseRef` set as `adopt` sets them);
  with `initialError` it starts `failed` with that error; with either, the mount effect does not
  load again. Without them nothing changes: the admin template editor and tenant configuration
  pass their own sources and behave exactly as before.
- **The hand-off.** The loader awaits the chunk, then `tenantSource(api).load()`, and puts the
  result (draft or error) in a one-shot slot that the next `BuilderPage` mount takes and clears;
  `builder.tsx` passes a source made from `tenantSource(api)` plus it. Never through router
  `loaderData`, never a draft from an earlier loader run. On `UNAUTHENTICATED` the slot stays
  empty, so the builder loads itself after `Root` listens and the app goes to `/login`.
- `builderRoute` gets `gcTime: 0` and a `pendingComponent` that draws the builder's existing
  loading text (`builder` namespace `loading`, the same element and classes as `builder.tsx`'s
  fallback); router default delays, no `pendingMs`/`pendingMinMs`.
- A chunk that cannot be loaded fails the route's load: `ErrorView` (`defaultErrorComponent`) in
  the content area, the shell kept, `refresh-required` raised.
- Out of this step: `Builder`'s own `api.me.get()` for its feature list. Name it in the report.

## Read

- `autobuild/SPEC.md`; `autobuild/steps/TNAV2S01.md` ("The rules" and "Done when");
  `autobuild/archive/TNAV/reports/TNAVS02.md`
- `apps/client/src/router.tsx`, `views/builder.tsx`, `views/builder-access.ts`, `views/root.tsx`
  (lines 40-52), `apps/client/src/api.ts` (lines 100-135), `pwa/chunk-errors.ts`
- `packages/builder/src/store.ts` (1-60, 100-175), `source.ts` (60-135), `Builder.tsx` (35-100),
  `packages/builder/test/store/stale-load.test.tsx`
- Test technique: `apps/client/test/navigation.test.tsx`, `apps/client/test/device.test.ts` (1-60)

## Owns

- `apps/client/src/page-chunk.tsx` (new), `apps/client/src/router.tsx` (the holder's move and
  the builder route), `apps/client/src/views/builder.tsx` (not its check lines)
- `packages/builder/src/store.ts`, `packages/builder/src/source.ts` (the two optional fields only)
- `apps/client/test/page-data-builder.test.tsx`, `packages/builder/test/store/preloaded-draft.test.tsx`
  (new); lines at the end of `docs/DECISIONS.md` (`- TNAV2S02: …`)

## Do not change

- QNAV2.2, the same guard as TNAV2S01 ("Do not change" and the commands under "Done when"): the
  check line, `NotFound`, `canOpenBuilder` and the route's `component` line stay; the loader copies
  the check, it does not move it. If the page cannot be fixed without such a change, leave it,
  add a `- TNAV2S02:` line and name it in the report.
- `apps/admin/**`, `builder-access.ts`, `api.ts`, `host.ts`, `shell.tsx`, `root.tsx`,
  `views/settings/**`, `views/billing/**`, `pwa/**`; `packages/builder`'s existing tests, TNAV's
  and TNAV2S01's tests, the existing client tests. No new screen, restyling, catalog text, browser
  test or dependency; frozen contract files; `tools/**`; shared documents other than DECISIONS.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Installed code only: TanStack Router's `loader`, `gcTime`, `pendingComponent`; TanStack Query;
React's `use`; TNAV's `pageChunk`. No package, no loader framework; copy nothing under a licence
rule 14 does not allow, nothing from n8n or the projects of `docs/SPEC.md` section 4.

## Tests (QNAV2.4; vitest with happy-dom)

`apps/client/test/page-data-builder.test.tsx`: the real client `router` and `TenantShell`, set up
as `navigation.test.tsx`, and the **real** `@erp/builder` with only its import held:
`vi.doMock('@erp/builder', async () => { await gate; return vi.importActual('@erp/builder') })`.
The fake API's `builder.draftGet` is held by a gate. Gates open well within the 1000 ms pending
delay except in the pending case. Keep the file fast; give its duration. Exact titles:

- `keeps the previous page visible until the builder and its draft are ready` (from `/`).
- `draws the builder with its draft on first paint, without a loading text` (`MutationObserver`).
- `fetches nothing for a user without the feature or a config grant and still shows NotFound`.
- `fetches nothing for a locked workspace, a signed-out user or the app host`.
- `shows the builder's own error when the draft cannot be loaded`: `loadFailed`, no loading
  text at any time, `builder.draftGet` called once.
- `shows the error view in the content area when the builder chunk cannot be loaded`.
- `asks for the draft once on a navigation`: `builder.draftGet` once; `me.get` no more often
  than today (once from the draft load, once from `Builder`'s feature list).
- `waits again for a fresh draft on a second visit and never shows the previous one`: visit,
  leave, come back with a changed draft held: the previous page stays, one new `draftGet`, the
  old draft never drawn.
- `hands the preloaded draft over once under StrictMode` (rendered in `StrictMode`, as
  `main.tsx` does: one `draftGet`, ready at once).
- `shows the builder's loading text as pending component only after the router's pending delay`
  (draft held past 1000 ms: absent before, present after).
- `sends a cold start to the sign-in page when the draft call answers UNAUTHENTICATED`.

`packages/builder/test/store/preloaded-draft.test.tsx`:
`starts ready with a preloaded draft and loads nothing on mount`,
`starts failed with a preloaded load error and loads nothing on mount`,
`loads the draft on mount when none was preloaded`. No skipped or focused cases (checked).

## For the reviewer (opus at high, an agent that did not see the work)

Confirm: nothing (chunk or draft) is fetched for a redirected, locked, app-host or refused user;
the loader's condition equals `BuilderPage`'s check; guards and the check line are unchanged; the
hand-off is one-shot from the latest loader run; the store change leaves the admin sources and the
existing builder tests as before; UNAUTHENTICATED still ends at `/login`.

## Done when

- `pnpm verify` exits 0 (12 to 14 minutes: run it in the background and wait).
- `pnpm test apps/client/test/page-data-builder.test.tsx packages/builder/test/store apps/client/test/navigation.test.tsx apps/client/test/builder-access.test.ts apps/client/test/device.test.ts` passes with the titles above.
- The QNAV2.2 guard and the pending grep of TNAV2S01's "Done when" exit 0.
- `pnpm bundle:report` gives `shellKb` at most 298.25 (in the report).
- `pnpm test:e2e e2e/builder-gates.spec.ts e2e/builder-flow.spec.ts e2e/builder-page.spec.ts e2e/builder-roles.spec.ts e2e/builder-permissions.spec.ts e2e/builder-preview.spec.ts e2e/builder-schema.spec.ts e2e/builder-theme.spec.ts e2e/builder-many-roles.spec.ts e2e/extras/puck.spec.ts e2e/a11y/role-apps.spec.ts e2e/admin/templates.spec.ts e2e/admin/overrides.spec.ts e2e/nonpayment.spec.ts e2e/skeleton.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- Before reporting, run every command of this step's `checks` in `autobuild/plan.json` except the
  browser suites (the `node -e` line of TNAV2S01 with `TNAV2S02`) and fix what fails.
- Your report describes the pattern (where `me` is read, the copied check, the holder, the
  hand-off, `gcTime`, the pending component, errors, UNAUTHENTICATED) for TNAV2S03 and TNAV2S04.

## Out of scope

- Admin pages (TNAV2S01); settings pages and `/billing` (TNAV2S03, S04); documents (TNAV2S05).
