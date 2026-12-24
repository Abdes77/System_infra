# Spec of track TWRK3: planning per person, capacity and absence

Part 54 (`docs/design/part-54.md`, sections 4, 6.4, 7). Who works when, on which job, and who is away. The plan shows overlaps and what is left of the day (build report 13.05, 13.07).

Step ids are `TWRK3S01` and so on; requirement ids `Q54.<n>`. Migrations 5420 to 5429. Feature keys `work.planning`. Branch `claude/final-build-twrk3`.
Needs: TWRK1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: orders with branch, `planned_start`, `due_at`, `responsible`; lines with `planned_minutes`; the system store.
- `packages/scheduling`: `hoursOn`, `freeSlots`, `overlaps`, `WeeklyHours`, `SpecialDay`, `localMoment`, `zonedInstant`. Pure, no person in it.
- The company's appointments (`packages/server/src/schedule/holds.ts`) have one calendar per company. They are not touched.
- The calendar block (`packages/blocks/src/blocks/calendar/`) shows and moves any record with a start and an end by ordinary editing.
- Members of a company: `packages/server/src/notifications/people.ts` reads names; branches: part 12's org units.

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

- **Q54.301 People.** `tenant.work_people`: hours per weekday, time zone, branch, capacity in percent, cost per hour with "valid from" (at most 50), active. `work.people.list` and `.set` need the grant `work.people`; the cost per hour is in no other answer. No row: the company's hours and 100 %.
- **Q54.302 Days off.** Record type `work_day_off`: date, name, branch (empty: all). A list of public holidays comes in through the existing import of records.
- **Q54.303 Slots.** Record type `work_slot`: order, person, start, end, note; a rule of the type: end after start, at most 16 hours. Ordinary editing with the right to change slots.
- **Q54.304 The plan.** `work.planning.board({ from, to, branch?, people? })`, at most 100 people and 31 days: slots (with the order's number and title as the reader may see them), away spans `{ userId, from, to }`, days off, and per person and day minutes available, planned and over, and the pairs that overlap. Calculated at each read by `dayPlan` in `packages/scheduling/src/people.ts`.
- **Q54.305 Suggesting.** `work.planning.suggest({ minutes, people?, from, to })`: at most 20 free times that respect hours, days off, absences and slots. TSHO4 will use the same function.
- **Q54.306 Asking for leave.** `work.absence.ask({ kind, from, to, note })` for oneself: kinds `holiday`, `sick`, `parental`, `training`, `other`; at most 366 days; no overlap with an own asked or approved one (`absence_overlaps`). `.cancel` for asked ones, and for approved ones that have not begun.
- **Q54.307 Deciding.** `work.absence.decide({ id, approve, comment })` with the right `approve` on that absence, never one's own unless `selfApproval`; the person gets a notice. Only approved absences take capacity away, for their exact span.
- **Q54.308 Who sees what.** Planners get spans only. Kind and note are read through the record store, by the person and by those with `approve`. Audit rows and events hold neither.
- **Q54.309 The worker's orders.** A person planned on an order can read and change it. Decided with a test in S03: a link rule of part 12 from slot to order, or else a field `people` on the order (at most 20), kept by the slot's write.

## Questions answered

- **Q54.310 Why is an overlap not refused?** Short jobs side by side are normal, and a refusal makes people write wrong times. It is calculated when read, so it is right whoever moved the slot.
- **Q54.311 What is a day?** A day in the person's time zone; it has 23 or 25 hours when the clock changes.
- **Q54.312 Is there a balance of leave days?** No. That is payroll, and differs per country.
- **Q54.313 What if a slot lies in an approved absence?** It stays, is marked, and the planner gets one notice with the number of such slots.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK4 | 0 differences in 10,000 random weeks against a slow second calculation written by another agent, with days off, absences and clock changes | `node tools/kpi/work.mjs --only KWRK4 --gate` |
| KWRK2 (board) | 100 people, 14 days, 5,000 slots: p95 at most 400 ms | `--only KWRK2` |
| KWRK3 | 0 reasons of absence and 0 costs per hour in any answer, error, event or notice for the planner and worker roles | `--only KWRK3` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.planning` is on.

## Independent review

**Fable, high** (permissions, health data): reasons of absence, costs per hour, approving for oneself, the worker's right through a slot.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/scheduling/src/people.ts`, `packages/server/src/work/{people,planning,absence}.ts`, migrations 5420 to 5429, types `work_slot`, `work_day_off`, `work_absence`.

## Out of scope

Recording time (TWRK8), online booking by customers (TSHO4), the company's appointments (TSCH), balances of leave.

## Decisions taken by default

- Overlaps are shown, not refused (C54-3).
- Nobody approves their own leave; a company of one can switch that off.
- Public holidays are typed or imported (design D21).

## Screens for later

*Plan*: a column per person, moving slots, overlaps in colour, away; *leave*: ask, approve; *people*: hours, capacity, cost. Procedures: `work.planning.*`, `work.people.*`, `work.absence.*`.

## Early starts

S01 is pure and needs nothing. The rest needs TWRK1.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK3S01 | Day plan, pure | `people.ts` | KWRK4's cases by hand: overlap of touching slots (none), night shift, 23 and 25 hour days, half capacity | opus, high | opus, high | Q54.304 |
| TWRK3S02 | People | 5420, `.list`, `.set` | cost per hour only with the grant; history of cost | opus, high | opus, high | Q54.301 |
| TWRK3S03 | Slots and days off | types; the worker's right through a slot | rule of the type; a worker sees a planned order and loses it when the slot goes | opus, high | fable, high | Q54.302, Q54.303, Q54.309 |
| TWRK3S04 | Absence | 5421, `.ask`, `.cancel` | overlap; foreign person impossible; rows only by the system | opus, high | opus, high | Q54.306 |
| TWRK3S05 | Deciding | `.decide`, notices | own refused; two approvers at once; span only for planners | opus, high | fable, high | Q54.307, Q54.308 |
| TWRK3S06 | The plan | `.board` | limits; hidden titles; slot in absence marked | opus, high | opus, high | Q54.304, Q54.308 |
| TWRK3S07 | Suggesting | `.suggest` | respects everything the board shows; none found | sonnet, medium | opus, high | Q54.305 |
| TWRK3S08 | Measuring | KWRK2, KWRK3, KWRK4 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK3S09 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK3S10 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. Two jobs at the same time for one person are saved and flagged on the plan (13.05).
2. A requested leave changes nothing; approved, it takes exactly its hours out of the capacity (13.07, first half).
3. The planner sees "away" and nowhere the word sick.
4. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5420 and 5421 run; no variable is needed; nothing changes until `work.planning` is on.
