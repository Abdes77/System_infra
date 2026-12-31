# Review of TLFKS09

`packages/finder/src/money.ts` is unchanged: no fault found in the model. The faults were in the property tests, which could not see parts of what they are there for. No exported name or signature changed.

## Found and fixed

All in `packages/finder/test/money-properties-run.ts`.

1. **Medium, a generator that never reached it: an unpaid month that owes something.** A month, once paid, stayed paid for the whole history, and an unpaid row never held anything. So "for a month whose money is not there only what is held or charged and not booked" was only ever seen as 0 (measured: 0 of about 70,000 moments). A view that counted 0 for such a row, or forgot what is reserved, passed all properties. Now a `paid` without days stands for money that went back, and the month is unpaid again (896 moments of an unpaid row that still owes something).
2. **Medium, no property for the refusal that guards the money:** a hold or a grant accepted in a month without money broke no property (the hand-made cases caught it). New property `nothing is made anew, granted or held in a month whose money is not there`. With fix 1 it is reached: a model that forgets `not_paid` for `hold` fails it in 66 histories.
3. **Medium, the switched-off view was only compared with "not more than switched on":** a view that answers 0 when lead finding is off passed all properties, and that is the dangerous direction (charged, unbooked money would be seen as free). The property `the view claims and keeps open what the design says` now also asks the exact amounts when off.
4. **Medium, claims were only asked for all three months at once:** the claim of a month without a row (the newest wish) was never decisive (0 moments), and `months` as a part of the months was never asked. The builder's own report names the fault that passed for this reason. The property now asks the view twice, for all months and for the months other than the event's, with a sum made in the test for any list of months.
5. **Low, thin reach of the trap "`booked` belongs to bound 2":** rows were rarely charged or booked while open (152 charges and 72 bookings in open rows, 22 grants after a booking, 2 where it decided). A fall that forgets `booked` passed all properties. Now January is granted at the start and gets half of the events, charges are more frequent and falls less: 126 grants and 102 falls after a booking; that fault fails `a fall lowers to the bounds…`.
6. **Low, a time limit of its own:** the properties ran with `{ timeout: 120_000 }`, which the brief does not give. Removed. Each test takes 0.4 to 1.1 s here, under vitest's 5 s.
7. The test `the histories reach every event…` now also demands more than 100 moments of an unpaid month that owes something and more than 100 grants after a booking, so the generator cannot silently lose fixes 1 and 5.

## How it was checked

- 92 faults were put into a copy of `money.ts`, one at a time, and run against the properties and the cases (plain node, on copies under `.tmp/review`; five of them again under vitest on the real file, restored and compared after each).
  - Before: 31 passed the properties. After: 18.
  - Of these 18, four are no faults (same amounts for every state that can be reached, or a fault the frozen states make impossible). The other 14 change only the name of a refusal or a rule of the table (`plan` raises `wanted`, `want` lowers, a hold that fits exactly is refused, a bad amount of `book` or a price that is no whole number). Each of these 14 fails at least one hand-made case.
  - No fault passed both the properties and the cases.
- Read against money-rules.md and design 4.3, line by line: the order of the refusals, every cell of the table, both bounds, the end of closing, the three hold endings, `guardView` on and off. Worked examples 1 to 16 are in the cases and pass.
- `fc.assert` is awaited (fast-check 5.0.1 gives a promise); a fault does fail its test under vitest.
- Checked, no change needed: `test/money-run.ts` (every step and view of the cases, on frozen states, in both environments; no test without an assertion); the surface (three exports); purity; `src/types.ts` and `test/money.cases.ts` untouched by me.
- No frozen contract file changed, no file copied, no stub, no test weakened. No check that existed was removed; two weights and the share of the months in the generator changed, and every floor of the reach test still holds.

## Left as it is

- The properties do not see the names of refusals or the rules of the table that move no money; the cases do. A later change of the table must change the cases.
- Bad amounts are generated for `paid`, `plan`, `month_turned` and `want` only; for `book`, a price and the facts the cases and `money-run.ts` cover them.
- No property over several rows with the same money (the sum of all shares against one amount received): the facts of each event are random. That is the work of KLF1 in TLFKS14.
- Lines: code and tests are now 804 (builder: 781; the brief says about 770). The 23 more are the fixes above.

## Decisions:

- TLFKS09: (review) the property tests have no time limit of their own: the brief gives none, each takes about a second, and the 5 s of vitest hold. In their histories a `paid` without days stands for money that went back, so that a month can be unpaid and still owe what is held or charged; January is granted at the start and gets half of the events, so that rows are charged and booked while they are open.

## Commands

Run one after another:

- `node packages/finder/test/gate.mjs purity surface internal internal.node money money.node money-properties money-properties.node money-cases` -> `gate ok`, exit 0 (8.8 s)
- `node tools/verify.mjs --only typecheck` -> exit 0
- `node tools/verify.mjs --only lint` -> exit 0 (93 warnings, 38 infos, as before)
- `node tools/verify.mjs --only check` -> `check ok`, exit 0 (124 s)

The package's tsconfig does not include `test/*-run.ts`, so the changed file was also type-checked with a temporary tsconfig (removed again): no error.

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rules say.
