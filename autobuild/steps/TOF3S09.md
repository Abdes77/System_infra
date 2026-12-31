# TOF3S09 · After a cancelled plan: what the database answers

Depends on: TOF3S04. In `main`: all of TUI26, TOF1's `5998`. Requirement Q42.306.

**Touches: money and who may use a workspace. An independent review that did not see the work is required.** Roles, sign-in and tenant isolation: no.

## Outcome

The database knows one new case: a company whose plan ended and that took an offer afterwards. It is open with the offer's limits, has no end and no day of deletion, until it buys again. For every other company nothing is answered differently, to the last column.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/db/`, `pnpm test packages/server-admin/test/lifecycle/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- **This is a third step: the whole `pnpm verify` runs once, detached, on your final tree**, and the report has the line `Verify: exit 0 in <seconds> s`. When the track session has GitHub run it instead, it writes `Whole run: GitHub run <number>, every job green at <commit>`. The reviewer does not repeat it.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.306 and "The numbers of the migrations"; `docs/design/part-42.md` 3.5, 4.3; `docs/design/part-42-review.md` M1
- **the newest bodies in `main`**, by `git grep`, of `billing_state` (5990, 5998), `workspace_end` (5990, 5996 or later), `platform.subscription_end`, `tenant_take_offer`, `tenant_offer_kinds`, `billing_advance`, `platform.billing_deletion_begun`, `platform.workspace_end_moved`
- `packages/server-admin/src/lifecycle/{auto,delete,operations}.ts` as TUI26 left them: who asks `workspace_end` before something is deleted
- `packages/db/test/platform/{ended-cancelled,ended-workspace,ended-support}.ts`; TOF1S09a's test that compares `billing_state` over all inputs

## Owns

- `packages/db/migrations/platform/4244_plan_next_offer.sql`, `6190_offer_after_plan.sql` (new)
- `packages/db/src/{contract,platform-api}.ts`, `src/schema/platform.ts`; `packages/db/test/client-role.extras.json`; `packages/db/test/platform/offer-after-plan.test.ts` (new)
- `packages/server-admin/test/lifecycle/offer-after-plan.test.ts` (new); isolation inputs, rows only; `docs/THREAT_MODEL.md` (the row of the billing functions); one line at the end of `docs/DECISIONS.md`

## Do not change

- `subscription_end`, `billing_advance`, every trigger and notice of TUI26, all code of the lifecycle. A fault there: `STATUS: BLOCKED` with the case.

## Interfaces

- **Before anything else:** look again on every branch that no file has a number from 6190 to 6199, and that `6190` runs after the last body it replaces. Is there a later body with a higher number, the file gets a number above it; say so.
- **`4244`:** `plans.next_family uuid`, null: none. `tenant_billing.left_subscriptions text[]`, null: none. A comment on each. Nothing else.
- **`6190`:**
  - `platform.offer_after_plan(tenant) -> bool`: `left_subscriptions` is set, and every subscription of the company that ever counted (not `incomplete`, not `incomplete_expired`) is in it and is `canceled`, `unpaid` or `paused`. No clock is asked. Revoked from everybody.
  - **A subscription that comes back:** a trigger (its function `security definer`, revoked from everybody, since the client's role writes that table and not `tenant_billing`) after insert or update of `status` on `auth.subscription`: one that is `active`, `trialing` or `past_due` sets `left_subscriptions` of its company to null, where it is set. Without it an old one that is paid and cancelled later would put the company back on the offer by itself. The row of the subscription comes before that of `tenant_billing`, as in 5990.
  - **"A debt" means here `past_due_since is not null`**, in all three functions, and not `owes` of `subscription_end`: that one leaves out a debt that began on or after the last paid day, and such a company would be shut for a debt in one function and gone for years in the other.
  - `billing_state`: the body in `main` with two changes. The rule of the end does not fit while `offer_after_plan` holds; and the last block, which gives an offer's features and limits, takes this case beside "never had a subscription", with TOF1's other conditions as they are. The rules of a closed workspace, of a debt, of a trial and of a current subscription come first, as today.
  - `workspace_end`: the body in `main` with one change: while it holds, the workspace is not closed and nothing is owed, it is not over: no `ended_at`, `open_until`, `own_until`, `gone_at`, `keep_until`, `delete_at`, `day_unknown` false, `cancelled` false. `keep_days` is what the body says. While it holds and a debt runs: as for any company whose debt decides, so no `ended_at`, `gone_at`, `keep_until` or `delete_at`. Once it is closed, everything counts as for a closed one.
  - `tenant_take_offer`: the body in `main` (S03's, with the places held), and in place of "never had a subscription": or every subscription is over, access has ended, nothing is owed, the version is the offered one of the family `plans.next_family` of the company's plan names. Then also `left_subscriptions` is written, in the same statement as plan and offer, and the stored `state` is `active`. Refusals by name: `HAS_SUBSCRIPTION`, `NOT_ENDED`, `HAS_DEBT`, `DELETION_STARTED`. Locks: `tenants`, the company's rows of `auth.subscription` (`for share`), `tenant_billing`, then the family's first row; each condition is read after its lock.
  - `tenant_held_price`: S06's body, and while `offer_after_plan` holds, the price that the version names comes after one staff gave; a version without a price of its own names none, and the company buys at the price of now.
  - `tenant_offer_kinds` must answer in this case too; it is replaced here only when its own condition leaves it out.
- **Every combination is compared:** old body and new body side by side over the inputs of TOF1S09a's test and TUI26's lives; without `left_subscriptions` every column is equal.

## Done when

- `offer-after-plan.test.ts`: the comparison above; a cancelled company takes the offer: open, its features, limits and kinds, no end, no deletion; then a debt of the old subscription: its stages; then it is settled: open again
- it buys again: the plan's features, no trace of the offer's; cancels again: `ended_at`, 90 days and the deletion as for any other; takes the offer a second time
- an old subscription that is `unpaid` and is paid after all: the company is a paying one; cancelled again it ends like any other and is not on the offer; a late or repeated event about an old one changes nothing
- a last invoice of the old subscription fails, with a clock that starts before and after the last paid day, before the offer is taken (`HAS_DEBT`) and two years after: the stages of a debt, no `gone_at` and no `delete_at`; settled: open again
- `tenant_take_offer`: each refusal; twice; together with a purchase, with a closing and with a deletion that begins, on two connections: one wins, and the other is answered by name
- `lifecycle/offer-after-plan.test.ts`: a deletion that waits is not carried out once the offer is taken; one that has begun refuses the offer; the automatic one never finds this company
- `tenant_held_price` for a former customer on the offer: given by staff, named by the version, neither; new database from nothing, and one that has everything up to 5999; the plan of `billing_state` costs no more than before by TUI26's own cost test
- `docs/DECISIONS.md` has `- TOF3S09: ...` with the functions and the numbers; the report `autobuild/reports/TOF3S09.md` holds `Red first:`, `Verify:` or `Whole run:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money and access, and a wrong answer deletes a company's data. You did not see the work. Compare both replaced bodies with those in `main` line by line: is any line of TUI26 or TOF1 lost? Can a company that owes or pays be on the offer, or one on the offer be counted as gone, by any order of events? Does a migration of another branch with a number between 5996 and 6190 lose its body? What do servers of the release before make of the answers? Repair with a test.

## Out of scope

- The procedure, the mails (S10), the pages (S11), offers with days for a former customer.
