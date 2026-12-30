# TADYS11a: review

Verify: exit 0 in 1278 s

One source file was changed, so the full run was made again after it: 60,601 tests passed, 48 skipped, 0 failed.

## Found and changed

1. **A refund could be made twice, or booked back although the customer has it, when two invoices had paid one charge (high in effect, very rare).** `sync.ts` counts the money of a second invoice that only names the charge (TADYS07a). `refund.ts` chose the invoice to refund by the one the row holds, else by any other that was booked. That choice could change while a refund was `sending`: the second invoice pays the charge and is refunded, the answer is lost, then the invoice the row holds is paid too. From then on the refund was looked for on the wrong invoice.
   - After 25 hours, when Stripe has forgotten the key, a second credit note went out. Within 24 hours the reused key led to a refusal, and the money was booked back although it had been paid.
   - Only an invoice made by hand at Stripe, with our metadata and the right lines, leads here; our own code makes one invoice for each charge.
   - Now: `refund.ts` (`RESTS`) always takes the invoice that was booked first, which never changes. New in `refund.test.ts`: `refund: of a charge that two invoices paid`, at once and 25 hours later. Both cases failed before the change.
   - One line in `docs/DECISIONS.md`.

## Checked without a finding

By reading the code and the builder's tests; I made no trial breaks of my own.

- **Order of ledger and Stripe**: rows and bookings are written in one transaction, before any call that moves money. A changed plan or rest writes nothing and asks again. `refund_after` becomes null in the same transaction.
- **Repeats**: webhook, job, staff and a second process all go through `continueRefund`, which looks at Stripe before each call, under one key for each row. Facts read before a later booking cannot undo it: `failed` is final, and `done` does not go back to `waiting`.
- **Failed and refused refunds**: the key `refund_failed:<id>` books back once. After a refusal the sync looks at Stripe again before it books back. 401, 403, 409, 429, 5xx and no answer are no refusal; that 401 and 403 differ from the contract is recorded and right.
- **What failed before**: only refunds of a credit note that exists count, less later retries. The balance part stays with the customer. The credit note goes before the retry, also after a crash.
- **Lead finding**: both transactions ask under the lock, `renew` is looked at first, `open` commits its bookings, and there is one alarm for each stop.
- **Tests**: every title of the brief has cases that check behaviour. The two changed property tests (`amounts.test.ts`, `shared.test.ts`) are stricter than before, not weaker.
- **Rules**: `ledger.ts`, `book.ts` and the stand-in are unchanged; no frozen contract file changed; nothing copied, no dependency, no screen; alarms hold a code and ids only.

## Left as it is

- **A charge paid by two invoices is not paid back by itself beyond the lines of the first one.** The rest counts both payments, so a plan above those lines is refused at the preview: nothing is booked, staff get one alarm and pay by hand.
- **For S11b**: the job reads the invoice the row holds. In that same rare case a `waiting` refund on the other invoice moves on only by its webhook or by `continueRefund`. A loop over `openRefunds` with `continueRefund` would cover it.
- **For S13a**: `beginRefunds` with cause `deleted` for a tenant that was never stopped, with lead finding `open`, answers `isShareOpen: true` without an end and without an alarm, because the age is read from `stopped_at`. The deletion must stop the tenant first, as contract section 13 says.
- **Credit note after a retry**: Stripe refuses it (contract section 0 item 18), so that money waits for staff. This is the contract's choice.

## Not proven

Everything at Stripe was tested against the stand-in only. An invoice paid by several payments has no test, as the builder says.

## Commands

- `verify-proof.mjs run TADYS11a`, first run: exit 1 in 1323 s, one failure outside this step: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has; there is no procedure that removes a policy". Its list of plans held one more plan (`br_pgmz9e`) than a moment before, most likely made by a test running at the same time. The file passes alone (9 tests). As the gate note says, I ran `pnpm db:setup` and `prune-test-tenants.mjs --all`, then the full verify again: exit 0 in 1278 s. That test was not edited.
- `verify-proof.mjs check TADYS11a packages/server/test/advertising/funds/refund.test.ts`: ok.
- `verify-proof.mjs tests TADYS11a` with the 17 titles and the three files: 113 passed.
- `pnpm test packages/server/test/advertising/funds`: 27 files, 1,213 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Rule 14: no search; the change is a query on the product's own ledger. The line for the second look is in `autobuild/FABLE_OWED.md`.
