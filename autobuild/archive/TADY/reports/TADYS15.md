STATUS: DONE

# TADYS15: an agent that did not see the work looks for lost money

Six faults found and repaired, each with a named test. 51 cases `TADY dodge`. With the source of before this step 16 of the then 50 cases failed (listed under `Repaired:`); now all pass.

Verify: exit 0 in 1954 s

The first full run passed (80,784 tests passed, 54 skipped by the suite's own rules), on a test database rebuilt just before it. No source file changed after it.

## Done when

| Item | Command | Result |
|---|---|---|
| `dodges.test.ts`, `describe('advertising funds: dodges')`, at least 15 cases | `pnpm vitest run packages/server/test/advertising/funds/dodges.test.ts` | 51 passed |
| a renewal paid after a stop and a new start, all forms | the same | dodges 23 to 31 (three states of the new `first`, three ways of being told), 32 and 33 |
| many invoices of a stopped tenant | the same | dodges 34 to 37, and 51 |
| the four test folders and the isolation file | `pnpm vitest run packages/server/test/advertising packages/server/test/billing packages/server-admin/test/advertising packages/server-admin/test/export-delete packages/server/test/isolation/advertising-funds.test.ts` | exit 0, 62 files, 1,849 passed |
| KAD15 | `node tools/kpi/ads-funds.mjs --only KAD15 --gate` | exit 0: 0 of 10,000 tenant months wrong (1,000 tenants, SIGKILL at each of 13 points) |
| KAD16 | `node tools/kpi/ads-funds.mjs --only KAD16 --gate` | exit 0: 0 minor units of difference in 0 of 1,000 tenants, 5,174 invoices |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, after the full run |
| proof | `node autobuild/steps/verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts` | `verify-proof check TADYS15: ok` |

## The lines asked for

Renewal paid after a new start: **January was collected twice; repaired.** The case: 310.00 a month (10.00 a day) in force, December spent to the day, 50.00 left on 27 December; the renewal of 310.00 is declined; stop while Stripe is silent; 620.00 ordered the same day, so the new `first` is 100.00 (5 days) + 620.00 (January) - 50.00 = 670.00. Then the 310.00 turn out to be paid. January should cost 620.00.

| New `first` | Told by an event, or by the job | Told by the close-out job (key off) |
|---|---|---|
| unpaid | before: 930.00 for January (310.00 + 620.00). Now: 620.00 (the 670.00 becomes a `first` of 360.00) | 310.00 came in, the `first` is void; all 360.00 left goes back |
| refused by the card | before: 930.00. Now: 620.00; only 360.00 is ever tried again | the same as unpaid |
| paid already | 930.00 is in, 310.00 of it stays in what is left; the renewal for February costs 310.00 and not 620.00 | all 1,030.00 left goes back |

A `first` that is paid while the void is open cannot come about by a try (`mayTry` refuses); it can only be one that cost 0 (dodge 32). The forms "refused" and "paid" were therefore set by hand. The contract (section 7 step 4) names only a paid `first` or `raise`; the difference is in `docs/DECISIONS.md`.

Many invoices: 300 paid invoices, 150 ms an answer, on the rig's clock. **Before:** the job, cut off at 20 s, and staff, cut off at 30 s, had written no row and paid nothing back after each of three runs; every run began from the start. By the number of questions (10 for each invoice before the first row) a whole run would have needed about 450 s. **Now:** the job pays back 8 invoices a run, each run ends after 6 s, all 300 are back after 38 runs, which follow one another at once; staff need 15 calls of 15 s, 20 invoices each. All were paid back once, and `refund_after` went with the last batch only. These end-to-end numbers come from a one-off measurement that is not kept; the cases 34 to 37 check one call of 300 and whole runs of 14.

Rate of a dispute: Stripe's page (https://docs.stripe.com/api/balance_transactions/object, `exchange_rate`, read 25 December 2026): "Multiplying the source `amount` by the `exchange_rate` gives the destination `amount`, both in their currencies' smallest units. [...] For a zero-decimal currency such as JPY, `1000` JPY converts to `640` USD cents (6.40 USD) at `0.64`, equivalent to `0.0064` USD per JPY. For JPY to USD, the API multiplier is 100 times the whole-unit rate". So the reading in the code was right, and the page now says so for JPY. The guard is built all the same: a rate that does not lead to the first withdrawal is not used, and the proportion is. Cases: JPY at 0.64 (42), JPY at 0.0064 (43), KWD at 0.325 (44) and at 3.25 (45), and a JPY dispute through the ledger (46). Without the guard 43, 45 and 46 were wrong.

## Repaired:

1. **January collected twice** after a stop, a new start and a renewal paid late. Cause: `countVoid` in `sync.ts` let the money of a renewal make no first charge cheaper. Tests: dodges 23, 24, 26, 27, 33.
2. **With many invoices the money never went back**, by the job or by staff. Cause: `beginRefunds` asked Stripe about all invoices before it wrote the first row. Now four at a time for every caller. Tests: 34, 35, 36, and 37 (refused invoices do not hold up the others). With it: refunds that wait at Stripe no longer use up the whole time of a call of staff or of the deletion (51; found by reading, its case was not run on the old code).
3. **A refund ended in `tax_above_rest`** when our rounding and Stripe's differ by a unit after a loss outside, also when staff tried again. Reproduced with 973.91 of media and 200.00 refunded in the dashboard: 1,200.00 are left, Stripe's note would be 1,200.01. It goes out now by a refund of the payment for exactly 1,200.00, and the ledger ends at 0, 0 and 0. Tests: 38 (the note is a unit above), 39 (Stripe refuses it). `splitLoss` is unchanged.
4. **The rate of a dispute** was believed unchecked (`dispute.ts`). Tests: 43, 45, 46.
5. **An old invoice was no longer read** after 150 days although its money could still move: a refund of ours that came back later stayed unknown and the customer unpaid; a dispute we won late was not booked. Tests: 47, 48.
6. **A deletion read the invoices in any order** at its end. Those with a refund of ours, whose money can return, now come first. Test: 49.

The text `delete.advertisingOpen` has one sentence more: "With many invoices you can try again at once: each try gets further."

## Probed:

Run against the stand-in. "Held" means that the attack failed.

| Attempt | Result |
|---|---|
| Three more budgets while the first is being paid | held (1): the highest one paid for is paid once |
| Pay the page of a raise after lowering, Stripe not told of the void | held (2): the budget stays low, the money pays for January |
| Use up customer credit on an invoice nobody paid, three times | held (3): the balance is the same each time |
| Paid out of band; metadata of a dearer charge and another tenant; other currency; total of zero; an old void invoice marked paid | held (4 to 8): nothing in the ledger |
| Job, two of staff and late spending at the same moment | held (9): once, and never what was spent |
| Spend 100 times the money | held (10): the rest is booked as ours, nothing goes back |
| Refund during a dispute, then win it | held (11): paid back once |
| Get back money lead finding used | held (12): settled before the first refund |
| Let renewals grow by never booking spending | held (13): never above the budget, what is kept is bounded |
| Hold the lock of one tenant and change another | held (14) |
| Stop at four points of a running payment | held (15): void, or paid and due back; never payable |
| Failed payment, refund and dispute against the subscription, its stage and its credit | held (16): unchanged |
| Charge without agreement, by staff, at a higher fee | held (17, 50) |
| Order, renew or try with the key off | held (18) |
| Key taken and given back again and again | held (19): while it comes back within 7 days collection goes on; away for good it ends and the rest goes back; a stop works at any time |
| Budgets of 0, below 0, a fraction, NaN, infinite, above what a number holds | held (20): refused, nothing written |
| Name, address, payment link or key in logs, events, audit rows, errors | held (21) |
| Start without any Stripe variable | held (22): it starts and charges nothing |
| Reach `invoices.pay` past `mayTry` | held (40, 41): one caller, a claim before each; `auto_advance` is false on every invoice. No second path was found |
| Order 620.00, lower to 310.00, order 620.00 again on one day | the difference of 220.00 is charged a second time and stays in what is left; the renewal then cost 400.00 and not 620.00. The contract says so (section 9, "Lower"), so it is not repaired; see below |
| Staff put in 500.00, the customer pays 220.00, 600.00 is spent | the 120.00 left goes back: the gift counts as spent first. Never more than was paid |

**Gaps that stay, by reading and not by a test:**

- Deletion, `READ_DAYS`: the last call reads about 75 invoices again, those with a refund of ours first. What can still be missed: with more than about 75 invoices that were paid back, a card refund that comes back in the days since its reading while its event is lost. The customer is then short of that one refund. A dashboard refund missed the same way costs nobody: an invoice is read again before it is paid back.
- After a deletion no ledger is left, so a refund that comes back later (Stripe: up to 30 days) is unknown for every deleted tenant, whatever its number of invoices.
- An invoice older than 150 days whose money has not moved: a refund made in our own dashboard, or a first dispute that late, whose event is lost stays unbooked. A customer cannot cause the first. At most the amount of that invoice, as far as it was not spent, could be spent or refunded; a refund reads the invoice first and Stripe refuses more than is left. One listing over all tenants would close it (`docs/DECISIONS.md`).
- An invoice whose reading fails every time (not a refusal) stops the job's paying back at that batch, as it did before for all of them.

## Deviations:

- Rate: the check compares in our account's currency, within half a unit and a thousandth, not "within a unit" of the disputed amount. At a rate below 1 one cent is several units there, and right rates would be thrown away.
- `apps/admin/src/views/tenants/overview.test.tsx` holds the staff text word for word, so its expected text changed with it.
- KAD15 and KAD16 wrote their rows to `autobuild/kpi.json` and `docs/KPI_LOG.md`; the tool names the step TADYS14c there, not TADYS15.
- Rule 14: nothing generic was built, so nothing was searched or copied.

## Skipped:

None that this step asks for. Everything ran against the stand-in; how the real Stripe rounds a credit note line by line was imitated in dodges 38 and 39.

## For the chain session:

- No migration.
- Lower and raise again in one month charges the difference again and gives it back only in the next renewal. It follows the contract; whether the owner wants it is a question for part 41.
- The port's `setBudget` takes no expected fee: when staff change the fee between the page and the click, the customer agrees to the new one unseen. TADS should compare the fee it showed (read in the code, not run).
