# Spec of track TPREP5: transport orders

Part 50 (`docs/design/part-50.md`, sections 4, 5.2, 5.3, 6.1, 6.5, 8 and 13) and part 48 (`docs/design/part-48.md`, 10.2). A transport of one or several units is ordered, by hand or through a carrier's system, and its booking number, dates and cost are on each unit (build report 06.05).

Step ids are `TPREP5S01` and so on; requirement ids `Q50.<n>`. Migrations 5040 to 5049. Feature keys `transports.core`, `transports.booking`, off. Branch `claude/final-build-tprep5`.
Needs: TPREP2 and TIP3 in `main` (TPREP1 and TIP14 come with TPREP2). Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- Suppliers: a company's own keys in `packages/server/src/connectors/{store,secret-box,registry}.ts`; every request outside through `egress().request(req, policy)`; stand-ins by `FAKE_EGRESS_DIR`. The pattern for "source, stand-in or off" is `adapters/einvoice.ts`.
- TIP3 (part 48, 10.2): `addUnitCost(c, { unitId, kind, amount: Money, legalEntityId, date, holdingId?, source, key })`, the same `key` twice changes nothing; `reverseUnitCost(c, { costId, key })` takes the whole entry back; `unitCostEntries` (member `reversed`), `unitHoldings`, both with `unitsJobCtx`; `lockUnits`. TIP2: `moveUnitToBranch(c, { unitId, orgUnitId, at, source })`, the field `received_on`.
- A48-50-6 (design 5.2) is asked for; S08 and S09 begin by reading what part 48 made of it.
- TPREP2: `finishStep`, steps with `finishedBy: 'transport'`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/transports.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 49) and TPREP2's `stepsOn` and `finishStep` are called only through `packages/server/src/transports/ports.ts`, made in S03; its stand-in keeps the neighbour's promises. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.501 Tables.** Migrations 5040 to 5043 as design section 4.
- **Q50.502 Places.** `transports.places.*`, for bookers: name, address, contact, branch; 2,000 per company. Others see on an order the name of a branch's place, of any other only the town (design 6.1). An order keeps its own copy of address and contact (`from_copy`, `to_copy`) from the moment it is booked, by hand or by a carrier. The line `transports` in `privacy/erasers.ts` empties the contact with an erased address in places and copies, and writes the places' ids and the hash of the address into `preparation_erasures`; the core takes `tx`: it is the handler of `place` in `packages/server-admin/src/restore/preparation-erasures.ts`, and the matcher of `address` in `packages/server/src/jobs/after-restore.ts`, which looks at places only, never at the copies on orders (they are kept, design section 4).
- **Q50.503 The order.** `transports.save`: from, to, wanted days, 1 to 20 subjects, each with the step it finishes (`stepId`, may be empty, must be on that subject's card: asked with `stepsOn` through `transports/ports.ts`, before TPREP2 with its stand-in), the legal entity that pays (at first that of the first unit's holding, else the company's own), note; the person may change every subject and is a booker (a holder of `customize`, or a member of a group in the setting `transports.bookers`, empty at first). Pure state machine in `packages/preparation/src/transport.ts`; `transports.record` moves it by hand with booking number, price, which units bear the cost, collected, delivered. Money is `{ amount, currency }`, as part 48 writes it.
- **Q50.504 Who sees it.** `transports.get` when the person may read at least one subject; the others appear as "and 2 more"; the price only for bookers. The list and the block follow the same rule.
- **Q50.505 The carrier's interface.** `carriers/types.ts` and `registry.ts` as design 6.5; fixed hosts per carrier; answers read by a schema; no address in an answer is ever called. Stand-in `example` with faults: silent, slow, double, wrong order, price changed.
- **Q50.506 Quote and book.** `transports.quote` (nothing is stored but the choice), `transports.book({ id, quoteId, highestPrice, commandId })`: the highest price goes to the carrier; an answer above it, from `book`, `find` or `state`, is cancelled at once and never hidden, **only while the order is `asked`, `unclear` or `booked`**; from collection on it is written, marked and told, and nothing is cancelled or set back (design 6.5); state `asked`, `reference` fixed, job `transports.book`. The answer's state and events are written before its price is judged. The job writes `book_tried_at` under the order's lock and commits, then `find`, then `book`, then `booked`, with `commitChange(ctx.db, …)` and never `ctx.commit` (design 6.5); a job that finds the column set, or the order `unclear`, only calls `find`. No answer: `unclear`, looked up after 1, 5, 15 and 60 minutes, then a person decides ("it was booked, number …" or "it was not"). An hour after `asked_at` the job only calls `find` and never books; nothing found: `unclear`, the person decides. While the key or the stop is off it calls nobody: `unclear`. After a restore it is queued anew for `asked` and `unclear`.
- **Q50.507 Following.** Job `transports.follow` (key `transports.booking`) every 30 minutes, at most 60 days, one chain per order by `follow_at` (design 6.5), taken up again by `transports.retry`, plans itself in the change it writes, and waits while the key is off (`putOff`, design 14; so do `transports.cost` and `transports.arrived`, all defined with the feature `core`); after a restore it is queued anew for every order booked through a carrier and not delivered; an event counts once.
- **Q50.508 Cancelling.** By hand: a state. Through the carrier: `cancel`, its fee stays as cost.
- **Q50.509 Cost on the unit.** Job `transports.cost`, exactly as design 6.5: kind `transport`; the holding by part 48's rule of the day (D21), never "the one open now"; what stands is right when all entries of this order that are not taken back add up to it, on that holding, in one currency, with one legal entity, at most one without the line `difference`; the question about the closed month comes before anything is taken back and stops that unit only (`month_closed`); taken back by somebody else (noticed by a handler of `unit.cost.added`): our differences are taken back too, `taken_over`, which holds only while `cost_entry_id` stands there as taken back, else the item is worked out anew; every write to the unit's costs or to `cost_state` sets `cost_at`; after a restore the job runs for the orders design section 4 names, the right entry is adopted, wrong ones taken back; `assertPeriodOpen` (T15D) is called through `transports/ports.ts`, where every period is open until T15D is in `main`; a unit that never was ours, or a subject that is no unit, gets no cost and the order still shows its share. Whose rights, and what is said when that person has left: A48-50-6.
- **Q50.519 A closed month.** `transports.bookDifference({ id, unitId, amount, commandId })`: a booker with change on the unit; the amount is the one shown, and another one found by the job books nothing; sets `difference_wanted`, the job books the difference with today's date on the same holding (`source.line` `difference`); not offered when currency, legal entity or holding changed; *Try again* and *Write it now* are `transports.retry({ id })`. The contract of both and `cost_state` come with S03, what they do with S08.
- **Q50.510 Arrival.** Job `transports.arrived`, exactly as design 6.5: `finishStep` for the step each item names, and no other, with source `{ typeId: 'transport_order', id }`, in one change; `moveUnitToBranch` in the next, when the place has a branch and no order with a later `delivered_at` names the unit; a unit that was never received (`received_on` empty) is not taken in: `transport.attention` to who made the order and who is responsible for the card, with the way to part 48's drawer. More than a day after `delivered_at` or `delivery_written_at`, whichever is earlier, the branch is not moved by itself any more, the order says so with *Write it now* (`byHand`, moves whatever the age); `arrived_at` closes the job's work.
- **Q50.511 Screens.** Design 8.2, screens 10 to 13: `transport_list` as a panel for `unit` with order 34 and in its form for a page, the order, the page *Transports* of the module's layer (`preparation_transports`, key `transports.core` in `features`; A48-50-8, and if the answer is no, only the page), `/settings/transports`. `can` from `transports/can.ts`.

## Questions answered

- **Q50.512 What if the price is in another currency than the unit's costs?** `addUnitCost` takes the amount with its currency and the date; part 48 converts and keeps the rate. Nothing is converted here.
- **Q50.513 The carrier's bill?** An ordinary supplier's bill (T17I, on the unit by part 49's TBUY5). Its preview shows our cost and can take its place (A49-2); then our entry is `taken_over`. Until part 49 does that both stand, and the order warns when another **real** transport cost stands (never the expected line of a purchase); a booker unticks ours or somebody takes the other back. Nothing is paid here.
- **Q50.517 Who pays when the customer pays for the transport?** Nobody ticks "Cost on the unit"; the amount goes on a work order or an invoice.
- **Q50.518 A unit bought but not here yet is collected at the seller's.** It is own already (part 48: `orderUnit`), so the cost goes on its holding; when it is delivered somebody takes it in.
- **Q50.514 A unit is sold while on the road, or a transport brings it to its buyer.** The order stays; its cost goes to our holding of that day or the one before, by part 48's rule, also when the buyer holds the unit by then.
- **Q50.515 Does a carrier call us?** Not in this version (design section 19).
- **Q50.516 Whose contract with the carrier?** The company's own keys, as with other connections. A contract of the owner's company for all is question C50-3.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP10 | 500 orders with silent, slow, double and wrong answers, killed at every step: 0 double bookings, 0 double or missing costs (what stands adds up to the right amount in one entry, or in one with differences where a month was closed; also after price changes and after another module took one back), 0 bookings above the confirmed price that stand unseen; every one the stand-in made above it is cancelled | `node tools/kpi/preparation.mjs --only KPREP10 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `transports.core` is on. Then a transport can be written on a unit by hand. Booking through a carrier appears when the first carrier exists and the company has entered its keys.

## Independent review

**Fable, high** (S06, S08 and the last look: money, `autobuild/COORDINATION.md` section 13, point 2): double booking, cost twice or not at all, price seen by others, a carrier's answer that lies.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/server/src/transports/`, `packages/preparation/src/transport.ts`, the block `transport_list`, migrations 5040 to 5049.

## Out of scope

A real carrier (after the contract: one file, one step), planning routes, paying, messages from carriers.

## Early starts

S01 to S07 and S10 before TIP8, TIP3 and TPREP2: orders by hand, the interface, the stand-in and following name subjects, not units. They need TPREP1 (the settings module, `privacy/erasers.ts`), S10 also TIP14. S08 needs `addUnitCost`, S09 `finishStep` and `moveUnitToBranch`, S11 the layer (TPREP2S22).

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP5S01 | The states, pure; tables | `transport.ts`, 5040 to 5043 | every move of a state; K1 for four tables | opus, high | opus, high | Q50.501, Q50.503 |
| TPREP5S02 | Places | `transports.places.*`, the eraser | archived place in an order; copy at booking, emptied by an erasure, still empty after a restore, also a place that held it only at the restore point; the list for one who is no booker | sonnet, medium | opus, high | Q50.502 |
| TPREP5S03 | Orders: writing by hand | `.save`, `.record`, `.cancel`, the contract of `.bookDifference` and `.retry`, `can.ts`, `transports/ports.ts` with its stand-in | no right on one of three units; two at once; a step of another card; two legal entities | opus, high | opus, high | Q50.503 |
| TPREP5S04 | Orders: reading, and who sees the price | `.get`, `.list`, `.on`, setting `transports.bookers` | two of three units hidden; price in no answer, event or error for others; a private address in no answer for others | opus, high | opus, high | Q50.504 |
| TPREP5S05 | The carrier's interface | `carriers/`, stand-in `example`, connection | wrong host refused; address in an answer not called; no keys | opus, high | opus, high | Q50.505 |
| TPREP5S06 | Quote and book | `.quote`, `.book`, job `transports.book` | killed at every point, also between a booking and its answer; silent; a price above the limit is cancelled, also when cancelling fails; an adapter without a price rule refused; `unclear` never books again; a higher price found while `unclear`: cancelled; after collection: nothing cancelled, the person told; collected and a surcharge in one answer: nothing cancelled; two jobs at once for one order: one `book`; killed between `book_tried_at` and the call: `unclear`, never booked; the key off when the job runs: `unclear`; restored: no second booking | opus, high | fable, high | Q50.506 |
| TPREP5S07 | Following and cancelling | job `transports.follow`, cancelling, the fee | event twice; 60 days over; cancelled while it follows; the key off for a day, then on; off for 40 days, then *Try again*; a restore while it waits, and *Try again* twice: one chain; **carried in (C-4)**: every change that queues `transports.follow` (booking, *Try again*, the job itself, the line after a restore) writes `follow_at` in the same change | opus, high | opus, high | Q50.507, Q50.508 |
| TPREP5S08 | Cost on the unit | job `transports.cost`, `transports.bookDifference` | price changed twice; killed between taking back and booking; taken over by a bill; the rest of a division; a customer's unit; sold and bought again; locks against a change that holds two of the units; a restore to before and to after a price change, and of a cancelled order; a sold unit with a closed month: price changed, cancelled, nothing moves for it while the other unit's cost does; then the difference, twice, and a change after it; the legal entity changed; the holder changed before collection; the first price only after the month was closed; cancelled after it; a bill that takes over an entry with a difference; the amount changed after *Book the difference*; taken over, then restored to between our booking and the bill: our entry stands again, the state is `booked`, and a price change after it is booked; restored to before our booking: booked once more; taken over with a difference in a closed month; off for a day; the booker has left | opus, high | fable, high | Q50.509, Q50.519 |
| TPREP5S09 | Arrival | job `transports.arrived`, notice `transport.attention` | twice; a card with two transport steps; no step; place without a branch; a unit that was never taken in; after a restore the step is finished again; two days late, moved by hand meanwhile: not moved back; the delivery learned two weeks late: the same, and *Write it now* moves it; killed between the two changes; two deliveries of one unit in both orders; **carried in (C-7)**: this step adds the line to the restore part of `docs/RUNBOOK.md`: after a restore a branch is not moved by itself, a person presses *Write it now* on the order | opus, high | opus, high | Q50.510 |
| TPREP5S10 | Screen: a transport, and those of a unit | `transport_list` as panel, the order, hook `useTransports` | `e2e/transports.spec.ts`: by hand, then through the stand-in; component tests: unclear, price changed, no booker, one unit hidden, phone, a closed month, a price above on the road | opus, high | opus, high | Q50.511 (screens 10, 11) |
| TPREP5S11 | Screens: the page and the settings | page `preparation_transports`, `/settings/transports`, *Order a transport* on a step of a card (`process_card`) | empty, filters, archived place, no carrier connected, phone; from the step to the order and back | opus, high | opus, high | Q50.511 (screens 12, 13) |
| TPREP5S12 | Measuring, acceptance and documents | KPREP10; the acceptance; ARCHITECTURE, HOWTO "how to add a carrier"; the "ready" message with its Deploy line | the KPI finds a planted double booking and a planted double cost | opus, high | opus, high | all |
| TPREP5S13 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. An order for two units through the stand-in puts its booking number and each share of the cost on both units (06.05).
2. Saved addresses, contacts, collection and delivery dates and costs are kept and used again (06.05).
3. Without any carrier the same is possible by hand.
4. When the unit arrives, its step is finished once and it stands at the new branch; one that was never here is taken in by a person, not by the transport.
5. A changed price leaves one cost of the right amount on each unit, with the old one taken back in its history.
6. A carrier that does not answer never causes a second booking.
7. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5040 to 5043 run; the module `preparation` gets a new version with the page *Transports*, which companies get with the next upgrade; no variable is needed; nothing changes until `transports.core` is on, and `transports.booking` stays off until a carrier's contract exists.
