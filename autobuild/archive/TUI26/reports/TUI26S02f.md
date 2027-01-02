STATUS: DONE

Verify: whole run of the group owed
Deploy: migration 5993, in the same release as 5990 to 5992 and before the servers. It writes one note for each subscription that is `active` (point 6 of its head). No online step, no variable.

## What was built

- **The server** (`packages/server/src/billing/paid-period.ts`, new; `notePaid` in `events.ts`): on `invoice.paid` it reads the subscription and the last day of the period from the invoice of the event. Only where that does not carry its lines, all of them, with what each is for, it reads the invoice at Stripe by its id, within 5 s. No period from a total of zero or less, prorations, separate items, lines of which discounts leave nothing, and an invoice without a subscription.
- **The database** (5993): `billing_invoice_paid(tenant, subscription, until)` keeps that day in `billing_end_checks.paid_until`; only a later day takes its place. `subscription_end` counts it for a subscription that Stripe gave up, never beyond the period of its row. `billing_clock_save` has a fifth argument, the paid subscription, so that only its debt is settled. `billing_end_hold(null)` gives the 14 days and no period.
- **An old server** beside the new one calls `billing_clock_save` with four arguments and names nothing. It gets what 5990 gave: each period that was given up. Tested in `ended-cancelled.test.ts` and in every fourth random story: no difference to before, in either direction.
- **Paid before the release:** nobody told the database of those periods, so a year paid last month would be lost by a small invoice that fails later. 5993 therefore notes the period of every row that is `active` and began it more than two hours ago. This is read from our row, once. The rule "never from our row" is about what an invoice paid; D2 already counts an end out of `active` this way. The reviewer should judge this point.

Read at Stripe's side: the types of the installed `stripe` 23.2.0, `Invoices.d.ts` (`billing_reason`, `lines`, `total`) and `InvoiceLineItems.d.ts` (`period`, `parent.subscription_item_details.proration` and `.subscription`, `parent.invoice_item_details.proration`, `discount_amounts`). No call was made to the real Stripe. Existing code: nothing generic was needed; `net`, `isPeriodLine` (`stripe.ts`), `asking` and the page reader (`revenue.ts`) are reused.

## Done when

