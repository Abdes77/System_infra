No changes needed.

# TOF2S01 review: a change of seats keeps the company's price

Reviewed without having seen the work: the brief, the diff `dbbe9a0493..895c4ab47d`, and around it
`billing/change.ts` (whole), `billing/stripe.ts` 120-350, `billing/sale.ts`, `keepSubscription` in
`billing/events.ts`, `preview` and `change` in `procedures/billing.ts`, migration `5988`, and the new test
file line by line.

## What was checked

**Can a change of seats only still move a company to another price?** No path found.
- `checkPlanChange` takes `current.item.price` whenever the plan asked for is the one `tenant_own_plan`
  names, or the held price's lookup key is the plan asked for. `priceObjectOf` is then not called, so
  neither a newer price, nor an archived one, nor a plan without an active price reaches the change.
- `termsOf` leaves `priceId` out when the price id is the held one; preview and change both go through
  `changeParams`, so both leave `price` out. The currency and metered checks are trivially passed by the
  held price; the order and answers of the refusals are as before.
- An error of `tenant_own_plan` is thrown before any call to Stripe (it is not caught anywhere on the way).
- `tenant_own_plan` answers a row for every existing tenant (join on `tenants.plan_key`), so "no row" does
  not fall through to the price in use for a signed-in workspace.

**Can a company get another plan at the price it holds?** No path found. The held price is kept only for
the plan the platform names or the plan the price itself names. A plan that is neither always costs its
price in use, with `price` named. Where the platform's plan and the price's plan differ, the save names no
plan as bought, so the plan follows the price's lookup key (`keepSubscription`): asking for the platform's
dearer plan at a cheaper plan's price ends on the cheaper plan, and the answer, the audit row and
`billing.changed` say so (`planAfter`).

**Is what is shown what is charged?** Yes: the amount seen is still compared against a preview made from
the same `termsOf` for the same second, before the token is read again. A late event or a plan set by hand
changes which plan is named, not the amount.

**Does one charge stay one?** Yes: token, idempotency key (`change:<subscription>:<token>`) and the order
of steps of `applyPlanChange` are untouched. Two requests decided on one state have one key; with other
words Stripe refuses the second, with the same words it answers the first again, which is not believed
(`follow` reads Stripe). `stands` still compares the price id, so a seats-only request that arrives after
the price was changed at Stripe is answered `changed_meanwhile`.

**Does the shortcut decide against the company?** No. It only ever keeps the held price, and only for the
plan that price names. Without it the database is asked.

**The save.** `keep` passes `bought` only when the price changes; a change of seats decided on the older
plan cannot write that plan back (test "seats decided on the plan before, saved after the new one").

**Tests.** Every "Done when" case has its test with amounts written out (5.00 now / 30.00 next for a seat
added, 5.00 credit / 15.00 next for one removed, 20.00 and 35.00 for another plan), through
`billing.preview` and `billing.change` on the stand-in; the `@erp/db` mock passes everything through and
replaces `tenant_own_plan` only in the two tests that say so. The one changed existing test
(`change-race.test.ts`, the used key) keeps every assertion, changes `dear` to `standard` because the plan
no longer changes, and adds one assertion that the second answer is really the replayed one.

**Documents.** `docs/HUMAN_TODO.md` 5.3 item 2 has its sub-bullet before point 3; `docs/ARCHITECTURE.md`,
`docs/DECISIONS.md` (two lines at the end) and `docs/BUILD_REPORT.md` have their parts. No file was copied
from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file and no path under "Do not change"
was touched; the builder's report has `Deploy: nothing`, `Not verified:` and `## Closing block`.

## Commands run

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/billing/seats-keep-price.test.ts packages/server/test/billing/change-race.test.ts` | exit 0, 44 tests passed |
| `pnpm test packages/server/test/billing/ packages/server/test/signup/` | exit 0, 50 files, 1059 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match |

Not run: `pnpm verify` whole and the eight shards (the brief forbids them to the reviewer; the gate and
GitHub run them). Not rerun: the builder's proof that the first test fails on the code before the step;
it follows from the diff (the old code asked `priceObjectOf` for the own plan too).

## Observations, nothing changed for them

All three need a state a customer cannot bring about alone (a plan set by hand, or a change made at Stripe
whose event has not arrived), and each is within what the brief decides or leaves to S07.

- Low. Because `price` is left out, a seats-only request that reaches Stripe just after the price was
  changed there by someone else changes the quantity at that newer price, so the one invoice is of the
  newer price and not the amount shown. The company is told `changed_meanwhile`, the platform follows
  Stripe and it is one charge (test "the price changes at Stripe after the last look"). The brief asks for
  exactly this outcome; before the step the same race would have put the old price back.
- Low. Where the platform's plan and the held price's plan differ, the seats are judged against the bounds
  of the plan asked for, while the company ends on the plan of the price. S07 (the plan by price line) is
  the place to judge against the plan of the price.
- Low, said by the builder too: another plan whose remembered price (five minutes) is the very price the
  company holds, now without a key, is treated as "the price stays": nothing is bought and the answer names
  the plan the platform has. The charge is right. No test.

Not verified, as in the builder's report: that Stripe itself takes a change of quantity on an archived
price, and the two sentences quoted from Stripe's reference (docs.stripe.com is not reachable here).
