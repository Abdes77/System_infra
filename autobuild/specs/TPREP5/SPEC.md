# Spec of track TPREP5: transport orders

Part 50 (`docs/design/part-50.md`, sections 4, 5.2, 5.3, 6.1, 6.5, 8 and 13). A transport of one or several units is ordered, by hand or through a carrier's system, and its booking number, dates and cost are on each unit (build report 06.05).

Step ids are `TPREP5S01` and so on; requirement ids `Q50.<n>`. Migrations 5040 to 5049. Feature keys `transports.core`, `transports.booking`, off. Branch `claude/final-build-tprep5`.
Needs: TPREP2 and TIP3 in `main`. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- Suppliers: a company's own keys in `packages/server/src/connectors/{store,secret-box,registry}.ts`; every request outside through `egress().request(req, policy)`; stand-ins by `FAKE_EGRESS_DIR`. The pattern for "source, stand-in or off" is `adapters/einvoice.ts`.
- TIP3 (assumed, A48-54-5): `addUnitCost(c, { unitId, kind, amount, legalEntityId, date, source, key })`; the same `key` twice changes nothing. TIP2 (A48-50-4): `moveUnitToBranch`.
- TPREP2: `finishStep`, steps with `finishedBy: 'transport'`, `ports.ts`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/transports.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-ins keep the neighbour's promises. Neutral words in code; words of one trade only in a pack. Built-in text from the catalog, labels are language maps, logical directions, colours from tokens.
- A screen is built from the mock-up in `autobuild/designs/vanyre/` that design section 8 names, with loading, empty, error and no-right states, at 360 points and on a desk, in both text directions, and has a case in `pnpm test:a11y`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.501 Tables.** Migrations 5040 to 5043 as design section 4.
- **Q50.502 Places.** `transports.places.*`: name, address, contact, branch; 2,000 per company. An order keeps its own copy of address and contact from the moment it is booked.
- **Q50.503 The order.** `transports.save`: from, to, wanted days, 1 to 20 subjects, note; the person may change every subject and is a booker (setting `transports.bookers`; empty: holders of `customize`). Pure state machine in `packages/preparation/src/transport.ts`; `transports.record` moves it by hand with booking number, price, collected, delivered.
- **Q50.504 Who sees it.** `transports.get` when the person may read at least one subject; the others appear as "and 2 more"; the price only for bookers. The list and the block follow the same rule.
- **Q50.505 The carrier's interface.** `carriers/types.ts` and `registry.ts` as design 6.5; fixed hosts per carrier; answers read by a schema; no address in an answer is ever called. Stand-in `example` with faults: silent, slow, double, wrong order, price changed.
- **Q50.506 Quote and book.** `transports.quote` (nothing is stored but the choice), `transports.book({ id, quoteId, highestPrice, commandId })`: state `asked`, `reference` fixed, job `transports.book`. The job: `find`, then `book`, then `booked`. No answer: `unclear`, looked up after 1, 5, 15 and 60 minutes, then a person decides ("it was booked, number …" or "it was not").
- **Q50.507 Following.** Job `transports.follow` every 30 minutes, at most 60 days, plans itself in the change it writes; an event counts once.
- **Q50.508 Cancelling.** By hand: a state. Through the carrier: `cancel`, its fee stays as cost.
- **Q50.509 Cost on the unit.** Shares as design 6.5 through `addUnitCost`, `kind: 'outside'`; a changed price books the difference; a subject that is no unit gets no cost, the order still shows it.
- **Q50.510 Arrival.** `finishStep` with source `transport_order` and the order's id; `moveUnitToBranch` when the place has a branch; both in the job `transports.arrived`, each once.
- **Q50.511 Screens.** Block `transport_list`, the order, places (design section 8).

## Questions answered

- **Q50.512 What if the price is in another currency than the unit's costs?** `addUnitCost` takes the amount with its currency and the date; TIP3 converts. Nothing is converted here.
- **Q50.513 The carrier's bill?** An ordinary supplier's bill (T17I). The booking number is what connects them; nothing is paid here.
- **Q50.514 A unit is sold while on the road.** The order stays; its cost goes to the unit with its date.
- **Q50.515 Does a carrier call us?** Not in this version (design section 19).
- **Q50.516 Whose contract with the carrier?** The company's own keys, as with other connections. A contract of the owner's company for all is question C50-3.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP10 | 500 orders with silent, slow, double and wrong answers, killed at every step: 0 double bookings, 0 double or missing costs, 0 bookings above the confirmed price | `node tools/kpi/preparation.mjs --only KPREP10 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `transports.core` is on. Then a transport can be written on a unit by hand. Booking through a carrier appears when the first carrier exists and the company has entered its keys.

## Independent review

**Opus, high**, with money in mind: double booking, cost twice or not at all, price seen by others, a carrier's answer that lies.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/server/src/transports/`, `packages/preparation/src/transport.ts`, the block `transport_list`, migrations 5040 to 5049.

## Out of scope

A real carrier (after the contract: one file, one step), planning routes, paying, messages from carriers.

## Early starts

S01 to S06 without TPREP2 and TIP3: orders by hand, the interface and the stand-in name subjects, not units. S07 and S08 need `addUnitCost`, `finishStep` and `moveUnitToBranch`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP5S01 | The states, pure; tables | `transport.ts`, 5040 to 5043 | every move of a state; K1 for four tables | opus, high | opus, high | Q50.501, Q50.503 |
| TPREP5S02 | Places | `transports.places.*` | archived place in an order; copy at booking | sonnet, medium | opus, high | Q50.502 |
| TPREP5S03 | Orders by hand | `.save`, `.record`, `.cancel`, `.get`, `.list`, `.on` | no right on one of three units; two at once | opus, high | opus, high | Q50.503, Q50.504 |
| TPREP5S04 | Who sees the price | setting `transports.bookers`, answers without price | price in no answer, event or error for others | opus, high | opus, high | Q50.504 |
| TPREP5S05 | The carrier's interface | `carriers/`, stand-in `example`, connection | wrong host refused; address in an answer not called; no keys | opus, high | opus, high | Q50.505 |
| TPREP5S06 | Quote and book | `.quote`, `.book`, job `transports.book` | killed at every point; silent; price higher; `unclear` never books again | opus, high | opus, high | Q50.506 |
| TPREP5S07 | Following and cost | job `transports.follow`, shares, cancelling | event twice; price changed twice; remainder of a division; fee | opus, high | opus, high | Q50.507 to Q50.509 |
| TPREP5S08 | Arrival | job `transports.arrived` | twice; no step; place without a branch | opus, high | opus, high | Q50.510 |
| TPREP5S09 | Screens | `transport_list`, order, places | browser test: by hand and through the stand-in | opus, high | opus, high | Q50.511 |
| TPREP5S10 | Measuring, acceptance and documents | KPREP10; the acceptance; ARCHITECTURE, HOWTO "how to add a carrier"; the "ready" message with its Deploy line | the KPI finds a planted double booking | opus, high | opus, high | all |
| TPREP5S11 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | opus, high | all |

## Acceptance of the track

1. An order for two units through the stand-in puts its booking number and each share of the cost on both units (06.05).
2. Saved addresses, contacts, collection and delivery dates and costs are kept and used again (06.05).
3. Without any carrier the same is possible by hand.
4. When the unit arrives, its step is finished once and it stands at the new branch.
5. A carrier that does not answer never causes a second booking.
6. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5040 to 5043 run; no variable is needed; nothing changes until `transports.core` is on, and `transports.booking` stays off until a carrier's contract exists.
