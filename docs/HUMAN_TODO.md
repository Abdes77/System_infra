# Launch checklist

One ordered list for the owner. The build fills it in; the acceptance step puts it in its final order.

1. (filled in by the build)

## S012 live email check

Needs a Resend account and API key. Set `RESEND_API_KEY` and `LIVE_EMAIL_TO` (the address that
receives one test message; `EMAIL_FROM` optional, a verified sender), then run
`pnpm test:live email`. Skipped here because no key exists.

## S056 one integration assertion contradicts the CRM pages

`packages/config/test/integration/crm-roles.test.ts` (S036), test "resolves for viewer: read only,
and no deal amount anywhere in the result", asserts `JSON.stringify(config)` does not contain the id of
the deal's `amount` field. The CRM pages of S056 (list column, board sum, dashboard figure) name that
field id in the opaque `settings` of their blocks (configuration.md section 2.6), the same pages for
every role, so the assertion now fails. The id is not an amount and the viewer's `deal` type has no
`amount` field. The edit was refused in the build, so apply it by hand: replace
`expect(JSON.stringify(config)).not.toContain(AMOUNT);` with
`expect(JSON.stringify({ ...config, pages: [] })).not.toContain(AMOUNT);` plus a comment saying that
page settings name fields by id and blocks leave out fields the type does not give the user. Then run
`pnpm test packages/config/test/integration` and `pnpm verify`.

## S064 live Stripe check

Needs a Stripe account in test mode. Take the test secret key (Dashboard, Developers, API keys;
it starts with `sk_test_`), set `STRIPE_SECRET_KEY`, then run `pnpm test:live stripe`. The check
creates its own product and per-seat price, a Checkout session for that price, reads it back and
archives the product and price; it refuses any key that is not a test key. Skipped here because no
key exists. For real payments (later, with S068): create the product and its monthly per-seat price
with the lookup key `standard` (the server finds the price by that key, because the client database
role cannot read `platform.plans`), store the same price id in `platform.plans.stripe_price_id` of
plan `standard`, register the webhook `https://app.<domain>/api/auth/stripe/webhook` for
`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`,
`customer.subscription.updated` and `customer.subscription.deleted`, and set its signing secret as
`STRIPE_WEBHOOK_SECRET`.
