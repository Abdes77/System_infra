STATUS: DONE

TFX1S01a: the first attempt's (TFX1S01) repairs of `e2e/blocks-board.spec.ts:68` and `e2e/builder-page.spec.ts:30` are back in the tree, checked and proven under load (:68 first).

## Done when

### `pnpm verify` exits 0
- Command: `pnpm verify` (full run, output in `.tmp/verify.txt`).
- Result: `Test Files  472 passed | 10 skipped (482)`, `Tests  18991 passed | 19 skipped (19010)`, `verify: ok`, exit 0.

### The three files of the saved diff are in the tree and match the report; the unit test fails on `HEAD`'s `store.ts`
- Restored with `git apply autobuild/failed/TFX1S01.patch`. `git status --short` afterwards showed:
  - ` M e2e/blocks-board.spec.ts`
  - ` M packages/builder/src/store.ts`
  - `?? packages/builder/test/store/` (this holds only `stale-load.test.tsx`)
  - plus ` M autobuild/state.json`, which is the orchestrator's and was already modified before this step.
- The diff, checked against `autobuild/reports/TFX1S01.md`:
  - `e2e/blocks-board.spec.ts`: one hunk, inside the :68 test only. The column count excludes `data-column-id=""` (3 status columns), each option column is checked once, and a wait was added until no column total shows `…`. Old line 74 became lines 74–81; lines 84–87 were added. This is what the report says.
  - The keyboard test (:88) is untouched: `git diff HEAD -- e2e/blocks-board.spec.ts | grep -c "keyboard lifts"` gives `0`.
  - `packages/builder/src/store.ts`: `reload()` adopts a loaded draft only when `!held || loaded.rev >= held.rev` (new lines 138–143), as the report says.
  - `packages/builder/test/store/stale-load.test.tsx`: a new file with two cases (a late load is not adopted; a newer revision from a load is still taken), as the report says.
  - The diff contains nothing else.
- Old code: `git show HEAD:packages/builder/src/store.ts > packages/builder/src/store.ts`, then `pnpm exec vitest run packages/builder/test/store/stale-load.test.tsx`.
  - Result: `× keeps the newer revision a save returned, so the next save is not refused`.
  - Message: `AssertionError: expected +0 to be 1 // Object.is equality` at `stale-load.test.tsx:92:32`.
  - Totals: `Tests  1 failed | 1 passed (2)`.
- Repaired file put back, the same command: `Tests  2 passed (2)`.

### 20 in a row under load, :68 first
- `node autobuild/steps/tfx1-proof.mjs proof b68-a --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`
  - `b68-a: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/blocks-board.spec.ts -g a dragged card --repeat-each 20 (124 s; 20 passed (2.0m))`, exit 0.
- `node autobuild/steps/tfx1-proof.mjs proof builder30-a --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`
  - `builder30-a: 1 runs in a row passed under load (2 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/builder-page.spec.ts -g admin adds a block --repeat-each 20 (202 s; 20 passed (3.3m))`, exit 0.
- Extra check, the same kind of run the gate does: both whole files under load, `--repeat-each 20`, without the keyboard test.
  - Command: `node autobuild/steps/tfx1-proof.mjs proof files-a --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts e2e/builder-page.spec.ts --grep-invert "the keyboard lifts a card" --repeat-each 20`
  - Result: `files-a: 1 runs in a row passed under load (4 background runs …) (618 s; 120 passed (10.2m))`, exit 0.

### Guards
- Command: `node autobuild/steps/tfx1-proof.mjs owned TFX1S01a && node autobuild/steps/tfx1-proof.mjs loosen TFX1S01a && node autobuild/steps/tfx1-proof.mjs kept TFX1S01a`
- Output:
  - `owned: every changed file of TFX1S01a is within its paths (4 files)`
  - `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S01a)`
  - `kept: every case, title and expect call of e2e/blocks-board.spec.ts, e2e/builder-page.spec.ts is still there`
  - exit 0.

## Per test (for TFX1S07 and TFX1S08)

### `e2e/blocks-board.spec.ts:68`, "board: a dragged card is in the new column, also after a reload"

**Reproduction on the old code** (from `autobuild/reports/TFX1S01.md`; not run again here):
- CI on GitHub `main` 41720b0, run 48239331547, job 148082224093.
  - Failure: `Error: expect(locator).toHaveCount(expected) failed … Expected: 3 Received: 4 … 4 × locator resolved to 0 elements, 10 × locator resolved to 4 elements`, at line 74.
  - The test before it was `e2e/blocks-actions.spec.ts:61`.
- Locally on the old code, these passed:
  - `proof b68-old … -g "a dragged card" --repeat-each 20` under load: 20 of 20 passed.
  - The CI order: 1 run passed.
  - CPU throttling at 4×, `--repeat-each 5`: 5 of 5 passed.
