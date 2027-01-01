# TOF2S01 · A change of seats keeps the company's price

Depends on: nothing. Requirement Q42.207 of `autobuild/SPEC.md`, the part marked S01. This step goes into `main` alone, as a pull request of its own, before the first paying customer.

## Outcome

A company that adds or removes users on the plan it has keeps the price it pays, whatever price the plan is sold at now: in the preview, in the charge and in what Stripe then holds. Today `checkPlanChange` takes the plan's price of now, so the first user added after a price change would move the whole company to the new price. Another plan costs that plan's price in use, as today.

## How this step is worked

- **A refused command stays refused.** When a permission check says no, stop that action. Do not reach the same change with another tool, another command or in pieces. Write in the report what was refused. Source files are changed with the Edit and Write tools from the start, not by a script that writes source text.
- **The repository is public.** No secret, no person's address, and no description of a way past a limit: not in code, test names, reports or commit messages.
- **Only the stand-in** (`tools/stripe-mock`) is ever called, never Stripe. Nothing is bought, no key is asked for.
- Commands over five minutes run detached with their output in `.tmp/`; wait for their end, do not look every few minutes. You do not run `pnpm verify` or the eight shards: the gate runs all tests, GitHub the whole verify. Your runs: `pnpm test packages/server/test/billing/ packages/server/test/signup/`, typecheck, lint, check. The reviewer never runs the shards or a whole verify either, whatever the prompt says.
- People are "they". No check, limit or existing assertion is loosened. If an existing test expects the price of now for a change of seats on the own plan, it states the fault: change it and name it in the report with the old and the new expectation.

## Read

