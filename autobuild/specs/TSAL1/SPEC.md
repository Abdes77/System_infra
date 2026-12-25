# Spec of track TSAL1: one availability of a unit

Part 52 (`docs/design/part-52.md`, sections 3 (D2, D3), 4, 4.1, 5.2 to 5.4, 6 (its head), 6.1, 6.11, 6.12, 7, 8, 9, 12 to 14, 16 (screen 1)). One table says for each unit who uses it from when to when: a sale, an offer, an online order, an auction, a rental, a job, a loan or a visit. Two uses that do not go together cannot both be written, whoever asks and in the same second. A use with an end time is over at that second without any job. The unit's page shows it as a line of time (build report 16.01).

Step ids are `TSAL1S01` and so on; requirement ids `Q52.1<nn>`. Migrations 5200 to 5204. Feature key `units.availability`, off. Branch `claude/final-build-tsal1`.
Needs: TSAL0, TIP2 and TIP14 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TIP2 (designed, `docs/design/part-48.md` 10.2 and 18): `lockUnits(tx, ids)` (sorted; free when the caller has the lock), `unitHoldings`, `unitsJobCtx(tx, why)` for reading as the system, `unitsJobChange` for a change without a person, the unit's field `on_hold`, the hook `removing` of `rt_unit`. The pretended units are `createPretendedUnits` of `@erp/units/testing` (designed).
- TIP14 (designed): `registerRecordPanel({ on, key, feature, labelKey, order, needs, Component })`, block `module_panels`.
- `packages/server/src/schedule/holds.ts` shows a lock, a look and a write in one transaction, with the reason why there is no exclusion constraint. `packages/scheduling` has pure functions for times.
- `packages/jobs/src/enqueue.ts`: `enqueueJob(tx, job, payload, { runAt })`. The runner ends a job as done when the job's own feature is off (`packages/jobs/src/run.ts`).
- TSAL0 made the package `@erp/sales` (`packages/sales`, an empty frame registered in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`) and `tools/kpi/sales.mjs` with one file per KPI in `tools/kpi/sales/` (`defineSalesKpi`). This track adds its rules and cases and makes neither.
- TWRK11 (part 54), TRNT1 and TRNT4 (part 55) and part 56 call this track through ports of their own; the names of Q52.106 to Q52.111 and Q52.129 are a promise to them.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q52.101 Pure rules.** `packages/sales/src/availability.ts` (new), without a clock and without a database: `isLive(use, now)`, `endOf(use, now)`, `sameParty(a, b)`, `judge(incoming, existing, now)` → `fits`, `replaces` or `clash`, `nextFree(uses, from, now)`. An interval includes its start and not its end; `to` empty never ends. `sale`, `offer`, `online_order` and `auction` are **claims**. The exceptions of design 4.1 are one constant. They hold both ways round but for one: a new claim passes a planned visit of another party (a `sale` replaces it, the other claims leave it), and a new visit of another party on a claimed unit clashes. The same party is the same `sale_id`, `company_id` or `contact_id`; two empty ones are never the same. `slowJudge` in the package's `test/` works second by second and is written without reading `judge`.
- **Q52.102 A use that is out and late.** A use with `must_return` that has `out_at` and is not released reaches to the later of `to_at` and just after the present moment. So while it is late a use that begins now is refused and one that begins later is not. Uses booked before stay and are shown as in danger. A `changeHold` of `expires_at` alone is never refused by a late use.
- **Q52.103 Table.** `5200_unit_bookings.sql`, `tenant.unit_bookings`, restore kind `restore`:

| Column | SQL |
| --- | --- |
| `tenant_id`, `id` | `uuid not null`; primary key `(tenant_id, id)` |
| `unit_id` | `uuid not null`; an id, no foreign key: units are records |
| `purpose` | `text not null`, check in (`sale`, `offer`, `online_order`, `auction`, `rental`, `job`, `loan`, `visit`) |
| `source_type`, `source_id` | `text not null` of 1 to 60 characters; `uuid not null` |
| `from_at`, `to_at` | `timestamptz not null`; `timestamptz`; check `to_at > from_at` |
| `sale_id`, `company_id`, `contact_id` | `uuid`, each may be empty; ids, no foreign keys |
| `price`, `currency` | `bigint` above zero, `text`; both or neither; with tax |
| `expires_at` | `timestamptz` |
| `must_return` | `boolean not null default false` |
| `out_at` | `timestamptz` |
| `ended_at`, `end_reason` | `timestamptz`; `text` in (`released`, `lapsed`, `replaced`); both or neither |
| `created_by`, `created_at` | `uuid` (empty for a job); `timestamptz not null default now()` |

  Unique `(tenant_id, source_type, source_id, unit_id) where ended_at is null`, and as a second guard behind the lock `(tenant_id, unit_id) where ended_at is null and purpose in ('sale','offer','online_order','auction')`. Indexes `(tenant_id, unit_id) where ended_at is null` and `(tenant_id, expires_at) where ended_at is null and expires_at is not null`. No delete for `erp_client` and `erp_admin`.
- **Q52.104 Guard.** `5201_unit_bookings_guard.sql`: a trigger refuses any change of a row that has `ended_at` (`booking_ended`), and any change of `unit_id`, `purpose`, source, `created_by`, `created_at`. It lets `erp_migrator` through (restore, purge; pattern `0250_records_storage_state.sql`).
- **Q52.105 One door.** Only files under `packages/server/src/availability/` name the table in SQL. The check `unit-bookings` (`tools/checks/unit-bookings.mjs`, new, with fixtures) says so; `packages/db` and tests are free.
- **Q52.106 `holdUnit(c, { unitId, purpose, from, to, source, saleId?, companyId?, contactId?, price?, expiresAt?, mustReturn?, replaces? })`**, in the caller's change. In this order: `lockUnits`; read `clock_timestamp()`; end the hold of the source named in `replaces` on this unit; end what has lapsed; a live row of the same source (Q52.107); whose unit it is; the hold of part 48; `judge` against every live row; the claim checks; end what the new one replaces; write. Answers `{ held: true, bookingId, repeated }` or `{ held: false, reason, clashes }`; `reason` is `other_times`, `not_ours`, `on_hold`, `unit_taken` or `claim_refused` (then also `code`, the check's own); `clashes` is `[]` but for `unit_taken`. Refused: the row of `replaces` and every other live row stand as before; only lapsed ones are ended.
- **Q52.107 The same source again.** Same purpose and same `from`, `to`, `expiresAt`, `mustReturn`: `repeated: true`, nothing written. Same purpose, other times: `other_times`. Another purpose: the old row is ended as `replaced` and the new one judged without it.
- **Q52.108 Whose unit.** From the open holding, read through `unitsJobCtx`: `rental` and `loan` need `own`; a claim needs `own` or `consigned`, which an ordered unit has; `job` and `visit` ask nothing. An id that is no unit of this company, or is deleted, answers `not_ours`. `on_hold` refuses every purpose but `job`.
- **Q52.109 Checks of others.** `registerClaimCheck({ key, check(c, { unitId, purpose, price? }): Promise<{ ok: true } | { ok: false, code }> })`, one per key, asked in the order of the keys for every claim; part 49 answers `below_lowest_price` and its own codes. One that throws refuses with `check_failed` and is reported. `askClaims(c, { unitId, purpose, price })` is given to TSAL8, which asks once more with the price before a sale is won.
- **Q52.110 `changeHold(c, { source, unitId?, from?, to?, expiresAt?, saleId?, companyId?, contactId? })`.** A member left out stays; `to: null` and `expiresAt: null` take the end away. Without `unitId` all live rows of the source, all or none, locked in one call. It asks `judge`, `on_hold` and the claims only when the use grows (an earlier start, a later end or none, a later `expiresAt` or none, another party); making it smaller is never refused. No live row, or one that has lapsed: `{ held: false, reason: 'not_held' }`; the caller then asks `holdUnit` anew. Refused: nothing changed.
- **Q52.111 `markOut(c, { source, unitId?, at })`** writes `out_at` once; the first time counts. **`releaseUnit(c, { source, unitId?, at, reason? })`** ends every live or lapsed row of the source with `released` and answers `{ released }`; a second time 0. Neither asks the feature `units.availability`, a hold of part 48 or a claim. `reason` is a short code for the audit row, no text.
- **Q52.112 The end comes by itself.** The job `units.booking_lapse` `{ bookingId }` is queued with `runAt` = `expires_at` by every write that sets one. It locks the unit, reads the clock and the row; still open and past: `lapsed` and the event. Extended, released or gone: it ends quietly. Feature `core`. Without it the answers are the same and only the notice is missing.
- **Q52.113 One event, and the owner of a hold.** `unit.hold.changed { unitId, purpose, source, how }`, `how` = `held`, `changed`, `released` (also for a replaced one) or `lapsed`, written in the same change with `writeEvent`, one per row. `registerHoldOwner({ typeId, ended(c, rows) })`, one per type of source: called in the same change for every row that lapses or is replaced, whoever ended it, never for a release its owner asked for. `ended` only wants work; it takes no lock. Audit details hold ids, purpose, times and codes, no price.
- **Q52.114 Reading.** `availabilityOf(ctx, { unitIds, from, to })`, at most 200 units and 400 days, one query for all: `Map<unitId, { uses, more, nextFree }>`. A use is `{ purpose, from, to, late, expiresAt }` and, only for who may read the source record with their own store, `source` and `title`. The price of a hold is in no answer. At most 200 uses a unit, `more` when there are others. `nextFree` is the first moment from the later of `from` and now at which nothing live is running, `null` when something has no end. A unit the caller may not read, or whose field `state` is hidden from the caller, is absent from the map: unknown, not free. `clashesOf(ctx, { unitId, purpose, from, to, party? })` gives the clashes in the same form.
- **Q52.115 Procedures**, feature `units.availability`, class read, in `packages/api-contract/src/contract/units-availability.ts` (new): `units.availability.list({ unitId, from, to })` answers the unit's entry; `units.availability.free({ unitIds, from, to, purpose })` answers `{ unitId, free, nextFree }[]`, `free` by `judge` alone. Unknown or unreadable unit: `NOT_FOUND` for `.list`, left out by `.free`.
- **Q52.116 A unit that is removed.** TIP2's `removing` for `rt_unit` asks `hasLiveUse(tx, unitId)` and refuses with `in_use`. One line in TIP2's hook file.
- **Q52.117 Screen.** Availability of a unit (screen 1): a panel on the place `unit`, order 25, `needs: { fields: ['state'] }`, block folder `packages/blocks/src/blocks/availability/` (new). A line of time of 90 days with buttons for earlier and later, "free from <day>", and the same as a table for a screen reader; by day on a phone.
- **Q52.129 Several units, and free or not.** `holdUnits(c, holds)`, at most 50: all units locked in one `lockUnits`, then all or none; the answer names the unit that stood in the way. `unitAvailability(ctx, unitIds)`, at most 200: per unit `{ free, reason }` at this moment for a new claim, `reason` = `claimed`, `in_use`, `on_hold` or `null`, never by whom; for part 56 and for lists. `outWith(tx, unitIds, party)`: the units with a live `rental`, `loan` or `visit` that has `out_at` and is not of this party (Q52.101), late or not; for `deliverSale` of TSAL8, under the units' locks.

## Questions answered

- **Q52.118 A reservation ended a second ago and its row is still open?** It is gone for everybody: `isLive` says no, and the next `holdUnit` ends it.
- **Q52.119 Two callers in the same second?** Both wait for the unit's lock; the second reads the first's row and gets `unit_taken`.
- **Q52.120 One caller holds several units?** It calls `holdUnits`, or `lockUnits` with all of them first; then no two callers wait for each other in a circle.
- **Q52.121 A rental until Friday is out; a buyer wants delivery in two weeks?** Held: the rental ends on Friday by plan (Q52.102). On Saturday it is late and shows as `late`; the sale's row stays and is shown as in danger. `deliverSale` (TSAL8) refuses with `in_use` while the unit is out.
- **Q52.122 A visit?** The buyer's own visit goes with the claim (same sale, company or contact). A viewing by somebody else that was planned before does not stop a sale: it is ended as `replaced`, and its owner (TSAL12) tells the host. One that is out at this moment stops the sale.
- **Q52.123 `from` lies in the past, or `expiresAt` is over?** A past `from` is allowed (a rental written down later); an `expiresAt` that is not later than the clock is refused as `expires_in_past`, and `to` not later than `from` as `bad_interval`. Both are mistakes of the calling code and throw.
- **Q52.124 The 201st live use of a unit?** Refused with `too_many_uses`, thrown.
- **Q52.125 What does somebody see who may not read the sale behind a use?** "Taken", its purpose and its times. No name, no number, no link.
- **Q52.126 The feature is off?** The panel and the two procedures are gone. The functions go on, because they protect what others promised.
- **Q52.127 A restore?** The rows go back with the units and the records that made them. Lapsed ones are gone by reading.
- **Q52.128 Does a person who is erased stand here?** Only as an id. Nothing of design 4.5 applies, so KSAL13 has no case of this track.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate` (the frame is TSAL0's; this track writes its cases).

| KPI | Target | Command |
| --- | --- | --- |
| KSAL1 | 500 rounds of 8 callers with random purposes, times, ends, parties, changes and releases on 5 units: at every granted `holdUnit` and `changeHold` the slow calculation finds 0 clashes with the uses live at that moment, every refusal has one, and never two live claims on a unit | `--only KSAL1` |
| KSAL4 (holds) | `holdUnit`, `changeHold`, `markOut`, `releaseUnit` and the lapse stopped after each write: all or nothing; the lapse run twice raises one event | `--only KSAL4` |
| KSAL11 (availability) | 100,000 units, 200,000 live and 2,000,000 ended uses in one company: `availabilityOf` for 200 units, 95 of 100 within 60 ms | `--only KSAL11` |
| KSAL12 (units) | home page, list of units and a unit's page with the key off: the same number of queries as before | `--only KSAL12` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `units.availability` is on. Then the unit's page has a panel with its uses and the day it is free.

## Independent review

**Opus, high** for the lock and the clashes: two sources at once, a lapse that is late, a changed end while the old job waits, exceptions the other way round, several units in another order, `replaces` with the source of somebody else's hold. **Fable, high** for who sees what (S05): a use whose source the reader may not see, in answers, errors, events and logs; ids of another company in every input.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/sales/src/availability.ts`, `packages/server/src/availability/{hold,claims,read,lapse,ports,index}.ts`, `packages/api-contract/src/contract/units-availability.ts`, `packages/api-contract/src/schemas/availability.ts`, `packages/blocks/src/blocks/availability/**`, `tools/checks/unit-bookings.mjs` (all new); the table `tenant.unit_bookings`; migrations 5200 to 5204 (5202 to 5204 stay free); the key `units.availability`. Shared, both TSAL0's: `packages/sales`, `tools/kpi/sales/` (our KPI files and cases); one line in TIP2's hook.

## Out of scope

The state of a unit and every notice to a seller (TSAL8). Agreements of rental (part 55), loans (TWRK11), trials (TSAL12). What a consignment allows (part 49; it registers a claim check).

## Decisions taken by default

- `mustReturn` left out means yes for `rental` and `loan` and no for the others.
- `not_held` is an answer of `changeHold` beside those of design 5.3; it also takes sale, company and contact, because a customer can change while a unit is reserved.
- `markOut` refuses nothing: it writes what has happened.
- A claim check gets the whole change `c`, not only `tx`: `consignmentOf` needs a context to read with.
- `replaces` is trusted code of a module: a module names only a source of its own or of the same sale.
- An archived unit keeps its uses; the panel shows them.
- The panel shows 90 days; 400 is the most one question may ask.

## Early starts

S01 needs TSAL0's package only, S02 nothing. S03 to S05 can be built against `createPretendedUnits` once TIP2's names stand; S06 needs TIP14. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL1S01 | The rules, pure | `packages/sales/src/availability.ts` | all 64 pairs of purposes both ways round; same sale, company, contact, none; ends that touch; no end; late and not late; 100,000 random pairs against `slowJudge` | sonnet, medium | opus, high | Q52.101, Q52.102, Q52.118, Q52.122 |
| TSAL1S02 | Table and guard | 5200, 5201, manifest, factory, extras, check `unit-bookings` | protection; each check of the table; a second live row of one source; a second live claim; an ended row changed; restore and purge pass; the check finds a planted query | opus, high | opus, high | Q52.103 to Q52.105, Q52.127 |
| TSAL1S03 | Hold | `hold.ts`, `claims.ts`, `ports.ts` | 8 at once; the same twice; other times; an offer's hold becomes the sale's by `saleId` and by `replaces`; refused with `replaces`: the old hold stands; a planned visit gives way to a sale and not to an offer; `holdUnits` in two orders, one taken; own, consigned, customer's, stored, expected, deleted unit; a hold of part 48; a check that refuses and one that throws; the clock is read after a long wait for the lock | opus, high | opus, high | Q52.106 to Q52.109, Q52.119, Q52.120, Q52.123, Q52.124, Q52.129 |
| TSAL1S04 | Change, out, release, lapse | `changeHold`, `markOut`, `releaseUnit`, the job, the event, `registerHoldOwner`, TIP2's line | longer into a clash; shorter always; several units, one refused; released twice; the job after an extension, twice, and never; `ended` once whoever comes first; the end taken away beside a late rental; a removed unit | opus, high | opus, high | Q52.110 to Q52.113, Q52.116, Q52.121 |
| TSAL1S05 | Reading and procedures | `read.ts`, contract, class rows | source readable and not; `state` hidden; unit of another company; 200 units in one query; 201 refused; `outWith` for the buyer's own rental, somebody else's, planned, late, back; K1 and K2 cases | opus, high | fable, high | Q52.114, Q52.115, Q52.125, Q52.126, Q52.128, Q52.129 |
| TSAL1S06 | Screen: availability of a unit | screen 1 of design section 16 | component tests of every state; `e2e/sales-availability.spec.ts` (new): a unit taken by another, seen as "taken" with its times; late | opus, high | opus, high | Q52.117 |
| TSAL1S07 | Measuring | KSAL1, KSAL4, KSAL11, KSAL12 in `tools/kpi/sales.mjs`; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL1S08 | Acceptance and documents | ARCHITECTURE, HOWTO "Hold a unit from your module", pictures of the screen for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/availability/` (new) | opus, high | opus, high | all |
| TSAL1S09 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. A unit is held for a rental in May. A sale without a day, a loan and a second rental in May are refused with purpose and times; a job is refused; a rental in June is granted (16.01).
2. A unit held for a buyer: a job starts, a loan and another buyer are refused; the buyer's own visit is granted (16.01). A viewing planned by somebody else does not stop the sale.
3. A reservation until noon: at noon the next caller gets the unit, with the job runner switched off.
4. Somebody who may read the unit and not the sale sees "taken" and the times, and no name in any raw answer.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5200 and 5201 run; no variable is needed; nothing changes until `units.availability` is on.
