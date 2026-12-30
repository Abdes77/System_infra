STATUS: DONE

Verify: exit 0 in 1763 s

`attemptCharge` claims a try by its lease, makes the invoice, pays, syncs, and stores a failure with its event, plan and message in one transaction. A failure changes nothing else.

## Done when

| Item | Proof |
| --- | --- |
| `agreement.test.ts`: `agreement` | 3 cases: recorded with person, time, percentage, budget and audit row; refused for the system, staff, and staff in the workspace; higher fee waits, lower one holds |
| `attempt.test.ts`: `attempt: paid`, `each failure`, `address corrected`, `plan of tries`, `lease`, `refused`, `a draft made anew`, `never a debt` | all present and passed |
| `tell.test.ts`: `tell: renewed` | 9 cases: amounts apart, in EUR, JPY, USD, TWD, SEK; one message per month and person, also after a repeat |
| `packages/server/test/notifications/kinds.test.ts` unchanged | passed; the file is not edited |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each |
| Proof of the full run | `node autobuild/steps/verify-proof.mjs check TADYS08 packages/server/test/advertising/funds/attempt.test.ts` |

- The three new test files: `npx vitest run packages/server/test/advertising/funds/{attempt,tell,agreement}.test.ts`: 56 passed.
- `packages/server/test/advertising`, `billing` and `notifications` together: 41 files, 1,019 tests passed.
- Eight deliberate faults put into the code one at a time: seven were caught. The eighth (a check in `syncInvoice` that `dedupeKey` made superfluous) showed no difference, so I removed that check.
- `a charge follows it to its end` (the longest sequence of tries) passed 20 of 20 under load, at most 2.2 s.

**Full verify: the first run failed, the second passed.** Run 1: exit 1 after 1,647 s. All 12 cases of `apps/client/test/page-data-settings.test.tsx` failed, a browser test this step does not touch; the first one ran into the 5 s limit. Alone the file passed, 12 of 12. After `pnpm db:setup` and pruning the test tenants, run 2 on the same source: 58,348 passed, 48 skipped, exit 0. The cause of the failure in run 1 was not found.

## For the reviewer

- **One gap in "not tried again after the bank asked".** If the process dies after the bank's answer and before it is stored, the job tries the card once more when the lease has run out. No money moves twice; the bank asks again. Nothing on our side knows the answer then. It is in `docs/DECISIONS.md`; no test covers it.
- A try a person asked for after the bank's request that ends in trouble at Stripe does not start the plan again.
- After an answer `stripe` the invoice is synced first, so a payment that was made is not told as a failure.

## For the next steps

- **S09a:** `recordAgreement` also refuses an actor with a `staffId` (support access); `setBudget` should check the same. Its answer (before and after) belongs in `audit`. Call `attemptCharge` with `{ asked: true }`. `tax_location` already comes with a fresh portal link.
- **S09a:** an unpaid charge keeps the `fee_bp` it was made with, also when a person has since agreed to a lower one; the claim compares only the budget. `setBudget` must replace such a charge if the lower fee is to hold for it.
- **S09a, S10:** `unsettledVoids(db)` in `charges.ts` lists the voids Stripe has not been told of.
- **S10:** a renewal of 0 has no invoice and so no sync: call `tellFunds(db, 'renewed', charge, deps)`. Every other renewal is told by `syncInvoice`.
- **S10:** `attemptCharge` throws only for faults of ours; the lease then runs out after 10 minutes. It does not look at the feature key.

Deviations:

- `sync.ts` (outside "Owns"): it tells `renewed` in the transaction that books the payment. A renewal paid on Stripe's page is seen only by the webhook, so telling it from `attemptCharge` would miss it.
- `charges.ts` (outside "Owns"): `unsettledVoids` added; `isUnpaid` moved here from `sync.ts`.
- `invoice.ts` (outside "Owns"): two plain errors are now `NotChargeable`, with the same messages, so that a tenant without a customer of its own ends as `stripe`.
- `index.ts` is unchanged: nothing outside the folder needs these functions yet.
- `paid_without_money` is still raised twice (note 3 of the orchestrator): merging the two could lose an alarm.
- Prices and texts are in English only, as both catalogs.

Skipped: none.

Rule 14: no new search; contract section 1 names the code to use. Used: `stripe` and its error classes, `createPortalLink`, `tenantAdmins`, `notify`, `defineNotificationKind`, `currencyDigits`, `Intl.NumberFormat`, `changeFunds`, and the stand-in in the tests. The error codes were checked in `docs.stripe.com/error-codes.md` on 22 December 2026. Nothing was copied, so `THIRD_PARTY.md` is unchanged. No screen was left out.

The choices are the ten `- TADYS08:` lines in `docs/DECISIONS.md`.
