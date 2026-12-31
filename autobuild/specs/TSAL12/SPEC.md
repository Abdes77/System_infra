# Spec of track TSAL12: trials and viewings

Part 52 (`docs/design/part-52.md`, sections 4.1, 4.5, 4.6, 5.3, 6.9 "Trials and viewings", 6.11, 6.12, 7, 9, 11, 16 (screen 20)). A customer looks at a unit or tries it. The app finds a free time, keeps the unit for it, asks for the signed agreement and the licence before the unit leaves, and for the time and the reading when it comes back. A sale starts from a visit with one button (build report 09.02, 21.06).

Step ids are `TSAL12S01` and so on; requirement ids `Q52.1201` and on. Migrations 5259 to 5262. Feature key `sales.visits`. Branch `claude/final-build-tsal12`.
Needs: TSAL8 and TSAL4 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL1 (its spec): `holdUnit`, `changeHold`, `markOut`, `releaseUnit`, `availabilityOf`, `clashesOf`, `registerHoldOwner`; the purpose `visit`, its rules towards a claim (design 4.1): with the same party it fits, a planned one gives way to a sale, one that is out stops a sale.
- TSAL8 (its spec): the type `sale` with `origin_type`, `origin_id`; `packages/server/src/sales/{system,ports,settings,erase}.ts`; the page `/settings/sales`; `templates/modules/sales`; the pack section `sales`; the page `sales`; the action `deliver`.
- TSAL3, TSAL4, TSAL11 (their specs): `defineAgreementKind`, `agreements.create`, `.ready`, `.sign`, `cancelAgreementInChange`, `agreementsOf` with `termsHash`, the block `signatures` (a tablet, a link, paper).
- Part 48 (designed): `lockUnits`, `unitClass`, `addUnitReading(c, { unitId, value, at, source, key })` (a lower one is kept and marked), `usage_measure` of the class (`distance`, `hours`, `count` or none).
- In `main`: `packages/scheduling` (`freeSlots`, `overlaps`, `hoursOn`), the company's hours (`hours.weekly`, `hours.holidays`), the block of days `packages/blocks/src/blocks/calendar/`. The calendar of `docs/design/part-05.md` books people and not units; it stays as it is.
- TSAL0 (its spec, in `main` through TSAL8): `defineNightly`, `defineFollower` (`packages/server/src/follow/`), `privacy/erasers.ts`, `redactLater`, `jobs/after-restore.ts`. This track adds its lines.
- TSAL13 (designed, no need): the check `licence` through `customerChecksOf`.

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

- **Q52.1201 The visit.** `5259_sale_visits.sql`: `tenant.rt_sale_visit` (record type `sale_visit`, module `sales`, `mapAll`, `rows: 'system'`), the columns of a typed table and:

| Column | Type | Notes |
| --- | --- | --- |
| `kind` | text | `viewing`, `trial` |
| `unit` | uuid null | `onDelete: block`; a trial needs it |
| `customer`, `contact` | uuid null | company, person; at least one, but in `asked` and what ended from there |
| `sale` | uuid null | `onDelete: block` |
| `branch` | orgUnit | of the sale, else of the unit, else of the host |
| `host` | user null | empty only in `asked` and what ended from there |
| `place` | text null | ≤ 200 |
| `from_at`, `to_at` | timestamptz | `to_at` later, at most 14 days |
| `state` | text | `asked`, `planned`, `out`, `back`, `cancelled`, `missed` |
| `agreement` | uuid null | the newest of the kind `trial` |
| `licence_check` | uuid null | the check of TSAL13 |
| `licence_seen_by`, `licence_seen_at` | user, timestamptz null | by hand, without TSAL13 |
| `out_at`, `back_at` | timestamptz null | |
| `out_usage`, `back_usage` | numeric null | in the measure of the class |
| `out_state`, `back_state`, `note` | text null | ≤ 1,000 each |
| `late_told_at`, `late_branch_at` | timestamptz null | |
| `ask_key`, `asked_name`, `asked_email`, `asked_phone`, `asked_language`, `other_times` | text null | Q52.1229; ≤ 200 each, `other_times` ≤ 500 |

  Indexes `(tenant_id, from_at, id)`, `(tenant_id, host, state, from_at)`, `(tenant_id, unit, id)`, `(tenant_id, customer, id)`, `(tenant_id, contact, id)`, `(tenant_id, sale, id)`, `(tenant_id, state, to_at)`, all `where deleted_at is null`; unique `(tenant_id, ask_key)` where set. Restore kind `restore`.
