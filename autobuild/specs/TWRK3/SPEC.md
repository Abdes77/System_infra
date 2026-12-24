# Spec of track TWRK3: planning per person, capacity and absence

Part 54 (`docs/design/part-54.md`, sections 4, 5.2, 6.4, 7, 16 (screens 8 to 10)). Who works when, on which job, and who is away. The plan shows overlaps and what is left of the day (build report 13.05, 13.07).

Step ids are `TWRK3S01` and so on; requirement ids `Q54.<n>`. Migrations 5420 to 5429. Feature keys `work.planning`. Branch `claude/final-build-twrk3`.
Needs: TWRK1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: orders with branch, `planned_start`, `due_at`, `responsible`; lines with `planned_minutes`; the system store; followers.
- `packages/scheduling`: `hoursOn`, `freeSlots`, `overlaps`, `WeeklyHours`, `SpecialDay`, `localMoment`, `zonedInstant`. Pure, no person in it.
- The company's appointments (`packages/server/src/schedule/holds.ts`) have one calendar per company. They are not touched.
- Link rules (`via`) follow a type's own reference and multi-reference fields, one step, through the store's link rows (`docs/contracts/permissions.md` 3.2), and the store does not check that a person may read the record a reference names (design 7). The system write of a multi-reference must write its link rows: S03 proves it first.
- Members of a company: `packages/server/src/notifications/people.ts` reads names; branches: part 12's org units.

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

