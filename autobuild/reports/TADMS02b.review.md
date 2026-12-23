# Review of TADMS02b: Expected results: which accounts, how much money

One small problem found and mended. No expected number was wrong and none was changed.

Changed after the full run: packages/server/test/advertising/managed/expected/choice.json

## Problems

1. **Low, mended.** `choice.json`, `google-and-microsoft-both-passed-over`: Microsoft waits for `manager` while `canOpen` is true, and the
   `why` said only that it "waited for the manager". By Q41.1217 point 1 a platform can be opened only with a manager whose state is
   ready, so of the three meanings of the reason `manager` (Q41.1220) only "it lacks the right" fits. The file's other manager case
   (must sign in again) has `canOpen` false, so the two seemed to contradict each other. The `why` of the case and of its `next` now say
   that the manager is signed in and lacks a right. Only these two texts changed; `given` and `expect` are as they were. No test added:
   it is no behaviour.

## How the numbers were checked

- **All 30 states of `money.json`** (the brief asks for ten): I printed only `given`, worked out `putIn`, `free`, `month`, `in` with
  `small`, `held` and `back` from Q41.1240, Q41.1243 and contract 6.14, wrote them down, and only then compared. 30 of 30 are the same.
  The sums in each `why` were read and are right.
- **All 27 answers of `choice.json`**, the same way, from Q41.1217 points 2, 4 and 5: `open`, `places`, `filled`, `begin`, `leave`,
  `nothingToOpen`, the states with their ids, `passedOverAt`. 27 of 27 are the same.
- **The six timelines** were followed step by step against Q41.1282 and Q41.1240 to Q41.1243, with Q41.1202 and Q41.1253 for force,
  closing and deletion: `putIn` after each step, each balance against what was really moved and spent, the times (three reads with the
  last at 24 hours, 7 days before a write-off), the row each entry goes to, what really left, `left_minor` 40. All right. Unlike the
  states and answers, I read these with the results in view, not before them.
- **The points the brief lists** each have the case the report names. `read.ts` has the members of contract section 7. The tests read
  the real files and refuse a wrong form; none is weakened.
- Security: test data only, with invented ids. No secret, no copied file, no new package. No frozen contract file changed.

## For later steps (nothing to change here)

- **TADMS13b must settle open point 3 of the builder's report.** With only Google and Microsoft possible and both passed over, "none
  counts as passed over" gives Google alone, and "when both are passed over, both" gives both. The spec allows either, so it is rightly
  no case. The brief of TADMS13b does not list that report under "Read".
- `amountIn` does not know whether a deposit is open: `in-sending` and `in-unknown` expect 30 from the function, while Q41.1241 lets
  nothing go in as long as that deposit is open. The claim (TADMS21) must test that itself.

## Commands, after the change

- `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/expected/expected.test.ts`: 5 tests passed, ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadm-checks.mjs free`, `contract`, `scope TADMS02b`: ok
- The full `pnpm verify` was not run: contract section 1 forbids it to a reviewer.
