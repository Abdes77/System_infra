# Spec of track TWRK8: recording time and clocking in

Part 54 (`docs/design/part-54.md`, sections 4, 6.5, 7, 12). A worker presses start and stop on a job, enters forgotten time, and clocks in with a code at the entrance; a manager approves. The worker sees no margins (build report 13.06, 13.07).

Step ids are `TWRK8S01` and so on; requirement ids `Q54.<n>`. Migrations 5430 to 5439. Feature keys `work.time`, `work.attendance`. Branch `claude/final-build-twrk8`.
Needs: TWRK3 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK3: `tenant.work_people` with time zone and cost per hour; `work_slot`; absences; the action `approve`. TWRK1: `defineOrderCheck` (`time_running`), the system store, settings (`selfApproval`).
- Typed tables with `rows: system`: only our procedures write; the store reads with the reader's rights.
- Offline (T21A to T21C) can queue creating and changing records only. Start and stop are procedures and need a connection.
- Secrets at rest: `packages/db/src/seal.ts`, as `packages/server/src/connectors/secret-box.ts` uses it.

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

- **Q54.801 Entries.** `tenant.rt_work_time`: kind `job`, `internal` or `attendance`; order for `job`; person; start, end, minutes; state `running → draft → submitted → approved | declined`; `declined` can be corrected and submitted again. Partial unique indexes: one running entry of `job` or `internal`, and one of `attendance`, per person.
- **Q54.802 Start and stop.** `work.time.start({ orderId | internal, at?, switch?, commandId })`, `.stop({ at?, commandId })`: always the caller; `at` at most 24 hours back and never in the future; `switch` ends the running one at the same moment in one change, else `time_running`. Minutes are rounded once, to the nearest minute.
- **Q54.803 Entering afterwards.** `.save` for a whole entry, at most 31 days back, 16 hours long, marked `entered later`; no overlap with an own entry of the same group (`time_overlaps`). `.submit`, `.remove` before approval.
- **Q54.804 Forgotten.** A running entry older than 16 hours is `forgotten: true` in every answer and cannot be submitted before its end is corrected. Nothing stops by itself.
- **Q54.805 Approving.** `work.time.decide({ ids, approve, comment })`, at most 200; right `approve` on each; own entries refused unless `selfApproval`; the cost is written (minutes × cost per hour valid on that day, rounded once). Taking back is possible while the order is not closed. All or none.
- **Q54.806 My day.** `work.time.day({ date })`: slots of that day, the orders as the caller may see them, running entry, minutes. No prices or costs, whatever the role.
- **Q54.807 Totals.** `work.time.totals({ from, to, by: person | order | day })`: own; others' with `approve`; approved and not approved apart; planned beside worked minutes. Figures per person for others are off until the setting `personFigures` is on (C54-1).
- **Q54.808 Stations.** `tenant.work_stations`: name, branch, sealed secret, active. `.set` creates, renames, switches off, renews the secret. `work.stations.code({ stationId })` for a member with the grant `work.station`: code and the seconds left.
- **Q54.809 Clocking.** `work.attendance.clock({ stationId, code, direction })`: the caller only; code of this or the previous window of 30 seconds; compared in constant time; 10 wrong ones in 10 minutes, then `too_many`; in twice or out without in is refused with what is known. Attendance is a record of presence, not of work on a job.

## Questions answered

- **Q54.810 Whose clock counts?** The server's. An earlier `at` is the worker's statement and is marked.
- **Q54.811 Does the code prove presence?** Only that the person saw it in the last 60 seconds. A photo sent to a friend works that long. The settings page says so.
- **Q54.812 Does the screen at the entrance need an account?** Yes, a member whose role has only `work.station`. No new way to sign in is made.
- **Q54.813 Is overtime calculated?** No. That is payroll.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK5 | 0 people with two running entries in 500 rounds of 8 callers; minutes equal a second calculation, also over clock changes; 0 self-approvals; 0 entries for another person; 0 codes accepted after 60 s, from another station or another company | `node tools/kpi/work.mjs --only KWRK5 --gate` |
| KWRK3 | 0 prices, costs or costs per hour in the worker's answers | `--only KWRK3` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.time` or `work.attendance` is on.

## Independent review

**Fable, high** (permissions; approved time is a cost): approving for oneself, writing for others, the code, what a worker and a colleague can see.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{time,stations,attendance}.ts`, migrations 5430 to 5439, types `work_time`.

## Out of scope

Payroll, overtime, breaks by law, position, fingerprints, costs to units (TWRK5), screens.

## Decisions taken by default

- Nothing stops by itself.
- Nobody approves their own time.
- Attendance and time on jobs are kept apart and never corrected from one another.

## Screens for later

*My day* on a phone: start, stop, enter later; *time to approve*; *entrance screen* and scanning. Procedures: `work.time.*`, `work.stations.*`, `work.attendance.clock`.

## Early starts

S05 (the code) is pure and needs nothing. The rest needs TWRK3.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK8S01 | Table and states | 5430, type, indexes, pure states | two running refused by the database; rows only by the system | opus, high | opus, high | Q54.801 |
| TWRK8S02 | Start and stop | `.start`, `.stop`, `time_running` | 8 at once; switch; 25 hours back; future; same command twice | opus, high | opus, high | Q54.802, Q54.804 |
| TWRK8S03 | Afterwards | `.save`, `.submit`, `.remove` | overlap; 32 days; clock change; approved | opus, high | opus, high | Q54.803 |
| TWRK8S04 | Approving | `.decide` | own; mixed list refused as a whole; rate that changed; taking back on a closed order | opus, high | fable, high | Q54.805 |
| TWRK8S05 | The code, pure | `code.ts` | known values; window edges; other station | sonnet, medium | opus, high | Q54.808, Q54.809 |
| TWRK8S06 | Stations and clocking | 5431, `.set`, `.code`, `.clock` | renewed secret; switched off; 11th wrong code; in twice | opus, high | fable, high | Q54.808, Q54.809 |
| TWRK8S07 | My day and totals | `.day`, `.totals` | raw answer has no price or cost; others' figures off by default | opus, high | opus, high | Q54.806, Q54.807 |
| TWRK8S08 | Measuring | KWRK3, KWRK5 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK8S09 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK8S10 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A worker starts, stops and enters time afterwards and sees no margin anywhere; a manager approves (13.06).
2. A worker clocks in with the code at the entrance; a code of two minutes ago is refused (13.07, second half).
3. Nobody can approve their own time or write a colleague's.
4. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5430 and 5431 run; no new variable (the secret of a station is sealed with the key connections already use); nothing changes until `work.time` or `work.attendance` is on.
