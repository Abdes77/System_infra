# Spec of track TWRK5: jobs on own units

Part 54 (`docs/design/part-54.md`, sections 3 (D16, D17, D23, D24), 4, 5.1, 5.2, 6.7, 16 (screen 16)). Work on a unit the company owns raises that unit's cost by its own hours and parts, moves its preparation stage once and makes no invoice (build report 06.06, 14.06).

Step ids are `TWRK5S01` and so on; requirement ids `Q54.<n>`. Migrations 5450 to 5454. Feature keys `work.own_units`. Branch `claude/final-build-twrk5`.
Needs: TWRK4, TWRK8, TIP3 and TPREP2 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK8: approved time with its cost in the legal entity's currency. TWRK4: rows with the cost of the move. TWRK1: followers, `first_finished_on`, `finish`, `cancelled`. TWRK2: `openJobForStep`, `origin_type`, `origin_id`.
- TIP3: `addUnitCost(c, { unitId, kind, amount, legalEntityId, date, holdingId, source, key })` and `reverseUnitCost(c, { costId, key })`, both `{ id, repeated }`; `unitHoldings(ctx, unitIds)`; `unitsJobCtx(tx, why)`; `unitsJobChange(tx, db, { why, requestId })` (A48-50-6). A cost belongs to a holding; a module may book on one that is over; **work a customer pays for never goes there** (part 48, D21).
- T15D: `assertPeriodOpen`, area `sales`.
- TPREP2: `finishStep`, `reopenStep`, `stepsOn` (design 5.2). They take the card's lock and no unit's.
- TFIN12 (part 53) books units in the ledger from supplier bills only. TBUY5 (part 49) books a supplier's bill on the unit. We do neither.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q54.501 What the costs should be.** `ownCosts(order, entries, parts)`, pure: `work` from approved time, `part` from taken rows less returned ones; both in the currency of the order's legal entity. An empty cost is not zero: the answer names it as missing. Lines of kind `outside` and `fee` are not in it.
- **Q54.502 Booking.** The follower `own_costs` as design 6.7: internal orders finished once and not cancelled, on the holding of the day the order was made or first finished (column `holding`, made by TWRK1, written once); the entry that stands is reversed as a whole and written anew with the target less the other standing rows, in one change with the row of `tenant.work_unit_costs` (5450); keys with order, kind, number and round; an amount of zero is only the taking back.
- **Q54.503 The month.** The first row has the day of the first finish in the legal entity's zone. A month counts as closed when it is closed for the order's **or** the holding's legal entity. The follower changes the row with the highest number whose month is open; none: `month_closed`, nothing is changed. *Book it today* (`work.follow.retry` with `today: true`, action `finish`, tag `cost`) writes the difference as a further row, dated today. Older than 90 days: `too_old` (design 4.4). Nothing goes to the ledger from here (D16).
- **Q54.504 The stage.** The follower `stage` calls `finishStep` when the order is done or closed and `reopenStep` when it is not, from the order's present state, with the order as source. Finishing again after a reopen **finishes the step again when the order itself had reopened it**, and moves nothing when a person moved the step meanwhile. `checklist_missing` and `photos_missing` count as `done`, with a note on the order and without a rollback: part 50 finishes the step itself later (design 6.7). Acts for a person as design 4.4 says; older than 30 days: `too_old`.
- **Q54.505 Taken over by hand.** Somebody took our entry back in the unit's costs: `changed_by_hand`, nothing is booked again by itself; *Leave it as it is* (`accept: true`) marks the row `accepted`: it counts with its amount and is never changed again; a later difference goes into a new row.
- **Q54.506 Screen.** Cost on the unit (screen 16).

## Questions answered

- **Q54.507 Whose cost per hour counts?** The one written on the entry at approval. Later changes of the rate change nothing.
- **Q54.508 What if the unit is sold before the last time is approved?** The cost still goes to the holding that ended, if the month is open. It can change the margin of that sale, and part 48 shows it.
- **Q54.509 Why are outside costs not booked at once?** The supplier's bill books them, with the exact amount, on the unit chosen there. Booked here too they would count twice, and no function of part 48 could tell.
- **Q54.510 Does a free repair for a customer cost the unit anything?** No. The unit is theirs; the order shows what it cost us.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK14 | 1,000 random orders with late time, returns, reopening, cancelling, a sale in between and a closed month: standing entries equal a second calculation, on the right holding; 0 from customer orders; 0 invoices | `--only KWRK14` |
| KWRK9 | `own_costs` and `stage` killed after each write and run twice: 0 double bookings or moves | `--only KWRK9` |
| KWRK11 | orders finished while `work.own_units` is off: booked once, within the hour after it is on; off for 200 days, or restored while off: nothing older than 90 days (costs) or 30 days (stage) by itself | `--only KWRK11` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.own_units` is on.

## Independent review

**Fable, high** (moves the margin of a unit): the difference under concurrency, wrong legal entity or holding, a unit that is not own, a customer's order, a closed month, locks against part 48.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{own-costs,stage}.ts`, migrations 5450 to 5454 (new).

## Out of scope

Margin of a unit (TIP3), the ledger (part 53), outside work (part 49), transports (part 50), loans (TWRK11).

## Decisions taken by default

- Costs are booked at finish, not day by day.
- A closed month is never changed; a person says when the difference is booked.
- A consigned unit bears the cost like an own one.

## Early starts

S01 is pure and needs nothing. S02 and S03 need TIP3, S04 TPREP2.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK5S01 | Costs, pure | `ownCosts` | returned parts, late time, zero and missing cost | sonnet, medium | opus, high | Q54.501 |
| TWRK5S02 | Booking | 5450, column `holding` mapped, follower `own_costs` | two at once; killed between; own, consigned, sold, not ours; customer order; locks with a second change on the same unit | opus, high | fable, high | Q54.502 |
| TWRK5S03 | Late changes and the month | reverse and rebook, *Book it today* | approval taken back; part returned; month closed for one of two companies; booked today and then changed again; the first month opened again; reversed by hand, accepted, then 20 more: 20 is booked; cancelled after a reopen; 91 days | opus, high | fable, high | Q54.502, Q54.503, Q54.505 |
| TWRK5S04 | The stage | follower `stage` | done, reopened, done again; moved by hand between; two steps with one template; card ended; checklist missing, then completed: the step finishes without us | opus, high | opus, high | Q54.504 |
| TWRK5S05 | Screen: cost on the unit | screen 16 of design section 16 | component tests of every state; `e2e/work-unit-cost.spec.ts` (new); a closed month is booked today; absent without the tag | opus, high | opus, high | Q54.506 |
| TWRK5S06 | End to end | own unit: a card opens a job, time, parts, finish, cost, stage, margin | the whole path with the real neighbours; restore in the middle | opus, high | opus, high | all |
| TWRK5S07 | Measuring | KWRK9, KWRK11, KWRK14 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK5S08 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK5S09 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S03: a target below what a person accepted gives a negative entry; an approved entry without a cost stops the follower with `cost_missing` (design 6.5, 6.7).
- S03: *Book it today* and *Leave it as it is* are refused with `not_applicable` where the row does not stand at `month_closed` or `changed_by_hand`; otherwise a person could choose the month a cost falls into.

## Acceptance of the track

1. A finished job on an own unit raises its cost by work and parts, and no invoice exists (14.06). A supplier's bill for the same job is on the unit once.
2. It moves the mapped stage once, and again only when the order itself had reopened it (06.06).
3. A customer's order on a customer's unit leaves the unit's costs untouched.
4. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5450 runs; no variable is needed; nothing changes until `work.own_units` is on.
