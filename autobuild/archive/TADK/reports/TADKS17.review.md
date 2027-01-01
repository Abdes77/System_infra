# TADKS17 review

The checks compare with the simulator's truth, and I found no violation they miss and no mistake in the mended code. What was weak were the kept tests: 11 faults planted in the checks, the mended function and the stand-in went unseen by them. Each now has a test. No file under `packages/ads/src` and no frozen contract file was changed, by the step or by this review.

Checks: exit 0 (`pnpm test packages/ads/`: 44 files, 4,190 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each). No full verify, as TADK-common.md says for a review that changes only `packages/ads` and documents.

**`tadk-checks.mjs time 30` does not pass on this machine at the moment: exit 1, median 37.1 s, and 3 to 5 tests over 1.5 s.** It is not caused by this review: the built commit's own files, put back for three runs, gave 37.2, 36.3, 37.2 s; with my tests 37.2, 37.9, 37.2 s. The machine was restarted during the review and is slower since (`play`, whose code I did not touch: 21.7 ms per history in the build report, 33 to 35 ms now). Before the restart vitest reported 25.0 s for the built commit. On a machine of this speed the gate fails for the build as well. No limit, seed or count was changed to get under it.

## Found and changed

1. **Medium: the kept tests did not see these faults in `checks.ts`** (each planted in a copy, all kept tests passed). The checks were right; a later change could have broken them silently. New tests in `packages/ads/test/kad1/checks.test.ts`:
   - spending is compared only with the raise the same event allowed, not with the one before (the old test for it was already over the limit at an earlier look)
   - a raise in the later month replaces the total of the older month, in which others still are
   - what an account spends between the last look and the end of its month is not compared
   - an account connected after the last raise is counted in the sum
   - ours are never judged in an account that also has a person's campaign
   - every month is converted with the rate of the first one
   - a double campaign is looked for only at the end, when one of the two can be gone
   - the share "95 % of its limit" counts from 60 %
2. **Medium: the mended `totalsFor` with a total that is not known** (`dearer` in `packages/ads/src/funds.ts`). When the known total was taken in place of the unknown one, no test failed; the verdict then shows figures where Q41.114 asks for null. Test in `packages/ads/test/months.test.ts`.
3. **Medium: the mend of `failed` in `pipeline.ts` was not proven by its own case.** With that wait taken out, `removed-twice-without-end.json` still passed, because the second mend (a wait after five requests) stops the circle too. New test in `pipeline.test.ts`: a removal whose answer was lost is sent twice, not on and on.
4. **Low: `totalMonth` of a raise** decides which total rule 2 compares with, and no test noticed when it was always the account's own month. New test in `pipeline.test.ts`.
5. **Low: the comment of `forgetLeftMonth` in `plant.ts`** said the opposite of what the fault does. Corrected.

One line `- TADKS17 review:` in docs/DECISIONS.md, one line in autobuild/FABLE_OWED.md.

## The question of the brief

**Do the checks compare with the truth?** Yes. All amounts come from `SimPlatform.spent`; what ours spent is that less a second world with the campaigns of people alone, whose seeds are the same because they are made first. Two things come from elsewhere: whether a stop is quiet (rule 4) and which change was a raise are told by the stand-in. Rule 4 is not empty: in 2,000 histories 997 had a stop that became quiet, and with the guard deaf to a stop it was broken 65 times.

**Could a violation go unseen?** Not by the checks, as far as I could find. What stays:
- **Open, for the owner of the server step (money): the exchange rates.** The stand-in gives the guard the highest rate of all later months; the text of Q41.129, 2 says this and the next month. The builder said so openly. It is a rule no real server can keep, so the 0 violations do not prove the server safe against a rate that rises after the next month. It is rare: with the rates of the text 0 violations in 20,000 histories, but the kept case shows the total passed. It must be decided before the claim is built.
- **Rare faults need many histories.** Without `dearer`: 1 in 20,000. Without the hold in the older month (`isLeft`): 1 in 10,000. Without the dearest month of Q41.119: 0 in 10,000 and 1 in 30,000 of another run. The 500 histories of `pnpm test` do not see these; the fixed cases and tests of the guard do for the first, and the 100,000 of TADKS17B are needed.
- The checks look 40 days past the end, so the last month can be cut short. With 100 days: 0 violations in 10,000 histories.

