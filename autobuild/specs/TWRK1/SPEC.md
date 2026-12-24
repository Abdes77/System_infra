# Spec of track TWRK1: work orders

Part 54 (`docs/design/part-54.md`, sections 4, 6.1, 7, 10, 20). A company writes down a job for a customer or for itself, with or without a unit, and moves it through its states. The module works without the sales modules (build report 13.01, 13.02, 13.03).

Step ids are `TWRK1S01` and so on; requirement ids `Q54.<n>`. Migrations 5400 to 5409. Feature keys `work.orders`. Branch `claude/final-build-twrk1`.
Needs: TIP2, T15D and TWRK6 in `main` (TWRK6 brings the stop for all companies). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- T15D: `TYPED_TABLES` in `packages/records/src/model/typed-tables.ts`, one file per module. A column is `{ kind, system?, operational?, optional? }`; `mapAll: true` means that only a template layer may bring the type and that it maps every column. Fields without a column live in `extra`. `documentTypeOf(schema, table)` and `fieldOfColumn(type, column)` find type and field, so no list of ids is kept.
- T15D: `@erp/records/system` exports `writeSystemColumns`, `insertSystemRows`, `lockDocument`, `readChildren`. Its guards raise `P0001` with a code that the store turns into a readable refusal; use the same form.
- Pattern of a limited system store: `packages/server/src/inbox/records.ts` with `restrictStore` (`packages/server/src/binding/by-keys.ts`).
- Pattern of module settings: `MODULE_SETTINGS` in `packages/server/src/settings-module/modules.ts`.
- Part 48 (assumed, design section 5.1): a unit is a record of the type with key `unit`; `findUnits(ctx, { identifier })`, `unitHolder(ctx, unitId, at)`, `addUnitReading(c, …)`; and it says how the record types of a module reach a workspace (A48-54-1).
- TWRK6: `platform.feature_stops`; nothing to do here but the KPI.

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

- **Q54.101 The order.** Record type `work_order` on `tenant.rt_work_order` with the fields of design 4.1; `number` from `autoNumber` `WO-{seq:6}`; `customer`, `contact` and `unit` optional; tag `price` and `cost` where the design says.
- **Q54.102 The line.** Record type `work_line` on `tenant.rt_work_line` with the fields of design 4.2, `order` with `onDelete: cascade`, at most 500 per order. Totals of an order (`total_net`, `total_cost`, `planned_minutes`, `unpriced_count`) are computed fields of the platform. `below_cost` is computed from price and cost.
- **Q54.103 Eight states, one door.** `work.orders.move({ id, to, expectedVersion })` follows the table of moves of design 4.1, sets `started_at` the first time and `finished_at` at each finish, emits `work.order.moved` and, for `done`, `work.order.finished { orderId, finishedAt }`. A move that is not in the table answers `move_not_allowed`.
- **Q54.104 What stands in the way.** `work.orders.summary({ id })` returns the possible moves and for each a list of codes: `lines_open`, `time_running`, `parts_held`, `reading_missing`, `approval_open`. Other tracks add their code through `defineOrderCheck(key, read)`. `move` uses the same list; `lines_open` is a warning only, the rest refuse.
- **Q54.105 One command to open an order.** `work.orders.open({ title, kind, unit?, customer?, lines?, origin?, commandId })` creates order and lines in one change with the person's own rights. The same `commandId` twice gives the same order. An origin (type and id) may have one open order per `origin.key`.
- **Q54.106 Locks.** `tenant_fn.work_lock_guard` as design 4.3: a line with an invoice, in an open estimate or approved; a closed order; removal of an order in use. The system path is let through by the same setting T15D uses.
- **Q54.107 Internal orders.** Kind `internal` keeps `bill_state = none`; `kind` cannot change once a line has an invoice, a part was taken or time approved.
- **Q54.108 Units.** With a unit, `kind: internal` needs `unitHolder` = own (`unit_not_own`); for a customer order the holder is proposed as customer. `findUnits` finds a unit by identifier. A reading typed at start or finish goes to `addUnitReading`; a lower one is accepted and marked.
- **Q54.109 Module objects.** Types, four roles (design section 7) and starting views as files with fixed ids in `templates/modules/work/objects/`, checked by the template checks. Industry pack section `work` with its schema (design section 10); without a pack neutral words.
- **Q54.110 Settings.** Module `work`: `requireReading` (off), `startBeforeAnswer` (on), `approvalAbove` (none), `selfApproval` (off), `signatureAbove` (none). Later tracks read them.
- **Q54.111 Job sheet.** A print template of the platform for an order: no prices or costs if the reader has none, a code that opens the order.

## Questions answered

