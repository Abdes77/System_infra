# TADYS10: review

Verify: exit 0 in 1537 s

No product code needed a change. Three rules of the renewal's amount were right but not proven, so I added three cases to `renewal.test.ts` and made the full run again: 60,488 tests passed, 48 skipped.

## Found and changed

All three are gaps in the tests (low). In each, the code could be broken and all 168 tests of the step's three new files still passed; now a case fails.

1. **The 14 days after which nobody manages an account** (contract 17.4, rule 2) count from the day the first charge was made, not from the day it was paid. New case: made on 12 December, paid on the 15th; on the 27th only the 300.00 that are open are kept, 654.83 charged.
2. **A day corrected later** (`corrected` rows) counts in what is booked of the open days. New case: 2,300.00 charged; without the corrected rows 2,340.00.
3. **Collection begins with the first charge whose money came**, also when a newer first charge exists that nobody paid. New case: 2,100.00 charged.

Cases 2 and 3 run in all three ways (no port, a port that answers 0 and 0, the key `finder.core`).

## Four renewals by hand

| Case | Left | Needed | Carried | Charged |
| --- | --- | --- | --- | --- |
| 3,100.00; A at 60.00 a day to 26 December, B at 0 to the 20th; 27 December | 1,540 | 11 × 100 − 360 = 740 | 800 | 2,300.00 |
| 1,000.00 with a share: claimed 400, open 300, settled to the 25th | 400 | 6 × 19.36 + 300 = 416.16 (6 × 32.26 is less) | 0 | 1,000.00 |
| late, 8 January, settled to the 5th | 520 | 2 × 100 = 200 | 320 | 24 × 100 − 320 = 2,080.00 |
| begun and paid on 2 January by a first charge that was replaced | 3,000 | 0 | 3,000 | 30 × 100 − 3,000 = 0 |

The tests expect the same amounts.

## Looking for a month charged twice

- **By reading:** the month is decided under the lock on `ads_funding`, only one month can be due, and a unique index allows one renewal per month that is not void. No replacement is tried while Stripe has not been told of a void.
- **By a random test, not kept in the repository:** 150 histories of 45 steps each: declined cards, payments on Stripe's page in the middle of a run, kills at random points, two jobs at once, a job beside `setBudget`, budgets of 310, 315 and 320. There was never more than one payable invoice once the voids were settled, what was left never reached what a second charge for a month would leave, and at the end the ledger matched the invoices paid at Stripe. It had no spending above 0, no stop and no share of lead finding.
- **By breaking the code:** I made 26 small faults in `renewal.ts`, `job.ts` and `amounts.ts`. 21 were caught at once and three led to the cases above. The other two change nothing that can be seen: the ledger refuses spending without an account, and `attemptCharge` checks the lease itself. The builder's eighth break, which was not repeated, is among those caught.

## Checked without a finding

- Phases, their order and the limits (10 invoices, 15 minutes, a day, 150 days, 14 days) against contract section 10.
- `support.ts` and `set-budget-race.test.ts`: only the stand-ins of the job were replaced, by the real one; every expectation stands.
- Tenant boundary: every query names the tenant; the job reads no payload; the isolation case passes.
- The deviations in the report are sound. The files changed outside "Owns" are small wiring.
- No secret, screen, stub or changed frozen contract file. Nothing was copied, so `THIRD_PARTY.md` is unchanged.

## Left as it is

- **A stop and a new start while Stripe is silent can collect one month early.** A renewal for January is open, the tenant stops, and Stripe does not answer. The tenant starts again, and only then the renewal turns out to be paid. The new first charge is not made cheaper by it (`countVoid`, contract section 7), so both are paid. The money is not lost: it is in `left` and lowers the next renewal. This rule is from S07a, not from this step. I found it by reading and did not run it; it is worth a look in the second review.

## Not proven

Everything at Stripe was tested against the stand-in only, not against a live account.

## Commands

- `verify-proof.mjs run TADYS10`: the first run ended with exit 1. One test failed, `tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff ..."), by its limit of 120 s. It passed alone. My random and mutation runs had left about 3,900 test tenants, the likely cause. As the gate note says, I ran `pnpm db:setup` and the prune, then the full run again: exit 0 in 1537 s.
- `verify-proof.mjs check TADYS10 packages/server/test/advertising/funds/job.test.ts`: ok.
- `verify-proof.mjs tests` with the titles and paths of the plan: 8 files, 337 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

The line for the second look is at the end of `autobuild/FABLE_OWED.md`, as the brief asks.

Rule 14: no search; only tests were added.
