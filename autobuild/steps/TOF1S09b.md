# TOF1S09b · Going on with the next offer, on the server

**Waits for `main`: the first part of TUI26 and TOF2 up to its S09.** The track session merges `main` first. If `billing.cancel` is not in the contract, or `billing.status` has no `toPay` or `e2e/plan-prices.spec.ts` is missing, change nothing and report `STATUS: BLOCKED` with what is missing. Functions are named, not lines: this brief was written from TUI26's commit `75f01f5a0f` and TOF2's plan at `4636fc74e5`, and **is checked again against the merged code before the step starts**.

Depends on: TOF1S09ab. Requirements Q42.109, Q42.111. This is a change of permissions and of what a company gets for its money: `docs/REQUIREMENTS.md` section 12.

## Outcome

The person who pays for a workspace can go on with the offer staff named as the next one, while the present one runs and in the read-only time after it. Everything the company has stays. If more people are in the workspace than the next offer allows, they are told both numbers, and whoever manages members can remove people and withdraw open invitations first, also in a read-only, shut or closed workspace. The mails before the end name the next offer.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/server/test/billing/ packages/server/test/offers/ packages/server/test/procedures/ packages/server/test/auth/ packages/server/test/isolation/billing.test.ts packages/api-contract/ packages/config/ packages/db/test/platform/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 4.3, 4.5, 6, 7; `docs/design/part-42-review.md` S7 and note 1; the closing blocks of S06aa, S03b (`autobuild/archive/TOF1A/reports/`) and S09a; the header of `packages/db/migrations/platform/4201_offers.sql` (the order of locks, planned in S06aa's brief under "The order of locks") and the drawing in S06aa's review
- `packages/server/src/procedures/billing.ts` (`billingUserOnly`, `status`, `checkout`, `change`, `cancel`), `billing/cancel-record.ts` (`endRecorder`: an audit row that is written later when it was missing), `billing/index.ts` (`seatsInForce`)
- `packages/server/src/auth/seats.ts` (whole); `packages/server/src/procedures/members.ts` (`invite`, `revokeInvitation`, `remove`, `leftBehind`); `packages/server/src/sso/membership.ts`
- `packages/api-contract/src/contract/{billing,members}.ts`; `packages/server/src/middleware/{stage,runtime,tenant-state,allowance}.ts` and where `lockExemptFeaturesOf` stands
- `packages/server/src/jobs/billing-notice.ts`, `packages/server/src/emails/billing-notice.tsx`, `packages/server/src/emails/locales/en.json`
- `docs/HOWTO.md:124-136` (a feature key); `packages/server/src/assistant/rules/{billing,members}.ts`

## Owns

- `packages/api-contract/src/contract/{billing,members}.ts`, the lists of `packages/api-contract/test/contract.test.ts`; `packages/server/src/procedures/{billing,members}.ts`; `packages/server/src/billing/take-offer.ts`, `next-offer.ts` (new); `packages/server/src/auth/seats.ts` as far as "One number under one lock" needs it
- `packages/config/src/{feature-keys,features}.ts` (`billing.offers`, off); `packages/server/src/assistant/rules/billing.ts`
- `packages/server/src/jobs/billing-notice.ts`, `packages/server/src/emails/**` of the billing notice
- `packages/db/migrations/platform/4203_next_offer.sql` (new): the read `tenant_next_offer`, and a repair of `tenant_take_offer` if it needs one; `packages/db/src/{contract,platform-api}.ts`, `packages/db/test/platform/next-offer.test.ts` (new), `packages/db/test/client-role.extras.json`; `docs/contracts/tenancy.md` and `tools/contract-frozen.json` by `pnpm contract:record` as S06aa did for its functions
- `packages/server/test/offers/{take-offer,remove-members,next-offer}.test.ts` (new), isolation inputs; lines at the end of `docs/DECISIONS.md`, a row of `docs/THREAT_MODEL.md`

## Do not change

- `billing_state`, `workspace_end`, what TUI26 and TOF2 built into these procedures, the refusals of `members.remove` and `members.revokeInvitation`, `views/**` (S09c).

## Interfaces

- **`billing.takeOffer({ offerId })`**: feature `billing.offers`, scope `tenant`, `lockExempt`, `effect: 'change'`; output `{ planKey, offerId }`. `billingUserOnly`, so nobody else, no key and no support session. The id says which version the person read; the server decides whether it is the one they may take.
- **In one transaction, on one connection:** the lock of the tenant's seats (`auth.seats:<tenant>`), the count of members and open invitations, then `tenant_take_offer`, which takes the rest. That is the order in the header of 4201; nothing of the list is held before the seats. Whoever holds that lock must not wait for a second connection (header of `auth/seats.ts`). The number compared is what will hold on the new version: its own `seats`, else its plan's, with staff's override as `seatsInForce` reads it; null is no number.
- **One number under one lock:** an invitation or a joining that runs at the same moment ends either before, and is counted, or after, and meets the new number. The number it compares with is therefore read when it holds the lock, on the same connection; the S03b rule "read just before" is changed for this and its comment with it. The result is the same for every company that takes no offer.
- **Refusals:** `SEAT_LIMIT` with `{ used, limit }`; `VALIDATION` at `offerId` with `has_subscription`, `not_open`, `no_offer` (also for a next offer that needs a card), `offer_changed`, `already_used`, or `payment_processing` when a payment of the company is on its way (as `billing.checkout` asks it). Nothing is written in any of them. Taken already: answers as done.
- **After it:** the tenant's kept runtime, kinds (`forgetOfferKinds`) and seats are read anew in this process at once and elsewhere within 30 seconds. A later payment attaches the subscription and the paid plan holds.
- **Audit:** `billing.offer` through `commitChange`, with plan and version before and after. When the transaction stood and the audit row was not written, the next call writes it, as `endRecorder` does.
- **`billing.status.nextOffer?`**, only for the billing user, only with `billing.offers` on, only when `takeOffer` could be pressed at all: `{ id, title, description, days, features, featuresOff, limits: { seats, records }, kinds, fits }`; `days` absent: no end; `fits` false when more people are in the workspace than it allows. One read, `tenant_next_offer(tenant uuid)` of 4203, by the same rules as `tenant_take_offer`, so that the two never disagree but for the number of people; it takes no lock. A failure leaves `nextOffer` out and answers the rest.
- **`members.remove` and `members.revokeInvitation` become `lockExempt`** and nothing else of them changes: `manageMembers`, never oneself, never the last administrator, their audit rows. An open invitation counts as a person, so both are needed to come down to a number. `members.invite`, `members.setRoles` stay closed, and `members.list` as it is (it reads, so it answers in a read-only workspace). `lockExemptFeaturesOf` derives features from such procedures: show in the report that the features of a read-only company are the same as before, except for what `billing.takeOffer` needs; the two of `members` belong to `core`, which is among them already. In a closed workspace it is reached where the other procedures of this kind are reached, and answers as they do where no workspace is found; the test writes down which.
- **The mails** `trial_ending` and the one that says "read-only" name the next offer by its title, with the link to `/billing`, when there is one and the feature is on; without one they are as they are, letter for letter.
- **Assistant:** `billing.takeOffer` is `never`, with the page `/billing`.

## Done when

- `take-offer.test.ts`: from a running and from an ended offer; afterwards plan, offer, no end, the use counted once, every record readable, exported and deleted, those of other kinds too; the numbers of the next offer hold at once
- each refusal of `tenant_take_offer` and of this procedure leaves every row as it was; twice in a row and 10 at once: one use, one audit row, every answer the same
- 20 rounds together with an invitation, with a joining and with a payment event: never more people than the number that holds, never an offer beside a running subscription, no error of the database
- another company's id, a portal user, a member, an administrator who does not pay, an API key, a workflow, the assistant and a support session cannot call it, each with a title; the feature off: not found
- `remove-members.test.ts`: in a read-only, a shut and a closed workspace with the right, and refused without it, for oneself and for the last administrator; the audit row is there; the same for withdrawing an invitation. Afterwards `takeOffer` succeeds in the read-only workspace, also when only an open invitation was too many; in a shut or closed one it is refused and changes nothing
- `next-offer.test.ts`: present and absent as said, no other member sees it, the mails with and without it
- a DECISIONS line names the change of permissions with both procedures, one the changed reading of the number; the feature key starts off, and no seed switches it on
- the tests of seats, members, sign-on, billing and stages pass, unchanged unless the report says which sentence here changes them
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S09b.md` holds `Whole run: owed until TOF1S09c`, `Deploy:` (and that `pnpm seed:platform` makes the new key known) and `## Closing block`

## For the reviewer

You did not see the work. **Draw the whole order of locks from the code**: taking an offer, inviting, withdrawing, joining, removing, signing up, provisioning, `trials.extend`, a staff change of an offer and of a plan, and a payment event of TUI26 as it is now in this branch (`billing_subscription_save`, `auth_subscription_save`, the clock). Compare it with the header of 4201 and the drawing in S06aa's review, look for a circle, and leave the drawing in your review for S10. Ask of `lockExempt` what else it opens. Ask what a company that ever paid can reach here. Ask whether an amount of people, records or a plan is ever taken from the input. This is reviewed a last time before the merge as a change of permissions and of money.

## Out of scope

- The page (S09c), an offer after a cancelled plan and going on by itself (TOF3, later).
