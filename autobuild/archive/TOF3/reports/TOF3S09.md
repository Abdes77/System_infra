STATUS: DONE

# TOF3S09 · After a cancelled plan: what the database answers

A company whose plan ended can go on with the offer staff named for that plan. It is then open with what the offer gives, without an end and without a day of deletion, until it buys again. Nobody comes onto it by themselves, and for everybody else nothing is answered differently.

Built by the second machine of track TOF1, beside the track's own session, on `claude/final-build-tof1-s09-e`. Base: `95c1293227`, the join of the track's head `11be80dc39` onto TOF1's `8d112b9739` (TOF1S09c, and `noPrice` of `billing.status`).

## What was added

- **`4247_plan_next_offer.sql`:** `plans.next_family` and `tenant_billing.left_subscriptions`, both null for everybody.
- **`6190_offer_after_plan.sql`:**
  - `platform.offer_after_plan`: the rule, without a clock. A trigger on `auth.subscription` takes the list away when a subscription runs.
  - `billing_state`: such a company does not fall under the rule of the end; any clock decides as a debt; and it has what the offer gives in every stage.
  - `workspace_end`: nothing of it is over while it is not closed.
  - `tenant_take_offer` and `tenant_next_offer`: the offer its plan names, by the same rules; refused `HAS_SUBSCRIPTION`, `DELETION_STARTED`, `NOT_OPEN`, `HAS_DEBT`, `NOT_ENDED` by name.
  - `meter_note` and `tenant_held_line`: its use is free as on any offer without an end, and it holds the price the version names.
  - `platform_api.subscription_left_behind`: whether a subscription is one the company left behind, for the webhook (`dayStands` in `packages/server/src/billing/events.ts`, `packages/server/test/billing/left-behind.test.ts`).
- `take-offer.ts` of the server answers the three new refusals as `has_subscription` until S10 gives them names of their own.
- Staff's export leaves the list out by name (`packages/server-admin/src/lifecycle/export.ts`), as it holds Stripe's ids.
- The three names of refusals and `from` in `packages/db/src`; the two rows of `docs/contracts/tenancy.md`; a row of the threat model.

Red first: packages/db/test/platform/offer-after-plan.test.ts: 22 of 22, `HAS_SUBSCRIPTION` where the offer should be taken or refused by another name, and `function platform.workspace_end_by_plan(uuid) does not exist`. Three cases were added beside the code, and more after the review. `lifecycle/offer-after-plan.test.ts` was written after the migration. `left-behind.test.ts`: 2 of its 7 cases are red without the change in `events.ts`; the other 5 hold what must stay as it was.

## Where the brief was silent, or the code differs

- **`workspace_end` is wrapped, not copied.** The brief has the body of `main` with one change. Another branch (chain F, `6009`) repairs one condition of that body with a number below this one, so a copy would have undone it without a word. The body that stands when `6190` runs goes on as `platform.workspace_end_by_plan`. **Whoever changes the rule of the end with a number above `6190` replaces that function;** one that replaces `platform_api.workspace_end` takes this step back.
- **What the offer gives holds in every stage,** not only in `active`, and **the token meter** knows the case: both decided with chain E's session, in `docs/DECISIONS.md`.
- **`tenant_next_offer`** is not in the brief; S10 tells the customer by it. A case over 126 companies holds the two together: what is shown without a day is taken, and what is taken was shown.
- **`tenant_held_line`** is replaced in place of `tenant_held_price`: since S06 it is the one rule, and staff's page reads it too. That is why staff's role may run `offer_after_plan`.
- **A company that bought without a trial** has no use of an offer to be known by. Its signup's address counts, else its billing user's.
- **The trigger is two:** the row of `tenant_billing` is taken before the write, since the meter's lock comes last, and the list goes after it, so that the use until then is noted as it was.

## Tests of before that changed, and why

- `packages/db/test/platform/next-offer.test.ts` and `offer-versions.test.ts`: a company with a subscription that is `canceled` or `unpaid` is refused `NOT_ENDED` and no longer `HAS_SUBSCRIPTION`, as the brief has it.

## Done when

The gate of the step (`autobuild/steps/tof3-gate.mjs` and the short commands of the plan), one part after another, at `f614502b0c`. The first five lines began at `489d1825b2`, which differs by one comment of a test; the check was run again for it.

| What | Result |
|---|---|
| frozen, typecheck, lint, check | exit 0 (`check` was red first, for a word in that comment) |
| `packages/db/`, `packages/api-contract/`, `packages/api-contract-admin/`, 2 parts | 7,126 passed |
| `packages/server/`, 6 parts | 45,235 passed |
| `packages/server-admin/`, 2 parts | 5,288 passed, **1 failed** |

**The one that failed is of TOF3S06 and not of this step:** `staff-roles/matrix.test.ts`, `tenants.price.give as support`. The procedure asks for a second permission that the matrix does not know. This step changes neither file; the track's session was told.

Whole run: GitHub run 53243831312 at `289b6a5557`: every job green but one case of `offer-after-plan.test.ts` that ran over its 5 s (mended since); then the track's closing run (`TOF3S12.md`).

Deploy: **`6009` (chain F) before `6190` on every database.** `pnpm db:migrate` before the servers: `4247` and `6190`. The new servers need `6190`: the webhook asks a function of it. Nothing changes for anybody until staff name an offer for a plan, which S10 makes possible. A server of before works on it: it gets the same columns.

Not verified: Stripe itself (the stand-in only). The servers and the mails: S10.

## Closing block

- New: `platform.offer_after_plan`, `platform_api.subscription_left_behind`, `platform_api.left_subscriptions_over` (a trigger's, nobody may run it), `platform.workspace_end_by_plan`, `platform.company_email_hash`; `NextOffer.from`; codes `NOT_ENDED`, `HAS_DEBT`, `DELETION_STARTED`.
- For S10: `tenant_take_offer` answers the three new codes, which `packages/server/src/billing/take-offer.ts` still gives as `has_subscription`. `tenant_next_offer` may say `from`: then it cannot be taken yet.
- For the last reviewer: the trigger beside the meter first, then the end of `billing_state`, then `tenant_take_offer`.