## Worked out by hand

1. Month end, the new account since 1 February: March 30.4 x 100 + 30.4 x 2,500 = 3,040 + 76,000 = 79,040 (Q41.111, 2: the end day is ignored in `next`); February 2,000 + 76,000 = 78,000. The higher is 79,040: the corrected fixture is right.
2. `january-raise-dearer-march`: 28 x 432 = 12,096 and 31 x 432 = 13,392 cents; at 0.92592593 that is 11,200 and 12,400: 11,990 lies between them. The simulator spent 12,096 and 13,392.
3. The case in `months.test.ts`: 28 x 400 = 11,200, 31 x 400 = 12,400; refused at 12,399, allowed at 12,400.
4. Rule 5: a raise on 5 January, 36 days later is 10 February, the first day without spending.
5. Exact amounts: 100 yen x 0.0067 = 67 cents; 1,000 fils x 3.25 = 325 cents.
6. `half('1.23')`: 123 x 5 = 615 with three digits: 0.615.

The lines `Mended:`, `Reference corrected:` and `Fixture corrected:` of the build are right. `late.test.ts` and `late-budgets.test.ts` together hold every line of the old file but its imports and head comments. "A raise refused" (at least 50 %) also counts refused changes that raise nothing; counted strictly it is 531 of 600 (88.5 %).

## Ran

- `pnpm test packages/ads/`: 4,190 passed
- `tadk-checks.mjs`: `play 60 10`: 4,000 histories, no violation, 33.2 and 35.0 ms; `once plants`: all eleven found; `proof-imports`, `kept spend item guard watch` (457 kept, 26 corrected), `exports all`, `run spend item guard watch` (640), `spot spend guard watch turns`, `mended TADKS17`: pass; `time 30`: exit 1, see above
- 2,000 histories of seed 101 as built: 0 violations
- Faults planted in a copy outside the repository, all in `worker.ts` runs (violations in histories): guard deaf to a stop 65 in 2,000 (rule 4); creates never found again 1,559 in 2,000 (mostly rule 7); end days 36 days ahead 938 in 4,000 (rule 5); limits passed by up to 2 % 130 in 4,000 (rules 1 and 2); the rare ones above. One violation was made smaller by `worker.ts` in each run, so that works
- 30 faults planted against the kept tests: 11 unseen before, listed above under 1 to 4 (8, 1, 1 and 1); after the new tests I planted those 11 again and each was seen. The copy was compared with the repository afterwards
- By mistake a copy command of mine made the folder `packages/money/money`; it was untracked and is removed again

## Read

- autobuild/steps/TADKS17.md, TADK-common.md; autobuild/SPEC.md (Q41.110 to Q41.121, Q41.123 in part, Q41.129 to Q41.132); autobuild/reports/TADKS17.md; the lines of the step in docs/DECISIONS.md; TADKS17B.md, "Raw counts"; `tadk-checks.mjs` in part
- packages/ads/test/kad1: checks.ts, checks.test.ts, plant.ts, worker.ts, shares.ts, generated.ts, stories.ts, tally.ts, state.ts; pipeline.ts and history.ts in large part, pipeline.test.ts in part; the names and reasons of all 16 cases, two of them in detail
- packages/ads/src: funds.ts; guard.ts and spend.ts where they use the totals and the next month; simulate/spender.ts and world.ts
- packages/ads/test: months.test.ts in part, reference/total.ts, the diffs of late.test.ts and late-budgets.test.ts
