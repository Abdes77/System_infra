No changes needed.

No source file, test or frozen contract file was changed, so the builder's full run still stands. The only edit besides this report is the line in `autobuild/FABLE_OWED.md` the brief asks for.

## What was checked

Read: the step's diff, `book.ts`, `charges.ts`, `invoice.ts`, `deps.ts`, `ledger.ts`, the migration of `ads_charges`, Q41.512, contract sections 0, 4 to 11 and 15, and Stripe's pages for the invoice and the invoice payment. The attacks below were followed through the code; most also have a case in `sync.test.ts`. No new mutation runs were made.

**Money Stripe never took**

| Attempt | Result |
| --- | --- |
| Invoice of another tenant or of a shared customer | The charge is looked up only under the tenant of the invoice's customer; refused |
| Metadata edited before booking | The row that holds the invoice id wins; the tenant and kind in the metadata must still match |
| Metadata turned to another charge after booking | The ledger key exists and that charge does not hold the invoice: nothing |
| Credit balance unchanged, or `ending_balance` missing | Counts as no credit used; refused |
| Debt from before | Taken off what was paid before the comparison |
| Part paid, the rest marked paid out of band; payment record | Only payments through Stripe count; refused |
| Second invoice for one charge | Booked only when it was really paid; without money it ends nothing when the row holds another invoice |

**Repeats and races.** What to book is decided from the row and the ledger read under the lock. An old reading of an open invoice, taken after the booking, changes nothing and raises no alarm. A void is settled in the same transaction that books its money, so a replacement is made cheaper once.

**What a tenant pays in all when A is paid after it was replaced** (fee 15%, no tax)

| Case | A | B alone | Rest after A | In all |
| --- | --- | --- | --- | --- |
| raise to 200, then to 300 | 57.50 | 115 | 57.50 | 115 |
| `first` 70, then 140 | 80.50 | 161 | 80.50 | 161 |
| raise for 50, then for 25 | 57.50 | 28.75 | 0 | 57.50; the surplus media is carried over |
| renewal 100, then 300 | 115 | 345 | B is void; S10 makes it from what is left | to be proven in S10 |

## Left as it is

1. **Low: rounding.** The fee is rounded on A and on the rest separately, so the two can differ from B's fee by one minor unit either way (tried over a range of amounts at three percentages). Tax is rounded separately too. "Never more" therefore holds except for rounding. It follows from contract section 7, which sets the percentage and the media of the new charge.
2. **Medium, for S07b and S10: alarms for unpaid invoices.** Every sync of an open invoice raises `invoice_mismatch`. The brief, Q41.512 and the contract all ask for it, so it stays. But the job of S10 syncs unfinished charges about every 15 minutes, and staff would be flooded. S07b should decide this before the webhook is wired; the builder's report names the branch in `syncReceived`.
3. **Live check still open** (contract section 15): `starting_balance` and `ending_balance` for an amount that is too small. A missing `ending_balance` errs on the safe side: nothing is booked and an alarm is raised.

## Commands

- `verify-proof.mjs tests TADYS07a` with the six groups, on `sync.test.ts` and `invoice-race.test.ts`: 86 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `verify-proof.mjs check TADYS07a packages/server/test/advertising/funds/sync.test.ts`: ok, on the builder's full run (exit 0 in 1753 s). The full run was not repeated.

Rule 14: nothing was copied and no dependency was added; `THIRD_PARTY.md` needs no row.
