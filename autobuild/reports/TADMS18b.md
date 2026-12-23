STATUS: DONE

# TADMS18b · Money back and losses: the rules

Built `packages/server/src/advertising/managed/deposit-loss.ts` (amountBack, lossRoom, lossToReverse, leftMinor) and its test.
All commands ran in lane 2 through `lane.sh run 2`.

## Done when

- Every `back` of `money.json` passes unchanged (3 states: loss-reversed, refund-asks-back, lower-limit-asks-back); each sentence of
  Q41.1243 on amounts and of Q41.1202 on what may lie there has a case; the losses of timelines 4 and 6 are followed.
  `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-loss.test.ts` (run together with
  `deposit-amount.test.ts`): `deposit-loss.test.ts (38 tests)` passed, `deposit-amount.test.ts (45 tests)` passed,
  `tadm-checks tests: ok`, exit 0.
- Properties, seeded (seed 4118, 500 runs each): losses never above `lossRoom` after a reversal, and a second reversal is 0;
  writing off and reversing by the same amount restores `putIn`; `leftMinor` is 0 only with the three conditions or with nothing put
  in above spending. In the same run.
- `node autobuild/steps/tadm-checks.mjs free`: `tadm-checks free: ok`, exit 0. `... contract`: `tadm-checks contract: ok`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/steps/tadm-checks.mjs scope TADMS18b`: `tadm-checks scope: ok`, exit 0.
- `node autobuild/steps/tadm-checks.mjs attacks --step TADMS18b`: `asked for 0`, `tadm-checks attacks: ok` (no attack case names
  this step).

Rule 14: nothing searched; these are rules of this product alone. Used what is there: `putIn`, `big`, `num` and the types of
`deposit-amount.ts` (TADMS18a), `fast-check`, and the readers of `test/advertising/managed/expected/read.ts`.

Deviations: none from the brief. Readings of it are under "Lines for docs/DECISIONS.md".

Also changed: `packages/server/src/advertising/managed/deposit-amount.ts` (`big` and `num` are now exported, so that the two files
share one check of safe integers; no behaviour changed).

Provides: `amountBack`, `lossRoom`, `lossToReverse`, `leftMinor` (all in `managed/deposit-loss.ts`):
- `amountBack(input: { ask: { how: 'all' } | { how: 'amount'; minor: number } | { how: 'lower'; monthMinor: number; freeMinor: number }; balanceMinor: number; maxBackMinor: number | null }): number` (0 or below, never -0)
- `lossRoom(a: AccountMoney, balanceMinor: number): number`
- `lossToReverse(a: AccountMoney, balanceMinor: number): number` (the reversing row `loss` has `deltaMinor` = this, when above 0)
- `leftMinor(a: AccountMoney, facts: { balance: { minor: number; readAt: string } | null; lastDepositEndedAt: string | null; lastPauseAt: string | null }): number`
- Also now exported by `deposit-amount.ts`: `big(amount: number): bigint`, `num(amount: bigint): number`.
- For TADMS21, TADMS23b and TADMS27: `balanceMinor` of `lossRoom` and `lossToReverse` must be what lies there *with every row of `a`
  in it*. When a deposit back is found, pass a balance read after it left (or the older one less its amount). With the older balance
  the amount is subtracted twice, too much loss is reversed, and the customer pays a loss of ours. In the same way a balance older
  than a deposit in that was claimed since leaves room that is too high until the next reading. For an account whose balance cannot be
  read (Q41.1243): pass 0 and `seenMinor: null`.

Skipped: none. No full `pnpm verify` and no `save` (lane builder).

Lines for docs/DECISIONS.md:
- TADMS18b: in `leftMinor` a `lastDepositEndedAt` or `lastPauseAt` of null means there was no such event, so a balance of 0 need not be later than it; a time equal to the reading is not "after"; a balance below 0 counts as a read 0, as everywhere in `deposit-amount.ts`.
- TADMS18b: `deposit-amount.ts` now exports `big` and `num`, and `lossRoom` takes its first count from `putIn` without spending and seen, so that the two cannot count rows differently.

Lines for autobuild/FINDINGS.md: none

The first full `pnpm verify` of this step (1,524 s) was red in one test outside the track, `packages/server-admin/test/plans/billing-policies.test.ts`; it passes alone (finding TADM-F5), and the run was repeated.

Verify: exit 0 in 1465 s (1558 test files, 59603 tests)