- **Q54.112 Why not an ordinary choice field for the state?** A workflow, import or app could then finish an order without the check, and cost, stage and reminder would follow. The change still emits `record.updated`, so lists and workflows see it.
- **Q54.113 Can a company add a state of its own?** No. It can rename the eight, and add an ordinary choice field for its own sorting.
- **Q54.114 What happens to an order whose customer is removed?** The reference has `onDelete: block`.
- **Q54.115 Who creates the types in a workspace that exists already?** Part 48's way of adding a module (A48-54-1). If it is not in main when S03 is built, S03 uses a test workspace that pins the files, and S08 waits.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK1 (finish) | 0 double effects in 1,000 rounds of 8 callers finishing, editing and deleting the same order | `node tools/kpi/work.mjs --only KWRK1 --gate` |
| KWRK2 (list, move) | 1,000,000 orders, 5,000,000 lines, one company with 200,000: list page p95 at most 300 ms, `move` p95 at most 200 ms | `--only KWRK2` |
| KWRK3 | 0 marked prices or costs in any raw answer for the worker and planner roles; 0 system columns written by create, update, import or public API | `--only KWRK3` |
| KWRK10 | 0 more requests and queries, at most 1 kB more first-load code on pages without the module | `--only KWRK10` |
| KWRK11 (one company) | off within 30 s, data back afterwards | `--only KWRK11` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until staff put `work.orders` into a plan and a workspace has the module.

## Independent review

**Fable, high**, because of the new entry in the list of files that may use the system store, and the new roles: can any caller reach a type outside the module; can a system column be written by a person; does an answer or a refusal show a hidden value.

## Frozen clauses changed

**One.** `docs/contracts/permissions.md` 6.1 gets `packages/server/src/work/system.ts` and 6.2 the new count; `system-importers.allow.json` gets the entry. Reason: state, invoice and approval must be columns no person can write, and T15D writes such columns only through `@erp/records/system`. The store is limited by `restrictStore` to the types of the module. Record it in `docs/DECISIONS.md` with a `CONTRACT` line. The rule of the test stays.

## Owns

`packages/server/src/work/{system,ports,orders,moves,checks}.ts`, `packages/api-contract/src/contract/work.ts` (shared later), `packages/records/src/model/typed-tables/work.ts`, `templates/modules/work/**`, migrations 5400 to 5409, `tools/kpi/work.mjs`.

## Out of scope

Estimates, billing (TWRK2), planning (TWRK3), time (TWRK8), parts (TWRK4), costs to units (TWRK5), screens.

## Decisions taken by default

- An order that must go is cancelled, not deleted, once anything was booked on it.
- Finishing with lines not ticked is allowed with a warning: people forget ticks.
- At most 500 lines.

## Screens for later

*Order*: fields, lines, photos, moves with what stands in the way, money. *Orders*: list and board by state. Procedures: `work.orders.*` and those of records.

## Early starts

S01 to S07 may be built when T15D is in `main` and before TIP2 is: the field `unit` is an `optional` column that no type maps until S08. S04 is pure and needs nothing. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK1S01 | Tables | 5400, 5401, `typed-tables/work.ts`, factories | typed table entry holds the migration; protection; restore kinds | opus, high | opus, high | Q54.101, Q54.102 |
| TWRK1S02 | The system store | `system.ts`, clause 6.1 and 6.2, `CONTRACT` line | every method refuses a type outside the module; the importer test with the new entry; no answer built from it | opus, high | fable, high | Q54.103 |
| TWRK1S03 | Module objects | types, roles, views, computed fields, pack section schema | template checks; each role against each action; a pack with a state, right or price is refused | opus, high | opus, high | Q54.101, Q54.102, Q54.109 |
| TWRK1S04 | Moves, pure | `moves.ts`: table of moves, checks | all 64 pairs of states | sonnet, medium | opus, high | Q54.103, Q54.104 |
| TWRK1S05 | `work.orders.move` and `summary` | procedures, `defineOrderCheck`, events | two callers at once; old version refused; killed after the write; events once | opus, high | opus, high | Q54.103, Q54.104 |
| TWRK1S06 | Guard | 5402 | each refusal of design 4.3 by update, remove, import and public API; system path passes | opus, high | opus, high | Q54.106, Q54.107 |
| TWRK1S07 | `work.orders.open`, settings | procedure, module settings | same command twice; hidden fields refused; origin twice | opus, high | opus, high | Q54.105, Q54.110 |
| TWRK1S08 | The unit on an order | field `unit`, port to part 48 | order without unit; with one; unit of another company; unit not readable | opus, high | opus, high | Q54.108 |
| TWRK1S09 | Holder and readings | proposal of customer, `unit_not_own`, readings | own, other, unknown holder; lower reading; the same reading twice | opus, high | opus, high | Q54.108 |
| TWRK1S10 | Job sheet | print template | no price for the worker role; code opens the order | sonnet, medium | opus, high | Q54.111 |
| TWRK1S11 | Measuring | KWRK1, KWRK2, KWRK3, KWRK10, KWRK11 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK1S12 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK1S13 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. A company with only `work.orders` and no sales module creates, does and finishes a job without a unit; no opportunity, quote or lead exists afterwards (13.01).
2. An internal job on an own unit is finished; no way to bill it exists (13.02).
3. An order in use cannot be removed by the owner of the company, by import or by the public API (13.03, first half; TWRK2 adds the draft invoice).
4. A worker sees the order and no price or cost.
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5400 to 5402 run; no variable is needed; nothing changes for anybody until `work.orders` is on.
