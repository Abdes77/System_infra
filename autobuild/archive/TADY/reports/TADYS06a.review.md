One problem found and fixed, in a test. No product code and no frozen contract file was changed.

Verify: exit 0 in 1599 s

## Found and fixed

1. **Low: a test claimed a guard it did not prove.** `customer: which card`, "a subscription that has ended, or whose row names another tenant, gives no card" used a second tenant without any subscription, so `cardOf` answered null before it reached the guard. With `current?.customerId !== customerId` removed from `customer.ts`, all 14 cases still passed, although that line keeps the card of one customer from being used for another. The case now gives the second tenant its own subscription with a card, asks for the first tenant's customer, then puts that customer on the second tenant's organization too. It fails without the guard, and it fails without the row check of `currentSubscription`. The code itself was right.

Changed: `packages/server/test/advertising/funds/customer.test.ts`.

## Checked

- **Mutations.** Eight single changes to `charges.ts` and `customer.ts`, each put back afterwards. Seven were caught at once: tenant equality in `fundsCustomer`, `renewal` only, the present budget, paid twice, the lock in `insertCharge`, the comparison with the budget in force, the fee in the floor. The eighth is the finding above. For the new case, the row check in `billing/change.ts` (protected) was also changed for one test run and put back; git shows no difference there.
- **Charges against contract sections 6 and 8**, and the constraints of migration 4105: period, floor, a charge of 0, budget in force, a void charge, a stale row of the caller. Everything that decides is read again under the lock on `ads_funding`.
- **Currencies.** Stripe's page fetched again on 22 December 2026 and compared by script: the same 134 currencies, the same 16 marked as zero-decimal, UGX and ISK as "Special cases" says. The minimums in the test were compared with the page by eye.
- **The floor table (deviation).** Reasonable: the page asks for the worth of the settlement currency's minimum, and `docs/ACCOUNTS.md` names a US account. By my own knowledge of exchange rates, not a source, every floor is above 0.50 USD. The rates are not checked by anything at run time.
- **The rig.** Its clock reaches the stand-in first, then the code. A wait at a point lets the other call commit on the same row before the first goes on, since points lie outside transactions. The stand-in's ids are random (72 bits), as are plans and tenants, so files do not meet.
- **`book.ts`**: the functions taken out do what the old code did; its tests are unchanged and pass.
- Nothing was copied from outside, so `THIRD_PARTY.md` needs no row. No secrets, no stubs. The step added no screen.

## Commands

- `node autobuild/steps/verify-proof.mjs tests TADYS06a '<the six describes>' packages/server/test/advertising/funds`: 355 passed, before my change; `customer.test.ts` again after it: 14 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after my change.
- **Full run, made again because a test file changed**: exit 0 in 1599 s, 56,107 passed, 48 skipped, 0 failed. It ran on the branch as it is now, with the later merge of `main` (1c5ea1ca4) in it.
- `node autobuild/steps/verify-proof.mjs check TADYS06a packages/server/test/advertising/funds/charges.test.ts`: ok.

## Seen and left

- **S07a:** `applyPaid` writes the tax of the row it is given, also null. The caller must put the invoice's tax in first; nothing refuses a paid charge without one.
- The builder's report names its own run (1716 s); the proof now in `.tmp` is the one of 1599 s.
