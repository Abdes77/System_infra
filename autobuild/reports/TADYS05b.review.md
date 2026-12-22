Two problems found and fixed, both in the disputes of the stand-in. No product code, frozen contract file or existing test was changed.

Verify: exit 0 in 1655 s

## Found and fixed

1. **Medium: an escalated inquiry took money for a payment already refunded in full.** `api/disputes/object`, `is_charge_refundable`, says: "After the payment has been fully refunded, no further funds are withdrawn from your Stripe account as a result of this dispute." The stand-in withdrew the whole amount again, so S12 could have been built against a double loss that Stripe's page excludes. `POST /mock/disputes/:id/escalate` now refuses it. Only refunds that succeeded count: a pending one can still be overtaken by the dispute (`charge_for_pending_refund_disputed`).
2. **Low: `is_charge_refundable` contradicted the stand-in when a payment had several disputes.** After one was won, or for a new inquiry, it said `true` while another dispute still held money and every refund was refused. It is now the same on every dispute of a payment, by the rule that refuses refunds. That Stripe does the same is not confirmed: no page says how the field behaves with several disputes.

Changed: `tools/stripe-mock/money-back.mjs`, two new cases in `tools/stripe-mock/test/money-back.test.ts` (both failed before the fix), one line in `docs/DECISIONS.md`.

## Checked

- **Stripe's pages, fetched on 22 December 2026**: `refunds`, `api/refunds/object`, `api/disputes/object`, `disputes/how-disputes-work`, `api/credit_notes/create`, `invoicing/dashboard/credit-notes`; searched in `testing`, `api/events/types`, `reports/reporting-categories`. The refund states a card can have, the seven failure reasons, the three pending reasons, the reasons of a dispute and all eight event names agree with the code. `requires_action` is not played; the page describes it for payment methods without native refunds.
- **Balance transactions of a dispute**: none for an inquiry, one out when withdrawn, a second one back when won, also after a loss. The fee stays, as the page says for most countries.
- **`/mock/ledger`** reads only the stand-in's maps (invoices, lines, payments, credit notes, refunds, disputes), not the events; a test in mode `drop` proves it.
- **Credit notes**: the tax uses the same rounding as the invoice, so notes over the whole invoice give back its total; limits per line and per invoice; the parts; nothing is changed before a refusal.
- **Keys and delivery**: work and saved answer come before the first event; a planned 409 or 429 is not saved; `deliver` keeps the old order; a release takes its events off the list before it sends.
- The builder's `Not confirmed:` and `Deviations:` match the code.

## Commands

- `vitest run tools/stripe-mock/test packages/server/test/billing`: 20 files, 332 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Full run, made twice because source files changed.**
  - First: exit 1, 1 failed and 50,909 passed. The failure was `packages/server/test/isolation/cross-cutting.test.ts`, "the preview parameter in production mode does not move a request to B": in its control part, outside production, two readings of tenant B's branding differed in `logoUrl` (null, then a file). The file passed alone three times.
  - Second, after `pnpm db:setup` as the gate note says: exit 0 in 1655 s, 50,910 passed, 46 skipped, 0 failed.
- `node autobuild/steps/verify-proof.mjs check TADYS05b tools/stripe-mock/test/money-back.test.ts`: ok.

## Seen and left

- **The isolation test above failed once in two full runs, and I did not find the cause.** This step touches nothing it uses, but it guards tenant isolation, so its owner should look at it.
- The builder's report still names its own run (1497 s); the proof now in `.tmp` is the one of 1655 s.
- A lost dispute that returns part of the money cannot be played, as the builder's report says. S12 needs a decision on it.
- After an outside refund of a part, the dashboard credit note without `lines` is refused, because all that is left of the lines is then above what can be credited. A test names the lines.