- Repro aid (temporary, removed): a `beforeEach` made the board page's `page.goto` return only once `records/list` had answered.
  - Command: `node autobuild/steps/tfx1-proof.mjs proof b68-old-listed --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-actions.spec.ts e2e/blocks-board.spec.ts -g "creates a record|a dragged card"`
  - Result: 1 failure. The message matched CI: `Expected: 3 Received: 4 … 14 × locator resolved to 4 elements`.
  - Control, the same aid without the create-item test first, `--repeat-each 3`: 3 passed.

**Cause:** a test fault. `e2e/blocks-actions.spec.ts:61` creates a gallery item with no status, so the board correctly draws a fourth "No value" column (`data-column-id=""`). `toHaveCount(3)` on all columns passed only if a poll landed before `records/list` answered.

**Event it now waits for:**
- The test counts only the three status columns (`:not([data-column-id=""])`) and requires each option column exactly once. That holds before and after the records arrive.
- Before the drag, it waits until no column total shows `…`. That is the totals' answer, which can move the cards.

**Lines changed:** old line 74 became new lines 74–81; new lines 84–87 were added.

**Product bug:** no.

### `e2e/builder-page.spec.ts:30`, "admin adds a block, moves it to the top, previews the draft; sales sees it after publish"

**Reproduction on the old code** (from `autobuild/reports/TFX1S01.md`; the unit reproduction was run again here, see above):
- These passed on the old code:
  - `proof builder30-old … --repeat-each 20` under load: 20 passed.
  - CPU throttling at 4×, `--repeat-each 10`: 10 passed.
- The suite order failed once:
  - Command: `node autobuild/steps/tfx1-proof.mjs proof builder30-old-order --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-flow.spec.ts e2e/builder-gates.spec.ts e2e/builder-many-roles.spec.ts e2e/builder-page.spec.ts --repeat-each 4`
  - Result: 1 failure in 4 runs.
  - Message: `expect(received).toBe(expected) … Expected: "builder-block-d7f0fa2e09" Received: undefined … Timeout 5000ms exceeded while waiting on the predicate` (line 77).
  - The page snapshot showed the new Text block at the top, its "Text in en" box empty, and no error alert.
- Unit reproduction: `pnpm exec vitest run packages/builder/test/store/stale-load.test.tsx` with `HEAD`'s `store.ts` gives `AssertionError: expected +0 to be 1`. It was reproduced in this step.

**Cause:** a product bug in the builder's draft store.
- React's development StrictMode double mount makes `useDraftStore` load the draft twice.
- When the second answer arrived after the first save, `reload()` adopted the older revision.
- The next save then went out with a stale `expectedRev`, was refused, and its edits (the block's text) were dropped.

**Product repair:** `reload()` in `packages/builder/src/store.ts` adopts a loaded draft only when its `rev` is not lower than the one held (new lines 138–143). The draft's `rev` only grows. New unit test: `packages/builder/test/store/stale-load.test.tsx`.

**Event it now waits for:** no test change was needed. The test already waits for:
- the server state (`expect.poll` on `draftGet`);
- `draft-state` "No unpublished changes" after Publish;
- the sales reload.

**Lines changed in the test:** none. In the product: `store.ts` lines 138–143.

**Product bug:** yes (QFX1.4).

Generalises: yes

Two rules for `e2e/README.md` can come from this:
- Assert on a list or board only after its data has arrived (a row the test made is visible). Count only what the test owns, because other specs leave rows in the shared tenants.
- Browser runs use React's development double mount, so any component that loads on mount must tolerate a late duplicate answer: never adopt an answer older than the state already held.

## Deviations
- None from the brief. The diff was restored as saved; no file beyond the three was changed. `autobuild/state.json` was already modified by the orchestrator.
- The guard counts 4 changed files: the three of this step, plus `autobuild/state.json`.
- No new choice was made, so `docs/DECISIONS.md` gets no `- TFX1S01a:` line. The `- TFX1S01:` lines are already committed.
- Rule 14: nothing searched or used. This step only restored existing work; no package and no copied code.

## Skipped
- None (no live check). The browser reproductions on the old code were not run again, as the brief allows; they are carried over from `autobuild/reports/TFX1S01.md`.

## Notes for the chain session
- `e2e/blocks-board.spec.ts:88` (keyboard) is unchanged and belongs to TFX1S01b.
- TFX1S01 noted these, not looked at here:
  - `e2e/blocks-actions.spec.ts:61` failed once under CPU throttling at 4×.
  - `e2e/blocks-board.spec.ts:149` timed out under 6× throttling.
  - `e2e/builder-many-roles.spec.ts:58` failed in CI on `main` 41a52e0.
- No server was left running.
