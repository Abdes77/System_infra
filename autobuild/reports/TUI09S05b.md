STATUS: DONE

# TUI09S05b: Form: an amount is never saved in a currency nobody chose

Verify: exit 0 in 2129 s

(`erp_test` rebuilt just before. An earlier run was cut off when the machine restarted and does not count. No product file changed after the run started.)

Save place: packages/blocks/src/blocks/form/Component.tsx:193 (`save`; the list of reasons to wait is `holds`, line 140; the two sends are lines 209 and 210)

## Done when

**Red first.** I put the `Component.tsx` of HEAD back for one run, with the new tests in place, then restored mine: 34 of 49 tests failed. The first version of the tests was used; three assertions were changed afterwards (see "With TUI06:" and the failed-context test of the runtime, which now counts the calls exactly).

| Item | On the old form, modes `create` and `edit` |
| --- | --- |
| (1) typed and saved before the answer | `expected 1 to be +0`: the request went out at once, in USD |
| (2) failed context | `expected 1 to be +0`: sent in USD, no sentence |
| (3) typed after the answer, EUR | `expected 'PriceUSD' to contain 'EUR'`; on the real runtime `{1250, USD}` instead of `{1250, EUR}` |
| (4) mode `edit` | the same three failed; every one of them runs in both modes |

It also showed a stored GBP amount, emptied and typed again, saved as USD.

**Also asked for**, all in `packages/blocks/test/form/money.test.tsx` (41 tests) and `packages/runtime/test/money/form.test.tsx` (8 tests, real runtime, slow and failing `money.context`): 0 and 3 decimals (JPY, KWD), base USD, too many decimals, two money fields, stored, copied and default values untouched, Cancel while waiting, a second press, unmounted while waiting, a context that fails during the wait, a later failure after a good read, a conflict after the wait, no question asked without an editable money field.

**Stand-in for TUI06's input:** same file, last `describe`: one request, right amount, a chosen currency (GBP, USD) kept.

**Test command of the brief:** `pnpm test packages/blocks/test/form packages/blocks/test/form-defaults.test.tsx packages/blocks/test/fields packages/runtime/test/money packages/blocks/test/standard.test.ts`: 14 files, 245 tests passed; no existing test changed.

**Browser:** `pnpm test:e2e e2e/blocks-form.spec.ts e2e/crm.spec.ts`: 5 passed, exit 0, specs unchanged.

**Static:** `node autobuild/steps/tui09-checks.mjs static`: typecheck exit 0, lint exit 0, check exit 0.

**Faults I planted and undid** (failed tests of 49): send while waiting 20; copy minor units 6; drop the failed-context refusal 5; ignore the stored currency of an emptied field 2; treat a stored USD as a guess 2; go on as soon as the amount is emptied 1.

## What was built

- `form/money.tsx`: remembers which amounts were typed while the currency was only a guess, reads them again by major units, says which fields have to be entered again and whether a save must wait.
- `form/Component.tsx`: the call, the states `waiting` and `noCurrency`, two messages, the `currency` of `FieldInput`.
- Three texts in `records.form`: `waiting`, `noCurrency`, `enterAgain`; `ar-XB.json` generated. `docs/BLOCKS.md` and six lines in `docs/DECISIONS.md`.

Clients without `useMoney` (as before, USD, no wait): the canvas of the visual editor (`designRuntime`, `packages/builder/src/puck/env.tsx`; it has no record types and refuses every write) and any `RuntimeApi` without `money.context`, which today means test clients. `RuntimeDataProvider` offers `useMoney` whenever the client has `money.context`; both places that mount it (`apps/client/src/views/shell.tsx` and the builder's `Preview.tsx`) go through `AppRuntime`. I read those two in the code, I did not run them for this.

## Callers:

`FieldInput` is rendered in one place in the repository: the form block.

| Place | Result |
| --- | --- |
| Form block, create and edit | covered |
| List, and its button that makes a record | saves no money itself; its event opens a page with a form |
| Board | saves only the choice of the column (`updateRecord` with `column.id`) |
| Calendar | saves only the moved dates |
| Detail | shows values only |
| Quick-add | no component of its own calls `createRecord`; the only callers are the form and page actions |
| Page actions `createRecord`/`updateRecord` (`packages/runtime/src/actions.ts`) | send the values of the action; a money literal carries the currency written in the builder |
| CSV import | not a guess: the currency comes from the column `<key>_currency`; an amount without one gets an empty code, not USD |
| List filter (`blocks/list/filter.ts`) | **gap, out of scope:** an amount typed without a currency is compared as USD; it saves nothing |
| Builder conditions (`packages/builder/src/forms/expr-rules.ts`) | **gap, out of scope:** the same USD default, and here it is saved, in the rule |
| Builder literals (`OperandEditor.tsx`) | starts at EUR in a visible field the builder can change; never the base currency. Not changed |

## With TUI06:

I ran `money.test.tsx` against the real `fields/` folder of `origin/claude/final-build-tui06`, in a temporary copy of the package that is removed again: 40 of 41 pass. Not run with it: the runtime test, the other form tests, the browser.

The one that fails is "asks again for an amount refused in the guessed currency that it may have" (12.505 in KWD). TUI06's input reads its own text again and accepts it, so the form need not ask. When TUI06 is merged, that test must expect the amount to be saved as 12505 KWD; the form needs no change.

A first run failed in three tests. Two of those assertions were tied to today's input (which of the two shows the message for JPY; how many readers ask for the context), so I reworded them to hold with both.

Deviations:
- Today's input keeps the text as typed after the answer and only the currency beside it changes; the amount read again is what is checked and sent. Handing the new value to the input would turn "1" into "1.00" under the person's hands.
- A press refused because the context failed also asks for the context once more. The brief does not ask for it, but with the change feed on nothing else would, and Save would stay refused until the page is loaded again.
- An amount with three decimals typed before the answer in a three-decimal workspace is refused by today's input; the text stays and the form asks for it again.
- Offline without a context read before, the save should wait until the connection is back (Cancel ends it). That follows from the brief's rule for a loading context; not tested.
- No new browser spec and no `pnpm test:a11y` run for this step alone: the brief names neither. The waiting text and the two messages are tested in the component tests, not in a browser.
- Rule 14: no search for existing code; this is glue specific to the form.

Skipped: none.