- **Q54.301 People.** `tenant.work_people`: hours per weekday, time zone, branch, capacity in percent, active. `tenant.work_people_costs`: cost per hour per legal entity with "valid from", in the entity's currency, at most 50 per person. `work.people.list` and `.set` need the action `people`; the cost per hour is in no other answer. No row: the company's hours and 100 %.
- **Q54.302 Days off.** Record type `work_day_off`: date, name, branch (empty: all). A list of public holidays comes in through the existing import of records. `daysOff(db, { orgUnitId, from, to }): Promise<string[]>` for part 50 (design 5.2).
- **Q54.303 Slots.** Record type `work_slot` on `tenant.rt_work_slot`, rows by the system only: order, person, start, end, note; end after start, at most 16 hours. `work.slots.save({ id?, orderId, userId, start, end, note, expectedVersion?, commandId })` and `.remove` (`removeSystemRows`, TWRK1S02): action `plan` on the order it leaves and the one it goes to, asked of the caller's own store; the person is an active member.
- **Q54.304 The plan.** `work.planning.board({ from, to, branch?, people? })`, at most 100 people and 31 days: slots (with the order's number and title as the reader may see them), away spans `{ userId, from, to }`, days off, and per person and day minutes available, planned and over, and the pairs that overlap. Calculated at each read by `dayPlan` in `packages/scheduling/src/people.ts`.
- **Q54.305 Suggesting.** `work.planning.suggest({ minutes, people?, from, to })`: at most 20 free times that respect hours, days off, absences and slots. TSHO4 will use the same function.
- **Q54.306 Asking for leave.** `work.absence.ask({ kind, from, to, note })` for oneself: kinds `holiday`, `sick`, `parental`, `training`, `other`; at most 366 days; no overlap with an own asked or approved one (`absence_overlaps`). `.cancel` for asked ones, and for approved ones that have not begun.
- **Q54.307 Deciding.** `work.absence.decide({ id, approve, comment })` with the action `approve` on that absence, never one's own unless `selfApproval`; the person gets a notice. Only approved absences take capacity away, for their exact span.
- **Q54.308 Who sees what.** Planners get spans only. Kind and note are read through the record store, by the person and by those with `approve`. Audit rows, events, notices and history shown to others hold neither.
- **Q54.309 The worker's orders.** Column `slots` on the order (5424, system, at most 100), written in the change that saves or removes the slot, both orders locked by id; the worker's rule is `via: slots` with `person = user.id` on the slot (design 7). The lines come through the store for one order (Q54.119). Losing the slot takes the right at once: reading for an order of another branch, changing for one of the own.
- **Q54.314 Capacity for part 57, and a member who goes.** `capacityTotals(ctx, { from, to, by, orgUnitId? })`; in the form of TFIG3's Q57.63 (design 5.3). Kind and note of an absence carry the tag `absence_reason`, hidden for planner, service desk and the admins' role (design 7). The member eraser of design 4.5 for hours, costs, slots and absences, with its handler for the replay of the kind `member`.
- **Q54.315 Screens.** The plan, people and days off, leave (screens 8 to 10).

## Questions answered

- **Q54.310 Why is an overlap not refused?** Short jobs side by side are normal, and a refusal makes people write wrong times. It is calculated when read, so it is right whoever moved the slot.
- **Q54.311 What is a day?** A day in the person's time zone; it has 23 or 25 hours when the clock changes. Totals for part 57 use the legal entity's day.
- **Q54.312 Is there a balance of leave days?** No. That is payroll, and differs per country.
- **Q54.313 What if a slot lies in an approved absence?** It stays, is marked, and the planner gets one notice with the number of such slots.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK4 | 0 differences in 10,000 random weeks against a slow second calculation written by another agent, with days off, absences and clock changes | `--only KWRK4` |
| KWRK2 (board) | 100 people, 14 days, 5,000 slots: p95 at most 400 ms | `--only KWRK2` |
| KWRK3 | 0 reasons of absence and 0 costs per hour in any answer, error, event, history or notice for the planner and worker roles; 0 of 500 tries to open a foreign order through a slot, new, moved or given to another person | `--only KWRK3` |
| KWRK15 (people) | 0 kinds, notes, hours or costs of an erased member, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.planning` is on.

## Independent review

**Fable, high** (permissions, health data): reasons of absence, costs per hour, approving for oneself, the worker's right through a slot.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/scheduling/src/people.ts`, `packages/server/src/work/{people,planning,absence,slots}.ts`, migrations 5420 to 5429, types `work_slot`, `work_day_off`, `work_absence` (new).

## Out of scope

Recording time (TWRK8), online booking by customers (TSHO4), the company's appointments (TSCH), balances of leave.

## Decisions taken by default

- Overlaps are shown, not refused (C54-3).
- Nobody approves their own leave; a company of one can switch that off.
- Public holidays are typed or imported (design D25).

## Early starts

S01 needs nothing. The rest waits for TWRK1.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK3S01 | Day plan, pure | `people.ts` | cases by hand: touching slots do not overlap, night shift, 23 and 25 hour days, half capacity | opus, high | opus, high | Q54.304 |
| TWRK3S02 | People | 5420, 5421, `.list`, `.set` | cost per hour only with the action; two entities; history of cost | opus, high | opus, high | Q54.301 |
| TWRK3S03 | Slots and the worker's right | 5423, 5424, `.save`, `.remove`, role rule | a worker of another branch sees the planned order **with its lines** and loses it the moment the slot goes or changes person; slot moved between orders, two at once; order the caller may not read or plan; 101st slot | opus, high | fable, high | Q54.303, Q54.309 |
| TWRK3S04 | Asking for leave | 5422, `.ask`, `.cancel` | overlap; foreign person impossible; rows only by the system | opus, high | opus, high | Q54.306 |
| TWRK3S05 | Deciding | `.decide`, notices | own refused; two approvers at once; span only for planners | opus, high | fable, high | Q54.307, Q54.308 |
| TWRK3S06 | The plan | `.board` | limits; hidden titles; slot in absence marked | opus, high | opus, high | Q54.304, Q54.308 |
| TWRK3S07 | Suggesting | `.suggest` | respects everything the board shows; none found | sonnet, medium | opus, high | Q54.305 |
| TWRK3S08a | Days off and capacity | `work_day_off`, `daysOff`, `capacityTotals` | branch and all; days across a change of the clock; per person refused | opus, high | opus, high | Q54.302, Q54.314 |
| TWRK3S08b | A member who leaves | member eraser and its handler for the replay | hours, costs, future slots, absences; erased and restored through the real swap | opus, high | fable, high | Q54.314 |
| TWRK3S09 | Screen: the plan | screen 8 of design section 16 | component tests of every state; `e2e/work-plan.spec.ts` (new); plan by keyboard; "Away" and no reason | opus, high | opus, high | Q54.315 |
| TWRK3S10 | Screen: people and days off | screen 9 of design section 16 | component tests of every state; `e2e/work-people.spec.ts` (new); without the action the page is not there | opus, high | opus, high | Q54.315 |
| TWRK3S11 | Screen: leave | screen 10 of design section 16 | component tests of every state; `e2e/work-leave.spec.ts` (new); ask, decide as another person | opus, high | opus, high | Q54.315 |
| TWRK3S12 | Measuring | KWRK2, KWRK3, KWRK4, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK3S13 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK3S14 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S03: if the system write of a multi-reference writes no link rows, this step repairs it in the record store, with an independent isolation review.
- S02: `work_people_costs` stores the currency beside the amount and refuses another than the entity's.
- S08b: a future slot goes together with the order's `slots` and its link rows.
- S08b: each handler of the member eraser runs in the replay through the real swap, not against the core alone.
- S03: a slot keeps its order from being removed (`order` with `onDelete: block`).

## Acceptance of the track

1. Two jobs at the same time for one person are saved and flagged on the plan (13.05).
2. A requested leave changes nothing; approved, it takes exactly its hours out of the capacity (13.07, first half).
3. The planner sees "away" and nowhere the word sick.
4. A worker from another branch who is planned on an order opens it and ticks its lines, and cannot a moment after the slot is given to somebody else.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5420 to 5424 run; no variable is needed; nothing changes until `work.planning` is on.
