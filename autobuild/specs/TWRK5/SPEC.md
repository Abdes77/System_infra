# Spec of track TWRK5: jobs on own units, and loans

Part 54 (`docs/design/part-54.md`, sections 4, 5, 6.7). Work on a unit the company owns raises that unit's cost, moves its preparation stage once and makes no invoice; a unit can be lent during a job (build report 06.06, 13.08, 14.06).

Step ids are `TWRK5S01` and so on; requirement ids `Q54.<n>`. Migrations 5450 to 5459. Feature keys `work.own_units`. Branch `claude/final-build-twrk5`.
Needs: TWRK4, TWRK8, TIP3, TPREP2, TSAL1 and T18A in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK8: approved time with its cost. TWRK4: rows with the cost of the move. TWRK1: event `work.order.finished`, `unitHolder`, `addUnitReading`.
- TIP3: `addUnitCost(c, { unitId, kind: work | part | outside, amount, legalEntityId, date, source, key })`; the same `key` twice changes nothing; a negative amount takes a cost back.
- TPREP2: `finishStep(c, { subject, stepId, source })`; the same source moves nothing twice.
- TSAL1: `holdUnit(c, { unitId, purpose, from, to, source })`, `releaseUnit(c, { source, at })`.
- T18A: `defineLedgerSource` makes journal entries from a source. All of these are assumed (design section 5) and called through `ports.ts`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours (parts 15 to 18, 48, 50, 52) are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each.
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.501 What the costs should be.** `ownCosts(order)`, pure: approved time, taken parts less returned ones, `outside` lines; per kind, in the currency of the legal entity. An outside cost in another currency uses the rate of the line's date from `packages/server/src/money`.
- **Q54.502 Booking the difference.** Job `work.own_costs { orderId }`, started by finishing, by time decided and by parts returned: lock the order; should be − booked; one `addUnitCost` per kind that differs, key `<order>:<kind>:<booked_count + 1>`; new booked amounts in the same change (migration 5451). Only for finished internal orders on own units; when an order is reopened, what is booked stays until the next finish.
- **Q54.503 Books.** The same difference goes to the accounts as an internal transfer from work, stock or outside costs to the value of the unit, through `defineLedgerSource`; accounts come from the company's mapping. No mapping: it waits in the list of T18A, nothing is lost.
- **Q54.504 The stage.** An order with a mapped step calls `finishStep` in the job `work.stage` with the order as source. Finishing again after a reopen moves nothing.
- **Q54.505 Unit kept by a job.** Setting `holdOwnUnits` (off): an own unit is held from `in_progress` to `done`, `closed` or `cancelled`. `unit_taken` refuses the start with the reason.
- **Q54.506 Lending.** `work.loans.out({ orderId, unitId, dueAt, reading, ratePerDay })`: own unit, `holdUnit(purpose: loan, to: null)`, row in `rt_unit_loan`. At most 5 open per order.
- **Q54.507 Coming back.** `work.loans.back({ id, at, reading })`: both required; writes the reading, ends the hold and adds a line of kind `fee` with days begun × rate, all in one change. `.cancel` only before anything was billed, with a reason. An open loan stands in the way of `closed` (`loan_open`), not of `done`.

## Questions answered

- **Q54.508 Whose cost per hour counts?** The one written on the entry at approval. Later changes of the rate change nothing.
- **Q54.509 What if the unit is sold before the last time is approved?** The cost is still booked with its own date; TIP3 and T18A decide the period. The order shows a note.
- **Q54.510 Is a loan a rental?** No. No periods, no agreement of part 55. Papers for the borrower are a print template.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK14 | 1,000 random orders with late time, returns and reopening: cost at the unit and in the accounts equals work, parts and outside costs exactly; 0 invoices | `node tools/kpi/work.mjs --only KWRK14 --gate` |
| KWRK9 | `work.own_costs`, `work.stage` killed after each write and run twice: 0 double bookings or moves | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.own_units` is on.

## Independent review

**Fable, high** (moves money in the books): the difference under concurrency, wrong legal entity, a unit that is not own, a loan ended without a return.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{own-costs,loans}.ts`, migrations 5450 to 5459, type `unit_loan`, the ledger source `work.own_units`.

## Out of scope

Margin of a unit (TIP3), rental (part 55), preparation templates (part 50), screens.

## Decisions taken by default

- Costs are booked at finish, not day by day.
- A loan needs the return and the reading to end; nobody can free the unit otherwise.
- Without a mapping of accounts nothing is guessed.

## Screens for later

*Cost of the job on the unit*; *loan out and back* on a phone, with photos. Procedures: `work.loans.*`.

## Early starts

S01 is pure. S02 to S04 can be built against the stand-ins once TWRK4 and TWRK8 are in `main`; they merge only with the real neighbours, and S10 runs against the real ones.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK5S01 | Costs, pure | `ownCosts` | returned parts, late time, zero cost, currencies | sonnet, medium | opus, high | Q54.501 |
| TWRK5S02 | Booking | 5451, job `work.own_costs` | two jobs at once; killed between; reopened and finished | opus, high | fable, high | Q54.502 |
| TWRK5S03 | Late changes | events of time and parts | approval taken back; returned part gives a negative booking | opus, high | opus, high | Q54.502 |
| TWRK5S04 | The stage | job `work.stage` | twice; no mapped step; stage already moved by hand | opus, high | opus, high | Q54.504 |
| TWRK5S05 | Holding the unit | port to TSAL1, setting | unit reserved for a buyer; released on cancel | opus, high | opus, high | Q54.505 |
| TWRK5S06 | Loans: out | 5450, `.out` | lent twice at once; not own; five limit | opus, high | opus, high | Q54.506 |
| TWRK5S07 | Loans: back | `.back`, `.cancel`, fee line | no reading; lower reading; a day begun; closed order | opus, high | opus, high | Q54.507 |
| TWRK5S08 | The books | ledger source | entries balance; no mapping waits; closed period | opus, high | fable, high | Q54.503 |
| TWRK5S09 | End to end | own unit: finish, cost, stage, books; loan during a customer job | the whole path with the real neighbours | opus, high | opus, high | all |
| TWRK5S10 | Measuring | KWRK9, KWRK14 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK5S11 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK5S12 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A finished job on an own unit raises its cost by work, parts and outside costs, and no invoice exists (14.06).
2. It moves the mapped stage once, also when the order is reopened and finished again (06.06).
3. A lent unit cannot be lent, sold or reserved until return and reading are written; the fee is on the order (13.08).
4. A customer unit and an own unit are booked and planned; only the customer's job can be billed.
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5450 and 5451 run; no variable is needed; nothing changes until `work.own_units` is on.
