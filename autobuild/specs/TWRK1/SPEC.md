# Spec of track TWRK1: work orders

Part 54 (`docs/design/part-54.md`, sections 4, 5.1, 6.1, 6.12, 7, 10, 16 (screens 1 to 4), 20). A company writes down a job for a customer or for itself, with or without a unit, and moves it through its states. The module works without the sales modules (build report 13.01, 13.02, 13.03).

Step ids are `TWRK1S01` and so on; requirement ids `Q54.<n>`. Migrations 5400 to 5409. Feature keys `work.orders`. Branch `claude/final-build-twrk1`.
Needs: TIP2 (with TIP8), T15D, TIP14, TUI01 and TSAL0 (the core of followers, the erasers and the redactions; decided by the chain session of chain F on 25 December 2026) in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- T15D: `TYPED_TABLES`, one file per module in `packages/records/src/model/typed-tables/`. A column is `{ kind, system?, operational?, optional? }`; `mapAll: true` means that only a template layer may bring the type and that it maps every column. Fields without a column live in `extra`. `fieldOfColumn(type, column)` finds the field, so no list of ids is kept.
- T15D: `@erp/records/system` exports `insertSystemRows`, `writeSystemColumns`, `readChildren`, `lockDocument`, `replaceSystemRows`, `systemPolicy`. Today `typeOn` (`packages/records/src/store/documents.ts`) refuses a table that is neither a document nor a line table nor `rows: 'system'`, and `lockWithParents` (`document-locks.ts`) knows document parents only, and reads their state. S02 changes both, or uses what TIP2S01 brought (A48-54-10). Guards raise `P0001` with a code; the codes that become a readable refusal stand in `GUARD_CODES` of `store/system-fields.ts`.
- Pattern of a limited system store: `packages/server/src/inbox/records.ts` with `restrictStore` (`packages/server/src/binding/by-keys.ts`). Pattern of module settings: `MODULE_SETTINGS` in `packages/server/src/settings-module/modules.ts`.
- TIP8: a module's layer (`templates/modules/<key>/module.json` and `objects/`), `defineWord`, `defineSection`, `composeStack` of `@erp/config/testing`, the check `module-layers`. TIP2: the functions of design 5.1. TIP14: `registerRecordPanel` and the block `module_panels`.
- The runner marks a job of a feature that is off as done (`packages/jobs/src/run.ts`), and a restore marks jobs made after its point as done (`packages/server-admin/src/restore/swap.ts`). Both are why `work_follow` exists.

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

