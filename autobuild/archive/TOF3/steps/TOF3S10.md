# TOF3S10 · Taking an offer after the plan has ended, and the mails that name it

Depends on: TOF3S09. Requirement Q42.306.

**Touches: money and who may use a workspace. An independent review that did not see the work is required.** Permissions: who may call `billing.takeOffer` stays as TOF1 made it; `members.remove` is not touched. Sign-in, tenant isolation: no.

## Outcome

The billing user of a company whose plan has ended can go on with the offer staff named for that plan, from the page that is open to them anyway. Everybody else is refused as before. The mails about the end say that it is possible, when it is.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/server/test/billing/ packages/server/test/email/`, `pnpm test packages/server-admin/test/plans/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.306; `docs/design/part-42.md` 4.3, 4.5, 6, 7; the closing block of `autobuild/reports/TOF3S09.md`
- `packages/server/src/procedures/billing.ts` (`takeOffer`, `status`, `nextOffer`, `endStatus`), `packages/api-contract/src/contract/billing.ts`, `auth/seats.ts`, `billing/end.ts`
- `packages/server/src/jobs/billing-notice.ts` and `emails/billing-notice.tsx`: the kinds `ending` and `ended`, and how TOF1S09b names the next offer in the mails of a trial
- `packages/server-admin/src/procedures/plans.ts` (`save`), `row-version.ts`

## Owns

- `packages/server/src/procedures/billing.ts`, `packages/api-contract/src/contract/billing.ts`; `packages/server/test/billing/offer-after-plan.test.ts` (new)
- `packages/server/src/jobs/billing-notice.ts`, `emails/billing-notice.tsx`, `emails/locales/en.json`; cases in `packages/server/test/billing/advance-notices.test.ts`
- `packages/server-admin/src/procedures/plans.ts`, `src/row-version.ts`, the contract of `plans`; `packages/server-admin/test/plans/next-offer.test.ts` (new)
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `members.remove`, `billing.checkout`, how a subscription is cancelled, the day a mail is sent, `billing/events.ts`, the assistant's rules (`billing.takeOffer` stays `never`).

## Interfaces

- **`billing.takeOffer`** keeps its input, feature, scope and guards. New: a company whose plan ended may call it for the offer its plan names. The refusals of the database become `VALIDATION` at `offerId`: `not_ended`, `has_debt`, `deletion_started`; `has_subscription`, `offer_changed` and `SEAT_LIMIT` with both numbers as they are. The users are counted under the same lock. Audit `billing.offer` as TOF1 writes it, with plan and version before and after. `noteBillingChange` and the cache of the kinds are told, so the next request is answered by the new state.
- The price of an offer that names one is held from then on (`tenant_held_price` of S09), for the day the company buys again on that plan.
- **`billing.status`**: `nextOffer` is also given to the billing user of a company whose plan ended, and, with `from: <the day access ends>`, of one that is cancelled and still open. Null when staff named none, the feature is off, the family has no offered version, or the deletion has begun.
- **`plans.save`** takes `nextFamily?: string | null`, left out: as stored. Refused: `unknown_offer`, `offer_has_end`, `offer_needs_card`, `offer_not_offered`. It is part of the plan's version (`stale`) and of its log. Is the family ended later, `nextOffer` is null; the page of S11 says so.
- **The mails** `ending` and `ended` name the offer's title and the day from which it can be taken, by the same part TOF1 uses. A mail that was claimed before the offer was named is as before. No mail promises that data is kept longer.
- A workspace that is shut answers `billing.takeOffer` as it answers `billing.checkout`; a closed one does not.

## Done when

- `offer-after-plan.test.ts`: cancelled, last day, shut, the offer taken: the next request works with the offer's features; every record is there; the 3rd user, the 501st record and a kind outside the offer are refused, with the values of an offer the test makes
- before the last day, with a debt, with a subscription, with too many users, during a deletion, with an older version, with an offer the plan does not name, with the feature off: refused by name, nothing changed
- another company's billing user, a member, an admin who is not the billing user, a portal user, an API key and staff signed in for support: refused
- twice at once, and together with a purchase at the stand-in: what was paid holds, and the offer's limits end with it
- it buys again and is charged once, at the offer's own price when it names one, as `billing.status` said; cancels again: it is not on the offer until somebody takes it
- `next-offer.test.ts`: each refusal, `stale`, the log; `status` in each stage; both mails with and without an offer
- `docs/DECISIONS.md` has `- TOF3S10: ...`; the report `autobuild/reports/TOF3S10.md` holds `Red first:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Can anybody but the billing user open a shut workspace? Can a paying company lose its plan by this call, or a cancelled one keep the plan's features? Is an answer kept somewhere for 30 seconds that says more than the offer gives? Does a mail name an offer that cannot be taken when the reader presses the link? Repair with a test.

## Out of scope

- The pages (S11), a choice among several offers, an offer to a company that never cancelled.
