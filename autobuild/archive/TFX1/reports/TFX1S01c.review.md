No changes needed.

What I checked:

- **The patch and the tree match.** `git apply --stat autobuild/failed/TFX1S01a.review3.patch` lists exactly two files: `packages/builder/src/store.ts` and `packages/builder/test/store/edit-after-save.test.tsx`. The step's diff (660799b..a652cdd) under `packages/` is the same as that patch byte for byte (`diff` gave no output). Apart from those two files, the step changed only its own report and `autobuild/state.json`, which belongs to the orchestrator. It did not add the `- TFX1S01a:` DECISIONS line again.
- **The bug reproduces on the base.** I copied the fixed `store.ts` to `.tmp/store.review.ts` and put back `git show 660799b:packages/builder/src/store.ts`. Then `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx` gave:
  - `× starts from what the save returned, before React renders it`
  - `AssertionError: expected { en: 'Hello two' } to deeply equal { en: 'Hello one two' }`
  - `Tests  1 failed | 1 passed (2)`
- **The fix passes.** With the fixed file restored (`git diff -- packages/builder` is empty), `pnpm exec vitest run packages/builder/test/store/edit-after-save.test.tsx packages/builder/test/store/stale-load.test.tsx` gave `Test Files  2 passed (2)`, `Tests  4 passed (4)`.
- **The fix itself:**
  - `baseRef` has one writer, `adopt` (store.ts:135), and one reader, `editPage` (store.ts:267).
  - `stateRef` is set only in `adopt` (store.ts:130), together with `baseRef`.
  - Every path that changes the state goes through `adopt`: `reload` (with the rev guard), a flush save, a flush refusal's reload, `applyOps` (success and refusal), and `discard`.
  - No render writes either ref, so a skipped or more urgent render cannot bring back an old base.
  - In the flush, `adopt` and the removal of the saved page from `workingRef` happen in one synchronous run, with no `await` between them. So no edit can see the working copy removed before the base has moved.
  - The `liveObjects` WeakMap cache is keyed by the state object, which is never mutated. It gives the render's `useMemo` and `adopt` the same objects, and it does not keep old states alive.
  - Edits that are still waiting start from `workingRef`. The second unit case covers this.
- **The tests are honest.** The first case fails on the old code and asserts the stored body, the rendered page, `rev`, `error` and `dirty`. The second case is a regression guard for edits that are still waiting. Neither case mocks the store: both use the shared `memorySource`.
- **20 in a row under load, under a new proof name.** `node autobuild/steps/tfx1-proof.mjs proof builder30-c-review --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20` exited 0 with: `builder30-c-review: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/builder-page.spec.ts -g admin adds a block --repeat-each 20 (212 s; 20 passed (3.4m))`.
- **Guards.** `node autobuild/steps/tfx1-proof.mjs owned TFX1S01c && … loosen TFX1S01c && … kept TFX1S01c` exited 0.
- **`pnpm verify`** exited 0: `Tests  18997 passed | 19 skipped (19016)`, `verify: ok`.
- **The report** has the reproduction, the cause, the repair with its lines, "Product bug: yes", the proof's summary line, the rule wording and `Generalises: yes`.
- **Security.** The change is client-side state handling only. It touches no tenant boundary, sign-in, permissions or input handling.
- **Licences and frozen contracts.** Nothing was copied, so `THIRD_PARTY.md` needs no row. No dependency was added. The step changed no frozen contract file.
