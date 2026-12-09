STATUS: DONE

# TFX1S01b: the board's keyboard drags (crm :81 and board :88)

Reproduced crm81: yes
Reproduced 88: yes
Generalises: yes

## Cause and repair, per test

- `e2e/crm.spec.ts:81` (now line 97, "sales: ... the deal moves on the board ..."): the cause is an arrow key sent before dnd-kit's keyboard sensor listens. `KeyboardSensor.attach()` calls `handleStart()` first, so `aria-pressed`, the drag overlay and the "is over <column>" announcement all render in the task of the lifting Space. It adds its `keydown` listener only in a later `setTimeout` task, so an `ArrowRight` that the browser handles before that timer is lost. No observable state follows the listener, so the fault is in the product: a user who presses an arrow right after the lift loses it too. Repair: the board uses `ColumnKeyboardSensor` (`packages/blocks/src/blocks/board/keyboard.ts`). This is dnd-kit's sensor with its listener added at once; it skips the lifting Space by event identity. The unit test `packages/blocks/test/board/keyboard-listen.test.ts` fails on the old sensor. The test file is unchanged.
- `e2e/blocks-board.spec.ts:88` (now line 121, "board: the keyboard lifts a card, moves it to the next column and drops it"): reproduced by lead 0. Part A's timer-hold aid made it fail 3 of 3 on the old code, and the cause is the same lost arrow key: the status stayed at "is over Draft." / "is over Open.". Part A's product repair is its repair: 5 of 5 with the aid, then 20 in a row under load without it. The test file is unchanged. The historical message ("after the drop, the card was not in Open within 5 s"; T02AS11: no `tx.*` line, so the update never reached the server) fits the same lost key: a lost `ArrowRight` drops the card on its own column, and no update is sent. But that exact message did not appear in this step's runs, because today's `dragKey` waits for the announcement and so fails one line earlier. That message on its own therefore stays not reproduced, not verified: e2e/blocks-board.spec.ts:88 historical message "card not in Open within 5 s" (not reproduced, not verified; remaining leads: 3 shared-tenant rows and the 200-card page, 5 overlay position at the drop).

Order established by reading `node_modules/@dnd-kit/core/dist/core.esm.js`, class `KeyboardSensor`: `attach()` runs `this.handleStart()` (which calls `onStart`, so the DndContext sets the active item, announces it and renders the overlay and `aria-pressed`). After that it runs `setTimeout(() => this.listeners.add('keydown', this.handleKeyDown))`. Every page state the test can wait for is therefore set before the listener exists.

## Conditions run (bounds: at most about 25 runs each; crm :81 used 4 conditions, :88 used 2 plus the CI logs; the hold aid serves both)

TFX1S01 ran :88 about 61 times on the old code without a failure (`autobuild/reports/TFX1S01.md`, ":88: NOT reproduced"). None of those conditions were repeated here.

| Test | Condition | Command | Runs | Failures | Message |
|---|---|---|---|---|---|
| crm :81 | TEMPORARY init script holding zero-delay timers back 150 ms, old code, under load | `node autobuild/steps/tfx1-proof.mjs proof crm81-b-hold-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/crm.spec.ts -g "the deal moves on the board" --repeat-each 3` | 3 | 3 | `Expected substring: "is over Qualified"` / `Received string: "Deal-528d7d0f7f is over Lead."` (all three alike) |
| crm :81 | TEMPORARY CDP CPU throttle 4×, old code, under load | `... proof crm81-b-cpu4-old ... --repeat-each 25` (stopped after 2), then `... proof crm81-b-cpu4-old1 ... --repeat-each 1` | 3 | 3 | Test timeout of 30000 ms at the dashboard figure (`crm.spec.ts:35`, `expect(values.first()).not.toHaveText('…')`): the whole test is too slow at 4×. This is a condition no user meets and not the reported failure; recorded and dropped |
| crm :81 | TEMPORARY CDP CPU throttle 2×, old code, under load | `... proof crm81-b-cpu2-old ... -- pnpm test:e2e e2e/crm.spec.ts -g "the deal moves on the board" --repeat-each 10` | 10 | 0 | none |
| crm :81 | full-run order: every file before `crm.spec.ts` plus it, old code, under load (5 background runs) | `... proof crm81-b-order-old --runs 2 --load --assert playwright -- pnpm test:e2e e2e/a11y e2e/admin e2e/blocks-actions.spec.ts ... e2e/connections.spec.ts e2e/crm.spec.ts` | 1 (98 tests) | 0 for crm :81 | crm :81 passed. The run failed only on `e2e/blocks-actions.spec.ts:61` ("Expected length: 1, Received length: 0"), which is out of scope (track TK4); the proof stopped after run 1 |
| crm :81 | CI logs (`gh api`, the 40 latest failed `ci` runs, `.tmp/b01b-ci/`) | `gh run list --status failure --limit 40 ...`, then each e2e job log | 40 runs read | 1 hit | run 48266740058 (`main`, 2026-12-09): `✘ e2e/crm.spec.ts:81`, `Expected substring: "is over Negotiation"`, `Received string: "Deal-36104ce3c9 is over Proposal."`. The arrow key was lost |
| crm :81 | hold aid, repaired code, under load | `... proof crm81-b-hold-new ... --repeat-each 3` | 3 | 0 | `crm81-b-hold-new: 1 runs in a row passed under load ... 3 passed (1.5m)` |
| crm :81 | proof, repaired code, under load | `node autobuild/steps/tfx1-proof.mjs proof crm81-b --runs 1 --load --assert playwright -- pnpm test:e2e e2e/crm.spec.ts -g "the deal moves on the board" --repeat-each 20` | 20 | 0 | `crm81-b: 1 runs in a row passed under load (3 background runs ...) ... 20 passed (6.9m)` |
| :88 | TEMPORARY timer-hold aid (as crm :81), old code, under load | `... proof b88-b-hold-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "the keyboard lifts a card" --repeat-each 3` | 3 | 3 | `Expected substring: "is over Open."` / `Received string: "keys-2dea3ddd90 is over Draft."` (run 2: `"is over Closed."` expected, `"is over Open."` received) |
| :88 | TEMPORARY `page.route` delay on the `records.update` response (lead 4: a refetch answering before the update), old code, under load | `... proof b88-b-slowupdate-old ... --repeat-each 10` | 10 | 0 | none: the card stayed in Open |
| :88 | CI logs (lead 2, the same 40 failed runs) | as above, searched for "the keyboard lifts a card" | 40 runs read | 0 | no failure of :88 in any of them (it passes in the 6 e2e logs that reach it) |
| :88 | hold aid, repaired code, under load | `... proof b88-b-hold-new ... --repeat-each 5` | 5 | 0 | `b88-b-hold-new: 1 runs in a row passed under load ... 5 passed (31.3s)` |
| :88 | proof, repaired code, under load | `node autobuild/steps/tfx1-proof.mjs proof b88-b --runs 1 --load --assert playwright -- pnpm test:e2e e2e/blocks-board.spec.ts -g "the keyboard lifts a card" --repeat-each 20` | 20 | 0 | `b88-b: 1 runs in a row passed under load (1 background runs ...) ... 20 passed (1.5m)` |