1. **Every check of the step passes**, on the final code:
   - `pnpm test packages/db/test/platform packages/db/test/contract`: 39 files, 2178 passed. Afterwards only two constants of `ended-paid-invoice.test.ts` changed (they no longer come from the environment); that file was run again: 7 passed.
   - `pnpm test packages/server/test/billing packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/tenants/subscription-end.test.ts packages/server-admin/test/trials`: 57 files, 2307 passed.
   - `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `--reviewed` waits for the review.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - Not run: the check of this report's lines, and that of the whole-run line, which is the track session's.
2. **Red first, then green, by real events** (`packages/server/test/billing/paid-invoice.test.ts`, 24 cases). With `events.ts` and the database of before, 16 cases were red. (1) Small or older invoice beside an `unpaid` year: 286 days too many. (2) Two left behind, one paid: 275 days too many. All green now.
3. **Zero, a proration, a one-off: no period; a month and a year: that period, to its last day.** Same file, "what an invoice names".
4. **Every order, each twice:** five orders there, with repeats. **Random stories** (`packages/db/test/platform/ended-paid-invoice.test.ts`): 1,000 in the test and 8,000 more by hand, told to the bodies of 5990 and of 5993. No story had a paid day less, and each day that is gone was paid by nobody. The kinds over the 8,000 (stories with each):

   | Kind | Stories |
   |---|---|
   | less: its own period, by another (small or old) invoice of it | 170 |
   | less: the period of a subscription that nobody paid | 194 |
   | less: the 30 days of a new debt, which began within a period nobody paid | 6 |
   | less: 14 days a second time, because the payment of another subscription had cleared the note of this debt | 2 |
   | more: the period that was paid | 796 |
   | more: the 30 days of a new debt, within a period that was paid | 27 |
   | more: 14 days from a payment while another debt stays open | 41 |

5. **Facts missing, Stripe not answering, then answering:** "an event that does not carry the facts": an old shape, one page of the lines and no lines are read once by id. An answer that never comes: the clock works, 14 days stand, one report, the event fails; the second delivery gives the period. An answer without the facts: the event is done, a throttled report with the invoice's id alone.
6. **Advertising money:** its event calls none of `billing_clock*`, `billing_end*`, `billing_invoice*`; the end is unchanged.
7. **The order of locks:** below.
8. **Cost:** `ended-cost.test.ts` passes unchanged. With the facts in the event, Stripe gets one call, that of the revenue, and the case is green on the code of before too. With a clock running the invoice is also read only that once.

## The locks

| Who | Takes, in this order |
|---|---|
| Save of a running one, before 5993 | its own row; the AI meter (trigger `meter_note_*`, only with a plan billed beyond its allowance); `auth.organization` (foreign key at an insert, or the customer's id) |
| Save of an ended or given-up one | `tenants`; its own row; `tenant_billing`; `billing_end_checks`; the meter; `auth.organization` |
| Deletion | `tenants`; each subscription's row, holding the meter from the first one on; the rest |
| `billing_invoice_paid`, `billing_clock_save`, `billing_end_hold` | `tenants`; `tenant_billing`; `tenant_overrides` (the clock only); `billing_end_checks` |

No foreign key or trigger of `auth.subscription` asks for `tenants`. So two saves alone make no ring. **Beside a deletion they do**: the bare save of a running one held its row and waited for the meter, which the deletion held while it waited for that row. Red before: "by itself, deletion, ending, running, the one that runs is number 1" ended in 40P01. The way the servers save (`billing_subscription_save`) takes `tenants` first and was green before. Now `auth_subscription_save` takes `tenants` first for every save. The 24 cases of `lock-order.test.ts` (both ways, every order, the deletion too) end without 40P01.

## Changed lines of `packages/server/src/billing/events.ts`

- Head comment, `invoice.paid`: names the new step.
- Import of `paidPeriod`.
- `changeClock`: `paidOf`, and it is handed to `billing_clock_save`: whose debt is settled. When the clock starts or stops is unchanged.
- `notePaid` (new): reads the period, tells the database, drops the cached state when it was news, reports what is lacking.
- `invoiceEvent`: for `paid`, `notePaid` before the clock, and after the clock it fails the event if Stripe gave no answer. Its comment says so.

Deviations:
- 5993 was still edited, as the brief allows. In `erp_test`, `erp_multi_platform` and `erp_moved_platform` I took the older text back out by hand (its functions, its column, its record; the bodies of 5990 put back) and let the present one be applied, instead of making them anew. No database was dropped.
- `lock-order.test.ts`: one older case changed, not only additions; its set-up relied on the save that took no lock.
- Outside "Owns": `net` and `isPeriodLine` of `stripe.ts` are exported and a comment of `types.ts` was completed, both to avoid a second copy; `client-role.extras.json` and `client-functions.test.ts` list the new function; a paragraph in `docs/ARCHITECTURE.md`.

Skipped: none.

## Closing block

- Decisions: thirteen lines `- TUI26S02f: ...` and one `- CONTRACT 2026-12-31` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `platform_api.billing_invoice_paid(tenant, subscription, until)`; `billing_clock_save` with a fifth argument `p_paid`; `platform.billing_end_checks.paid_until` (`paidUntil`); `platform.billing_debt_settled`; `paidPeriod` of `billing/paid-period.ts`; in `packages/db/test/platform/ended-support.ts` `invoicePaid`, `paidFor` and `paidUntil` on a `Sub`. No column of `workspace_end` changed.
- Changed older tests: `packages/server-admin/test/trials/lock-order.test.ts`, `packages/db/test/platform/ended-workspace.test.ts`, `packages/db/test/platform/ended-cancelled.test.ts`, `packages/server/test/billing/ended-unpaid.test.ts`, `ended-support.ts` of both packages. Each has its line in `docs/DECISIONS.md`; no expected day changed, no limit changed.
- Plan changes needed: none
- For the chain session: (1) The reviewer should judge the note for `active` rows at the release. (2) If `invoice.paid` never arrives, the stop of the clock by another event gives 14 days and no longer the period; before it gave both. The daily reading of revenue sees such invoices and could tell them; that is a later step. (3) A renewal that an old server hears of in the minutes of the release leaves no note; it matters only if a later invoice of that same period fails. (4) Seen and left: a subscription that Stripe ends straight out of `past_due` still counts its whole period (D2, and a case of `ended-workspace.test.ts`), so with the clock's event lost nobody paid for it. (5) The changed frozen file is `docs/contracts/tenancy.md`. (6) `erp_dev` and `erp_test_platform` were left alone.
