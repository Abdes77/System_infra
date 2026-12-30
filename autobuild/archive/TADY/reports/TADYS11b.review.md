# TADYS11b: review

Verify: exit 0 in 1342 s

One source file was changed, so the full run was made again after it: 60,660 tests passed, 48 skipped, 0 failed. `verify-proof.mjs check TADYS11b packages/server/test/advertising/funds/stop.test.ts`: ok. Before it, `stop`, `spend-open`, `closeout`, `port` and `job.test.ts` and `isolation/jobs.test.ts` were run by themselves (190 passed), and `--only typecheck`, `--only lint`, `--only check` exit 0.

## Found and changed

1. **A refund that never came (medium; money of the customer, a rare order of events).** A tenant stops with money left, begins again, does not pay the new first charge, and then loses the feature key.
   - `setBudget` had cleared the day of the refund. The closing job voided the unpaid `first` on its next run but left `renew` true.
   - The rule that would have ended collection (a `first` unpaid for 14 days) looks at unpaid charges only, so it could never apply to the void one, also after the key came back. The old money stayed without a day, and nobody was told.
   - Now, in `packages/server/src/advertising/funds/job.ts` (`endUnpaid`): when the closing job voids an unpaid `first`, collection ends by `windDown` with 30 days, as for an abandoned one. No budget is in force at that moment, so nothing that was paid for is ended. An unpaid raise or renewal still leaves `renew` as it was.
   - New case in `closeout.test.ts`: `stopped, begun again, not paid, and then without the key: what was left still goes back`. It failed before the change.
   - One line in `docs/DECISIONS.md`.

## The two questions of the brief

- **Spending booked late**: stop, job and refund were followed in the code and the tests. `spendOpen` is asked before lead finding and before any plan; the day of the refund stays; what is booked meanwhile lowers what goes back; the wait ends at the latest 35 UTC days after the stop.
- **A refund that never comes**: finding 1, and the cases under "Left as it is".

## Checked without a finding

By reading the code and the builder's tests; apart from the new case I made no trial breaks of my own.

- **Once**: `refund_after` is cleared in the transaction that writes the refund rows. When nothing can go back it is cleared under the lock, and only while it is still due. Kills, a second worker and three at once are tested.
- **A restart between the look and the refund**: `beginRefunds` looks at `renew` first under the lock.
- **The key**: each job asks for it itself, so the two never both work for one tenant by its state at the start of a run. The closing job has no try and no renewal.
- **Stop**: dates only move forward, `stopped_at` stays at the first stop, unpaid charges are void before Stripe is called, and a silent Stripe leaves the void to the job.
- **Tests**: every title of the brief has cases that check behaviour. The changed case in `job.test.ts` and the changed isolation entry are not weaker.
- **Rules**: `refund.ts` and `sync.ts` unchanged; no frozen contract file changed; nothing copied; no dependency; no screen; audit rows hold ids and codes only.

## Left as it is

- **Key taken away while a paid budget is in force, and nobody calls `stop`**: the money stays. The contract names no stop there. The builder's report asks for a decision on who calls `stopFunds`; that is still open.
- **Spending corrected downwards after the refund was planned** waits for staff (S13a), since phase 4 plans once.
- **Open from the review of S11a**: when a second invoice made by hand at Stripe paid a charge, a `waiting` refund on the invoice the row does not hold moves on only by its webhook or by `continueRefund`; the job does not read that invoice. No money is lost by it, but the refund can stay `waiting`, which will hold a deletion (S13b).
- **Audit rows while lead finding stays open**: one every 15 minutes for one tenant, for up to 28 days, as the brief sets the rhythm.

The line for the second look is in `autobuild/FABLE_OWED.md`, as the brief asks. `autobuild/state.json` was already changed when I began; I did not touch it.

Rule 14: no search; the change is platform-specific glue and reuses `windDown`.