- **Q54.101 The order.** Record type `work_order` on `tenant.rt_work_order` with the fields of design 4.1; `number` from `autoNumber` `WO-{seq:6}`; `customer`, `contact` and `unit` optional; tag `price` and `cost` where the design says.
- **Q54.102 The line.** Record type `work_line` on `tenant.rt_work_line` with the fields of design 4.2, `order` with `onDelete: cascade`, at most 500 per order; the ids of invoice, invoice line, estimate and origin are system text columns, no references. `product` and `rate` are `optional` in the registry: this track maps neither, TWRK2 maps both with their types. Totals of an order (`total_net`, `total_cost`, `planned_minutes`, `unpriced_count`) are computed fields of the platform. `below_cost` is computed from price and cost.
- **Q54.103 Eight states, one door.** `work.orders.move({ id, to, expectedVersion })` follows the table of moves of design 4.1, sets `started_at` the first time, `finished_at` at each finish and `first_finished_on` at the first, emits `work.order.moved` and, for `done`, `work.order.finished { orderId, finishedAt }`. A move that is not in the table answers `move_not_allowed`.
- **Q54.104 What stands in the way.** `work.orders.summary({ id })` returns the possible moves, for each a list of codes, the money state and the stopped followers. Codes: `lines_open`, `time_running`, `parts_held`, `reading_missing`, `approval_open`; for `cancelled` those of design 4.1. Other tracks add theirs with `defineOrderCheck(key, read)`. `move` uses the same list; `lines_open` is a warning only, the rest refuse.
- **Q54.105 One command to open an order.** `work.orders.open({ title, kind, unit?, customer?, contact?, lines?, origin?, commandId })` creates order and lines in one change with the person's own rights. The same `commandId` twice gives the same order. `origin_key` is unique per company: the same origin and key give the order that exists.
- **Q54.106 Locks.** The registry's member `owner` and the system writes on such tables, and `tenant_fn.work_lock_guard` with its codes, as design 4.3. System writes, the erase path, `restore_swap` and `purge_tenant` are let through, and so is a recompute (`erp.computed_write`, set by the store around its own update only). References as design 4.3 lists them: `cascade` from order to line, `block` for the rest and for the `order` of every later child type; rule 3 of the guard reads `bill_count` and `holding` only, columns of 5400.
- **Q54.107 Internal orders.** Kind `internal` keeps `bill_state = none`; `kind`, `legal_entity`, `unit` and `currency` are fixed as design 4.1 says.
- **Q54.108 Units.** For a customer order the holder is proposed as customer or contact. An internal order may stand on any unit (D23); when the reader may see the holder and it is not `own`, the form says that no cost will reach the unit. `findUnits` finds a unit by identifier; one with `released` is never chosen by itself. A reading typed at start or finish goes to `addUnitReading`, `source` the order, `key` `<order>:in` or `<order>:out`; a lower one is accepted and marked.
- **Q54.109 The module's layer.** `templates/modules/work/module.json` as design 5.1, objects with fixed ids: types, five roles and the one for admins (design 7), the two pages, starting views. The word `work_order`. Section `work` with its schema and its lines for `boats`, `vehicles` and `services` (design 10). The module works in a workspace without `unit`.
- **Q54.110 Settings.** Module `work`: `requireReading` (off), `startBeforeAnswer` (on), `approvalAbove` (none), `selfApproval` (off), `signatureAbove` (none). Later tracks read them. `figures.people` is part 57's (design 5.3). `stops.ts`: `defineModuleStop` for `work` with every key `work.*`, when TBUY6 is in `main`.
- **Q54.111 Job sheet.** A print template of the platform for an order: no prices or costs if the reader has none, a code that opens the order.
- **Q54.116 Followers.** `tenant.work_follow`, `defineOrderFollower`, `wantFollow`, the job `work.follow`, the sweep `work.follow_sweep` and `work.follow.retry` as design 4.4: no lock on the order when wanting, `done` = the value seen, a savepoint, `catchUpDays`, only followers whose feature is on, for whom each acts. The core is `packages/server/src/follow/` of TSAL0 (part 52, 4.4, A54-52-3): this track registers its table there and writes no core of its own in `work/follow.ts`, which holds the registration only. TSAL0 is a need of this track: the step waits for it and never writes a core of its own. With two followers of the tests' own, one of a feature that is off.
- **Q54.117 Forgetting and restoring.** Design 4.5 and 4.6, on one principle: what an erasure emptied is remembered in `tenant.work_erasures` (`keep`; rows `subject`, `member`, `record`), and the same core empties it again inside a swap. `erase(tx, person, also?)` in `packages/server/src/work/erase.ts`: the set (an order always with everything on it now), emptying, own fields and unknown keys, formulas with `{ system: true }`, files, search and index, the version, comments emptied and marked deleted, `redactLater` (A12-54-2; this step makes `tenant.redactions` if it is first). The thin functions for `registerPersonEraser` and `registerMemberEraser` take the shared lock `erp.restore` (else `restore_running`) and refuse `loan_open`, `draft_open`, `too_large`; the swap takes that lock whole. The replay `work.erasures` with its entry in `REPLAY_REQUIRED` and the list in `packages/server-admin/test/restore/guards.test.ts`; the second pass `work.erasures.after`. There is no daily job and nothing special for loans. Later tracks add a few lines each: the core empties these fields of this type. If part 50's `erasers.ts` is not in `main`, this step makes it in part 50's form.
- **Q54.119 The lines of one order.** `work.orders.lines({ id })`, `work.lines.save({ orderId, lines, expectedVersions, commandId })` and the store for one order (`order-store.ts`) as design 7. `own` says whether the ordinary procedures would do, and then the page uses those (offline). At most 100 lines per call; each line's own version is checked.
- **Q54.118 Screens.** Orders, an order, a new order with the panel on other pages, settings (screens 1 to 4). `openWork(ctx, { orgUnitId? })` for part 57: numbers of open, late and done-not-billed orders.

## Questions answered

