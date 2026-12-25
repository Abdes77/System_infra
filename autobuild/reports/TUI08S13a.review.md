# Review of TUI08S13a

## The last part: a plan in another currency (24 December 2026)

Independent review of what was written after the two reviews of this step, which no one independent had read:
`sameCurrency` and its check in `packages/server/src/billing/change.ts`, `presentPrice` and `otherCurrency` in
`packages/server/src/procedures/billing.ts`, the contract field, the plan cards, their tests. No changes needed in the code.

**Checked**
- The refusal stands in `checkPlanChange`, which both `billing.preview` and `billing.change` call, before the preview, the
  change and any write. An older client that sends no amount is refused as well. Prices and the subscription are read from
  Stripe before it; a preview or a change is not asked for.
- Both sides are what Stripe has: the price of the subscription's item and the price of the plan. A trial with a card is a
  subscription and is covered. A plan whose own price was moved to another currency can then not get other seats either: the
  card says why, and "Write to us" is true.
- `plan_not_available` is an existing code, so an older client has words for it.
- `billing.plans` asks Stripe for the subscription only when the workspace has one. When Stripe does not answer, the list
  comes without the mark and the refusal still holds; an error of our own database is not hidden.
- Page: such a plan shows its price and the reason and cannot be chosen; when no plan can be chosen the page says so and
  sends nothing. A plan that becomes one meanwhile is not sent: the plans are read again before "Confirm".

**Parts taken out one by one (all undone), each red:** the refusal; its code; the letter case; the mark; the mark on every plan;
the mark without a subscription; the list while Stripe is away; on the page the choice, the reason, and "nothing to choose".

**Low, not changed:** a workspace whose subscription ended may choose a plan in another currency. Whether Stripe then refuses
the old customer was not checked; the customer would read "That did not work. Try again."

**Run:** `change-preview`, `self-service`, `procedures`, `checkout-tenant` on a database of the reviewer's own, 72 of 72;
`billing-change` and `billing-page` with the marked plan; the cards in Chromium at 1440 and 390 px. **Only read:** the pages of
Stripe the code cites. **Not run:** the full verify. No frozen contract file was changed; nothing was copied.
