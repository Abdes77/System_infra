# Spec of track TWRK8: recording time and clocking in

Part 54 (`docs/design/part-54.md`, sections 4, 5.3, 6.5, 6.12, 7, 12, 16 (screens 11 to 13)). A worker presses start and stop on a job, enters forgotten time, and clocks in with a code at the entrance; a manager approves. The worker sees no margins (build report 13.06, 13.07).

Step ids are `TWRK8S01` and so on; requirement ids `Q54.<n>`. Migrations 5430 to 5439. Feature keys `work.time`, `work.attendance`. Branch `claude/final-build-twrk8`.
Needs: TWRK3 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK3: `tenant.work_people` with the time zone, `tenant.work_people_costs` with the cost per hour per legal entity; `work_slot`; absences; the action `approve`. TWRK1: `defineOrderCheck` (`time_running`), the system store, setting `selfApproval`. The setting `figures.people` is part 57's (TFIG6); if it is not in `main`, S07 makes it in part 57's form.
- Typed tables with `rows: system`: only our procedures write; the store reads with the reader's rights.
- Offline (T21A to T21C) can queue creating and changing records only. Start and stop are procedures and need a connection.
- Secrets at rest: `packages/db/src/seal.ts`, as `packages/server/src/connectors/secret-box.ts` uses it.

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

- **Q54.801 Entries.** `tenant.rt_work_time`: kind `job`, `internal` or `attendance`; order for `job`; person; start, end, minutes; state `running → draft → submitted → approved | declined`; `declined` can be corrected and submitted again. Partial unique indexes: one running entry of `job` or `internal`, and one of `attendance`, per person.
- **Q54.802 Start and stop.** `work.time.start({ orderId | internal, at?, switch?, commandId })`, `.stop({ at?, commandId })`: always the caller; an order the caller may read and that is neither closed nor cancelled; `at` at most 24 hours back and never in the future; `switch` ends the running one at the same moment in one change, else `time_running`. Minutes are rounded once, to the nearest minute.
- **Q54.803 Entering afterwards.** `.save` for a whole entry, at most 31 days back, 16 hours long, marked `entered later`; no overlap with an own entry of the same group (`time_overlaps`). `.submit`, `.remove` before approval.
- **Q54.804 Forgotten.** A running entry older than 16 hours is `forgotten: true` in every answer and cannot be submitted before its end is corrected. Nothing stops by itself, also not while the feature is off.
- **Q54.805 Approving.** `work.time.decide({ ids, approve, comment })`, at most 200; action `approve` on each; own entries refused unless `selfApproval`; the cost is written: minutes × cost per hour of the order's legal entity (for `internal` the person's branch's) valid on that day, rounded once, half away from zero. No cost set: empty, never zero, and named in the answer to those who see costs. Taking back is possible while the order is not closed. All or none. Orders are locked by id; the follower `own_costs` is wanted for finished internal ones.
- **Q54.806 My day.** `work.time.day({ date })`: slots of that day, the orders as the caller may see them, running entry, minutes. No prices or costs, whatever the role.
- **Q54.807 Totals.** `work.time.totals({ from, to, by: person | order | day })`: own; others' with `approve`; approved and not approved apart; planned beside worked minutes per order. Sums and planned against worked **per person** for others only with `people_figures` and the setting `figures.people` (C54-1); entries themselves are read by whoever may approve them (design 7). For part 57: `attendanceTotals`, `workTimeTotals` (`{ from, to, by: 'user' | 'orgUnit' | 'day', orgUnitId? }` to minutes, split at midnight of the legal entity's day), `attendanceEntries`, `workTimeEntries` (`{ from, to, userId, cursor? }`), in the form of TFIG3's Q57.63 (design 5.3); `work.time.totals` itself asks for `people_figures` and the setting.
- **Q54.808 Stations.** `tenant.work_stations`: name, branch, sealed secret, active. `.set` creates, renames, switches off, renews the secret. `work.stations.code({ stationId })` for a member with the action `station`: code and the seconds left; the secret never leaves the server.
- **Q54.809 Clocking.** `work.attendance.clock({ stationId, code, direction })`: the caller only; code of this or the previous window of 30 seconds; compared in constant time; 10 wrong ones in 10 minutes, then `too_many`; in twice or out without in is refused with what is known. Attendance is a record of presence, not of work on a job.
- **Q54.816 Hours onto the bill.** `work.time.toLine({ lineId, commandId })` writes the approved minutes of the order into the quantity of a work line with a rate, less those already on the other work lines (a line with a rate counts its quantity, a line at a fixed price its `planned_minutes`, as `billed_minutes` does), never below zero, in hours with two decimals, rounded up; the person can change it. The billing check `hours_not_billed` compares the same two sums. **Whoever comes second connects**: lines with a rate and `defineBillingCheck` are TWRK2's; without TWRK2 in `main` S07 builds `.toLine` against test objects and the closing step of the later of the two tracks connects them and adds the case to its acceptance.
- **Q54.814 A member who goes.** The member eraser takes the notes, also in the replay of a restore; entries, minutes and costs stay (design 4.5).
- **Q54.815 Screens.** My day, time to approve, the entrance with its settings (screens 11 to 13).

