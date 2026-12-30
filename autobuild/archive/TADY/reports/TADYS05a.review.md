No changes needed.

No source file, test or frozen contract file was changed by this review, so the builder's full run still counts and was not repeated.

## What I checked

- **The diff**: `invoicing.mjs`, the changes in `server.mjs`, `invoicing.test.ts`, the DECISIONS lines, against the brief and sections 6, 7 and 15 of the contract.
- **Stripe's pages, fetched on 22 December 2026.** Read, without their JSON examples: `api/idempotent_requests`, `invoicing/customer/balance`, `api/invoices/create`, `finalize`, `pay`, `void`, `delete`, `api/invoiceitems/create`, `api/invoice-payment/object` and `list`. Searched for the points the code uses: `currencies`, `error-codes`, `tax/customer-locations`, `error-low-level`, `api/invoices/object`. States, fields, codes and the whole table of minimum amounts agree with the code.
- **Money**: the balance arithmetic by hand for a credit, a debit, a rest under the minimum with either, a negative total, and a void. `ending_balance` less `starting_balance` is the total in the case under the minimum, as section 7 of the contract needs.
- **Keys**: errors are saved only after the parameter checks; the work and the saved answer are done before the first webhook; the old routes still save only successes.
- **A small script against the running stand-in** (removed again): voiding a planted invoice, a key used on another route, `expand[]=payments`, a negative invoice, paying with the default card. All as expected.

## Commands

- `node autobuild/steps/verify-proof.mjs check TADYS05a tools/stripe-mock/test/invoicing.test.ts`: ok.
- `vitest run tools/stripe-mock/test packages/server/test/billing packages/server-admin/test/credits`: 28 files, 358 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Seen and left (minor)

- A used key sent again with parameters that are themselves refused answers `parameter_unknown` (or the like), not `idempotency_error`. It is refused with 400 either way, and no page says which check comes first.
- The minimum is that of the invoice's currency. Stripe also applies the converted minimum of the account's settlement currency; the stand-in has no rates. The code says so only for currencies outside the table.
- The points under `Not confirmed:` in the builder's report stay open for the live check.
