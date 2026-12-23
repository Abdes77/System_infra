# Spec of track TWRK10: service reminders

Part 54 (`docs/design/part-54.md`, sections 4, 6.8). After each visit the next one is planned, once per unit and rule, and the right people are told in time (build report 13.09).

Step ids are `TWRK10S01` and so on; requirement ids `Q54.<n>`. Migrations 5490 to 5499. Feature keys `work.reminders`. Branch `claude/final-build-twrk10`.
Needs: TWRK1 and TSAL7 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: event `work.order.finished { orderId, finishedAt }`; order type, unit, customer, reading.
- TSAL7 (assumed): `mayContact(ctx, { typeId, id }, purpose: service_reminder)`. Part 48 (assumed): `unitHolder`, readings.
- `defineSchedule` starts a daily job for each company that has the feature. `commitNotify` tells staff. E-mail goes the existing way with its limits.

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

- **Q54.1001 Rules.** Record type `work_reminder_rule`: name, order types, classes of unit, months (1 to 60) and/or usage, days of notice (0 to 90), who is told (`responsible`, a group, `customer`), active. Rules from a pack arrive switched off.
- **Q54.1002 Planning, pure.** `nextDue(rule, finishedAt, readings)`: months are added to the local date; a shorter month gives its last day. By usage: average per day from at least two readings 30 days apart, else months only; the earlier of both counts.
- **Q54.1003 One per visit.** `tenant.work_reminders`; partial unique index (company, rule, subject type, subject) where `planned`. The job `work.reminders.plan` marks the old row `replaced` and writes the new one in one change; unique also on (rule, order), so the event twice makes one. An older visit written down later does not replace a newer one.
- **Q54.1004 Due.** `work.reminders.due`, daily, pages of 200 by the index on date: lock the row, look again: rule active, unit still with this customer, no open order of that type for the unit; then `told`, `sent` or `refused` with the reason, in the change that queues the notice or mail.
- **Q54.1005 To customers.** Only if the rule says `customer` and `mayContact` agrees; words from the rule in the customer's language; one mail per customer and day even for several units. Otherwise staff are told.
- **Q54.1006 By hand.** `work.reminders.list` by date and state; `.settle({ id, reason })`.

## Questions answered

- **Q54.1007 Without a unit?** The subject is the customer; the rule applies per customer.
- **Q54.1008 What happens to planned rows when a rule changes?** They are worked out again when the rule is saved, by a job in pages of 200.
- **Q54.1009 After the feature was off for months, do all old ones go out?** No. Rows more than 30 days late are `told` to staff in one notice with the number, never sent to customers.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK12 | 10,000 visits with a moved clock: one reminder each, 0 after a newer visit, 0 to people who said no; the daily job for 5,000 companies with 20 due each at most 15 min with 4 workers | `node tools/kpi/work.mjs --only KWRK12 --gate` |
| KWRK9 | both jobs killed after each write and run twice: 0 double reminders | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.reminders` is on and a rule is active.

## Independent review

**Opus, high**: double and unwanted messages, a unit that has a new owner, a flood after a pause.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/reminders.ts`, migrations 5490 to 5499, type `work_reminder_rule`.

## Out of scope

Campaigns (TSAL7), booking by the customer (TSHO4), screens.

## Decisions taken by default

- Staff first; customers only if the rule says so (C54-4).
- Usage is an estimate and says so.

## Screens for later

*Due soon*, *rules*. Procedures: `work.reminders.*` and records.

## Early starts

S01 to S04 and S06 need only TWRK1. S05 needs TSAL7.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK10S01 | Rules and dates, pure | type, `nextDue` | 31 January plus one month; leap day; one reading; usage that falls | sonnet, medium | opus, high | Q54.1001, Q54.1002 |
| TWRK10S02 | Table | 5490, indexes | two planned refused by the database | opus, high | opus, high | Q54.1003 |
| TWRK10S03 | Planning | job on `work.order.finished`, rule changed | event twice; older visit later; no unit | opus, high | opus, high | Q54.1003 |
| TWRK10S04 | Due, to staff | daily job | sold unit; open order; 31 days late | opus, high | opus, high | Q54.1004 |
| TWRK10S05 | Due, to customers | port to TSAL7, mail | said no; two units one mail; language | opus, high | opus, high | Q54.1005 |
| TWRK10S06 | By hand | `.list`, `.settle` | rights; settled is not told | sonnet, medium | opus, high | Q54.1006 |
| TWRK10S07 | Measuring | KWRK9, KWRK12 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK10S08 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | opus, high | all |
| TWRK10S09 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A visit plans the next one; a later visit moves it; exactly one reminder is given (13.09).
2. A customer who said no gets nothing; staff are told.
3. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migration 5490 runs; no variable is needed; nothing changes until `work.reminders` is on.
