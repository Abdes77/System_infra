STATUS: BLOCKED

TFX1S01: board and builder-page browser tests made deterministic.

Repaired:
- `e2e/blocks-board.spec.ts:68`: a test fault.
- `e2e/builder-page.spec.ts:30`: a product bug in the builder's draft store.

Blocked on one item. "Each test was made to fail on the old code" does not hold for `e2e/blocks-board.spec.ts:88`. Its reported failure ("after the drop, the card was not in Open within 5 s") did not show in about 61 runs on the old code, under load, under CPU throttling and in the CI file order. So no cause could be named, and that test is unchanged. Everything else in "Done when" holds.

## Done when

### `pnpm verify` exits 0
- Command: `pnpm verify` (full run, about 9 minutes, output in `.tmp/verify.txt`).
- Result: `Test Files 472 passed | 10 skipped (482)`, `Tests 18991 passed | 19 skipped`, `verify: ok`, exit 0.

### Each test was made to fail on the old code

**`e2e/blocks-board.spec.ts:68`: reproduced.**
- CI evidence: GitHub `main` 41720b0, run 48239331547, job 148082224093. The log was fetched with `gh api`.
  - Failure: `Error: expect(locator).toHaveCount(expected) failed … Expected: 3 Received: 4 … 4 × locator resolved to 0 elements, 10 × locator resolved to 4 elements`, at line 74.
  - The test before it in that run was `e2e/blocks-actions.spec.ts:61`.
- Local, old code, under load, 20 runs:
  - Command: `node autobuild/steps/tfx1-proof.mjs proof b68-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "a dragged card" --repeat-each 20`
  - Result: 20 of 20 passed, no failure.
- Old code, CI order (`e2e/blocks-actions.spec.ts e2e/blocks-board.spec.ts -g "creates a record|a dragged card"`): 1 run, passed.
- The same, with a temporary `Emulation.setCPUThrottlingRate {rate: 4}` beforeEach and `--repeat-each 5`: :68 passed 5 of 5.
- Repro aid that showed it (temporary, now removed): a `beforeEach` made the board page's `page.goto` return only once `records/list` had answered.
  - This puts the first poll after the list has arrived, as in the CI run.
  - Command: `node autobuild/steps/tfx1-proof.mjs proof b68-old-listed --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-actions.spec.ts e2e/blocks-board.spec.ts -g "creates a record|a dragged card"`
  - Result: 1 run, 1 failure. The message matched CI: `Expected: 3 Received: 4 … 14 × locator resolved to 4 elements`.
  - Control, same aid without the create-item test first: `--repeat-each 3`, 3 passed.

**`e2e/builder-page.spec.ts:30`: reproduced.**
- Old code, plain, under load:
  - Command: `node autobuild/steps/tfx1-proof.mjs proof builder30-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-page.spec.ts -g "admin adds a block" --repeat-each 20`
  - Result: 20 passed.
- With the CPU throttle (4×) and `--repeat-each 10`: 10 passed.
- Old code, suite order, under load:
  - Command: `node autobuild/steps/tfx1-proof.mjs proof builder30-old-order --runs 1 --load --assert playwright -- pnpm test:e2e e2e/builder-flow.spec.ts e2e/builder-gates.spec.ts e2e/builder-many-roles.spec.ts e2e/builder-page.spec.ts --repeat-each 4`
  - Result: 1 failure in 4 runs of the test. The message was `expect(received).toBe(expected) … Expected: "builder-block-d7f0fa2e09" Received: undefined … Timeout 5000ms exceeded while waiting on the predicate` (line 77).
  - The error context's page snapshot showed:
    - the new Text block at the top (`Move up` disabled);
    - its "Text in en" box empty, so the typed text was lost on screen as well;
    - no error alert.
- Unit reproduction on the old code: `pnpm exec vitest run packages/builder/test/store/stale-load.test.tsx` with `HEAD`'s `store.ts`.
  - Result: `× keeps the newer revision a save returned…`, `AssertionError: expected +0 to be 1`.
  - With the revision check removed, the next assertion shows the lost save: `expected 'stale rev' to be null`.

**`e2e/blocks-board.spec.ts:88`: NOT reproduced.** All runs below are on the old code:
- `proof b88-old`, `-g "the keyboard lifts a card" --repeat-each 20`, under load: 20 passed.
- `proof b88-old-order`, actions:61 + :88, `--repeat-each 10`, under load: 20 passed.
- `proof b88-old-cpu4`, the same with CPU throttling at 4×: 20 passed.
- `proof b88-old-files-cpu6`, both whole files, CPU throttling at 6×, `--repeat-each 8`, under load: :88 failed once. It failed at line 96 (`card … in draft … toBeVisible`, 5 s), which means the page load was too slow under 6× throttling. That is not the reported drop failure.
- `proof b88-old-files`, both whole files, `--repeat-each 12`, under load: 108 passed.
- The CI order up to the board (`e2e/a11y e2e/admin e2e/blocks-actions.spec.ts e2e/blocks-board.spec.ts`): 67 passed.

