# TADPS13a review · [free] The free half together: generated days, the same decision

One defect is mended: the rules still acted inside campaigns of ours whose end day is past. Two lines of the generator's count and one leftover export are corrected. No bound on money was broken, before or after.

Reviewed on: Opus 5.6

Changed after the full run: packages/server/src/advertising/policies/series.ts, packages/server/src/advertising/policies/budget.ts, packages/server/test/advertising/policies/determinism.test.ts, packages/server/test/advertising/policies/series.test.ts, docs/DECISIONS.md, autobuild/FABLE_OWED.md

## Problems found

1. **Medium, mended: a campaign that has ended was still judged by every rule but the budgets.** The step found that a campaign with status active and a past end day counted as running, and mended it in `planBudgets` only. On 10,000 generated days with two rule sets each, 694 of the 20,000 decisions had such a campaign. In them its ad groups and keywords were paused (185 changes), its words blocked (15) and a fresh text asked for its ads (138). That takes places of the day from campaigns that run, and a fresh text costs money once a writer exists.
   - Fix: `judgeable` in `series.ts` leaves out a campaign the pace has as not running. The same check in `planBudgets` was then double and is removed.
   - Tests: "judges nothing in a campaign whose end day is past, though its status is active" (`series.test.ts`), and a new bound `does not run` over the 1,000 days with its own tampering test (`determinism.test.ts`). Without the fix 11 tests fail. After it, 10,000 days (20,000 decisions) show none. Line in `docs/DECISIONS.md`.
2. **Low, test mended: two lines of Q41.1316 were counted by something else.**
   - "a start waits for the pace" counted days whose input has such a start, whatever was decided. It now counts days on which the budgets differ because a start takes its room (3 of 200, the least the test accepts).
   - "the total is too small for the last" counted every note to staff (56). It now needs that one campaign of ours is left (14). The 56 stand under line 2.
3. **Low, mended: `Judged` in `series.ts` was exported and used nowhere else.** The report did not name it. It is no longer exported.
4. **Owed line added** to `autobuild/FABLE_OWED.md`, as contract section 2 asks: `budget.ts`, `pace-state.ts` and `series.ts` were changed after a Fable review.

## For TADPS07c

The builder's line on end days still holds. For ours the pace item is now enough for every rule. A person's campaign has no item, so `readDay` must hand it as `active: false` once its end day is past.

## Planted faults, all taken out again

- `budget.ts`, locked campaigns not taken off what the account may reach: 10 tests fail, 9 of them in `determinism.test.ts`.
- `budget.ts`, no room kept for a start: 30 fail, 9 of them in `determinism.test.ts`.
- `pace-verdict.ts`, a decision stale one day later: 3 fail.
- `pace-verdict.ts`, the wait for a change in flight judged by the higher amount: 1 fails.
- A fifth, in `largestTogether`, passed all tests. It changes no result (0 times anything is 0), so it is no gap.

## Checked, nothing to change

- The pure half read as one: the shared pieces in `decisions.ts`, `format.ts` and `series.ts` do what the copies they replace did, and the order of rows is the same for the budget rules.
- The bounds of the test use the input alone. One dependence remains: `lastRaiseAt` in a generated day comes from `paceState`, which has its own cases.
- Order: before my change also 7,000 seeds (1,001 to 8,000) with three other orders, and the bounds over seeds 1,001 to 40,000 with both rule sets: passed. This covers the check of fresh texts that the builder had not run at that size.
- `decide.test.ts` with `shuffled` proves as much as its own reordering did.
- Names that stand twice: only `instant`, `HOUR` and `scale`, as reported. Exports without a use in code: `PaceAnswer` and `PaceTooLarge`, as reported.
- `Plan changes needed:` compared with the seven waiting briefs and the code: no error found. TADP-F6 is right.
- No new package, nothing copied, no secret, no stub. No case or case helper changed. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by me.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/determinism.test.ts packages/server/test/advertising`: 17 files, 1157 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen` (613 cases compared), `touched TADPS13a`: ok.
- `tsc` over the changed test files with a temporary config (removed): no error.
- The full `pnpm verify` was not run (contract section 1). `TADPS13a.verify.json` is the builder's run, older than these changes.
