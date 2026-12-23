STATUS: DONE

`packages/finder/src/money.ts` holds `emptyShare`, `shareStep` and `guardView`, after money-rules.md. No case looked wrong against the rules. The four cases that came during the step (`<fall>: both bounds in turn` for the three falls, the view `switched off, a closed month`) are in the tree and pass; the model needed no change for them.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node money money.node money-properties money-properties.node money-cases`: exit 0, `gate ok: purity surface internal internal.node money money.node money-properties money-properties.node money-cases`. The five money files alone: 386 tests passed.
   - Every step and view of the cases: `money-run.ts`, on frozen states, in happy-dom and node. It also compares the sums of the holds and that a refused event gives back the same object; each view is asked again with `stopped` and `closing` renamed `open`.
   - Properties: `money-properties-run.ts`, fast-check, seed 39109, 2,000 histories of up to 60 events over three months for each of 11 properties. After the up to 60 events each history is ended by closing, ending the holds and booking, so a run can be a few events longer. Every property of the brief is one of them, plus three more: a fall lowers to exactly the bounds or to what is used, the view equals a sum made by the test, a refused event changes nothing. The seed is in the name of the test group (shown with each failure) and in a console line, which vitest did not show in the filtered output of my last, passing run.
   - Bounds, sums, holds, open and claimed amounts are worked out in the test from the events; from `money.ts` it uses only the three public functions. P, W and G are read from the state, and the test checks them against the bounds.
2. `node tools/verify.mjs --only typecheck`: exit 0 (42 tasks). `--only lint`: exit 0 (93 warnings, 38 infos). `--only check`: exit 0 (`check ok`, 278 s).

Also run: the money tests type-checked with a temporary tsconfig (the package's own does not include `*-run.ts`): no error.

Do the tests bite? 18 faults were put into `money.ts` one at a time, among them the traps of the brief (`booked` forgotten, `granted + free`, no ceiling as 0, closing with an unbooked charge, a release that gives room back, a fall that raises). 17 fail a named property. The other one (`claimedMinor` forgets the newest wish of a month without a row) passes the properties and fails two hand-made views. The 16 first faults were also run against the cases: each fails at least one. The file was restored after each and compared.

Found on the way: in fast-check 5 `fc.assert` and `fc.sample` give a promise. Without `await` a broken property is not reported by its own test; my first version had this fault. Later steps of the track that use fast-check must write `await fc.assert(…)`.

The test `the histories reach every event, refusal and phase, and end closed` keeps the properties from passing on empty histories. Its floor (each event type changes a row more than 100 times) is my own number; I first wrote 200, then changed the generator and set 100. No check that existed before was changed.

## Deviations:

- 781 lines of code and tests together, against "about 770".
- `packages/finder/test/money.cases.ts` shows as changed in the tree: that is the file the calling session put there, not an edit of this step.
- `pnpm verify` and `pnpm test:e2e` were not run, as the brief says.

Existing code (rule 14): nothing searched, the model is specific to this product; the properties use the installed `fast-check`.

## Decisions:

- TLFKS09: where money-rules.md leaves it open the table is taken word for word: a price below 1, also 0.5, is `price_not_set`; in a closed row the `release` or `lose` of a charged approach and the `release` of a lost one are `no_hold`.
- TLFKS09: the second bound is made of two sums, `booked + received` and `committed + othersOpen`, and their difference; if one of the three is no safe integer the event is `bad_amount`, before the phase and also when a figure is not known (it counts 0 in this check only).
- TLFKS09: `guardView` cannot refuse, so it returns a sum above the safe integers as it is; a `grant` or fall that is given it as `othersOpenMinor` answers `bad_amount`.
- TLFKS09: `paidDays` is no amount: missing, negative or not a number counts as an unpaid month, never as `bad_amount`.

## Skipped:

None.
