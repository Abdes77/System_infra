STATUS: DONE

TADYS05a: the Stripe stand-in: one-off invoices, their payment, and its clock.

Verify: exit 0 in 1602 s

Attempt 2. Attempt 1 failed the gate because the routes named their pages as `docs:<page>` and not by address (one line held `docs.stripe.com`), and no report was found in the working tree. Changed now: comments only. Every page is written as `https://docs.stripe.com/<page>`; `api/invoices/line_item` redirects, so its present address `api/invoice-line-item/object` is named. All 36 pages were fetched again on 22 December 2026 (each answers 200) and the main claims compared with their text: minimum amounts, keys, tax addresses, balance entries, status changes, events, error codes. No difference was found that asked for a code change.

## Done when

1. **`invoicing.test.ts`** through `createStripeClient`: `stand-in invoices: life` (8), `stand-in invoices: refusals` (7), `stand-in invoices: tax, balance, minimum` (9), `stand-in: idempotency and clock` (9), all passed.
2. **The named cases** each have a test: draft, open, paid with two items, found by invoice and by payment intent; credit used in part and in whole; under the minimum, also after a credit (`starting_balance` -970, `ending_balance` 30); deleted draft `resource_missing`, its key replays it; key replayed within 24 hours and forgotten after; declined payment and refused finalisation replayed under their key and tried afresh under another.
3. **Existing suites unchanged and green**: `node autobuild/steps/verify-proof.mjs tests TADYS05a '<the four titles>' tools/stripe-mock/test/invoicing.test.ts tools/stripe-mock/test packages/server/test/billing packages/server-admin/test/credits`: 28 files, 358 passed. No existing test file is changed.
4. **Every route names its page and the date**: `grep -c 'docs.stripe.com' tools/stripe-mock/invoicing.mjs` answers 48. The control routes under `/mock/` are not Stripe's and say so.
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each (lint shows warnings, none fail it).
6. **Full run**: the last one is `exit 0 in 1602 s`, 50,873 passed, 46 skipped, 0 failed; no source file changed after it began.
   `node autobuild/steps/verify-proof.mjs check TADYS05a tools/stripe-mock/test/invoicing.test.ts`: `verify-proof check TADYS05a: ok`

## Full runs that failed first

After the comment change the full run was made three times. The first two failed, only in tests outside this step, a different file each time. None was edited, and both files pass alone.

- Run 1 (1570 s): `packages/server-admin/test/fleet/alert-rules.test.ts`, "credits_pending raises a computed month not applied 6 days after its end, within the window only" and "rulesPart evaluates the rules through its deps and emails through alert.env": the planted month was not found. The file does not use the stand-in. I did not find the cause; it shares `platform.uptime_months` with the credits tests.
- Run 2 (1591 s), after `pnpm db:setup`: `packages/server/test/isolation/print.test.ts`, "T10A case 8: tenant job print.render ...", over its 5 s limit (5.007 s).
- Run 3, green, after `pnpm db:setup` and `tools/db/prune-test-tenants.mjs --all` (216 closed test tenants deleted from the local test database).

Both are flaky tests that can stop a later step too.

Not confirmed:

No page settles these; the stand-in's answer is a choice. The live check of a later step (`pnpm test:live ads-funds`) can settle the first three.

- Whether metadata of an invoice item stands on the line of the invoice (here: yes).
- An amount too small after a credit: whether Stripe writes two balance entries (`applied_to_invoice`, `invoice_too_small`) as here, or one; and that `ending_balance` less `starting_balance` is then the total.
- Whether voiding an invoice gives the used balance back by itself, and also undoes `invoice_too_small`. The page only describes the type `unapplied_from_invoice`.
- The message, and that there is no `code`, when a paid, void or draft invoice is paid or voided, a finalised one finalised again, or a finalised one deleted. The pages say only that it is refused; here 400 `invalid_request_error`.
- Paying without any saved card: here 400 `resource_missing`. The page settles only that `invoice.payment_failed` is sent.
- `invoice_payment_intent_requires_action`: the code is on the page, its `type` (`card_error`) and status (402) are not. Also whether the same card asks again on the next try, and the order of `invoice.payment_action_required` and `invoice.payment_failed`.
- Whether an error about a named object that does not exist (customer, card) counts as "after execution began" and is saved under the key (here: yes).
- That the open invoice payment becomes `canceled` when the invoice is voided or paid out of band, and that `amount_paid` of the invoice is then the whole amount due.
- Which postal codes Stripe refuses in the United States: here only the form is checked (5 or 9 digits), not whether the code exists.
- The minimum of a currency that is not in Stripe's table: Stripe converts, the stand-in takes 50 minor units.

Not imitated: the maximum charge amount (`invoice_too_large`), the header `Idempotent-Replayed`, and `invoice.created`, `invoice.finalized`, `invoice.deleted`.

## Deviations:

- Parameters and values the stand-in does not act on are refused (`parameter_unknown`), also ones Stripe knows, so that code which needs them is not proven by mistake.
- A customer that is read has `invoice_settings` and `shipping`, as at Stripe. This adds two fields to an existing answer and changes none.
- `core` also holds `mockId`, `base`, `taxRate`, `customerOf`, `listPage`, `recordBalance` and `fingerprint`; the idempotency helper is split into `recall` and `idempotent`. The old routes still save only successes, but their keys expire after 24 hours too.
- More of `server.mjs` changed than the brief lists: `buildEvent` (the new event types), `decline_code` in the error answer, and the idempotency helper.
- The choices are in `docs/DECISIONS.md`, seven lines `- TADYS05a:`.

## Rule 14:

No new search in this attempt; contract section 1 names the existing stand-in as the code to extend. Used from the repository: `tools/stripe-mock/server.mjs` with its fixtures, and the `stripe` package through `createStripeClient` in the tests. No file copied, no dependency added.

## Skipped:

No live check belongs to this step. No screen is left out.