- **Q54.112 Why not an ordinary choice field for the state?** A workflow, import or app could then finish an order without the check, and cost, stage and reminder would follow. The change still emits `record.updated`, so lists and workflows see it.
- **Q54.113 Can a company add a state of its own?** No. It can rename the eight, and add an ordinary choice field for its own sorting.
- **Q54.114 What happens to an order whose customer is removed?** The reference has `onDelete: block`. Erasing a person empties the person's record and does not remove it.
- **Q54.115 Who creates the types in a workspace that exists already?** TIP8's way of adding a module. Until it is merged S01 to S03 and S06 to S11 use `composeStack(['work'])` or test objects.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK1 (finish) | 0 double effects in 1,000 rounds of 8 callers finishing, editing and deleting the same order | `--only KWRK1` |
| KWRK2 (list, move) | 1,000,000 orders, 5,000,000 lines, one company with 200,000: list page p95 at most 300 ms, `move` p95 at most 200 ms | `--only KWRK2` |
| KWRK3 | 0 marked prices or costs in any raw answer for the worker and planner roles; 0 system columns written by create, update, import or public API | `--only KWRK3` |
| KWRK9 (followers) | killed after each write, run twice, 8 at once, wanted while it runs: the test follower acts once per wish and swallows none; refused half-way: nothing half done | `--only KWRK9` |
| KWRK10 | 0 more requests and queries, at most 1 kB more first-load code on pages without the module; 0 more jobs per saved record | `--only KWRK10` |
| KWRK11 | one company off and on, the stop, back after 200 days, restored while off: 0 of 1,000 waiting followers lost beside 2,000 rows of a feature never on; what is older than `catchUpDays` is stopped, not done | `--only KWRK11` |
| KWRK15 (orders) | 0 marked names, texts or files after erasing 100 customers, also after a restore | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until staff put `work.orders` into a plan and a workspace has the module.

## Independent review

**Fable, high**, because of the new entry in the list of files that may use the system store, and the new roles: can any caller reach a type outside the module; can a system column be written by a person; does an answer or a refusal show a hidden value; can a follower be made to act on an order its caller may not see; can the store for one order show more than that order; locks of lines and orders in the record store.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1 (one more importer: `packages/server/src/work/system.ts`) and 6.2 (the count), with a `CONTRACT` line in `docs/DECISIONS.md`. Reason and limits: design section 20.

## Owns

