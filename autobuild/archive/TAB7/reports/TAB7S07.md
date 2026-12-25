STATUS: DONE

The arithmetic of `packages/experiment-rules/src` follows the rules file. What I could break was input that is missing or malformed, one border by rounding, and the proof itself: the judge of KTB6 did not see 12 of the 16 faults I made. All of it is repaired, each with a test. No finding of seriousness high was made, and none is open.

## Done when

1. `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast limits guard move`: exit 0; 73, 69, 22, 24, 86, 79 and 97 of as many. `test/disputed.json` does not exist (there was none to decide).
2. `pnpm test packages/experiment-rules tools/kpi/test/experiment-rules.test.ts`: `Tests 362 passed (362)`. `review.test.ts` has 28 histories written by hand and 7 tests for the findings.
3. KPIs, once, in full, with `KTB_STEP=TAB7S07`:
   - `--only KTB5 --gate`: exit 0, `KTB5: target met`, 145.6 s, no figure outside its limit
   - `--only KTB6 --gate`: exit 0, `KTB6: target met; 0 of 100,000 broken`, 20.7 s
   - `--plant all --gate`: exit 0, `24 of 24 found`
   - `--only KTB5 --fault half-bound --gate`: exit 1, wrong winner 36.6 % (limit 3.5 %)
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The repository's typecheck covers `src` of the package, not its tests nor `tools/kpi`.
5. Full `pnpm verify`, after the last change of code. 48 tests were skipped besides:

Verify: exit 0 in 1581 s, 62613 tests passed, 0 failed

## Findings

Findings: 7, none high; all repaired.

| No | Seriousness | File | What went wrong | Repair | Test |
| --- | --- | --- | --- | --- | --- |
| F1 | medium | `src/guard.ts` | A challenger was given out when `off` or `returnWanted` was missing, when `limitsRev` was missing on both sides, when `takesPart` was a text, for an unknown `state`, and when a check answered `ok: 'false'`. A draw of `undefined` or `'e'` was given out as a version. | Every member is read as what must hold; anything else ends at the version in use | `review.test.ts`, three tests F1 |
| F2 | medium | `src/move.ts` | `apply` for a stored verdict without `leadsDiffer`, for `limitsComplete: 'false'` and with `off` missing; a missing `winner` was applied as such | `=== true` / `=== false`; a winner that is no challenger is a `TypeError` | F2 |
| F3 | low | `src/move.ts` | An unknown `state` was treated as `waits` and ended as `declined` after 30 days | `TypeError` that names `state` | F3 |
| F4 | low | `src/lead.ts` | 1 − 0.8 is a hair below 0.2 in floating point, so exactly 15 expected hits were enough at 20 % and too few at 80 % and 90 %; `forecast` counted them as enough | Compared with a rounding of one part in 10⁹ | F4 |
| F5 | medium | `tools/kpi/experiment-rules/judge.mjs` | The judge saw only wrong acts, not what was left out: a lost touch, a touched or far worse version that goes on, a unit not counted or drawn while paused, a watch or a test that ends too early | The judge now looks at each of these (rules 2, 3 and 7) | 8 more planted faults, each with its history in `test/histories.json` |
| F6 | low | tests | Two lines of `src/limits.ts` could be broken without a test failing: a number from 2^53 on under `is`, and a `confirmed` that is no boolean | Tests only; the code was right | F6 |
| F7 | medium | `tools/kpi/experiment-rules/histories.mjs` | The engine took touches from its own record of the checks and so hid a guard that loses one | It uses the `touch` the guard answers | planted fault `touch-lost` |

How the tests bite: 56 breaks of `src` made one at a time and undone (guard, limits, move, binomial, a few of lead and verdict). 50 were caught. Two of the rest are F6; four do not change an answer. Putting the old line back for F1 to F4 fails a test each time.

## Questions

Questions:
- Can any path give a version without `check`? **No.** `src/guard.ts` lines 52 to 58 hold the only returns of `chooseVersion`, all after `input.check(key)`; the second version, `a`, is given only after line 56 asked for it.
- Can an unknown, missing or malformed thing ever allow an act of a challenger? **It could (F1, F2); now no case I tried does.** In the limits it never could: `src/limits.ts` lines 90 and 99 to 100. A missing `dropped` or `limits.values` throws, so nothing is given.
- Can `apply` come out in *staff first*, with an incomplete list, with `leadsDiffer`, from `waits`? **No**, four times: `src/move.ts` lines 109 to 111 are the only place, and only `running` reaches them (`waits` ends at line 123 and after). A verdict that lacks `leadsDiffer` did reach it (F2).
- Does the sign turn everywhere for `better: 'less'`? **Yes.** `src/lead.ts` lines 130, 143 and 154 (lead with its bounds, uncut lead); everything else reads those. History 24.
- Is `c` right after a drop? **Yes**, as long as the caller goes on passing the earlier stages, as [S4] asks: `src/verdict.ts` lines 13 to 26 and 68. History 11.
- Would the judge of KTB6 see a fault it was not written for? **Not enough of them: 4 of 16.** Now all 16; see below.
- Does the engine of KTB6 hide a mistake of `src` by correcting it? **Yes, one (F7)**, repaired. I found no other.

Wrong cases: none. No frozen case was changed. `test/reference.ts` has the same rounding as F4 had; it is frozen, no case stands on that border, and it was left as it is.

## Own faults

Own faults: 16, played in 20,000 histories each.

- Seen by the old judge (4): the guard ignores a wanted return; it ignores the switch; a value of the wrong type passes when waived; a drawn challenger is never given (only because my fault also skipped the check).
- Not seen by the old judge, seen now (12): the watch ends at once; time switched off counts as watched; a waiting winner is declined at once; no difference while too early; `most` refusals forgotten; `never` reported as `most`; a worse winner kept; a worse challenger kept; a refused unit not counted; a dropped unit not counted; a touch not reported; a draw while paused.

Eight of the twelve are now planted for good (`watch-cut-short`, `equal-too-early`, `refused-uncounted`, `paused-draws`, `touch-lost`, `never-as-most`, `worse-kept`, `refusals-forgotten`); the other four are variants of them. With the stricter judge the repaired code still breaks no rule in 100,000 histories.

## For Review F

- 27 of my 28 histories held at the first run. History 11 did not, by my own mistake: I had estimated 264 hits as below the bar for two challengers. Worked out from the formula of section 2 in Python, without `src`, the bar is at 259 with one challenger and at 264 with two, so the history now uses 262.
- The judge sees a version that goes on only when it is behind beyond an error of 0.0001, or was refused where `a` never was. A smaller fault in the bounds is the work of KTB5 and the cases.
- `--plant all` now says 24, no longer 16; the tool's test says so too. Seed, number of histories, rows, runs and limits are unchanged.

Rule 14: nothing new was built, so nothing was searched and nothing copied.

Deviations:
- "No figure moved" cannot be said of KTB5 for F4: a share of 80 % may be judged one unit earlier. Its rows are inside their limits.
- The judge now also covers the guard's part of rule 3 of design 5.7, which the plan left to KTB7.
- The decisions are six `TAB7S07` lines in `docs/DECISIONS.md`.

Skipped: none.
