STATUS: DONE

TNAV2S02: the `/builder` route loader loads the builder chunk and a fresh draft after `beforeLoad`, only for a user the page lets in.

The earlier attempt's patch (`autobuild/failed/TNAV2S02.patch`) applied cleanly with `git apply`. I checked it against the brief and every check passed, so nothing needed repair. Its five `- TNAV2S02:` lines were already in `docs/DECISIONS.md`. I did not add them again.

## Done when

- **`pnpm verify` exits 0.** It ran in the background and ended `verify: ok`, `EXIT 0`, with 789 test files passed and 15 skipped (30752 tests passed, 25 skipped; the vitest part took 583.85 s).
- **The `pnpm test …` command passes with the titles.** I ran it through check 2 of `plan.json` (`pnpm test apps/client/test/page-data-builder.test.tsx packages/builder/test/store/preloaded-draft.test.tsx packages/builder/test/store apps/client/test/navigation.test.tsx apps/client/test/builder-access.test.ts apps/client/test/device.test.ts`). Result: 7 test files passed, 33 tests passed, 5.09 s.
  - The verbose run shows all 11 titles of `page-data-builder.test.tsx` and the 3 titles of `preloaded-draft.test.tsx` passing. The two files together take 4.23 s.
  - The two slow cases are slow on purpose: "keeps the previous page visible…" takes 1146 ms (it includes the first import), and the pending-delay case takes 1597 ms because it holds the draft past 1000 ms. Every other case takes 45 to 332 ms.
  - The title check (check 1 of `plan.json`) exits 0, which also confirms there are no skipped or focused cases.
- **The QNAV2.2 guard and the pending grep exit 0.** I ran checks 3 and 4 of `plan.json`: both exit 0.
- **`pnpm bundle:report` keeps `shellKb` at most 298.25.** Check 5 prints `shell 297.99 kB (ceiling 298.25 kB)` and exits 0.
- **The browser suites pass.** `pnpm test:e2e e2e/builder-gates.spec.ts … e2e/skeleton.spec.ts` (all 15 files, after `pg_ctlcluster 16 main start` and `pnpm db:setup`) gave `38 passed (8.8m)`, `EXIT 0`. Playwright stopped its own servers and none was left running.
- **Every `checks` command of the step.** All six commands in `autobuild/plan.json`, the browser one included, ran and exited 0.

## The pattern, for TNAV2S03 and TNAV2S04

1. **Where `me` is read.** The loader (`loadBuilderPage` in `apps/client/src/views/builder.tsx`) reads `queryClient.getQueryData(meQuery().queryKey)` only. It never fetches `me` to decide.
   - The `beforeLoad` of `authRoute` has already filled the cache, or redirected a signed-out user to `/login` or a locked workspace to `/billing`. When the router redirects in `beforeLoad`, the loader does not run.
   - On the app host, `beforeLoad` fetches only `myTenantsQuery`, so `me` is not in the cache and the loader loads nothing. No new `isAppHost()` call was needed.
2. **The copied check.** The loader uses the same condition as the page, `me.features.includes('builder') && canOpenBuilder(me.grants)`. The page's own check line, `NotFound`, `canOpenBuilder` and the route's `component` line are unchanged, so a refused user fetches nothing and still sees `NotFound`.
3. **The holder.** `pageChunk` moved unchanged to `apps/client/src/page-chunk.tsx`, and `router.tsx` imports it from there.
   - The page wraps `import('@erp/builder')` in `pageChunk` (`BuilderChunk`) instead of `React.lazy`, which suspends on its first render even when the module is loaded.
   - The importer also keeps `tenantSource` and `describeError` for the loader.
   - `@erp/builder` is reached only through the dynamic import; `builder.tsx` imports only its types.
4. **The hand-off.** It is a one-shot module slot, never router `loaderData`.
   - Each loader run increments `loaderRun` and empties `handed` first. It then awaits `BuilderChunk.load()` and `tenantSource(api).load()`.
   - It stores `{...source, initial}` or `{...source, initialError: describeError(e)}`, and only when it is still the latest run.
   - `BuilderPage` takes the slot in a `useState` initializer and clears it in an effect. Under StrictMode the second render reads the same value, so there is one `draftGet`.
   - It passes the slot to `<BuilderChunk source={…}>`. `DraftSource` gained `initial?` and `initialError?`, and with either one `useDraftStore` starts `ready` or `failed` and its mount effect loads nothing. Sources without them (the admin template editor, tenant configuration) behave as before.
5. **`gcTime: 0`.** It is set on `builderRoute`, so every visit runs the loader again and waits for a fresh draft. The test "waits again for a fresh draft on a second visit and never shows the previous one" proves the earlier draft is never drawn.
6. **The pending component.** `pendingComponent: BuilderPending` is the builder's existing loading text (`builder:loading`, `<p className="text-sm text-muted-foreground">`). The page's `Suspense` fallback draws the same component. No `pendingMs` or `pendingMinMs` is set, so the router's default 1000 ms delay applies.
7. **Errors.**
   - A chunk that cannot be loaded makes `pageChunk.load` reject (raising `refresh-required` when it is a chunk-load error). The route's load then fails and `ErrorView` shows in the content area with the shell kept; the next visit retries.
   - A draft load error other than UNAUTHENTICATED becomes `initialError`, which shows the builder's own `loadFailed` with no loading text and one `draftGet`.
8. **UNAUTHENTICATED.** The slot stays empty. The builder loads itself after `Root` listens, gets UNAUTHENTICATED, and the app goes to `/login` (tested from a cold start).

**Out of this step:** `Builder`'s own `api.me.get()` for its feature list (`packages/builder/src/Builder.tsx`) is still there, so a navigation calls `me.get` twice: once from the draft load and once from that feature list. This is the same as today, and the test "asks for the draft once on a navigation" asserts it.

## Existing code (rule 14)

I searched only the installed code the brief names: TanStack Router's `loader`, `gcTime` and `pendingComponent`, TanStack Query's cache, React's `use`, and TNAV's `pageChunk`. I added no package and copied nothing.

Deviations: none. The code is the earlier attempt's, applied unchanged.

Skipped: none. No live check is involved.

UI deferred: none. No new screen; the pending view reuses the builder's existing loading text.
