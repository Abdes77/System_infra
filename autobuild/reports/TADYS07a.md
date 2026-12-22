STATUS: DONE

TADYS07a: money counts when it is paid. `syncInvoice` in `packages/server/src/advertising/funds/sync.ts`, `fundsAlarm` and `setFundsAlarm` in `alarm.ts`, `windDown` in `stop.ts`.

Verify: exit 0 in 1753 s

## To decide: "not paid" raises an alarm

The brief lists "not paid" among the refusals, and each refusal raises an alarm. I built it so. It has a side effect: **every** sync of an invoice that is still open raises `invoice_mismatch`. That will happen for each declined card once S07b sends `invoice.payment_failed` here, and for each unfinished charge every 15 minutes once the job of S10 runs. No money goes wrong, but staff would be flooded and could miss a real mismatch.

I would raise it only for invoices that are `paid`. The change is in `syncReceived` (`sync.ts`), in the branch that answers `invoice_mismatch`: answer `NOTHING` for a `draft`, `open` or `uncollectible` invoice. The test is `sync: refused`, "not paid". S07b is the step to settle it in.

## Done when

1. **`sync.test.ts`**, 53 cases in the six named groups, all passed. Command: `node autobuild/steps/verify-proof.mjs tests TADYS07a '<the six groups>' packages/server/test/advertising/funds/sync.test.ts packages/server/test/advertising/funds/invoice-race.test.ts`, exit 0.
   - `sync: a paid invoice`: ledger, charge, budget in force, event; also a closed tenant, a renewal for a month ahead, an invoice found by `chargeId` alone, one voided at Stripe, one that is gone.
   - `sync: repeated and at once`: again after 40 days, four calls at once, a call with an old reading, a booked invoice whose metadata is turned to another charge.
   - `sync: refused`: every case of the brief; also the ledger's currency, a wrong total without tax, a refused void.
   - `sync: which money counts`: every case of the brief; also a payment record, a payment that is too small, a second invoice for one charge.
   - `sync: void and paid`: every case of the brief; also the budget for next month, and three syncs at once.
   - `sync: after a stop`: void and unpaid charges, and `windDown` itself.
2. **Each refusal** leaves no ledger row and calls the listener once with ids only. Most refusal cases compare the whole alarm (`expectRefused`); the wrong total without tax compares only the code and that nothing is booked.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
4. **Full run**, last and only once: 56,245 passed, 48 skipped, exit 0. No source file changed after it began. `node autobuild/steps/verify-proof.mjs check TADYS07a packages/server/test/advertising/funds/sync.test.ts` reads this report, so it is run right after writing it.

**Mutations.** 22 single changes to `sync.ts` and `charges.ts`. The first round caught 14. I added cases for seven of the other eight and ran those again: caught. The last one is the guard "a paid charge is never ended" in `endWithoutMoney`. I know of no way to reach it, so no test covers it; it stays because the damage would be large.

## For the review: what a tenant pays in all

Fee 15%, without tax, A paid after B replaced it:

| Case | A | B | Due after A | Paid in all | B alone |
| --- | --- | --- | --- | --- | --- |
| raise, 100 to 200, then to 300 | 50 + 7.50 | 100 + 15 | 50 + 7.50 | 115 | 115 |
| `first` of 100, then of 200 | 70 + 10.50 | 140 + 21 | 70 + 10.50 | 161 | 161 |
| two renewals, 100 then 300 | 100 + 15 | 300 + 45 | none here; S10 makes it from what is left | depends on S10 | 345 |

Where it can differ from "B alone": two fees and two taxes are rounded instead of one, so it can be a minor unit or so more. When A cost more than B, the tenant has paid A, and the surplus is carried over as advertising money.

## For the next steps

- **S07b, giving credit back:** its place is in `syncInvoice`, after the charge is found and before `changeFunds`. `isMatch` and `isCovered` are pure and can be asked there. `endWithoutMoney` ends the charge afterwards.
- **S11a, S12:** the later stages go into the `apply` of `syncInvoice`, after `syncReceived`; `Stage` carries rows, events and one alarm. `opts.refused` is not there yet. An invoice whose metadata was edited after it was booked raises no alarm and is still found by its id.
- **S10:** a deleted invoice names no customer, so its sync answers nulls and stamps nothing; `ensureInvoice` forgets it at the next try.
- **Callers of `windDown`** settle the voids with Stripe after the commit.
- **Live check:** `starting_balance` and `ending_balance` for an amount that is too small are still unconfirmed (contract section 15). If Stripe left `ending_balance` empty, an invoice paid from credit would raise an alarm and not be booked.

Deviations:

- `invoice.ts`: `INVOICE_KIND`, `invoiceAt`, `customerIdOf` and `isRight` are exported and one comment changed. `charges.ts`: new `chargeOfInvoice`. Both files are outside "Owns"; the alternative was a second copy.
- `index.ts` exports only `setFundsAlarm` and its types; the rest is used inside the folder.
- `support.ts` got `fund`, `chargesOf` and `ledgerRows`.
- Before the full run I deleted the closed test tenants of my mutation runs from the local test database (`pnpm db:setup`, `tools/db/prune-test-tenants.mjs --all`).

Skipped: none.

Rule 14: no new search; contract section 1 names the code to use. Used: `stripe` with its own list paging, `tenantOfCustomer`, `changeFunds`, `bookEntry`, `readState`, `applyPaid`, `insertCharge`, `markVoid`, and the stand-in in the tests. Stripe's pages on the invoice and the invoice payment were read on 22 December 2026. Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the eight `- TADYS07a:` lines in `docs/DECISIONS.md`.
