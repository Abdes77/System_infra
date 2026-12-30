# TUI09S05b review

Verify: exit 0 in 2077 s

(`review-verify`, on the final code, `erp_test` rebuilt just before. An earlier full run, before the last tests were added, also gave exit 0, in 1951 s.)

## Found

1. **Serious, fixed: an amount could still be saved in USD that nobody chose.** In a form with `copyFrom`, the person types an amount while both the copied record and `money.context` are loading. The copy then arrives with an amount in GBP, and the person types on. The form took the amount for a chosen one, because a value with a currency now stood under it. Save did not wait and sent `{ amount: 1200, currency: "USD" }`. The same happened when the first text was one the field refuses ("abc").
   Repair in `packages/blocks/src/blocks/form/money.tsx`, `typed`: an amount that is a guess already stays one until the base currency is known. Two test cases ("a copy that arrives after … was typed …"); both fail without the repair. One line in `docs/DECISIONS.md`.
2. **Minor, fixed: two behaviours no test held.** With the fault planted, all 51 tests stayed green:
   - Cancel that leaves the wait running. The existing Cancel test could not see it, because the emptied required title blocked the save. New test: a form whose title has a default.
   - An amount typed in EUR shown and typed on in another base currency that is told later. New test.
3. **Minor, fixed: no test held the rule for an untouched money field** after the context answers, or in edit mode. Tests added, see `Untouched save:`.
4. **Tests only:** `money.test.tsx` now loads the block with `loadBlock`, so that a test that renders twice also works when run alone.

No frozen contract file changed. No stub, secret or copied file found. No existing test was changed.

## Untouched save:

1. **Create, nothing touched.** The form sends no key for the money field, before and after the context answers. It does not wait and sends no currency. With only a page default for the title the call is `{ "<title>": "Default" }`; with nothing at all it is `{}` (real runtime).
   This is what the server does for a record made without the form. On the real record store, on both storage layouts, `{}` gives no money value, or the value of the field's own `defaultValue` formula when it has one (12.50 EUR in the probe). A sent `null` would have stopped that formula; the form sends none.
2. **Edit.** With nothing touched, Save is off, and a submit event sent anyway makes no call. A save of another field sends that field only: no stored amount, no empty one, and nothing from `defaults` or `copyFrom`, also when the settings of the edit form name them. The same before and after the answer.
3. **Server.** A missing member means "leave it". An update of another field kept the stored amount, and put no default on an empty money field that has a default formula. Only a sent `null` empties. Read in `packages/records/src/store/write.ts` and `model/values.ts` (`validateValues`), and run against the real store.

Tests kept: "a money field nobody touched" in `packages/blocks/test/form/money.test.tsx` (8 cases, both inputs) and "is not sent when nobody typed one" in `packages/runtime/test/money/form.test.tsx` (4 cases). The server side was run with a temporary probe, now removed; `packages/records/test/store/defaults.test.ts` holds its create half.

I found no test of this step with a wrong expectation. Two did not prove what their names suggest:
- The old Cancel test (finding 2).
- "a default beside a guess is sent as it is" uses a number field. `resolveDefaults` gives a money field no default, so a default currency cannot occur.

**Not changed, older than this step:** in a create form, a field that was typed in and then emptied is also left out of the call (`createValues`). The server's default formula then fills it, although the person emptied it. The form never shows that default.

## Ran:

- The brief's test command: 14 files, 245 tests passed before my changes, 261 after.
- `pnpm test:e2e e2e/blocks-form.spec.ts e2e/crm.spec.ts`: 5 passed, exit 0, specs unchanged. Run after the repair; only tests changed since.
- `node autobuild/steps/tui09-checks.mjs static`: typecheck, lint and check exit 0.
- `packages/records/test/store/defaults.test.ts` and `packages/records/test/contract`: 1005 passed.
- `packages/blocks/test/form` and the runtime form test with the `fields/` folder of `origin/claude/final-build-tui06` put in place, then restored. This was before I added the tests of findings 2 and 3. In `money.test.tsx` only the test the builder names failed (12.505 in KWD), and the runtime form test passed. Two tests of `detail.test.tsx` failed because that folder needs `hasMoneyRates` from outside it.
- `git grep` for a bare `fc.assert(`: 26 places, all in `packages/experiment-rules`, none in this step. None has an `asyncProperty` on the next line.
- No spec in `e2e/` was changed by the step.

## Planted:

Each fault was undone; both source files compared equal afterwards. Failed tests of 65:

| Fault | Failed |
| --- | --- |
| send while waiting | 27 |
| copy minor units | 7 |
| drop the failed-context refusal | 5 |
| change a stored currency | 2 |
| base currency put over a value's own | 1 (0 before the new test) |
| a failed read forgets the currency | 1 |
| Cancel does not end the wait | 1 (0 before the new test) |
| second press while waiting saves | 1 |
| too many decimals sent as typed | 1 |
| repair of finding 1 undone | 2 |
| always ask for the context | 1 |
| untouched money sent in a create | 6 |
| untouched money sent in an edit | 6 |
| page defaults put over stored values in an edit | 4 |

## Tried:

With today's input and with the stand-in:
- a copy that arrives after an amount or a refused text was typed (finding 1)
- React strict mode: one save
- a save that fails after the wait, then a second press: right amount and currency
- a refused text repaired before the answer
- the amount emptied while waiting, then the context fails: nothing sent, no message
- a refused text typed while waiting: nothing sent, Save usable again
- a comma, a negative and a very large amount
- a copied amount emptied, refused and typed again: keeps its currency (asserted with today's input only)
- the record gone while the save waits: nothing sent

## Read:

- The brief, the step's diff, the builder's report, `form/{Component.tsx,money.tsx,copy.ts,model.ts}`, `fields/{FieldInput.tsx,format.ts}`, `useMoney`, `useMoneyImpl`, `useRecordChanges`, `Boundary.tsx`, TUI06's `MoneyControl.tsx`, and the create and update paths of the record store.
- Callers: `useFormMoney`, `readAgain` and `SaveHold` are used by the form only, and `FieldInput` is rendered only there. `createRecord` and `updateRecord` are called by the form, board, calendar and page actions. This agrees with the builder's `Callers:`, including its two gaps (list filter, builder conditions), which are out of scope.
- Seen, not of this step: `Boundary.tsx` switches from the lazy to the loaded component on the next render, so a block first shown through the lazy path is mounted again and loses what was typed. I met it in a test only; `loadBlock` before the first render avoids it. I did not check that every route calls it.
