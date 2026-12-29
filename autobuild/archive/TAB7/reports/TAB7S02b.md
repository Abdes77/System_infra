STATUS: DONE

The expected answers of limits, guard and next move are frozen as 262 cases: `limits.json` 86 (73 acts, 13 for the lists), `guard.json` 79, `move.json` 97. No function of `src` was written or changed; the four files of S02a and how their groups are compared are unchanged.

Done when:

1. `node packages/experiment-rules/test/run-cases.mjs --self lead verdict split forecast limits guard move` -> exit 0:
   `lead: 73 of 73`, `verdict: 69 of 69`, `split: 22 of 22`, `forecast: 24 of 24`, `limits: 86 of 86`, `guard: 79 of 79`, `move: 97 of 97`.
2. `node packages/experiment-rules/test/run-cases.mjs guard` -> exit 1: `guard: 0 of 79`, `guard: the function chooseVersion is missing`.
3. `pnpm test packages/experiment-rules` -> `Test Files 4 passed (4)`, `Tests 79 passed (79)`.
4. `node tools/verify.mjs --only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0 (after the lines in docs/DECISIONS.md). No full `pnpm verify` (rules section 12).
5. Lines of the rules and their cases, and the choices: below. Every case also names its line in `why`.

## Cases per line of the rules

`limits.json`, section 7:
- table: `is` 6 (text, true/false, number, text against number), `in` 4, `none_of` 3, `all_of` 2, `below` 2, `at_least` 2, `at_most` 2; exact strings (case, space) 2. Order and repeats of a list are in the `in` and `all_of` cases
- unknown act [S15] 2, limits of another act 1
- fact missing: not there, named `constructor` 2; another type 5; not a safe integer 4; 0 is a fact 1
- staff value: with a value 5 (0, false and an empty list among them), waived but with a value 1; `skip` with an empty list 2; waived or not 3; code limits always checked 2; own members only 2 (acts)
- fact and currency first, also under `skip` [S25] 3; wrong type [S28] 4 (waived 3, `skip` 1)
- `per: 'currency'`, a new currency and the key in the answer and in `waived` [S16] 8 beside the one under [S25]
- several refusals [S17] 5
- `missingCodes` 7, `limitsComplete` 6, among them no currency in use [S26] once each

`guard.json`, section 8:
- line 1: 4. Line 2: 6. Line 3: 6. Lines 2 and 3 in each of the three states, with `a` refused, and against the lines after them
- line 4: 21. `watchedUntil` 7 (exactly now in each state, an hour ago, 1 ms before in two states, a time with an offset); `limitsRev` 3 (higher, higher, lower [S19]); `readAt` 5 (10,000 and 10,001 ms before and after [S27], a minute); each of the three times unreadable; `a` refused; before lines 5 and 6
- line 5: 17. No part and no draw in each state 6; another winner 1; refused winner 2; both refused 1; `a` refused 2; winner dropped 3 and null 1 [S20]; winner with an empty list 1
- line 6: 7 (each state, the winner itself, `a` refused, not checked when dropped, another one dropped)
- line 7: 10 (first refused and `a` allowed, and both refused [S18], in each state; another challenger while watching; `a` drawn and refused; a missing value; a missing fact)
- last line: 8 (each state, `a` drawn, another challenger, `a` not asked, an empty list)

`move.json`, section 9:
- line 1: 8 [S30]. Line 2: 3. Line 3: 9 (30 days both sides, with and without `offMs`; changed mode; nothing else moves it)
- line 4: a 6, b 6 [S21], c 8 (14 days both sides, with and without `offMs`, each `applied.by`, before d), d 3, e 3, without `applied` 1 (throws)
- line 5: a 4, b 6 (order of keys and codes, `dropped`, before c and d), verdict null 2; c 5 (two drops one after the other through `dropped`); d 6 (winner in `dropped` [S23] 2); e 3
- touch: 9/10 at 50/50 and 65/66 at 90/10 3 (the 10 is counted under line 5 b); at least 3 refusals 2; three times as often 2; the chance with refusals of `a` 2; 12 refusals of 5 units and `refused` above `acts` 3 [S24]; `a` never acted 1; per code 1; no row 1; no row for `a` 2 (throws); negative or not whole 2 (throws)
- times and `offMs`: 5 (all throw)

## How the answers were made

- Every `expect`, and whether a row of refusals is a touch, was written by hand from the rules. The chances come from `refusalFigures` in `test/reference.ts`; `--self` checks them. A second calculation with exact fractions (Python, outside the repository) gave the same 33 figures.
- `--self` also holds the parts of a guard case together: touch, counts, calls and `answers` must agree. `cases.test.ts` shows that a wrong call, figure, touch or changed input fails.
- Only after the answers were written I made a throwaway version of the functions outside the repository. It agreed with every case at the first run; no answer was changed because of it. Of 65 single wrong changes to it 60 were caught. For one of the others a case was added (a member of `Object` read as a waived staff value). The last four cannot change an answer (for example `acts` of `a` not raised to its `refused`: such an `a` was refused every time, so nobody can be refused three times as often).
- The cases were checked with `tsc` against the types of `src/contract.ts`, with a config outside the repository. Only the two lists that hold a number on purpose do not fit; the `offMs` "NaN" case was left out of that check.

## Choices the rules file left open (also in docs/DECISIONS.md)

- `fact_missing` answers the bare code also for a per-currency limit whose currency is there. Section 7 can be read both ways ("code = the spec's code" and [S16]).
- `is` with a text against a number is a broken limit, not a missing fact.
- A list fact with a member that is no text is `fact_missing`.
- 0, false and an empty list are staff values; `suggested` never stands in. `min` and `max` have no case.
- `check` is asked once per version, also when `a` is drawn and refused.
- Unreadable times and a negative `offMs` throw also while switched off, and in every state; an `offMs` that is no number throws too.
- Two codes touched for one version: the first row in `refusals`.
- At 10 of 100 acts, 3 refusals to none have a chance of exactly 0.001. By the rule that is a touch, but rounding would decide, so there is no case and `--self` refuses one. **S05 has to choose a comparison that does not hang on rounding.**
- Left without a case because the rules are silent: contradictory `refusals` where they are not read, `since` after `now`, `offMs` longer than the state lasted, two rows of the same code and version.

Existing code (rule 14): `simple-statistics` is installed, but its `binomialDistribution` stops at 0.9999 of the distribution, too coarse for a tail of 0.001. The tail is therefore summed directly (ten lines). No file copied, no dependency added.

Deviations:
- `expect` of a guard case is `{ answer, draws, checked }`, so that the calls are compared apart from the answer; an entry in `disputed.json` needs the same shape.
- Move cases with refusals hold one aid beside the named members, `figures`, as `split.json` does.
- In `cases.test.ts` the test "are there for the arithmetic" is now "are there for every group" and asks for all seven files.

Skipped: none.
