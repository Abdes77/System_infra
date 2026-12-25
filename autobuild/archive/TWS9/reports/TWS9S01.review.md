# Review of TWS9S01

Four small problems found and fixed, all in the stand-in: three where it took what Stripe refuses or stores differently, one incomplete fixture. None was serious on its own; each could have hidden a mistake of the adapter (TWS9S01b).

## Found and changed

1. **An empty value in a form was accepted** (low). `client_reference_id=` passed, and the SDK sends `null` as an empty value. Now 400 `parameter_invalid_empty` for every `/v1` parameter except metadata.
2. **An e-mail address whose domain has no dot was accepted** (low; `payer@localhost`), for the payer and for the account. Now 400 `email_invalid`.
3. **A metadata key with an empty value was stored** (low). Stripe treats it as not set; now the stand-in does too.
4. **Fixture `payment_intent.json`** (trivial): `payment_method_options.card` lacked three members the SDK type requires (`installments`, `mandate_options`, `network`). Added as null.

Changed files: `tools/stripe-mock/connect.mjs`, `tools/stripe-mock/fixtures/connect/payment_intent.json`, `tools/stripe-mock/test/connect.test.ts` (new cases for 1 to 3, none removed or loosened), `docs/DECISIONS.md` (one line).

Points 1 to 3 rest on knowledge of Stripe's behaviour, not on a real answer seen here. They belong on the builder's list "Not confirmed" for the live check in TWS9S10.

## Checked, no change needed

- Fixtures against the SDK 23.2.0 with the type checker (a temporary file, removed): in the eight object fixtures no required top-level member is missing; in the six larger ones no member is unknown. Refund, session and intent also below the top level, which found point 4. The event fixture was only read.
- What later steps read: `payment_status`, `amount_total`, `currency`, `payment_intent`, refund and dispute `status`, `is_charge_refundable`, capability status, `losses_collector`.
- A Checkout request that forgets `Stripe-Account` goes to the older billing part, which refuses `mode=payment`; reads without the header answer 404.
- Fee fields refused, also nested and empty; objects found only under their own account; access checked before a stored answer is replayed; a key in use, stored, freed and forgotten.
- `account_update` refused as the SDK describes it (`AccountLinks.d.ts`).
- `types.ts` against the brief and the spec; the table of docs/ARCHITECTURE.md against the code: the functions and files it names exist (the claim about `onBillingEvent` was not traced).
- `payments.tenant` is only in `FEATURES`, the contract test and the two test plans' exclusions.
- With `enforceRefundLimit: false` refunds by hand are not limited either; the brief of TWS9S08 expects that and counts them apart.

## Left as it is

- After an account is `closed`, reads and refunds on it still work in the stand-in. Stripe's behaviour is not known here; a point for the live check.

## Commands

- `pnpm test tools/stripe-mock packages/api-contract/test/contract.test.ts`: 4 files, 86 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run after these changes, as the brief says (TWS9S10 runs it on the final code).

No frozen contract file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
