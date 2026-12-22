# TADYS09a: review

Verify: exit 0 in 1578 s

I changed a source file, so the full run was made again after the last change: 58,488 passed, 48 skipped, exit 0.

## Found and changed

Both in `packages/server/src/advertising/funds/set-budget.ts`.

1. **A call could answer `paid: true` for a budget that does not hold (serious, correctness).** Call A asks for 300. While it voids an older charge, call B sets 200 and its card is declined. A then tries the tenant's unpaid charge, which is B's, and it is paid. A answered `paid: true` with B's amount, while 200 was in force. With 100 asked by A, only the amount was wrong.
   - Now the "paid" answer needs a charge for the budget that was asked for. Otherwise the amount is 0 and `paid` says whether a budget at least as high is in force. This is what the builder's own line in `docs/DECISIONS.md` promised.
   - Test: `set-budget-race.test.ts`, "%i asked, and the call pays the 200 of another one" (two cases).
2. **A raise was charged twice when the money of a replaced charge had covered it in full (medium, amounts).** Example: a first charge for 100 of 10 December (220.00) is paid on its page on the 22nd, then 200 is set, which costs 200.00. Nothing is due and 200 is in force. The next raise to 300 was counted from 100, so 200.00 instead of 100.00 was charged, plus fee and tax. Contract section 8 counts from the budget in force. The cause was the builder's rule for free raises under the floor, which took every raise of 0 for a free one.
   - Now `paidBudgets` goes back over raises of 0 only as long as what they added costs less than the floor. The rule against many small free raises still holds, also after a covered raise.
   - Test: `set-budget.test.ts`, "its money covered the whole new charge: the next raise pays only its own difference".

All three new cases fail on the builder's source. Two lines `- TADYS09a (review):` were added to `docs/DECISIONS.md`.

## Amounts recomputed by hand

Budget "100" is 310.00. All agree with the code and the tests.

| Day | Case | Media |
| --- | --- | --- |
| 10 Dec | first 100, 22 of 31 days | 220.00 |
| 10 Dec | raise 100 to 200 | 220.00 |
| 28 Dec | first 100, January included | 40.00 + 310.00 |
| 28 Dec | raise 100 to 200, January paid at 100 | 40.00 + 310.00 |
| 28 Dec | raise 100 to 200, January paid at 300 | 40.00 |
| 28 Dec | raise 100 to 400, January paid at 300 | 120.00 + 310.00 |
| 11 Dec | 200 after a stop, 220.00 left | 420.00 - 220.00 = 200.00 |
| 22 Dec | first 1,000.00, 10 days left | 322.59 |
| 23 Dec | first 1,000.00, 9 days left | 290.33 + 1,000.00 |
| 31 Dec | first 1,000.00, last day | 32.26 + 1,000.00 |

## Checked without a finding

- **Above the agreed budget:** no charge found above the budget plus the rest of the month. The agreement and the charge are written in one transaction, and the claim compares them again.
- **Two charges that can both be paid:** none found. A replacement gets no invoice while a void is unsettled, and the tests look at every point.
- Order of refusals, currency check again under the lock, lowering of this and next month, a stop in between, silence of Stripe, crash at each point, month and year end, tenant boundary, audit row.
- Tests assert amounts at Stripe and in the ledger. `invoice.ts`, `attempt.ts` and `sync.ts` are unchanged.

## Left as it is

- **An unpaid renewal of the same budget is tried again and answers `paid: true`, though this month still has the lower budget.** Contract section 9 has that charge tried again, and the builder recorded it. S09b and TADS should read `budgetInForce`, not only `paid`.
- **A lowering answers `paid: false` when Stripe is silent while a void is settled**, though the lower budget holds at once. Contract section 9, step 2 says so.
- **Lowered and raised again in one month:** the difference is charged again and the money is carried over, as the contract says.

## Not proven

Everything at Stripe was tested against the stand-in only, not against a live account.

## Commands

- `verify-proof.mjs run TADYS09a`: exit 0 in 1578 s. Before it, closed test tenants were deleted from the local test database (`prune-test-tenants.mjs --all`).
- `verify-proof.mjs check TADYS09a packages/server/test/advertising/funds/set-budget.test.ts`: ok.
- `verify-proof.mjs tests` with the eleven groups: 134 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

No frozen contract file was changed. The line in `autobuild/FABLE_OWED.md` is added.

Rule 14: no search; the fixes are the product's own rules and use `feeOf`, `floorOf` and `raiseCost`. Nothing was copied, so `THIRD_PARTY.md` is unchanged.
