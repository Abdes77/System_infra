# TFX1S01b review

No changes needed.

The review covered the step's diff (`git diff 2d5eb03f..141efef3`). Its own work is `packages/blocks/src/blocks/board/keyboard.ts` (new), `Component.tsx` (now uses `ColumnKeyboardSensor`), `packages/blocks/test/board/keyboard-listen.test.ts` (new), `component.test.tsx` (+5 lines), the two `- TFX1S01b:` lines in `docs/DECISIONS.md` and the report. The `autobuild/` plan and brief files in that range come from the orchestrator's replan commit and are not this step's work. No frozen contract file changed.

What I checked:

- **Cause.** I read dnd-kit 6.3.1's `KeyboardSensor` (`core.esm.js`). `attach()` calls `handleStart()` first and only then adds `keydown` in a `setTimeout`. `instantiateSensor` runs synchronously inside the React `onKeyDown` of the lift. `props.event` is `event.nativeEvent`. The builder's `.tmp/b01b-probe.log` shows `aria-pressed` and "is over Draft." before "listener keydown added". So no page state follows the listener, and putting the repair in the product is the right call under the brief.
- **Repair correctness.** The listener is added during the lift's dispatch. That happens at React's root, before the event reaches `document`, so the lift event does reach the new listener. Skipping it by identity (`event !== lift`) is therefore needed, and it is correct because both are the same native object. `detach()` removes the wrapper closure, because `Listeners` stores the tuple it added. The static `activators` are inherited by `extends`. The class has no own fields that would run after `super()`. Start keys are only `Space`, so `Enter` cannot be both start and end.
  - One theoretical point, not a bug: a key handled before `collisionRect` is measured would set `referenceCoordinates` to (0,0). The probe shows the drag state renders in the lift's own task, and dnd-kit's old timer had the same exposure. No change.
- **Unit tests are honest.** `keyboard-listen.test.ts` drives the real sensor with fake timers. "moves the card on an arrow key pressed right after the lift" fails on dnd-kit's sensor. "does not drop on the lifting Space" fails if the identity skip is removed. "is needed" pins the upstream behaviour. `component.test.tsx` asserts the board wires `ColumnKeyboardSensor` with `columnKeyboardOptions`. `npx vitest run packages/blocks/test/board/` gave 27 passed.
- **Reproduction redone (reviewer's duty).** I backed up the repaired files to `.tmp/b01b-review/` and put back the base `Component.tsx`. I inserted the builder's TEMPORARY timer-hold aid (`.tmp/b01b-aid.ts`) into `e2e/crm.spec.ts` and ran `B01B_AID=hold node autobuild/steps/tfx1-proof.mjs proof crm81-review-hold-old --runs 1 --load --assert playwright -- pnpm test:e2e e2e/crm.spec.ts -g "the deal moves on the board" --repeat-each 3`. Result: 3 of 3 failed with `Expected substring: "is over Qualified"` / `Received string: "Deal-… is over Lead."`, as the report says.
  - With the repaired `Component.tsx` and the aid still in place, `crm81-review-hold-new` passed 3 of 3.
  - I then restored both files; the tree is identical to the commit and only `autobuild/state.json` differs, which is the orchestrator's file.
- **CI evidence.** `.tmp/b01b-ci/48266740058.log` holds the claimed failure: `Expected substring: "is over Negotiation"` / `Received string: "Deal-36104ce3c9 is over Proposal."`. This is the lost-arrow symptom, on `main`.
- **Proofs under new names, on the final tree, under load:**
  - `crm81-review`: `1 runs in a row passed under load (3 background runs ...): pnpm test:e2e e2e/crm.spec.ts -g the deal moves on the board --repeat-each 20 (412 s; 20 passed (6.8m))`
  - `b88-review`: `... pnpm test:e2e e2e/blocks-board.spec.ts -g the keyboard lifts a card --repeat-each 20 (89 s; 20 passed (1.4m))`
- **The wait.** Neither spec changed. The repair removes the race in the product, so there is no delay in disguise and no new wait.
- **Bounds and leads.** crm :81 used 4 run conditions: hold, CPU 4×, CPU 2× and the full-run order. :88 used the shared hold condition plus a `records.update` delay (lead 4), and the CI logs (lead 2). Each condition stayed within 25 runs, and none repeats a TFX1S01 condition.
  - `Reproduced 88: yes` rests on lead 0, which the brief allows ("If part A's aid makes :88 fail too, that is :88's reproduction").
  - The report honestly keeps the historical "not in Open within 5 s" message as not reproduced, not verified.
  - The DECISIONS lines contain `crm.spec.ts:81`, `blocks-board.spec.ts:88` and `old code`.
- **Licences (rule 14 and reviewer rule 7).** No file was copied. `keyboard.ts` subclasses the installed MIT `@dnd-kit/core` and re-implements its three-line `attach` with the change. No new dependency, and nothing from n8n or the projects of SPEC section 4.
- **Checks.**
  - `pnpm verify`: exit 0, `verify: ok`.
  - `node autobuild/steps/tfx1-proof.mjs owned TFX1S01b && ... loosen TFX1S01b && ... kept TFX1S01b`: exit 0.
  - No server is left running.