Proof summary lines are in `.tmp/tfx1-crm81-b*.log` and `.tmp/tfx1-b88-b*.log`; the failure records are in `.tmp/tfx1-*-b-*.failed`. Every TEMPORARY aid has been removed: `git diff HEAD -- e2e` is empty.

## Done when

- `pnpm verify` exits 0. I ran it on the final tree (`.tmp/tfx1s01b-verify.out`): `Test Files 473 passed | 10 skipped`, `verify: ok`, `exit 0`.
- Table of conditions with proof summary lines, within the bounds: see above.
- 20 in a row under load, crm :81 first: `crm81-b: 1 runs in a row passed under load (3 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/crm.spec.ts -g the deal moves on the board --repeat-each 20 (422 s; 20 passed (6.9m))`, then `b88-b: 1 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test:e2e e2e/blocks-board.spec.ts -g the keyboard lifts a card --repeat-each 20 (94 s; 20 passed (1.5m))`. Both ran on the final product files; those files have not changed since (mtimes 11:52, proofs 11:59 and 12:01).
- Reproduced, so the reproducing condition passes on the repaired code: hold aid, crm :81 3 of 3 (as many runs as it took to fail) and :88 5 of 5. The product repair has its unit test. I checked that it fails on the old code by swapping `keyboard.ts` for a plain `class ColumnKeyboardSensor extends KeyboardSensor {}`: `npx vitest run packages/blocks/test/board/keyboard-listen.test.ts` gave `Tests 2 failed | 2 passed` (`expected [] to deeply equal [ { x: 200, y: +0 } ]`). I then restored the file (byte-identical): `npx vitest run packages/blocks/test/board/` gave `Tests 27 passed (27)`. `component.test.tsx` also asserts that the board uses `ColumnKeyboardSensor` with `columnKeyboardOptions`, and not dnd-kit's `KeyboardSensor`.
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S01b && ... loosen TFX1S01b && ... kept TFX1S01b` gave `owned: every changed file of TFX1S01b is within its paths (6 files)`, `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S01b)` and `kept: every case, title and expect call of e2e/blocks-board.spec.ts, e2e/crm.spec.ts is still there`, exit 0.
- `docs/DECISIONS.md`: two added lines `- TFX1S01b:` at the end. The first names `e2e/crm.spec.ts:81` with its cause and repair. The second names `e2e/blocks-board.spec.ts:88`, the replan's correction of "made to fail on the old code", and the outcome.

## Rule 14

Searched: dnd-kit's own options (`KeyboardSensor` has no option to attach the listener at once; `@dnd-kit/core` is the installed package, MIT). Used: dnd-kit's `KeyboardSensor`, subclassed, with its `attach` replaced (a few lines). No new dependency. Only Playwright's and Node's own API in the temporary aids.

Deviations:
- The repair is in the product and not only in the tests. No page state follows the sensor's listener, so the brief's own rule sends it there. Neither spec file changed.
- `ColumnKeyboardSensor` replaces `attach` on the prototype with `Object.defineProperty`, because dnd-kit's typings mark `attach` as private. It relies on dnd-kit's internal member names (`props`, `listeners`, `windowListeners`, `handleStart`, `handleKeyDown`, `handleCancel`). The unit test's "is needed" case fails if an update of `@dnd-kit/core` changes that behaviour.
- :88 is reported as `Reproduced 88: yes` because it failed through the same lost key (lead 0). Its older 5-second message was not seen in that exact form; that part is recorded above as not reproduced, not verified.
- Other browser test seen failing (out of scope, for the chain session): `e2e/blocks-actions.spec.ts:61` failed once in the full-order run ("Expected length: 1, Received length: 0"), which belongs to track TK4.

Skipped: none (no live check in this step).
