# Review of TFX1S01a

Reviewed the diff `95842515..fdd377df`: `e2e/blocks-board.spec.ts` (the :68 test only), `packages/builder/src/store.ts` (`reload`), the new `packages/builder/test/store/stale-load.test.tsx`, and the builder's report.

## Problems found

### 1. A second product bug still made `e2e/builder-page.spec.ts:30` fail (serious: edits were lost with no error shown)

**How it showed:** I ran the 20-run proof under load under a new name.
- Command: `node autobuild/steps/tfx1-proof.mjs proof builder30-review3 --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`
- Result: `FAILED … run 1 of 1: exit code 1`, with 19 passed and 1 failed (repeat 13).
- The failure matched the first attempt's: `Expected: "builder-block-543c801bfc" Received: undefined … Timeout 5000ms exceeded while waiting on the predicate` at line 77.
- The error context showed the same state: the new Text block at the top, its "Text in en" box empty, "Unpublished changes", and no error alert.

So the `rev` guard in `reload` repaired one cause, but not the only one.

**Cause:** `useDraftStore` keeps two copies of each page:
- `workingRef` holds the unsent edits.
- `baseRef` holds the page bodies an edit starts from.

When a flush's save answers, the saved page is removed from `workingRef` and the new state is adopted. But `baseRef` was only updated during a render, and React renders the adopted state later. An edit made in between, such as a "Move up" click the browser delivered first, found no working entry. It started from the page as it was before that save, then saved the result, which undid the save (here, the block's text). The save itself succeeded, so no error showed.

**Fix:** in `packages/builder/src/store.ts`:
- `adopt` now sets `baseRef` together with `stateRef`, using a new `pageBodies(liveObjects(next))` helper.
- The update at render time is removed. A render of a more urgent update can skip the pending state update and would put the old base back.
- `liveObjects` caches its result per state in a `WeakMap`, so `adopt` and the render do not compute it twice.

**Test:** new `packages/builder/test/store/edit-after-save.test.tsx`.
- Case 1: an edit made after a save answered and before React rendered keeps the saved edit.
  - On the committed `store.ts` it fails with `expected { en: 'Hello two' } to deeply equal { en: 'Hello one two' }`.
  - With the fix it passes.
- Case 2: an edit still starts from an unsent edit while one waits.

**Proof after the fix:**
- Command: `node autobuild/steps/tfx1-proof.mjs proof builder30-review3b --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`
- Result: `1 runs in a row passed under load … (280 s; 20 passed (4.5m))`.

**Record:** one `- TFX1S01a:` line at the end of `docs/DECISIONS.md`.

**For TFX1S07 and TFX1S08:**
- Product bug: yes.
- Generalises: yes. A store that both renders and reads refs must update each ref together with the state it is derived from, not during a render. Otherwise an input event can arrive between the state update and the render.

## Checked, no change needed

- **The restored diff:**
  - It is exactly `autobuild/failed/TFX1S01.patch`: every added and removed line is identical.
  - Its three files match `autobuild/reports/TFX1S01.md`.
  - The keyboard test (:88) is unchanged.
- **Unit reproduction:**
  - On `95842515`'s `store.ts`, `pnpm exec vitest run packages/builder/test/store/stale-load.test.tsx` fails with `AssertionError: expected +0 to be 1` at line 92 (1 failed, 1 passed).
  - With the repaired file it gives 2 passed.
- **The `rev` guard:**
  - `draft_rev` only grows. Every write, discard, publish, rollback and conversion in `packages/config/src/server/tenant-store.ts` and `convert.ts` adds one, and nothing resets it. So `loaded.rev >= held.rev` never refuses a newer draft. An equal `rev` is the same draft.
  - The admin template source (`apps/admin/src/routes/templates/source.ts`) reads its client-side `rev` counter after its load awaits, so the guard cannot block a template load either.
  - That source can label a late template load with the current `rev`. This is not a regression and is outside this step's paths, so I left it unchanged.
- **The waits in board :68:** all are real events.
  - Counting `:not([data-column-id=""])` plus each option column once holds both before and after the records arrive.
  - The totals render `…` from the first render (`sums === 'pending'` until `useTotals` succeeds), so "no total shows `…`", after a total is visible, is the totals' answer and not a delay.
  - No fixed wait, timeout, retry or skip was added (the `loosen` guard agrees).
- **Tests are honest:** `stale-load.test.tsx` exercises the real store against the in-memory source and fails on the old code.
- **Security and scope:** no tenant, sign-in or permission code changed. No dependency was added and nothing was copied (no `THIRD_PARTY.md` row is needed). No frozen contract file was changed.

## Commands run at the end

- `pnpm verify`: `Test Files 473 passed | 10 skipped (483)`, `Tests 18993 passed | 19 skipped`, `verify: ok`, exit 0.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01a && … loosen TFX1S01a && … kept TFX1S01a`: all three ok, exit 0. `owned` counts 4 files: `autobuild/state.json`, `docs/DECISIONS.md`, `store.ts` and the new test.
- The board :68 proof was not run again in this review. Two earlier review tries ran it on the same test code: `b68-review` and `b68-review2`, both 20 passed under load. This review's fix touches only the builder store.
- No server was left running.
