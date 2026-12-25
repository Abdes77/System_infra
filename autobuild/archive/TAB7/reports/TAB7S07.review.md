# TAB7S07 · Review F (independent review of the guard)

Model: fable

One problem found and repaired, with tests. Everything else I tried held. No frozen file was changed, no case of `test/cases/` was changed, nothing was copied.

## How I read

1. `autobuild/steps/TAB7-rules.md`, `docs/design/part-43.md` 5.1 to 5.7, then all of `packages/experiment-rules/src`.
2. Six histories of my own, written from the rules before I opened `review.test.ts`, the generator, the judge or the faults: `packages/experiment-rules/test/review-f.test.ts`, the first block. All six held at the first run.
3. Then the generator (`histories.mjs`), the judge, the 24 faults, the diff of the step, `review.test.ts` and the step report. No case of `test/cases/` was changed by the step, so there was none to read.
4. Probes with odd input (about 70 calls) and a fuzz of `verdictOf` with figures up to the largest number (1,150,000 inputs).

## Findings

| No | Seriousness | File | What went wrong | Repair | Test |
| --- | --- | --- | --- | --- | --- |
| RF1 | medium | `packages/experiment-rules/src/lead.ts` (`wrongMember`) | Rules section 2 refuses a total whose `n · squares` is below `sum²`. For a sum from about 1.3e154 on, `sum²` overflows; when `n · squares` overflows too, the two compared as equal and the total passed. The variance then came out as minus infinity, was cut to 0, and the bound was 0: 1,000 units with a sum of 1e156 and squares of 1e306 gave `state: 'winner'`, `low` = `high` = `lead`, `leadsDiffer: false`, which `nextMove` answers with `apply`. The same figures on the side of `a` dropped the challenger beyond doubt. The fuzz found 134 such answers in 150,000 inputs before the repair, none after. | Where `sum²` is infinite the same question is asked by division (`squares / sum` against `sum / n`, the same rounding of one part in 10⁹). Nothing changes for a smaller sum; figures of that size that do fit are still read. | `review-f.test.ts`, two tests `RF1` (the refusal by `leadOf` and `verdictOf`, for `a`, the challenger and the second total; the border of rounding; sound figures of that size) |

Not a likely figure for money in minor units, but it was a way for a malformed figure from a store to end in `apply`, which the brief asks about. One line in `docs/DECISIONS.md` (`- TAB7S07: (Review F) …`).

Seen and left as it is, each on the safe side:

- `nextMove` with a `returnCode` that is neither a text nor `null` (missing, `0`, `false`) answers `return` with that value as code. It ends at the old version; [S30] wants the return answered before anything is checked.
- `chooseVersion` and `nextMove` throw a `TypeError` without a name of their own for a `dropped` that is no list, and `checkFacts` for a `missing` that is neither `'skip'` nor an object. Nothing is given out. The comment at the top of `guard.ts` says a little more than that ("ends at the old version").
- `Date.parse` reads some texts that are no ISO time (`'1'` is the year 2001). The rules allow `Date.parse` and ask only that what cannot be read pauses, which holds.
- `splitIsBroken` answers `true` for shares of 1e308 or 5e-324 with even counts (the weights overflow). The test ends as `broken`; `a` stays.
- A spec whose `value` is neither `fixed` nor `staff` passes under `'skip'` and refuses a challenger. Specs are constants of the code and typed.
- The judge does not see a verdict that names a winner before `minDays`, nor an error that is not divided by the challengers (my ninth fault below). Both are arithmetic: the 69 frozen verdict cases, KTB5, history 11 of `review.test.ts` and my history 6 hold them.

## What I checked and found right

- Lead, bound, `enough`, `uncutLead`, the sign for `better: 'less'` (lead, both bounds, second total, guard goals, `leadsDiffer`): against the formulas of section 2, line by line, and in my history 6.
- Verdict: the order of the six steps, `c` after a drop and while `watching`, the halved error, [S10] to [S12].
- Split: the chi-square sum and the three tails against their closed forms. Forecast: the formula of section 6, the minimum numbers, the bisection and its end. Rates: the mapping of section 4.
- Limits: every `op`, [S15] to [S17], [S25], [S26], [S28]; own members only (`__proto__`, `constructor`, `toString`, `hasOwnProperty` as fact, code, act and currency); numbers from 2^53 on.
- Guard: the eight lines in their order, the borders of 10,000 ms on both sides and of `watchedUntil`, one draw at most and none in lines 1 to 4, the check never skipped and asked at most twice, [S18] to [S20], [S27].
- Next move: the order of lines 1 to 5, the borders of 14 and 30 days with `offMs`, the three conditions of a touch with the examples of the rules, [S21], [S23], [S24], [S30]. `apply` has one place (`withWinner`), reached only from `running`.
- The step's repairs F1 to F4 and F7: each is right and follows a line of the rules or closes a way for a missing member; none loosens a test. The judge's changes only add what it sees (I read the removed lines: each is replaced by a stricter one). Seeds, numbers of histories, rows and limits are as they were.
- The answers under `Questions:` of the step report: I agree with all seven. To the second (can a malformed thing allow an act of a challenger): RF1 was one more way, now closed.

## Own faults

Nine faults of my own, each played in up to 20,000 random histories against the judge as the step left it:

| Fault | Seen |
| --- | --- |
| while watching, a unit that takes no part gets `a`, not the winner | rule 7, history 18 |
| a winner applied by staff is returned for a worse figure | rule 7, history 171 |
| the version in use is not held to `most` limits | rule 1, history 86 |
| the touch names `a` when both versions are refused | rule 2, history 5 |
| a newer revision of the list does not pause | rule 3, history 0 |
| a value of the wrong type counts as waived | rule 1, history 7 |
| a winner that should wait ends the test as no difference | rule 7, history 0 |
| a unit of a dropped version is counted in `a` | rule 3, history 12 |
| the error is not divided by the challengers at the start | not seen, as the step report says of faults in the bounds; the frozen cases and the two histories named above see it |

The engine: I found no place where it corrects an answer of `src` besides the one the step repaired (F7).

## Commands

- `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast limits guard move`: exit 0; 73, 69, 22, 24, 86, 79 and 97 of as many. `test/disputed.json` does not exist.
- `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts`: `Test Files 17 passed (17)`, `Tests 370 passed (370)` (362 of the step and 8 of `review-f.test.ts`).
- For my two files only: `pnpm exec biome check packages/experiment-rules` clean, `tsc --noEmit` in the package exit 0, `node tools/verify.mjs --only check` exit 0 in 92 s.
- Not run, as the brief says for Review F: the KPIs, the repository's typecheck and lint, a full `pnpm verify`. RF1 changes an answer only where `sum²` is infinite, so no figure of KTB5 or KTB6 can move.

## Changed by this review

- `packages/experiment-rules/src/lead.ts`: `wrongMember`, the comparison of squares and sum (RF1).
- `packages/experiment-rules/test/review-f.test.ts`: new; six histories and two tests for RF1.
- `docs/DECISIONS.md`: one line at its end.

Frozen contract files changed: none. `autobuild/FABLE_OWED.md`: not touched (this review ran on Fable).
