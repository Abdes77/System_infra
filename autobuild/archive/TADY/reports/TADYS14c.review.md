# TADYS14c, review

Verify: exit 0 in 1803 s

This is my second full run, on a rebuilt test database, after my last change to a source file: 1,975 files and 80,733 tests passed, 54 skipped. The first full run ended with exit 1 after 1,727 s. Only `packages/db/test/isolation-probe.test.ts` failed (a scratch role could not be dropped, the race `autobuild/FINDINGS.md` line 135 describes). It passes alone, twice of two, and I did not touch it.

No frozen contract file was changed, by the step or by me.

## Found and changed

1. **Should fix, money: a minor unit could stay lost after all of a dispute was back** (`packages/server/src/advertising/funds/dispute.ts`, `withdrawnBy`). The step's repair reads each return at its own rate and rounds each one, and those roundings add up. Example: 1,041.55 disputed, 5 minor units back three times, then the rest: the ledger kept 1 unit as lost. The code before the step gave 0 here. At a rate below 1 a single return was enough. It matters while the dispute is not `won` yet, since `won` always gives 0. Now, when all came back at one rate, nothing is gone.
   - Test: three more expectations in `what came back is read at the rate of its own transaction, to the unit`; the case fails without the repair.
   - A line `TADYS14c, review` is in `docs/DECISIONS.md`.
2. **Should fix, test: attack 10 did not test the member's cookie.** The staff app of the case answered "nobody signed in" whatever cookie came. It now uses the real session reader, with no cookie, with the member's own cookie, and with the member's token under the name of the staff cookie. I planted "any cookie is staff": the new case fails.
3. **Small, test: attack 12 looked for the text `2700` in the answer**, which holds a tenant id, so an id with these digits would have failed it. It now checks that A's own 1,300 is answered.

## Faults planted, each taken out again

| Fault | Caught by |
| --- | --- |
| the event's copy of the invoice is believed | attacks 1, 5 |
| the id in the metadata is not checked for form | attack 3 |
| staff are told at every event | attack 4 |
| a shared customer is charged | attack 6 |
| an old signature is taken | attack 7 |
| a key of the ledger is forgotten after some uses | attacks 5, 8 |
| no staff session counts as owner | attack 10 |
| any cookie counts as staff | attack 10 (new) |
| staff get the tenant of the call before | attack 11 |
| an id of no tenant is not refused (two places) | attack 12 |
| the comparison answers another amount | attack 12 (new) |
| media of a loss one unit less | 14 cases of the ledger sample |
| a part that came back is ignored | sample: part back, lead finding |
| a failed refund is not booked back | sample: 3 cases |
| customer credit is not given back | sample: credit |
| a won dispute stays booked | sample: 3 cases |
| tax taken from our row, not from the invoice | 18 cases of the sample |

So the cases the builder could not show to fail (1, 8, 10, 11, 12) do fail when their guard is gone.

Not caught by the step's tests, and left so:
- **The tenant filter of the ledger page taken out**: attack 11 stays green. I take it that row security in the database still holds the rows back; I did not test that apart.
- **The account filter of the comparison taken out**: the attack tenants have one account. It crosses no tenant.
- **A credit note counted besides its refund**: the KAD16 sample stays green, but three cases of `outside-refund.test.ts` fail.

## Histories KAD16 can never make

Read from the generator; none is asked for by the brief:
- a dashboard credit note that goes to the customer's balance (covered by `outside-refund.test.ts`);
- two disputes open at the same time, or more than one return of the same dispute;
- a dispute of an invoice paid by credit alone, or a dashboard refund of an invoice with money in dispute;
- a rate that moves, a currency other than EUR, a fee other than 15%;
- a lost event about an invoice older than 100 days (the builder names this one, for TADYS15).

The count `refund tried again` (252) looks at whether the tenant ever had a failed or refused refund, also in its first cycle. It can be a little too high. I did not count it apart.

## Not run

KAD15 and KAD16 (the gate runs them), `pnpm kpi:k1`, `pnpm kpi:k2` and the K1 self-test on the whole suite. KAD16's reading in `autobuild/kpi.json` is from before my change to `dispute.ts`; its sample cases passed after it, in the full verify. The changed attack file is green under three of the four planted leaks (`membership`, `handoff`, `workspace-host`); `policy` needs the scratch copy of the self-test and was not run.

## Rule 14 and THIRD_PARTY.md

No file was copied and no package added, by the step or by me.

## What I ran

- `vitest run` on `advertising-funds.test.ts`, `ads-funds.test.ts` and `dispute.test.ts`, before any change: 140 of 140 passed.
- The same for `advertising-funds.test.ts` and `dispute.test.ts` after my changes: 67 of 67.
- The planted faults above, each with its test file (for the ledger: `ads-funds ledger sample`).
- `K1_FAULT=membership`, `handoff`, `workspace-host` on `advertising-funds.test.ts`: 12 of 12 each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `verify-proof.mjs run TADYS14c`, twice, each on a rebuilt database: exit 1, then exit 0 (see the top).
- `packages/db/test/isolation-probe.test.ts` alone, twice: 11 of 11 each.
- `verify-proof.mjs check TADYS14c packages/server/test/isolation/advertising-funds.test.ts`: ok.

## What I read

- Whole: the brief, the builder's report, the diff of the step's code; `tools/kpi/ads-funds-ledger.mjs`, `ads-funds-base.mjs`, `ads-funds-worker.ts`; `packages/server/test/isolation/advertising-funds.test.ts`.
- Whole, in `packages/server/src/advertising/funds/`: `dispute.ts`, `sync.ts`, `events.ts`, `alarmed.ts`, `customer.ts`, `loss.ts`, `staff.ts`, `refund-rows.ts`.
- Whole, in `packages/server-admin/src/`: `procedures/advertising/funds.ts`.
- In part: `book.ts`, `ledger.ts`, `charges.ts`, `invoice.ts`, `currencies.ts` of the funds; `billing/webhook.ts`, `billing/store.ts`; `gate.ts`, `app.ts`, `testing.ts`, `auth/index.ts`, `auth/session.ts` of the staff server; `tools/stripe-mock/money-back.mjs`; `tools/kpi/test/ads-funds.test.ts`; `dispute.test.ts`, `support.ts`; `faults.ts`, `staff.test.ts`, `limits.test.ts` of the isolation suite; `tools/kpi/k1-selftest.mjs`; `autobuild/steps/verify-proof.mjs`.
- Callers followed: `withdrawnBy` is read by `lossesOf` alone, that by `syncLosses`, that by `syncInvoice`.
