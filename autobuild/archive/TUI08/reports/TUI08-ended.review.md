# Review: true words for a cancelled or ended subscription (TUI08, commit c45fc066c8, joined a1e6e45c60)

**This change: SHIP, with the repairs below. The joined HEAD: NOT, for finding A, which comes from the join with main and not from this change.**

No commit made. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed.

## Open, blocks the joined HEAD (not repaired: another step's code, and it deletes data)

- **A. Serious. The join with main lost the guard of `tenants.delete` against a reopened workspace.** Main's lifecycle deletion replaced `procedures/delete.ts`. In 8b5fe3d469 that file set `platform.tenants.removal_started_at`; now no product code sets it, while `procedures/reopen.ts` and `tenants.ts` still read it. A workspace opened and closed anew during the deletion, or one whose restore began meanwhile, is deleted (200 instead of 409), and one whose deletion has begun can be reopened. 6 tests of `packages/server-admin/test/tenants/reopen.test.ts` are red, the same six in two runs. The mark belongs in `packages/server-admin/src/lifecycle/delete.ts`, under `lockTenant`, before anything is removed.
- **B. Tests only.** `packages/server/test/billing-stage/trial-old-form.test.ts` (2) and one of `packages/server-admin/test/trials/trials.test.ts` ("limits that staff set hold in the trial") are red, twice. They plant the old double-encoded JSON through the driver, and main's `packages/db/src/json-types.ts` no longer writes it. The planting must go through SQL (`to_jsonb($1::text)`).

A and B were not run on HEAD without my repairs; my diff touches none of these files or what they call.

## Repaired

1. **Medium. The reminder `trial_ending` asked every trial for a payment method** and said that it becomes read-only. It goes to trials with a card too, cancelled or not. The notice kind stays (no migration); the mail now has the texts `trial_card` (the card is charged on the date) and `trial_cancelled` (it ends on the date, nothing is charged). Two tests, plus the body of the card-less mail.
2. **Medium. A member read "Your subscription is paid up." also where there is no subscription.** He now reads "No payment is overdue for this workspace.", true in every state without a debt, and it tells him nothing new. The payer keeps the old sentence.
3. **Small. Staff read "Locked: payment is overdue" of a closed workspace that owes nothing.** Two tests.
4. **Small. Staff read "Paid" (billing tab) and "In good standing" (overview) of a free customer**, one billed elsewhere or an ended trial. Both say "No payment is overdue".
5. **Test only.** "Ended, then a first payment that never came" had no case; added.

Four existing expectations held the untrue sentences ("Your subscription is paid up." for a member, "Paid", "In good standing") and were changed to the new ones. `ar-XB.json` is generated.

## Planted faults

24 parts were taken out or changed one by one: 22 went red at once. Two stayed green, the card-less mail's body and the never-begun subscription; both now have a test and are red. Each repair 1 to 4 was seen red without it.

## Answers

- **Access, limits, state:** unchanged. `cancel_at_period_end` of our row is read only for texts; no SQL function decides by it.
- **What members learn:** new are `endsAt`, and `subscribed: false` after the end. The payer's name and address were already in the answer; the page now shows them in two more states. No amount.
- **`cancel_at`:** equal to the period's end is stored as `cancel_at_period_end`. Any other day, also when the period moves away from it later, is stored as `false`: the pages then say it is paid, and the trial mail that the card is charged. A sentence without a migration is possible: a current row with `canceled_at` set and `cancel_at_period_end` false can say "is cancelled and will end; the date is not known here". That Stripe sets `canceled_at` then is from memory, not checked. Not built.
- **Owed after the end:** the clock runs on, and overdue, read-only or shut stays the sentence.
- **Dates:** the pages use the reader's language and browser zone; the mail uses UTC and says so.
- **Old and new, both ways:** the fields are optional; without them the page shows the general sentence. Page side tested, the rest read.
- **Queries (read, not counted):** `billing.status` +2 for a member without a subscription, +4 with one, +2 for a payer with one. `tenants.get` and `overrides.get` +1 each, `tenants.list` 0.
- **The join** kept both sides in `overrides.ts`, `tenants.ts` and `overview.tsx`. For `delete.ts` see A.

## Listed, not repaired

- A workspace billed outside Stripe: the payer reads "There is no paid subscription for this workspace yet." We do not store that it is billed elsewhere.
- Two subscriptions, a cancelled trial beside one that goes on (staff made it by hand): the trial lines and the mail say that the card is charged.
- A trial that staff made at Stripe without a card also reads that the card is charged, as on the page before.
- `ended ... at` falls back to `canceled_at` when `ended_at` is missing; that is the day of the request. Our webhook always stores `ended_at` when Stripe sends it.

## Run

- Own database `erp_rev_e3`, one worker, dropped. Green: `packages/server/test/billing` and `packages/server-admin/test/overrides` (all files), `billing-stage` except B, `packages/server-admin/test/tenants` except A.
- **`packages/server/test/isolation` is not proven whole.** The long run was stopped at 02:50 for the deadline and does not name the files it had finished. In it `inbox.test.ts` (1) and `changes.test.ts` (5) failed, the ones with times at 5 and 10 s limits. Alone, `changes`, `billing` and `client-functions` are green; `inbox.test.ts` was **not** repeated.
- `test/email/union.test.ts` green; the rest of `test/email`, `packages/db/test/platform/billing*` and `delete-cancels.test.ts` have no confirmed result.
- Both apps: billing and tenant page tests and `packages/i18n/test`, 514 green. Typecheck of all packages, `pnpm check` and biome green.
- Not done: a look in a real browser (texts only; the component tests run the accessibility check), `pnpm verify`.
