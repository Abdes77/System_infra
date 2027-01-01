# TOF3S06 · Another price for one company: given, held and logged

Depends on: TOF3S04 (`tenant_held_price`). In `main`: TOF1 and TOF2. Requirement Q42.304, all but the mail and the change at Stripe.

**Touches: money. An independent review that did not see the work is required.** Permissions: uses `billing.override` as it is, changes none. Sign-in and tenant isolation: no.

## Outcome

Staff name, with a reason, another price of its plan for one company. One without a subscription is shown and would pay it from that moment. For one with a subscription it is kept, with the day from which it may count, and nothing is charged differently yet.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test packages/db/test/platform/`, `pnpm test packages/server-admin/test/tenants/`, `pnpm test packages/server/test/billing/`, typecheck, lint, check. The gate runs the tests of the touched packages.
- **This is a third step: the whole `pnpm verify` runs once, detached, on your final tree**, and the report has the line `Verify: exit 0 in <seconds> s`. When the track session has GitHub run it instead, it writes `Whole run: GitHub run <number>, every job green at <commit>`. The reviewer does not repeat it.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.304, "Taken where the design says nothing"; `docs/design/part-42.md` 3.1, 3.2, 8 (Q42.304), 10 (points 10 and 11)
- `packages/server-admin/src/procedures/{trials,overrides,plan-prices}.ts` (`trials.extend` is the model: lock, reason, log), `src/tenant-lock.ts`, `src/auth/customers.ts`, `src/prices/`
- `packages/server/src/billing/{prices,change}.ts`; the bodies of `tenant_held_price` (S04) and `tenant_price_note` (TOF2S02)
- `packages/server-admin/src/restore/outside.ts`, `src/lifecycle/delete.ts`: which lists name every platform table with a company

## Owns

- `packages/db/migrations/platform/4243_price_for_one.sql` (new); `packages/db/src/{contract,platform-api}.ts`, `src/schema/platform.ts`; `packages/db/test/client-role.extras.json`; `packages/db/test/platform/price-for-one.test.ts` (new)
- `packages/server-admin/src/procedures/tenant-price.ts` (new), its lines in `index.ts`; the contract `tenants.price.*`; the row in `restore/outside.ts` and the statement in `lifecycle/delete.ts`; `packages/server-admin/test/tenants/price.test.ts` (new); the lists of procedures in `packages/server-admin/test/{gate/gate,coverage,overrides/no-record-data}.test.ts` and `packages/api-contract-admin/test/contract.test.ts`, rows only
- `packages/server/test/billing/given-price.test.ts` (new); the isolation inputs and their two tests, rows only
- one line at the end of `docs/DECISIONS.md`

## Do not change

- `packages/server-admin/src/procedures/tenants.ts` (other tracks change it), `billing/{events,change,checkout}.ts`, the rules of `priceFor`, roles and permissions.

## Interfaces

- **`4243`, `platform.tenant_prices`**, one row per price given: `id`, `tenant_id`, `price_id` references `plan_prices`, `was_price_id` null, `stripe_subscription_id` null (null: the company had none), `reason`, `given_by`, `given_at`, `not_before` null, `told_at`, `applied_at`, `ended_at`, `ended_why` (`replaced`, `taken_back`, `plan_changed`, `subscription_over`). Open: neither applied nor ended; a unique index allows one per company. What was given never changes (a trigger); rows go only with the company. `erp_client` gets nothing on it, `erp_admin` keeps select and the inserts and the columns it writes. No amount and no reason is in any answer to the client's role.
- **`tenant_held_price`** replaced: an open row first that was given without a subscription, when its line is of the company's present plan and this mode, also for a former customer. A row given for a subscription is never answered here: while that runs the price is the subscription's, and when it is over the row is over, also before anybody noted it; then as S04 has it.
- **`tenant_price_note`** replaced: as today, and the open row is applied when the noted price is its own; a row given without a subscription, whose company then bought its plan at another price (a page opened before), gets that subscription's id, once, and counts from then on as given for it (the trigger allows this one change from null); it ends as `plan_changed` when the company's plan is no longer the line's, and as `subscription_over` when the subscription it was given for is over. So no line of `events.ts` changes.
- **Contract:**

```ts
tenants.price.get   tenants.read      { tenantId } -> { version, mode, plan, held: Line | null, heldBy, open: Given | null, past: Given[], choices: Line[] }
tenants.price.give  billing.override  { tenantId, priceId, reason, expectedVersion } -> as get
heldBy = 'subscription' | 'given' | 'offer' | 'signup' | 'in_use'
Given = { id, line, reason, by, at, notBefore, toldAt, appliedAt, endedAt, endedWhy }
```

- `held` is what `priceFor` answers, by the same functions, never by a second rule. A price at Stripe that is no line of ours: `held` with its amount and without an id.
- **`give`**, in this order: reason; the line (plan, mode, finished, `checkLine`); with a current subscription also its currency and interval (`other_currency`, `other_interval`); all that before the transaction. Then under the lock of `tenant-lock.ts`: version (`stale`), the present plan again, an open row ended as `replaced`, the new one, the log. The price held already: the open row ends as `taken_back` and none is written; without an open one `VALIDATION` `same_price`. A closed company: `NOT_FOUND`, as other billing procedures of staff.
- `not_before`: null when the new price is not higher than the one held (same currency and interval, so the amounts can be compared); else now + 14 days, from one constant. S07 counts it anew from the mail.
- **Log:** action by the procedure's name, target `tenant:<id>`; reason, line before and after, `not_before`.
- `take_over_first` as in S04.

## Done when

- `price-for-one.test.ts` (db): one open row with 20 at once; what was given refuses every change; `tenant_held_price` in the order given, offer, signup, for another plan, another mode, a former customer, and a row given for a subscription that ended before the change: not answered, before and after the note; `tenant_price_note` in each case, twice, and with an older note last
- `given-price.test.ts`: a company on a trial is shown the price by `billing.status` and pays it at the stand-in; another plan costs its own price; a page opened before is replaced at the next press, and when it is paid all the same the price given is still due for the next period (S07); a company with a subscription is charged nothing else yet, also when it adds a user
- `price.test.ts`: each refusal, replaced, taken back, `stale`, two at once, `support` reads and may not give, the log with who and why, `heldBy` in its five cases
- deleting and restoring a company treat the new table as their lists say, and their tests name it
- a new database migrates from nothing, and so does one that has 59xx already
- `docs/DECISIONS.md` has `- TOF3S06: ...`; the report `autobuild/reports/TOF3S06.md` holds `Red first:`, `Verify:` or `Whole run:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

This is money. You did not see the work. Can one company get another's price, a price of another plan, currency or mode? Can two open prices exist, or one that nobody can end? Does the page say one price while the next charge is another, at any moment between giving and applying? Does the client's role learn the reason, who gave it, or another company's row? Repair with a test.

## Out of scope

- The mail, the change at Stripe (S07), the pages (S08), prices for many companies at once.