- **Q52.1202 Guard.** `5260_sale_visit_guard.sql`: moves only `asked` to `planned` or `cancelled`; `planned` to `out`, `back` (a viewing), `cancelled`, `missed`; `out` to `back`; of a `back`, `cancelled` or `missed` row only `sale` and `note` change, and the `asked_…` columns to empty; nothing is deleted. `erp_migrator` and the eraser (`erp.sales_erase`) pass. 5261 and 5262 stay free.
- **Q52.1203 Rights.** Read: the visits one hosts and those of one's branches, as the roles of the module read sales; the branch of a visit follows its sale (hook of `rt_sale`), so who reads the sale by branch reads the visit. Roles of `modules/sales`: seller (own to change, the branch's to read), sales leader (the branch's), delivery (read). `create` on the type stands for `.plan`, `update` for the others. No portal role.
- **Q52.1204 Forgetting.** A line in the eraser `sales`: of a visit of the person `contact`, `note`, `place`, `out_state`, `back_state` are emptied, a planned one is cancelled and its hold released, one that is out refuses the erasure (`visit_out`). An `asked` visit with the person's address is cancelled, and its `asked_…` columns are emptied in every state. Times and readings stay for the figures. The agreement is TSAL3's and TSAL4's.
- **Q52.1205 Free times.** `sales.visits.free { unitId?, day, minutes, hostId?, saleId?, customer?, contact? }` → `{ starts: { from, to }[], hostBusy: { from, to }[], nextFree }`: up to 40 starts within 7 days from `day`, inside the company's hours, every `visit_step` minutes, not in the past; busy is what `availabilityOf` gives for the unit, without a claim of the same party. The host's other visits are shown beside and refuse nothing. A unit that is never free: `starts` empty and `nextFree`. Reads the unit and its `state`, else `not_found`.
- **Q52.1206 Planning.** `sales.visits.plan { id?, expectedVersion?, kind, unitId?, customer?, contact?, saleId?, hostId?, from, to, place?, note?, commandId }` → the visit. New: `holdUnit` with purpose `visit`, `from` and `to`, the visit as source, party (sale, company, contact), `mustReturn` for a trial. Refused: `no_party`, `unit_needed`, `wrong_times`, `unknown_host` (no active member), and the reasons of `holdUnit` with the clash and the next free times. Outside the company's hours is allowed and said. With `id`: a `planned` one; other times with `changeHold`, another unit releases the old and holds the new in the same change; refused changes nothing. The host gets one notice when it is somebody else.
- **Q52.1229 Asked by the customer** (A56-52-11). `askVisitInChange(c, { unitId, kind, wishes: { from, to }[], customer?: { typeId, id }, buyer?: { kind: 'company' | 'person', name, email, phone? }, note?, language, key })` in `packages/server/src/sales/visit-ask.ts` → `{ visitId, repeated }`. In the caller's change, no person and no right asked; exactly one of `customer` and `buyer`; 1 to 3 wishes, in the future and at most 90 days ahead (`wrong_times`); a unit of this company that is not sold, handed over or archived (`not_for_sale`); same `key`: the visit that is there. It makes a visit in the state `asked`: `from_at` and `to_at` are the first wish, the others stand in `other_times`, the branch is the unit's, no host. **It holds nothing**, refuses nothing for a clash and makes no record of the `buyer`. One notice (`sales.visit_asked`) to who may change the branch's visits. Off: `not_available`. The form, its protection and the limit of 3 open wishes an address are part 56's.
- **Q52.1230 Confirming and declining.** Who reads the visit and may create one confirms with `.plan { id, … }`: the wish or another time, the host (else the person who confirms), and for a `buyer` the record: `customer` or `contact` that was found (proposed by address), or `newRecord: true`, made with the person's own store. Only now `holdUnit` runs, with all refusals of Q52.1206. `.cancel` with a reason declines. The address asked from gets one letter in its language, "confirmed for <time>" or "not possible" (`visit:<id>:<state>`, `packages/server/src/emails/visit.tsx`); until then every page says "asked", never "booked". Two weeks after the last wish our part of the night sets an unanswered one to `cancelled` (`not_answered` in `note`), without a letter. The `asked_…` columns are emptied 30 days after the visit was confirmed or ended.
- **Q52.1207 The hold is taken away.** `registerHoldOwner` for the type `sale_visit`: a sale of another party replaced the hold of a planned visit. The follower `visits` of `sale_follow`, or, for a visit without a sale, the job `sales.visit_check { visitId }`, sets it to `cancelled` with the reason `unit_sold` in `note` and tells the host once.
- **Q52.1208 The agreement of a trial.** `defineAgreementKind({ key: 'trial', module: 'sales', feature: 'sales.visits', parties: ['company', 'customer'], … })` in `packages/server/src/sales/visit-agreement.ts`: source the visit, subjects the visit and the unit, `termsNow` the same `termsHash` read again (so TSAL4 refuses to send an outdated one), values `unit`, `party`, `from`, `to`, `place`, `host`, `usage`; `termsHash` over unit, party and the day of `to`. A starting text in the section `agreements` of the neutral pack. *Make the agreement* on the page is `agreements.create`, `.ready` and `.sign` in one flow; its id is kept in `agreement` by the hook of the event `agreement.signed` and at making.
- **Q52.1209 Out.** `sales.visits.out { id, expectedVersion, at?, usage?, state?, licenceSeen?: true, commandId }`, for a trial. In this order: lock the sale, the visit, the agreement; the unit. Refused: `not_planned`; `agreement_not_signed`; `agreement_outdated` (its `termsHash` is not that of the visit now); `licence_missing`, when the pack's `trialNeedsLicence` names the class: with `sales.checks` on the check `licence` of the contact must be `passed` (`customerChecksOf`; its answer knows only `open` and `passed`), else the host says `licenceSeen: true`, kept with who and when; `usage_missing` for a class with a measure; `not_held` (the hold is gone). Then `markOut`, `addUnitReading` with key `<visit>:out`, state `out`. `at` is not in the future and at most one day back.
- **Q52.1210 Licence, no copy.** The app keeps that a licence was seen, by whom and when, never a number or a picture; the page says so.
- **Q52.1211 Back.** `sales.visits.back { id, expectedVersion, at?, usage?, state?, note?, commandId }`: from `out`, or from `planned` for a viewing that has taken place. `usage` for a class with a measure and only for a trial (`usage_missing`); `at` not before `out_at` nor in the future; one lower than at going out is asked about (`lower_reading` unless `confirmLower: true`) and then kept and marked by part 48. `releaseUnit` at `at`, `addUnitReading` with key `<visit>:back`, state `back`. It works too when the feature is off.
- **Q52.1212 Taking back, not come.** `sales.visits.cancel { id, expectedVersion, missed?: true, reason?, commandId }`: a planned one; `releaseUnit`; an unsigned agreement is taken back with `cancelAgreementInChange`, a signed one stays with the visit. `missed` only after `from_at`. A planned visit whose `to_at` is two days past is set to `missed` by our part of the night (`defineNightly({ key: 'visits', feature: 'sales.visits', run })`) and its hold released.
- **Q52.1213 Late.** The job `sales.visit_late { visitId }`, queued by `.out` and `.plan` with `runAt` = `to_at` + `visit_late_minutes`, reads the visit: `out` and past: one notice to the host (`late_told_at`); again at `to_at` + 1 day: one to who has the branch's visits to change (`late_branch_at`). Moved or back: it ends quietly. The hold stays, so nobody else gets the unit; the uses booked after it show "in danger" (TSAL1).
- **Q52.1214 A sale with one button.** *Start a sale* opens the ordinary form of a sale with customer, contact, unit, branch and seller (the host) filled and `origin_type` `visit`, `origin_id`; when it is saved the hook of `rt_sale` writes `sale` into the visit and gives the hold the sale (`changeHold { saleId }`; `not_held` is ignored here: a visit that is `back` has released it). A second time it opens the sale that is there.
- **Q52.1215 Settings and pack.** Module `sales`: `visit_step` 30 (10 to 120), `visit_late_minutes` 60 (15 to 1,440), both in a section *Trials and viewings* of `/settings/sales` (the page of TSAL8), shown while `sales.visits` is on. Pack section `sales`: `trialNeedsLicence` (classes), `visitMinutes` (per class and kind; neutral: viewing 30, trial 60) proposes the length. The word `visit` in `packages/industry-packs/src/words/sale.ts`.
- **Q52.1216 After a restore.** Holds and visits come back together. The line in `after-restore.ts` queues `sales.visit_late` anew for each `planned` and `out` visit. One that is `planned` again although the unit went out shows as past; the host writes it down again. Agreements: TSAL4.
- **Q52.1217 Screens.** Screen 20: page `sales_visits` of the module: days (the parts of `BlockCalendar`) with a filter for unit, host, branch; plan with free times; out and back made for a phone; today's list on a phone. Asked visits stand first, with *Confirm* and *Decline*. A panel `visits` on the places `sale`, `customer`, `person` and `unit`. Blocks in `packages/blocks/src/blocks/sales/visits/`.

## Questions answered

- **Q52.1218 Two people plan the same hour?** The unit's lock: the second gets `unit_taken` and the next free times.
- **Q52.1219 The unit is reserved for somebody else?** A new visit of another party is refused with "taken". The buyer's own trial is allowed.
- **Q52.1220 The unit is sold while a stranger tries it?** `sales.reserve` is refused until the unit is back.
- **Q52.1221 The unit has not arrived, or is a customer's?** `visit` asks nothing about whose it is; `on_hold` of part 48 refuses.
- **Q52.1222 The trial is moved after the agreement was signed?** Same day, unit and party: it stays good. Else `agreement_outdated`, with *Make a new one*.
- **Q52.1223 The customer signs at the counter in a hurry?** The tablet or the paper of TSAL11; `out` accepts as soon as the agreement is `signed`. There is no way past it.
- **Q52.1224 `agreements.signing` is off for the company?** A trial can be planned but not go out, and the page says which feature is missing. A viewing needs nothing.
- **Q52.1225 The clock changes, or the trial goes over midnight?** Times are UTC; days and hours are those of the company's zone.
- **Q52.1226 The host leaves the company?** Planned visits show "no longer here" to the branch; anybody who may change them names another.
- **Q52.1227 The feature is switched off with a unit out?** No new visits; `.back` and the late notice go on (design 9).
- **Q52.1228 A visitor books by the website?** It asks, and a person confirms: Q52.1229. A visitor never books by themselves.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (visits) | plan, move, out, back, cancel stopped after each write: all or nothing; one hold, one reading out and one back, one late notice each | `--only KSAL4` |
| KSAL13 (visits) | 0 marked values of an erased person in visits, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.visits` is on. Then the menu has *Trials and viewings*, and sale, unit and customer show theirs.

## Independent review

**Fable, high** for who reads and changes a visit and for the gate before a unit leaves: `out` with an agreement of another visit, another unit or an old day; a licence said to be seen through another's session; a visit read past its branch; what a request from the website can fill, repeat or hold. **Opus, high** for holds: two uses at once, a hold left behind by a cancelled, missed or erased visit, a unit released twice, a reading written twice.

## Frozen clauses changed

None: the type is written through `packages/server/src/sales/system.ts`, TSAL8's entry in `docs/contracts/permissions.md` 6.1. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/sales/{visits,visit-times,visit-ask,visit-agreement,visit-late}.ts`, `packages/server/src/emails/visit.tsx`, `packages/api-contract/src/contract/sales-visits.ts` and `packages/api-contract/src/schemas/sales-visits.ts`, `packages/records/src/model/typed-tables/sales-visits.ts`, `packages/blocks/src/blocks/sales/visits/**`, the objects of the visit in `templates/modules/sales/objects/` (all new); migrations 5259 to 5262; the type `sale_visit`; the kind `trial`; the jobs `sales.visit_late`, `sales.visit_check`; the key `sales.visits`. Changed: TSAL8's `settings.ts`, `erase.ts`, `ports.ts`, the page `/settings/sales` (one section), the hook of `rt_sale`, the pack section `sales`.

## Out of scope

The customer's form for asking and its protection (part 56), booking without a person, several units in one trial, a fee or a deposit, the check of a licence by a supplier (TSAL13), rental (part 55), a loan during a job (TWRK11), damage found at the return (TWRK1).

The letters of a viewing (`visit.tsx`) are tested texts: named with A44-52-1, connected by TSAL17 (Q52.1728).

## Decisions taken by default

- `from_at` and `to_at` for the design's `from` and `to`: words of SQL.
- `branch` is added: section 7 lets the branch read a trial without a sale, and a role reads by field. The visit takes the branch of its sale instead of a rule `via` it, which would hide visits without a sale.
- TSAL13 is no need, so the host's own "licence seen" stands until its check is there.
- A request keeps name and address on the visit until a person confirms it: a form on the website must not fill the list of customers.
- The letter "confirmed" or "not possible" is sent by this track, since only it knows when; the design does not say who writes.
- A viewing never goes `out`: it is `planned` and then `back`, shown as "done".
- A unit is optional for a viewing: a customer may come to see several.
- The job `sales.visit_late` is added to the design's list: an hour late cannot wait for the night.

## Early starts

S01 to S03 can be built against the stand-in of TSAL1 once TSAL8's S01 to S03 are pushed. S04 and S05 against the stand-in of TSAL4. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL12S01 | Table, guard, rights, forgetting | 5259, 5260, typed table, objects, roles, eraser line | registry equals migration; every move of the guard and every other; each role on own, branch's, other branch's; erased asked, planned, out, back, after a restore | opus, high | fable, high | Q52.1201 to Q52.1204 |
| TSAL12S02 | Free times and planning | `visit-times.ts`, `visits.ts`, `.free`, `.plan` (new ones), settings, pack | two at once; hours, holiday, change of the clock, a full week; the buyer's own; reserved for another; same command twice | opus, high | opus, high | Q52.1205, Q52.1206, Q52.1215, Q52.1218, Q52.1219, Q52.1221, Q52.1225 |
| TSAL12S03 | Moving, taking back, not come | `.plan` with `id`, `.cancel`, hold owner, `sales.visit_check` | moved into a clash: nothing changed; other unit; hold gone to a buyer: host told once; missed by the night; twice | opus, high | opus, high | Q52.1206, Q52.1207, Q52.1212, Q52.1226 |
| TSAL12S04 | The agreement of a trial | `visit-agreement.ts`, starting text | values one may not see; moved within the day, to another day, to another unit; signed on paper; cancelled visit with a signed one | opus, high | opus, high | Q52.1208, Q52.1222 |
| TSAL12S05 | Out | `.out` | not signed, another visit's agreement, outdated, licence with and without TSAL13, no reading, hold gone, twice; signing off | opus, high | fable, high | Q52.1209, Q52.1210, Q52.1223, Q52.1224 |
| TSAL12S06 | Back, and a sale | `.back`, the hook of `rt_sale` | no reading, a lower one, before it went out; a viewing; feature off; a sale made twice, from a planned visit and from one that is back; a buyer waits for the return | opus, high | opus, high | Q52.1211, Q52.1214, Q52.1220, Q52.1227 |
| TSAL12S07 | Late, and after a restore | `visit-late.ts`, notices, line in `after-restore.ts` | one hour, one day, each once; moved, back one second before; job killed and twice; restored | opus, high | opus, high | Q52.1213, Q52.1216 |
| TSAL12S08 | Asked by the customer | `visit-ask.ts`, `.plan` and `.cancel` on `asked`, letters, notice, our part of the night | a pretended website: same key from 8 callers: one; no hold, the unit still sold to another; 0 and 4 wishes, yesterday, a sold unit, a unit of another company, both parties; confirmed at another time, into a clash: still `asked`; new record, found record, no right to make one; declined; each letter once; unanswered for two weeks; emptied after 30 days; feature off | opus, high | fable, high | Q52.1229, Q52.1230, Q52.1228 |
| TSAL12S09 | Screen: days and planning | screen 20 of design section 16, first half; the section of `/settings/sales` | component tests of every state, "taken" with the next times; an asked one confirmed and declined; both settings saved, a value out of bounds, no right, feature off; `e2e/sales-visits.spec.ts` (new): plan, see it in the day | opus, high | opus, high | Q52.1215, Q52.1217 |
| TSAL12S10 | Screen: out and back | screen 20, second half, and the panel | component tests: not signed, licence, overdue; the same browser file goes on with one flow on a phone: sign, out, back, start a sale | opus, high | opus, high | Q52.1217 |
| TSAL12S11 | Measuring | KSAL4, KSAL13 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL12S12 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/` | opus, high | opus, high | all |
| TSAL12S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. A trial is planned in a free hour; a second one in the same hour is refused with other times (09.02).
2. The unit does not leave before the agreement is signed and, where the class asks, the licence was seen (09.02, 21.06).
3. It comes back with time, state and reading; the reading stands with the unit, the unit is free again (09.02).
4. An hour late the host knows it, a day late the branch; nobody can reserve the unit meanwhile (21.06).
5. A sale of another customer takes the unit from a visit of tomorrow, and the host is told.
6. A visitor's request appears as "asked", holds nothing, and becomes a visit or a refusal only by a person, with one letter.
7. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5259 and 5260 run; no variable is needed; nothing changes until `sales.visits` is on.
