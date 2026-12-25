# Spec of track TWRK10: service reminders

Part 54 (`docs/design/part-54.md`, sections 4, 5.1, 5.3, 6.8, 6.12, 16 (screen 21)). After each visit the next one is planned, once per unit and rule, and the right people are told in time (build report 13.09).

Step ids are `TWRK10S01` and so on; requirement ids `Q54.<n>`. Migrations 5490 to 5499. Feature keys `work.reminders`. Branch `claude/final-build-twrk10`.
Needs: TWRK1 in `main`. TSAL15 (who may be written to; part 52, A54-52-1) is not waited for: S05 is built by whichever of the two comes second. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: followers; order type, unit, customer, contact, reading; the eraser core. Section `work` of the pack proposes rules.
- TSAL15 (A52-54-3, agreed; part 52, 5.3): `mayContact(ctx, subject, 'service_reminder')`, `recordContact(c, …)`, which starts the interval and gives the `stopUrl`. TSAL7: `defineSegmentPart`. Part 48: `unitHolder`, readings of a unit.
- `defineSchedule` starts a daily job for each company that has the feature. `commitNotify` tells staff. E-mail goes the existing way with its limits; sent mail is `keep`.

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

- **Q54.1001 Rules.** Record type `work_reminder_rule`: name, order types, classes of unit, months (1 to 60) and/or usage, days of notice (0 to 90), who is told (`responsible`, a group, `customer`), active. Rules from a pack arrive switched off.
- **Q54.1002 Planning, pure.** `nextDue(rule, finishedAt, readings)`, the readings from `unitReadings` (A48-54-11): months are added to the local date; a shorter month gives its last day. By usage: average per day from at least two readings 30 days apart, else months only; the earlier of both counts.
- **Q54.1003 One per visit.** `tenant.work_reminders`; partial unique index (company, rule, subject type, subject) where `planned`. The follower `reminders` marks the old row `replaced` and writes the new one in one change; unique also on (rule, order). An older visit written down later does not replace a newer one. A cancelled order's row is settled.
- **Q54.1004 Due.** `work.reminders.due`, daily, pages of 200 by the index on date: lock the row, look again: rule active, unit still with this customer, no open order of that type for the unit; then `told`, `sent` or `refused` with the reason, in the change that queues the notice or mail. The mail's key is the row's id, looked up in the sent mail first, so a restore sends nothing twice.
- **Q54.1005 To customers.** Only if the rule says `customer` and `mayContact` agrees; words from the rule in the customer's language; one mail per customer and day even for several units. Otherwise staff are told. The change that sets `sent` calls `recordContact` with the row's id as key; the letter has its `stopUrl` and the headers for stopping. Without TSAL15 a rule cannot say `customer`.
- **Q54.1012 A service is due, for a group of customers.** `defineSegmentPart` (TSAL7; part 52, 6.10, A54-52-2) with the key `service_due`: the customers whose units have a `planned` reminder between two days, sorted ids page by page, read with the rights of who counts or sends. When TSAL7 is not in `main`, the function is there with its test and TSAL7 leaves the line.
- **Q54.1006 By hand.** `work.reminders.list` by date and state; `.settle({ id, reason })`.
- **Q54.1010 Forgetting.** Rows whose subject is an erased person are removed (design 4.5).
- **Q54.1011 Screen.** Reminders (screen 21).

## Questions answered

- **Q54.1007 Without a unit?** The subject is the customer or contact; the rule applies per customer.
- **Q54.1008 What happens to planned rows when a rule changes?** The daily job works them out again: each row keeps the version of the rule it was made with, and rows with another version come first, in pages of 200. No job listens to saved records.
- **Q54.1009 After the feature was off for months, do all old ones go out?** No. Rows whose `due_on` is before today in the legal entity's zone, for whatever reason, are `told` to staff in one notice with the number, never sent to customers. A visit caught up later plans only dates to come; a past one is `settled`, `past`.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK12 | 10,000 visits with a moved clock: one reminder each, 0 after a newer visit, 0 to people who said no; the daily job for 5,000 companies with 20 due each at most 15 min with 4 workers | `--only KWRK12` |
| KWRK9 | follower and daily job killed after each write and run twice, and a restore after sending: 0 double reminders; feature back after 200 days, and restored while off: 0 mails about past dates | `--only KWRK9` |
| KWRK15 (reminders) | 0 rows of an erased person, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.reminders` is on and a rule is active.

## Independent review

**Opus, high**: double and unwanted messages, a unit that has a new owner, a flood after a pause.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/reminders.ts`, migrations 5490 to 5499, type `work_reminder_rule` (new).

## Out of scope

Campaigns (TSAL7), booking by the customer (TSHO4).

## Decisions taken by default

- Staff first; customers only if the rule says so (C54-4).
- Usage is an estimate and says so.

## Early starts

S01 needs nothing.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK10S01 | Rules and dates, pure | type, `nextDue` | 31 January plus one month; leap day; one reading; usage that falls | sonnet, medium | opus, high | Q54.1001, Q54.1002 |
| TWRK10S02 | Table | 5490, indexes, eraser line | two planned refused by the database; erased and restored | opus, high | opus, high | Q54.1003, Q54.1010 |
| TWRK10S03 | Planning | follower `reminders`, rule changed (by its version) | caught up after 200 days: past dates settled; wanted twice; older visit later; no unit; cancelled | opus, high | opus, high | Q54.1003 |
| TWRK10S04 | Due, to staff | daily job | sold unit; open order; 31 days late | opus, high | opus, high | Q54.1004 |
| TWRK10S05 | Due, to customers | port to TSAL15, against its stand-in until it is in `main`; mail; the history part `service_due` | said no; two units one mail; the interval holds a second reminder; `stopUrl` in the letter; language; restore after sending; no TSAL15: not offered | opus, high | opus, high | Q54.1005, Q54.1012 |
| TWRK10S06 | By hand | `.list`, `.settle` | rights; settled is not told | sonnet, medium | opus, high | Q54.1006 |
| TWRK10S07 | Screen: reminders | screen 21 of design section 16 | component tests of every state; `e2e/work-reminders.spec.ts` (new); switch a rule on; settle one | opus, high | opus, high | Q54.1011 |
| TWRK10S08 | Measuring | KWRK9, KWRK12, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK10S09 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK10S10 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | opus, high | all |

## Acceptance of the track

1. A visit plans the next one; a later visit moves it; exactly one reminder is given (13.09).
2. A customer who said no gets nothing; staff are told.
3. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5490 runs; no variable is needed; nothing changes until `work.reminders` is on.
