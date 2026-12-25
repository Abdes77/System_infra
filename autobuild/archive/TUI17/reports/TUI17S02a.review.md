# TUI17S02a: review

## Found and changed

1. **Medium: `onRuntimeCacheCleared` lost a listener that was given twice.** The listeners were a set of functions. When two users of one shared function registered it and one left, the other's was gone too, so what it holds (typed text) would have survived a sign-out. Now each call has its own entry (`packages/runtime/src/data/cache.ts`).
2. **Low: a listener that takes itself back and registers anew made `clearRuntimeCache()` loop without end.** It now runs over a copy, and still skips one taken back during the run. Tests for 1 and 2 are in `packages/runtime/test/data/cache-cleared.test.tsx`.
3. **Medium (test helper): `mountBlock` was more lenient than a page, so a later block test could pass on a block that fails.** In `packages/runtime/test/mount-block.tsx`:
   - A block that sets a variable the page does not have is now ignored with a warning, as `OpenPageProvider` does. `setVars()` throws for a variable that is not in `vars`.
   - Setting an equal value no longer makes a new scope, and `setVariable` stays the same function. Before, a block that sets a variable in an effect could loop in the test and not on a page.
   - `now` is the time the action runs, not the time the scope was made. This one has no test of its own.
   - A type for which `access` allows none of the four actions is left out, as `resolveConfig` does.

   Tests for the other three are in `packages/runtime/test/mount-block.test.tsx`; for the equal value it checks that the variables object stays the same.

One line added to `docs/DECISIONS.md`.

## Checked, no change needed

- `keyedType`: missing type, hidden field, missing required key; the required keys are those of the brief. `field(key)` answers only the keys named in `required` or `optional` (recorded in `docs/DECISIONS.md`): a block that forgets to name a key sees it as absent.
- `clearClient` is unchanged, and a new `permissionsVersion` does not call the listeners.
- No frozen contract file changed, no file copied, no dependency added, no secret in the diff.

## Known limits of `mountBlock`

- It does not drop defaults, show-when conditions or rules that read a hidden field, as `resolveConfig` does. Of the template's record types only the quote has any.
- A condition on a hidden field is not turned into `opaque` by itself; the test passes `{ allow: true, opaque: true }`.

## Proof

- `pnpm test packages/blocks/test/inbox/keyed-type.test.ts packages/runtime/test/data packages/runtime/test/mount-block.test.tsx`: 15 files, 124 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run, as the brief says (the next full run is in S02b).
