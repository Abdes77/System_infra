STATUS: DONE

# TFX1S01c: builder-page :30, the draft store's second bug (an edit right after a save undid it)

## For TFX1S07 and TFX1S08

- **Cause:** `useDraftStore` updated `baseRef` (the page bodies an edit starts from) only at the next render, while a save's answer at once dropped the saved page from `workingRef`. An edit that came in between, such as a "Move up" click the browser delivered before React rendered, started from the page as it was before the save and silently undid it.
- **Repair:** `adopt` now sets `baseRef` in the same step as `stateRef`. The base is `pageBodies(liveObjects(next))`. The render-time update is removed, and `liveObjects` caches per state in a `WeakMap`.
- **Product bug:** yes.
- **Unit reproduction:** `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx` with `HEAD`'s `store.ts` fails with `AssertionError: expected { en: 'Hello two' } to deeply equal { en: 'Hello one two' }`. With the fixed file both cases pass.
- **Proof summary line:** `builder30-c: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/builder-page.spec.ts -g admin adds a block --repeat-each 20 (207 s; 20 passed (3.3m))`
- **Rule wording:** A store that both renders state and reads refs in event handlers updates each ref together with the state it derives from (in the same function that sets that state), never during a render.

Generalises: yes

## Done when

1. **`pnpm verify` exits 0.**
   - Ran `pnpm verify > .tmp/verify-TFX1S01c.log`, which exited 0.
   - Tail of the log: `Test Files  474 passed | 10 skipped (484)`, `Tests  18997 passed | 19 skipped (19016)`, `verify: ok`.

2. **The two files of the patch are in the tree, and nothing else of it.**
   - `git apply --stat autobuild/failed/TFX1S01a.review3.patch` lists exactly two files:
     - `packages/builder/src/store.ts | 32 +++++--`
     - `.../builder/test/store/edit-after-save.test.tsx | 86 +++`
     - The total is `2 files changed, 109 insertions(+), 9 deletions(-)`.
   - I applied it with `git apply autobuild/failed/TFX1S01a.review3.patch`.
   - `git status --short` then shows only those two plus `autobuild/state.json`, which is the orchestrator's file.
   - `grep -c '^- TFX1S01a:' docs/DECISIONS.md` gives `1`, so the DECISIONS line was not added again.

3. **The unit test fails on the old code and passes on the fixed code.**
   - With `HEAD`'s file (`cp packages/builder/src/store.ts .tmp/store.fixed.ts && git show HEAD:packages/builder/src/store.ts > packages/builder/src/store.ts`), I ran `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx`:
     - `× starts from what the save returned, before React renders it`
     - `AssertionError: expected { en: 'Hello two' } to deeply equal { en: 'Hello one two' }`
     - `Tests  1 failed | 1 passed (2)`
   - I restored the fixed file (`cp .tmp/store.fixed.ts packages/builder/src/store.ts`) and ran `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx packages/builder/test/store/stale-load.test.tsx`:
     - `Test Files  2 passed (2)`, `Tests  4 passed (4)`.

4. **20 in a row under load.**
   - Ran `pg_ctlcluster 16 main start`, then `node autobuild/steps/tfx1-proof.mjs proof builder30-c --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20` in the background, with output in `.tmp/builder30-c.console`.
   - It exited 0. The summary line is the one under "For TFX1S07 and TFX1S08" above.

5. **The guards pass.**
   - Ran `node autobuild/steps/tfx1-proof.mjs owned TFX1S01c && ... loosen TFX1S01c && ... kept TFX1S01c`, which exited 0:
     - `owned: every changed file of TFX1S01c is within its paths (3 files)`
     - `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S01c)`
     - `kept: every case, title and expect call of e2e/builder-page.spec.ts, packages/builder/test/store/stale-load.test.tsx, packages/builder/test/store/edit-after-save.test.tsx is still there`

## The fix, checked against the review's explanation

These are the changed lines in `packages/builder/src/store.ts`:

- **`liveCache` and `liveObjects` (lines 80–96):**
  - `liveCache` is `new WeakMap<DraftState, LiveObject[]>()`.
  - `liveObjects` returns the cached array for a state it has already seen. So `adopt` and the render's `useMemo` get the same objects for the same state.
- **`pageBodies(live)` (lines 98–103):** gives the page id → body map that the render used to build.
- **`adopt` (lines 129–137):** sets `stateRef.current = next; baseRef.current = pageBodies(liveObjects(next)); setState(next);`.
- **The render-time `baseRef.current = useMemo(...)` is removed.**

What I checked:

- **Only `adopt` writes `baseRef`.** `grep -n baseRef packages/builder/src` shows the declaration (116), the one write in `adopt` (135) and the one read in `editPage` (267).
- **A render cannot put an old base back.** No render writes the ref any more, including the render of a more urgent update that skips this state.
- **Every path that changes the draft goes through `adopt`:** `reload`, a `flush` save, a `flush` refusal (which reloads), `applyOps` and `discard`. So no path reads a stale base.
- **Edits still waiting start from the working copy.** `editPage` reads `workingRef` first, and the second unit case proves it.
- I found no fault in the fix.

## Rule 14

Nothing generic was written: the fix uses only React's own API. No package or file was searched for or copied, no dependency was added, and no `THIRD_PARTY.md` row is needed.

## For the chain session (out of scope, named only)

- `apps/admin/src/routes/templates/source.ts` can label a late template load with the current `rev`. This is the late-load label TFX1S01a's review noted; it is not a regression.
- No other browser test was run in this step beyond the :30 proof, so no other failure is known.

Deviations: none.

Skipped: none. No live check applies to this step.