### 20 in a row under load after the repair, :68 first (`.tmp/tfx1-<name>.log`)
- `b68: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/blocks-board.spec.ts -g a dragged card --repeat-each 20 (121 s; 20 passed (1.9m))`
- `b88: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/blocks-board.spec.ts -g the keyboard lifts a card --repeat-each 20 (92 s; 20 passed (1.4m))`. :88 is unchanged, so this does not prove a repair.
- `builder30: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/builder-page.spec.ts -g admin adds a block --repeat-each 20 (196 s; 20 passed (3.1m))`
- Extra check: the :68 repair with the repro aid put back, after actions:61, `--repeat-each 3` under load (`b68-new-listed`): 6 passed. The aid was then removed.

### Guards
- Command: `node autobuild/steps/tfx1-proof.mjs owned TFX1S01 && … loosen TFX1S01 && … kept TFX1S01`
- Output: `owned: every changed file of TFX1S01 is within its paths (5 files)`, `loosen: no added line waits a fixed time…`, `kept: every case, title and expect call … is still there`, exit 0.

## Per test (for TFX1S08)

**`e2e/blocks-board.spec.ts:68`**
- Reproduction: see above.
- Cause: a test fault, not timing in the drag.
  - `e2e/blocks-actions.spec.ts:61` creates a gallery item without a status, so the board correctly adds a fourth "No value" column (`data-column-id=""`).
  - `toHaveCount(3)` on all columns passed only when a poll happened to land after the lazy block had drawn its option columns and before `records/list` answered. When the first poll came after the list (as in CI), the test saw 4 columns for 5 s.
- Event it now waits for:
  - The status columns are counted (`:not([data-column-id=""])`, 3), and each option column is checked once. That holds before and after the records arrive.
  - Before the drag, it waits until no column total shows `…`. That is the totals' answer, the layout change the sibling keyboard test documents.
- Lines changed: old line 74 became new lines 74–81; new lines 84–87 were added.
- Product bug: no.

**`e2e/blocks-board.spec.ts:88`**
- Reproduction: none (see above).
- Cause: not found.
  - Ruled out by reading the code: dnd-kit computes the drop target (`over`) before the announcement, and the drop uses that same `over`, so the announced column is the one dropped on. The sign-in code is written before the 200 answer (better-auth's `runInBackgroundOrAwait` awaits it: no background tasks are configured), so `codeFor` is not a cause.
- Event it now waits for: unchanged.
- Lines changed: none.
- Product bug: unknown.

**`e2e/builder-page.spec.ts:30`**
- Reproduction: see above.
- Cause: a product bug in the builder.
  - In development, React's StrictMode double mount makes `useDraftStore` load the draft twice. The request log of the instrumented runs shows two `draftGet` calls per page load.
  - When the second answer arrived after the first `draftApply`, `reload()` adopted the older revision.
  - The next save was then sent with a stale `expectedRev`, refused, and `dropEdits()` discarded it, which held the block's text.
  - The later "Move up" saves succeeded and cleared the error. That matches the snapshot.
- Repair:
  - `reload()` in `packages/builder/src/store.ts` adopts a loaded draft only when its `rev` is not lower than the one held (new lines 138–143). The draft's `rev` only grows.
  - Unit test: `packages/builder/test/store/stale-load.test.tsx`. Case 1 fails on the old code; case 2 shows a newer `rev` from a load is still taken.
- Event it now waits for: no test change was needed. The test already waits for the server state (`expect.poll` on `draftGet`), for `draft-state` "No unpublished changes" after Publish (which comes only after the publish answered and the reload), and for the sales reload after that.
- Lines changed in the test: none.
- Product bug: yes (QFX1.4).

Generalises: yes. Two rules can come from this:
- Assert on a list or board only after its data has arrived (a row the test made is visible), and count only what the test owns, because other specs leave rows in the shared tenants.
- Browser runs use React's development double mount, so any component that loads on mount must tolerate a late duplicate answer.

## Deviations
- The :68 column assertion now counts the three status columns instead of all columns. This corrects a wrong assertion (rule 4); it does not loosen it. Every option column is still required exactly once. The wording is the same as `main`'s T01A repair (0d4dbd3), so the later merge stays clean. Recorded in `docs/DECISIONS.md`.
- Rule 14: no package or copied code. Only Playwright's API (`waitForResponse`, `route.fetch`, CDP session) and Node's were used, in temporary repro aids. All of them have been removed (`grep -c TEMPORARY e2e/*.ts` finds none).

## Skipped
- None (no live check).

## Notes for the chain session
- `e2e/blocks-actions.spec.ts:61` (track TK4's) failed once under CPU throttling ×4: `records.list` gave `Received length: 0` right after the list showed the new row.
- `e2e/blocks-board.spec.ts:149` (wide board) reached the 30 s test timeout 4 times under CPU throttling ×6. That is probably a throttling artifact; not looked into.
- `e2e/builder-many-roles.spec.ts:58` failed in CI on `main` 41a52e0.
- `main` has already changed :68 and :88 (T01A, 0d4dbd3). Its :88 change adds a poll on the overlay position before the drop. It was not adopted here because its cause was not confirmed.
