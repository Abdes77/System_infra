# Review: TUI16S08a

No changes needed.

Verify: no product file changed

The full `pnpm verify` was not run in this review, as the brief says for a review that changes no code. The builder's green run
(6061 s) was made before the last edit of one test file, `packages/blocks/test/money/chart-units.test.tsx`; no full run covers
that edit. This review ran that file, `typecheck`, `lint` and `check` on the final tree instead: all pass.

## What was checked

**The units.** `drawnRows` stands once, in `packages/blocks/src/blocks/chart/query.ts`, with the same body as the copy it replaces;
the chart block and the chart in an answer both call it. The chart block hands it to `ChartDrawing` only: the hidden table, the
notes and the left-over amounts still format the minor units. A series without a currency (a count, a plain number) is untouched.
The digits come from the currency table of `@erp/money`. `ChartDrawing` is the only drawing with Recharts in the product's code, so
no other screen draws minor units.

**The tests can fail.** Tried in temporary copies, removed afterwards; `Component.tsx` was put back:
- Without the repair and without the axis check, the tooltip alone turns "two decimals" (15050 for 150.5), "three decimals"
  (150500 for 150.5) and "a converted total" (123450 for 1234.5) red. The builder's red run had stopped at the axis, so this was open.
- The test of the "Ask" panel in `apps/client/test/chat.test.tsx`, which the builder says was never seen red: with the same person
  signed in again in place of the second (and without the wait for the second's list) it fails at
  `not.toContain('of the first')`. So its assertions do read the chat, and the change of person is what empties it.
  This does not show which layer of the app empties the panel. By reading, one path the builder did not name is `leaveTo` in
  `packages/runtime/src/data/cache.ts`: it resets `me`, and `MeGate` draws its fallback in place of everything below it.

**The next person.** The conversation and the list hold their data in component state; the chat has no store at module level and writes
nothing to the device. The one new module-level `Map` in `AnswerParts.tsx` holds the lazy component, no data of a person.

**Scope.** No protected path is in the step's commit. The `AnswerParts.tsx` change is inside "Owns" and answers main's guard against
calls at import. No new text, dependency, copied file or `e2e/` statement.

## Commands run

- `pnpm test packages/blocks/test/chat packages/blocks/test/figures packages/blocks/test/money
  packages/runtime/test/data/chat-owner.test.tsx apps/client/test/chat.test.tsx`: 12 files, 257 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tui16-checks.mjs titles ...`: 5 titles.
- `node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart`: 345.13 kB of 346. Under 1 kB is left for
  the steps that follow.
- `pnpm test tools/bundle/test/blocks-side-effects.test.ts`: 4 passed.

Frozen contract files changed by the step: none.
