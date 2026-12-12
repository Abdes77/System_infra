No changes needed.

Reviewed: git diff 0316e994..a939d01a (page-chunk.tsx, router.tsx, views/builder.tsx, builder store.ts and source.ts, the two new test files, the step report). No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**` are untouched). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no new row.

What I checked:

- **No fetch for a refused, redirected, locked or app-host user.** The loader runs only after `authRoute.beforeLoad`, which redirects a signed-out user to `/login` and a locked workspace to `/billing`, so the loader never runs for them.
  - The loader reads `me` only from the cache. On the app host `hasSession` fetches `myTenantsQuery` and nothing else there queries `me`, so the loader loads nothing.
  - For a user the page refuses, the loader returns before the chunk or the draft is requested.
  - The tests count both the chunk requests and `draftGet` calls for each of these cases.
- **The loader's condition matches `BuilderPage`'s check.** The loader tests `me.features.includes('builder') && canOpenBuilder(me.grants)`, which is the negation of the page's NotFound line. That line, `NotFound`, `canOpenBuilder` and the route's `component` line are unchanged.
  - I also ran the QNAV2.2 guard by hand against the step's base commit, not HEAD: no guarded line was removed and no forbidden name was added. Check 3, which compares with HEAD, exits 0. The pending grep exits 0.
- **The hand-off is one-shot and comes only from the latest loader run.**
  - Every loader run increments `loaderRun` and clears `handed` before it awaits anything. Only the run that is still the latest fills the slot.
  - `BuilderPage` reads the slot in a `useState` initializer, before any early return, and clears it in an effect. Under StrictMode the double render reads the same value, so there is still one `draftGet`.
  - The client has no `router.invalidate` and no route preload, so a `BuilderPage` mount is always preceded by its own loader run (`gcTime: 0`). A run whose navigation was abandoned can leave a draft in the slot, but the next run clears it before it awaits anything.
- **The store change leaves other sources as they were.** `startOf` only takes effect when `initial` or `initialError` is set. It sets `stateRef` and `baseRef` the way `adopt` does. The mount effect skips loading only when one of the two fields is set, and `reload` still loads through the source.
  - Admin sources and the existing builder tests are unchanged and pass.
  - `tenantSource` returns a plain object, so spreading it into `{ ...source, initial }` keeps its methods.
- **UNAUTHENTICATED still ends at `/login`.** The loader leaves the slot empty, the builder loads by itself, and Root's `unauthenticated` listener goes to `/login`. A test covers this from a cold start.
- **The bundle stays within K6.** `builder.tsx` imports `@erp/builder` for its types only; the code is reached only through the dynamic import in `pageChunk`, which moved unchanged.
- **The tests are honest.** They use the real router, shell and `@erp/builder`, and only the module import and the draft call are held. The assertions are real: a `MutationObserver` records every screen state, and the tests count chunk requests, `draftGet` and `me.get`. There are no skipped or focused cases.

Commands run:

- `pnpm verify`: `verify: ok`, exit 0. 789 test files passed and 15 skipped; 30752 tests passed.
- The step's focused `pnpm test …` command: 7 files, 33 tests passed.
- Checks 1, 3 and 4 of `plan.json` (titles and no skip, the QNAV2.2 guard, the pending grep): all exit 0.
- Check 5, the bundle size: `shell 297.99 kB (ceiling 298.25 kB)`, exit 0.
- I did not run the browser suites again because I changed no code. The builder reported `38 passed`.