`packages/server/src/work/{system,ports,orders,order-store,moves,checks,follow,erase,stops}.ts`, `packages/blocks/src/blocks/work/**` (shared later), `packages/api-contract/src/contract/work.ts` (shared later), `packages/records/src/model/typed-tables/work.ts`, `packages/industry-packs/src/{words,sections}/work.ts`, `templates/modules/work/**`, `packages/server-admin/src/restore/work-erasures.ts`, migrations 5400 to 5409 (all new); the member `owner` and the guard codes in `packages/records/src/` (T15D's files, small and named).

## Out of scope

Estimates, billing (TWRK2), planning (TWRK3), time (TWRK8), parts (TWRK4), costs to units (TWRK5), loans (TWRK11).

## Decisions taken by default

- An order that must go is cancelled, not deleted, once anything was booked on it.
- Finishing with lines not ticked is allowed with a warning: people forget ticks.
- At most 500 lines.

## Early starts

S06 is pure and needs nothing. S01 to S03 and S07 to S11 may be built when T15D is in `main` and before TIP2 is. S04, S05, S13, S14a and S14b need TIP8, S12 TIP2, S15 to S18 TIP14 and TUI01. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK1S01 | Tables | 5400, 5401, `typed-tables/work.ts`, factories | typed table entry holds the migration; protection; restore kinds | opus, high | opus, high | Q54.101, Q54.102 |
| TWRK1S02 | Orders and lines in the record store | the member `owner`, `lockWithParents`, `typeOn`, `removeSystemRows`, `erp.computed_write`, `GUARD_CODES` | 8 callers editing lines while others lock the order: 0 deadlocks in 1,000 rounds; a line moved to another order; T15D's own tests unchanged | opus, high | fable, high | Q54.106 |
| TWRK1S03 | The system store | `system.ts` with `lockOrders`, clause 6.1 and 6.2, `CONTRACT` line | the three stores of design 20: each refuses every type outside its list, `invoices` refuses every write; the importer test with the new entry; no answer built from it | opus, high | fable, high | Q54.103 |
| TWRK1S04 | The module's layer | `module.json`, types, roles, views, computed fields, the word | `module-layers`; with and without `unit`; each role against each action; keys clash with no other layer | opus, high | opus, high | Q54.101, Q54.102, Q54.109 |
| TWRK1S05 | The pack section | `sections/work.ts`, lines for three packs | a pack with a feature, state, right, price or address is refused; neutral value | opus, high | opus, high | Q54.109 |
| TWRK1S06 | Moves, pure | `moves.ts`: table of moves, checks | all 64 pairs of states | sonnet, medium | opus, high | Q54.103, Q54.104 |
| TWRK1S07 | Moving and looking | `work.orders.move`, `.summary`, `openWork`, `defineOrderCheck`, events | two callers at once; old version refused; killed after the write; events once | opus, high | opus, high | Q54.103, Q54.104, Q54.118 |
| TWRK1S08 | Guard | 5402 | each refusal of design 4.3 by update, remove, import and public API, readable; a line written while the order closes; totals and a company's own formula recomputed after closing; a company's own field on a closed order and on a billed line refused; a referenced record cannot be deleted, a draft invoice can; an unused order goes with its lines; system path, purge and restore pass | opus, high | opus, high | Q54.106, Q54.107 |
| TWRK1S09 | Opening, settings, stop | `work.orders.open`, module settings, `stops.ts` | same command twice; hidden fields refused; same origin and key twice | opus, high | opus, high | Q54.105, Q54.110 |
| TWRK1S10a | Followers: wanting and doing | 5403, `follow.ts`, job | 8 at once; wanted while it runs, also while it refuses; killed; refused after a partial write; the person is gone; `lock: none` | opus, high | opus, high | Q54.116 |
| TWRK1S10b | Followers: sweep and trying again | sweep, `.retry`, `catchUpDays` | feature off for a day and for 200; restored while off; stopped; 600 rows of a feature that is off; 5,000 waiting; `today` and `accept` where they do not belong | opus, high | opus, high | Q54.116 |
| TWRK1S11 | The lines of one order | `order-store.ts`, `work.orders.lines`, `work.lines.save` | another order's line; order readable but not changeable; type not allowed; hidden price in answer and in refusal; same command twice | opus, high | fable, high | Q54.119 |
| TWRK1S12 | The unit on an order | field `unit`, ports to part 48, holder, readings | no unit; unit of another company; unit not readable; own, other, unknown holder; released identifier; lower reading; the same reading twice | opus, high | opus, high | Q54.108 |
| TWRK1S13 | Job sheet | print template | no price for the worker role; code opens the order | sonnet, medium | opus, high | Q54.111 |
| TWRK1S14a | Forgetting | 5404, `erase.ts`, `emptyComments`, `redactLater`, the lock in `swap.ts`, job `work.erasures.after` | closed order; deleted order; `draft_open`; files and search row gone; lines kept; every record on the list for redaction; comments emptied and deleted, also on lines, and an open edit form refused; a formula that repeats the title, and one over two currencies; an own field removed from the schema; an open form saved afterwards: a conflict; 2,000 orders in one transaction under 30 s; more than the caller's time allows: `too_large`, nothing written; the setting occurs in one file and is empty afterwards: an ordinary write in the same transaction is still refused; the order is still found by its number and by none of the old words; erased twice; two people on one order; no `record.updated`; the second pass: an order and a comment saved while the erasure ran are emptied, one of them changed again before the pass: still emptied; a comment written two minutes later stays; an order emptied for the person, then given to another customer, and the person erased again: what was written on it since stays; a formula calculated by a job; an indexed own field removed from the schema: 0 in the index; a deleted slot with a note; refused `restore_running` while a swap holds the lock, and a swap waits for an erasure that runs | opus, high | fable, high | Q54.117 |
| TWRK1S14b | Forgetting after a restore | `work-erasures.ts`, `guards.test.ts` | through the **real swap** with the admin role: erase, restore to before, look again, with a closed order, one unlinked and one deleted between point and erasure, one linked only after the point and one with an estimate made since; a field tagged `personal` after the point; a point at which the module's types were not in the schema; a formula over two currencies: the restore goes through; a loan that is out again: no name, nothing refused; a save with the version from before the restore: refused; rows of `work_erasures` keep their `at`; every record on the list again; a restore to between the erasure and its second pass: what the pass emptied stays empty; harmless own fields of the restored schema stay; a checklist of an order found only now, also at the second restore to the same point; no new PDF of an erased estimate; `rt_invoice` is `guard`, so no draft comes back; undoing: erased at 10:00, new text at 10:10, restored at 10:20 to 09:00, undone: the text of 10:10 stands; a second restore; the run is refused without the hook | opus, high | fable, high | Q54.117 |
| TWRK1S15 | Screen: orders | screen 1 of design section 16 | component tests of every state; `e2e/work-orders.spec.ts` (new); drag to a column that refuses | opus, high | opus, high | Q54.118 |
| TWRK1S16a | Screen: an order, head and moves | screen 2 of design section 16 | component tests of every state; `e2e/work-order.spec.ts` (new); the frame with `module_panels`, comments, history, files and *What waits*; a move that is refused; a stopped follower is tried again | opus, high | opus, high | Q54.118 |
| TWRK1S16b | Screen: an order, its lines | screen 2 of design section 16 | component tests of every state; `e2e/work-order-lines.spec.ts` (new); the worker sees no price; a lent worker ticks a line; a tick without a connection | opus, high | opus, high | Q54.118, Q54.119 |
| TWRK1S17 | Screen: new order, and panels | screen 3 of design section 16 | component tests of every state; `e2e/work-open.spec.ts` (new); panels absent without the feature or the right | opus, high | opus, high | Q54.108, Q54.118 |
| TWRK1S18 | Screen: settings | screen 4 of design section 16 | component tests of every state; `e2e/work-settings.spec.ts` (new); each setting changes what it says | opus, high | opus, high | Q54.110, Q54.118 |
| TWRK1S19 | Measuring | KWRK1, KWRK2, KWRK3, KWRK9, KWRK10, KWRK11, KWRK15 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK1S20 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK1S21 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S03: the type list of the store `stock` is provisional; TWRK4S05 may correct it, and nothing else, under the same review (design 20).
- S09: a feature that is off or stopped does not stop the ordinary editing of orders and lines (design 6.12; part 48, D2): a test changes a line that way while `work.orders` is off, and the guard holds.
- S10b: `today: true` only on a row that stands at `month_closed`, `accept: true` only at `changed_by_hand`, else `not_applicable`; nothing is written.
- S11: a condition a company itself put on lines stays in force in the store for one order; only the link rule over `order` is replaced.
- S14a: `computeStored`, `maintainIndexMany` and `syncSearchIndexMany` are not exported by `packages/records/src/index.ts` for this use today; this step looks and exports them for system use. The runbook gets: how large a person can be, `restore_running`, the query for orders once linked, and `restore_stage` of a run never carried out.
- S14a: the line in `packages/server-admin/src/restore/swap.ts`, directly after the run's own lock, is the restore's code. **Before building it, tell the chain session**, so that it stands on the board for every chain (part 50's erasers and T12I's own take the same shared lock). Its test goes through the real swap; it is a piece of work of its own within this step, with a reviewer that did not see it and two tests: an eraser that starts during a swap is refused and changes nothing; a swap that starts during an eraser waits and then empties again. The eraser takes its lock before its first row lock.
- S14a: look first whether A12-54-3 (versions never go back in a swap) is in `main`. If so, the core raises a version by 1 everywhere; if not, by 1,048,576 inside a swap, as the fallback of design 4.5.
- S14a: the core needs a mode (erasure, second pass, replay), which the signature `erase(tx, person, also?)` does not show. Decide and write down who calls part 50's eraser for an order at an erasure and at the second pass, and where the second pass takes the ids of files to release from.
- S14a: the runbook's tool sets its transaction limit to 50 seconds and never to none: the minute of design 4.6 rests on it. A second pass that calls the core queues another pass; that ends by itself.
- S14b: a record named in `also` that does not exist in the restored world is no error. The entry `redactions` in `REPLAY_REQUIRED` is TSAL0's, not this track's (part 52, A54-52-3). For a member, write down as of when a slot is "future" in a replay.
- S14b: the runbook gets one line: a record with a row `record` never gets a PDF again, also when an undone restore gave its order back to another customer; staff make a new version.
- S14b: the replay calls part 50's checklist core with `tx` for every order it empties (A50-54-4). If a builder finds that a case needs a further clock, mark or job, stop and tell the chain session: the design is one principle, and a device beside it is a sign that the principle is not understood.
- S10a: `links` writes `done = greatest(done, seen)`; the row of a removed order ends as `done`; which followers a move wants is the list of design 4.4.
- S10b, S19: KWRK9 and KWRK11 write old times into the rows; nothing moves the database's `now()`.
- S16a: `module_panels`, comments, history, files and *What waits* are in this half; S16b has the lines only.
- S19: KWRK2 fills its database with `generate_series`, as `tools/perf/seed.ts` does, and measures as the worker, whose link rule is the slow one.

## Acceptance of the track

1. A company with only `work.orders` and no sales module creates, does and finishes a job without a unit; no opportunity, quote or lead exists afterwards (13.01).
2. An internal job on an own unit is finished; no way to bill it exists (13.02).
3. An order in use cannot be removed by the owner of the company, by import or by the public API (13.03, first half; TWRK2 adds the draft invoice).
4. A worker sees the order and no price or cost.
5. The feature is switched off for a day while orders finish by a running change, and on again: every follower acts once.
6. A mechanic ticks a line while the desk moves the order: both succeed.
7. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5400 to 5404 run; no variable is needed; nothing changes for anybody until `work.orders` is on.
