STATUS: BLOCKED

The step's code is built and every "Done when" item holds, but one command in this step's
`checks` in `autobuild/plan.json` cannot pass whatever the code does: the K6 bundle check
(the fifth check) has a JavaScript syntax error. It failed on both runs of attempt 1 for that
reason only. `autobuild/plan.json` is not mine to edit (rule 11), so this report is BLOCKED and
gives the fix.

## What is wrong with the check

The check is `pnpm bundle:report >/dev/null && node -e "… console.error('K6: shell '+r.shellKb+' kB, above this step's ceiling 298.25 kB (…)') …"`.
The JavaScript string is in single quotes and holds the apostrophe of `step's`, so the string
ends at `step` and node stops with `SyntaxError: missing ) after argument list` (`Expected ',', got 'ident'`)
before it reads the report. It exits 1 even when `shellKb` is below the ceiling.

Fix (orchestrator or plan owner): take the apostrophe out of the message, e.g. `above this step ceiling`,
or `above the ceiling of this step`, or escape it as `'`. With that one change the check passes
on the current tree (see below).

## Done when

- `pnpm verify` exits 0: the orchestrator's run in attempt 1 (`autobuild/logs/TNAV2S02.build.1.log`,
  lines 3-1035): `Test Files 789 passed | 15 skipped (804)`, `Tests 30752 passed | 25 skipped`, exit 0.
  The source tree has not changed since that run (this attempt changed no file except this report).
- `pnpm test apps/client/test/page-data-builder.test.tsx packages/builder/test/store apps/client/test/navigation.test.tsx apps/client/test/builder-access.test.ts apps/client/test/device.test.ts`:
  `Test Files 7 passed (7)`, `Tests 33 passed (33)`, 5.19 s. All titles of the brief, verbose run:
  - `packages/builder/test/store/preloaded-draft.test.tsx`: starts ready with a preloaded draft and loads
    nothing on mount (23 ms); starts failed with a preloaded load error and loads nothing on mount (7 ms);
    loads the draft on mount when none was preloaded (10 ms).
  - `apps/client/test/page-data-builder.test.tsx` (file about 4.4 s in all): keeps the previous page visible
    until the builder and its draft are ready (1175 ms, most of it the first transform of the real
    `@erp/builder`; the gates open at once); draws the builder with its draft on first paint, without a
    loading text (95 ms); fetches nothing for a user without the feature or a config grant and still shows
    NotFound (139 ms); fetches nothing for a locked workspace, a signed-out user or the app host (168 ms);
    shows the builder's own error when the draft cannot be loaded (104 ms); shows the error view in the
    content area when the builder chunk cannot be loaded (110 ms); asks for the draft once on a navigation
    (96 ms); waits again for a fresh draft on a second visit and never shows the previous one (340 ms);
    hands the preloaded draft over once under StrictMode (118 ms); shows the builder's loading text as
    pending component only after the router's pending delay (1604 ms, the held case); sends a cold start
    to the sign-in page when the draft call answers UNAUTHENTICATED (111 ms).
- The QNAV2.2 guard and the pending grep: checks 1, 3 and 4 of `plan.json` (titles and no skip/only;
  guard; pending grep) run from the plan text: `check 0 exit=0`, `check 2 exit=0`, `check 3 exit=0`.
- `pnpm bundle:report` gives `shellKb` 297.99 (ceiling 298.25; main 297.79, so +0.20 kB). Run with the
  plan's check minus the apostrophe: `shell 297.99 kB (ceiling 298.25 kB)`, exit 0.
- `pnpm test:e2e e2e/builder-gates.spec.ts … e2e/skeleton.spec.ts` (the full list of the brief, after
  `pg_ctlcluster 16 main start` and `pnpm db:setup`, in the background): `38 passed (8.7m)`, exit 0.
- Every `checks` command except the browser suites run: all pass except the K6 command, which fails on
  its own syntax (above).

## The pattern, for TNAV2S03 and TNAV2S04

- **Where `me` is read.** The loader (`loadBuilderPage` in `apps/client/src/views/builder.tsx`) reads
  `queryClient.getQueryData(meQuery().queryKey)`, the `me` that `authRoute.beforeLoad` has just put in
  the cache. It never fetches `me` to decide. No `me` in the cache (the app host, where `beforeLoad`
  fetches `myTenantsQuery()` only) means load nothing, so no new `isAppHost()` call. A signed-out user
  or a locked workspace never reaches the loader (the redirects of `beforeLoad`).
- **The copied check.** The loader runs `me.features.includes('builder') && canOpenBuilder(me.grants)`,
  the same expression as `BuilderPage`; the page's check line, `NotFound` and the route's `component`
  line are unchanged. A refused user fetches nothing (no chunk, no draft) and the page draws `NotFound`.
- **The holder.** `pageChunk` moved unchanged to `apps/client/src/page-chunk.tsx` (`router.tsx` imports
  it; a page may import it, the router it may not). The builder page uses it instead of `React.lazy`,
  so a page whose chunk the loader has awaited draws at once without suspending. The importer also
  keeps `tenantSource` and `describeError` from the chunk for the loader; `@erp/builder` is reached
  only through the dynamic import.
- **The hand-off.** A module-level one-shot slot (`handed`), never router `loaderData`. Each loader run
  bumps a run counter and empties the slot first; only the latest run fills it, with
  `{ ...tenantSource(api), initial: draft }` or `{ …, initialError: describeError(error) }`. The next
  `BuilderPage` mount reads it in a `useState` initializer (StrictMode's double render reads the same)
  and empties it in an effect; a later mount without a new loader run finds it empty and the builder
  loads itself as before. `DraftSource` got the two optional fields `initial` and `initialError`;
  `useDraftStore` starts `ready` (`stateRef`, `baseRef` set as `adopt` sets them) or `failed` and skips
  its mount load. Sources without them (admin template editor, tenant configuration) are unchanged.
- **`gcTime: 0`** on `builderRoute`: no cached match, so every visit runs the loader and waits for a
  fresh draft; the old draft is never drawn.
- **The pending component.** `pendingComponent: BuilderPending`, the builder's existing loading text
  (`builder:loading`, the same `<p className="text-sm text-muted-foreground">` as the page's `Suspense`
  fallback, which now draws `BuilderPending` too). Router default delays; no `pendingMs`/`pendingMinMs`.
- **Errors.** A chunk that cannot be loaded rejects `BuilderChunk.load()`, so the route's load fails:
  `ErrorView` (`defaultErrorComponent`) in the content area, the shell kept, `refresh-required` raised
  by the holder, a retry on the next visit. A draft load error is handed over and the builder shows its
  own `loadFailed` with one `draftGet`.
- **UNAUTHENTICATED.** The loader catches it and leaves the slot empty; the page mounts, the builder
  loads itself once `Root` listens, the API error event fires and the app goes to `/login`.
- Out of this step, as the brief says: `Builder`'s own `api.me.get()` for its feature list (one more
  `me.get` after the draft load's own; the test asserts no more than these two).

## Existing code (rule 14)

No search: nothing generic. Used installed code only: TanStack Router `loader`, `gcTime`,
`pendingComponent`; TanStack Query's cache; React `use` through TNAV's `pageChunk`. No dependency added.

Deviations: none in the code. This attempt changed nothing in the tree (the work of attempt 1 was
correct); the only failure was the plan's check text.

Skipped: none (no live account needed; the browser suites ran).

UI deferred: none (no new screen; the pending component is the existing loading text).
