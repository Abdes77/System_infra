# TOF2S04 · Staff procedures for prices

Depends on: TOF2S03b. Requirement Q42.212 (the server's part).

## Outcome

Staff with `plans.write` can make a price, take over today's, put one in use and stop one; staff with `tenants.read` see the lines of a plan with what is needed to judge them. Each change is in the staff log with before and after. The alert about a price that differs at Stripe is mailed in words and can be closed by a person.

## How this step is worked

- What the permission check refuses is left and reported, not reached by a second road. Source files: Edit and Write.
- Public repository: no secret, no address, nothing about passing a limit.
- Only the stand-in is called. Nothing is bought. No key is asked for.
- Long commands detached, output in `.tmp/`. Your runs: the tests you touch, typecheck, lint, check. The reviewer never runs a whole verify. People are "they".
- **These procedures may be built now, but nobody uses `priceUse` for a second price before S07:** a second plan builds S02 to S05, a third one S06 to S10, one pull request holds them all. After this step the chain session starts one GitHub run on the draft pull request; say so in the closing block.

## Read

- `autobuild/SPEC.md` (S04, Q42.212); `docs/design/part-42.md` 6; the closing blocks of S02, S03a, S03b
- `packages/server-admin/src/procedures/plans.ts` (`changingPlan`, `existing`, `refuse`, `conflict`), `procedures/index.ts` (`plans`), `src/audit.ts` (`READ_ONLY_PROCEDURES`, `record` with `detail`), `src/row-version.ts`
- `packages/api-contract-admin/src/contract.ts` (`planSchema`, `plans`)
- `docs/HOWTO.md` "Add an alert rule"; `packages/server-admin/src/fleet/alerts.ts` (`CLOSED_BY_PERSON`), and where `billing_unmatched` is named in this package: `fleet/locales/en.json`; `docs/RUNBOOK.md`

## Owns

- `packages/server-admin/src/procedures/plan-prices.ts` (new), its lines in `procedures/index.ts`, `src/audit.ts`, `src/row-version.ts`; `plans.ts` only to export what is shared
- `packages/api-contract-admin/src/contract.ts` (adds only)
- of the alert: `packages/server-admin/src/fleet/{alerts.ts,locales/en.json}`, `docs/RUNBOOK.md` (its words in the staff app are S05's)
- `packages/server-admin/test/plans/prices.test.ts` (new); lists of procedures in `packages/server-admin/test/{gate/gate,coverage,overrides/no-record-data}.test.ts` and `packages/api-contract-admin/test/contract.test.ts`; tests of the alert in `packages/server-admin/test/fleet/{alerts-resolve,text}.test.ts`

## Do not change

- `plans.save` and its version, `src/prices/**` beyond a fault found, migrations, `packages/server/**`, `apps/**` and `packages/i18n/**` (S05), permissions and feature keys (none is new).

## Interfaces

```ts
plans.prices     tenants.read  { key } -> { key, mode: { livemode, source } | null, saleCurrency, version, today, unnoted, lines }
plans.priceMake  plans.write   { key, id, currency, amountMinor, interval, tax, expectedVersion }
plans.priceAdopt plans.write   { key, seen: { amountMinor, currency, interval }, expectedVersion }
plans.priceUse   plans.write   { key, id, expectedVersion }
plans.priceStop  plans.write   { key, id, expectedVersion }
```

- Every write answers as `plans.prices` does. A line: id, seller key and name, livemode, currency, amountMinor, interval, tax, `state` (`making`, `ready`, `in_use`, `stopped`), createdAt, usedFrom, usedUntil, `companies`, `check` (`LineCheck`, null for `making` and for lines of the other mode). Not who made it: the log says that.
- A line that is ready and was never used stays `ready` when it is stopped; `stopped` is only one that was in use.
- `today`: while no line of the plan was ever in use in this mode, drafts or not, the price it is sold at by lookup key, with its tax or `unspecified`; else null. `mode` null: no key is set; lines are listed, writes are refused with `payments_not_set_up`.
- **`version`** is a new hash (`pricesVersion` in `row-version.ts`) over the plan's own version and, of each line, id, Stripe id and in use. The plan's version alone does not change with a price, so it could never tell the second person. Compared under the plan's lock: `CONFLICT`, `stale`.
- **`priceMake` with the id of a line that exists with the same content** goes on without comparing the version: that is "Finish", and a second press. The id comes from the page (`newId()`), one per opened form.
- **`priceUse`** first asks for the check of the line, outside the transaction: anything but `ok` is refused (`price_differs`, or `not_answered`). Then, under the lock, version and `plan_price_use`. A line of the other mode: `other_mode`. While no line was ever in use in this mode and the plan has an active price by lookup key: `take_over_first`, so that companies and trials at today's price keep it; is that price's tax `unspecified`, staff set it at Stripe before they take over. If Stripe does not say whether there is one: `not_answered`. **`priceStop`** needs no answer from Stripe.
- **`companies`:** those with a current subscription whose noted price (`tenant_billing.price_id`) is the line, and those without one that hold it from their signup. A company that paid before the line existed is noted at its next event only, so `unnoted` counts the companies with a current subscription on this plan and no noted price. The page must be able to say both.
- **Log:** the action is the procedure's name (`plans.priceMake` and so on), target `plan:<key>`; `detail` has line id, amount, currency, interval, tax, mode, and `before` and `after` (the line in use for that currency and interval, or null). One row per request that ends well, in the transaction of the change; for `priceMake` that is the one in which the line becomes ready. The same `priceMake` again writes a row with `repeated: true`. A try that did not end leaves the line itself as its trace.
- **Alert `billing_price_differs`:** says plan and reason, links to `/plans/<key>`, is closed by a person with a note.

## Done when

- `prices.test.ts` covers each procedure with its answer, each refusal, and what the stand-in was asked; of two staff members with one version the second gets `stale`, for each write; the same `priceMake` twice gives one line and a second row that says repeated
- `priceUse` with a price by lookup key at the stand-in is `take_over_first`, with and without a stated tax, and goes through after the takeover; of a plan without any price it goes through at once
- `priceUse` of a line that was archived or changed at the stand-in is refused and the old one stays in use
- `support` reads and is refused every write; the staff matrix and the lists of procedures pass with the new rows
- the log has one row per change with amount, mode, before and after; a refused or rolled-back change leaves none
- `companies` and `unnoted` are right for: a noted payer, an unnoted payer, a trial with a stored price, a company that left the plan
- the alert has its words in the mail, is closed with a note, and `docs/RUNBOOK.md` says in plain words what to do for each reason
- `docs/DECISIONS.md` has a line `- TOF2S04: ...` (the version; that the log's names are the procedures' paths and not the ones of the design); the report `autobuild/reports/TOF2S04.md` holds `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Can a person without `plans.write` cause a write, here or at Stripe? Can a price go into use that was not checked in the same call? Does the log ever miss a change or tell of one that did not happen? Is any answer wrong enough to make staff choose the wrong price (mode, currency, number of companies)? Is `stale` compared under the lock? Repair with a test.

## Out of scope

- The page (S05); changing or giving one company's price (TOF3); any second selling company.