## Questions answered

- **Q54.810 Whose clock counts?** The server's. An earlier `at` is the worker's statement and is marked.
- **Q54.811 Does the code prove presence?** Only that the person saw it in the last 60 seconds. A photo sent to a friend works that long. The settings page says so.
- **Q54.812 Does the screen at the entrance need an account?** Yes, a member with the role *Entrance screen*. No new way to sign in is made. It counts as a member in the company's plan; the settings page says so.
- **Q54.813 Is overtime calculated?** No. That is payroll.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK5 | 0 people with two running entries in 500 rounds of 8 callers; minutes equal a second calculation, also over clock changes; 0 self-approvals; 0 entries for another person; 0 codes accepted after 60 s, from another station or another company | `--only KWRK5` |
| KWRK3 | 0 prices, costs or costs per hour in the worker's answers; 0 sums or comparisons per person of others from our procedures and screens while the setting is off | `--only KWRK3` |
| KWRK15 (time) | 0 notes of an erased member, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.time` or `work.attendance` is on.

## Independent review

**Fable, high** (permissions; approved time is a cost): approving for oneself, writing for others, the code, what a worker and a colleague can see.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{time,stations,attendance,code}.ts`, migrations 5430 to 5439, type `work_time` (new).

## Out of scope

Payroll, overtime, breaks by law, position, fingerprints, costs to units (TWRK5).

## Decisions taken by default

- Nothing stops by itself.
- Nobody approves their own time.
- Attendance and time on jobs are kept apart and never corrected from one another.

## Early starts

S05 is pure and needs nothing.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK8S01 | Table and states | 5430, type, indexes, pure states | two running refused by the database; rows only by the system | opus, high | opus, high | Q54.801 |
| TWRK8S02 | Start and stop | `.start`, `.stop`, `time_running` | 8 at once; switch; 25 hours back; future; closed order; same command twice | opus, high | opus, high | Q54.802, Q54.804 |
| TWRK8S03 | Afterwards | `.save`, `.submit`, `.remove`, eraser line | overlap; 32 days; clock change; approved; erased and restored | opus, high | opus, high | Q54.803, Q54.814 |
| TWRK8S04 | Approving | `.decide` | own; mixed list refused as a whole; rate that changed; no rate; other entity; taking back on a closed order | opus, high | fable, high | Q54.805 |
| TWRK8S05 | The code, pure | `code.ts` | known values; window edges; other station | sonnet, medium | opus, high | Q54.808, Q54.809 |
| TWRK8S06 | Stations and clocking | 5431, `.set`, `.code`, `.clock` | renewed secret; switched off; 11th wrong code; in twice | opus, high | fable, high | Q54.808, Q54.809 |
| TWRK8S07a | My day and hours onto the bill | `.day`, `.toLine` | raw answer has no price or cost; hours onto a line, twice, beside a fixed price of 3 hours, and with a billed line beside | opus, high | opus, high | Q54.806, Q54.816 |
| TWRK8S07b | Totals and figures | `.totals`, the four functions for part 57 | others' sums off by default; an entry over midnight and over a change of the clock | opus, high | opus, high | Q54.807 |
| TWRK8S08 | Screen: my day | screen 11 of design section 16 | component tests of every state; `e2e/work-day.spec.ts` (new); start, switch, stop on a phone; no connection | opus, high | opus, high | Q54.815 |
| TWRK8S09 | Screen: time to approve | screen 12 of design section 16 | component tests of every state; `e2e/work-approve.spec.ts` (new); own entries cannot be chosen; no sum per person and no planned hours while the setting is off | opus, high | opus, high | Q54.815 |
| TWRK8S10a | Screen: the entrance | screen 13 of design section 16 | component tests of every state; `e2e/work-entrance.spec.ts` (new); two windows: the code of one, clocking in on the other | opus, high | opus, high | Q54.815 |
| TWRK8S10b | Screen: stations | screen 13 of design section 16 | component tests of every state; `e2e/work-stations.spec.ts` (new); a new secret ends the old code | opus, high | opus, high | Q54.815 |
| TWRK8S11 | Measuring | KWRK3, KWRK5, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK8S12 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK8S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S06: `tenant.work_stations` is `keep`: a restore brings back no old secret and no station that was switched off.
- S01: time keeps its order from being removed (`onDelete: block`).

## Acceptance of the track

1. A worker starts, stops and enters time afterwards and sees no margin anywhere; a manager approves (13.06).
2. A worker clocks in with the code at the entrance; a code of two minutes ago is refused (13.07, second half).
3. Nobody can approve their own time or write a colleague's.
4. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5430 and 5431 run; no variable is needed; nothing changes until `work.time` or `work.attendance` is on.