- `autobuild/SPEC.md`: "Where the track starts", "Rules that hold for every step", Q42.207; `docs/design/part-42.md` 3.2 and 3.3
- `packages/server/src/billing/change.ts` (`checkPlanChange`, `termsOf`, `keep`, `applyPlanChange`), `billing/sale.ts` (`openOwnPlan`), `billing/stripe.ts:125-345` (`changeParams`, `previewChange`), `billing/events.ts:340-385` (`keepSubscription`)
- `packages/server/src/procedures/billing.ts` (`preview`, `change`)
- Tests to follow: `packages/server/test/billing/plan-follows.test.ts:134-220` (`newPrice`: a plan's new price takes the lookup key), `own-plan.test.ts` (its last test, before migration 5988, and the `vi.mock('@erp/db')` at its top for a failing `tenant_own_plan`), `change-preview.test.ts:75-135` (`arrange`, `rest`: half the period over, exact amounts) and `535-690`, `change-race.test.ts` (`onUpdate`, `rig.hold`), `signup/sale.test.ts:62-74` (archiving), `support.ts`

## Owns

- `packages/server/src/billing/change.ts`, `packages/server/src/billing/stripe.ts` (only `changeParams` and what feeds it)
- `packages/server/test/billing/seats-keep-price.test.ts` (new); existing tests under `packages/server/test/billing/` only as said above, and one edit in `change-race.test.ts` (next section)
- By lines or sentences only: `docs/HUMAN_TODO.md` 5.3 item 2; `docs/ARCHITECTURE.md` "The billing user's procedures"; the end of `docs/DECISIONS.md`; a new last section `## Final build, track TOF2, first part` in `docs/BUILD_REPORT.md`

## The stand-in and the existing tests

- The stand-in is protected. A price without a key is made with a throw-away key and then set to `lookup_key = null` in `rig.mock.state.prices` **and** in the subscription's item, which holds its own copy; archiving is `active = false` in both. Copy the helpers you need into the new file.
- `priceObjectOf` keeps a price five minutes per Stripe client, as today; that is not changed. So buy with `paidTenant` (another client), and call neither `billing.plans` nor `billing.checkout` before the new price is made.
- `change-race.test.ts`, "and the seats changed at Stripe since: the used key answers the old state, which is not believed": after this step its second request is no longer the first word for word, so it would stay green without testing what it says. Use a change of seats only there (2 to 3 on the same plan, back to 2 at Stripe, the same request again), every assertion kept.

## Do not change

- `sale.ts`, `checkout.ts`, `events.ts`, `procedures/**`, `views/**`, `tools/stripe-mock/**`, contracts, migrations: other tracks change them now, and S01 needs none of it. The token, the idempotency key and the order of steps of `applyPlanChange` stay.

## Interfaces

**Which price.** In `checkPlanChange`, when `planKey` is the company's own plan, the price is `current.item.price`; the plan's price of now is not asked for at all, so a plan without a price in use (`no_price`) no longer stops a change of seats. It does not matter whether the held price is active, or has a lookup key.
- The own plan is the one `tenant_own_plan` names. A price without a lookup key must never lose the company its price: a later price line has none.
- One shortcut is allowed, in one direction only: a held price whose lookup key **is** `planKey` is already a price of that plan, so it is kept without asking the database. It keeps a workspace on a public plan working before migration 5988 (last test of `own-plan.test.ts`). The absence of a lookup key, or another one, decides nothing: then `tenant_own_plan` is asked, and an error of it is thrown, never answered with the price of now.
- Another plan, with or without a change of seats: `priceObjectOf` as today, with every refusal as today (`no_price`, other currency, `metered_interval`).
- All refusals, their order and their answers stay.

**What Stripe is told.** When the price does not change, preview and change name the item and the quantity and leave `price` out. Stripe's reference says of an item: "If you're updating an existing item without changing its price, omit both" (docs.stripe.com/api/subscription_items/update, read 31 December 2026), and an archived price "can't be added to new invoices or subscriptions" (docs.stripe.com/products-prices/manage-prices), so naming one could be refused. Both calls still take their terms from the one function `changeParams`. `stands` goes on comparing `priceId`.

**What is saved.** `keep` passes `bought` only when the price changes. When it does not, nothing was bought: the plan follows the lookup key of the price, or stays as the platform has it at the save (`p_plan_key` null leaves it). Otherwise a change of seats decided on an older plan could write that plan back over a newer one.

**What is answered.** The held price is kept and the plan ends as Stripe and the platform have it. So whenever the price was kept without the shortcut, `after.planKey` is read after the save from `tenant_own_plan`; the answer, the audit row and `billing.changed` then say the plan the company is on. Should that read fail after the change was made, it is logged and `planKey` stands: a change that was made is always written to the audit.

**Known remainder, not repaired here:** if the server stops between Stripe and the save of a change of plan to a price without a lookup key, no event can name the plan before S07 (plan by price line). One neutral line of `docs/DECISIONS.md` says that S07 closes it.

**For later steps:** S03 puts the rule into `priceFor`; S07 finds `runsOn` by price line. Neither is begun here.

## Done when

- `seats-keep-price.test.ts` proves, through `billing.preview` and `billing.change` on the stand-in, with the amounts written out:
  - the plan got a dearer price that took the lookup key: the held price has none; a user is added; `dueNow`, the next invoice, the invoice made and the subscription's price are all of the held price; the same for a cheaper new price (they keep theirs too), and for a user removed
  - the held price never had a lookup key (made and put on the subscription like a price line), and is archived (`active: false`): the same
  - the held price still has the key and is archived, and the plan has no active price: seats change, no `no_price`
  - a plan that is not public, and one that is retired: the same
  - the plan stays the company's after the change and after the event of it, delivered twice; the audit row has the right plan and seats
  - another plan, alone and together with seats: that plan's price of now; going back to the plan left: its price of now
  - the platform's plan and the held price's plan differ: the plan set by SQL; a change of plan made at Stripe whose event is still held, then delivered; a lookup key no plan has. Each time: charged as shown, the plan ends as Stripe has it (with a key of no plan: stays), and answer and audit row name the plan the company then is on
  - a change of plan and a change of seats that overlap, the new plan's price without a key: the company ends on the plan whose price it pays, never on the other
  - the price changes at Stripe after the last look, its event still held: `changed_meanwhile`, Stripe was asked once, the platform ends as Stripe has it
  - the requests: without `price` when only seats change, with it when the plan changes; preview and change are asked in the same words
  - `tenant_own_plan` failing while the held price has no lookup key: an error, and Stripe is asked for no change
- the first of these fails on the code before this step (say in the report how you saw it)
- `docs/HUMAN_TODO.md` 5.3 item 2 has a sub-bullet at the end of point 2, before point 3, in plain words: until TOF2S02 to S10 are in `main`, each plan has one price per user. Set its tax behaviour before the first sale (below). From the first sale on, do not change it, archive it, make a second price per user, or move its lookup key. The metered price `<plan key>.ai` for AI use (below) is a price of its own and is not meant
- `docs/ARCHITECTURE.md` says which price a change of seats takes, and that `price` is left out; `docs/DECISIONS.md` has one line `- TOF2S01: ...` with the rule, the shortcut and why `price` is left out; `docs/BUILD_REPORT.md` has its short section with "S02 to S10: not built"
- the report `autobuild/reports/TOF2S01.md` holds `Deploy: nothing` (no migration, variable or online step), `Not verified:` (that Stripe itself takes a change of quantity on an archived price: only the stand-in was asked) and `## Closing block`
- every short command of this step in `autobuild/plan.json` exits 0

## For the reviewer

This is the one review of money before the merge. You did not see the work. Ask above all: can any path of preview or change still move a company that only changes its number of users to another price? Can a company get another plan at the price it holds (a cheap price with a dearer plan's features), by any state of `tenant_own_plan`, the lookup key and an event still on its way? Where the platform's plan and the plan of the held price differ (staff changed one by hand, or an event is late), is what is shown what is charged, and does the plan end as Stripe has it? Does the shortcut ever decide against the company? Is the amount seen still compared, and does one charge stay one? Repair what you find with a test.

## Out of scope

- The amount `billing.plans` shows (S08), price lines, `priceFor`, staff pages, the pull request and the merge.
