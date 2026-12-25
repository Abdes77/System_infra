# Spec of track TSAL14: reports to a register

Part 52 (`docs/design/part-52.md`, sections 4, 4.5, 4.6, 6.9 (registers), 6.11, 7, 9, 11 (`registers`), 16 (screen 22)). After a handover the app proposes the report an official register wants, a person sends it, and one that got lost on the way is never sent twice by itself. Without a supplier the number and the day are written down by hand (build report 09.09).

Step ids are `TSAL14S01` and so on; requirement ids `Q52.<n>`. Migrations 5268 to 5271 (5269 to 5271 are spare). Feature key `sales.register`, off. Branch `claude/final-build-tsal14`.
Needs: TSAL5 and TIP7 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL0 (designed, 4.4, 4.5): the register of erasers, `@erp/sales`, the frame of `tools/kpi/sales.mjs`.
- TSAL5, TSAL8 (their specs): `deliverSale`, the events `sale.delivered` and `sale.undone` `{ saleId, unitIds, on }`, `tenant.sale_units` with `state`, the settings module `sales`, the eraser `sales`, the layer `templates/modules/sales` with the named actions of the type `sale`, the pack section `sales` (`packages/industry-packs/src/sections/sales.ts`), to which this track adds the member `registers`.
- TIP7 (its spec, Q48.701 to Q48.706, designed): `supplier_bindings` with the choice for the branch, then for all branches; `units.suppliers.list`, `.bind`; `supplier_switches`, one supplier off for all; the list of purposes, open by one line. Its `defineUnitSupplier` and its purpose `register` **ask** about a unit; ours tells a register something.
- TIP8 (designed): `packSection(ctx, 'sales', …)` answers the section with the layers applied.
- Outside calls: `defineConnector`, `callConnector` with an idempotency key (`packages/server/src/connectors/`); never inside a transaction. A job gets the store of the person who pressed through a port: `memberAccess` of TPREP4 when it is in `main`, else `accessFor` (`packages/server/src/context.ts`).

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

- **Q52.1401 A report.** Migration 5268, `tenant.register_reports` (**keep**): `tenant_id`, `id uuid`, `register_key text`, `unit_id uuid`, `sale_id uuid`, `kind text` (`new_owner`, `status`, `export`), `state text` (`draft`, `sending`, `sent`, `confirmed`, `refused`, `unclear`, `by_hand`), `on_day date` (the day the change counts), `status_key text null` (only for `status`), `payload_hash text null`, `external_ref text null` (at most 200), `answer jsonb null` (closed: `{ code, day?, number? }`, at most 2 kB), `tries smallint`, `tried_at timestamptz null`, `asked_at timestamptz null` and `found text null` (`there`, `not_there`: what the register said when it was last asked), `sent_at timestamptz null`, `sent_by uuid null`, `created_by uuid null`, `version integer`, `created_at`. Primary key `(tenant_id, id)`; unique `(tenant_id, register_key, unit_id, sale_id, kind, coalesce(status_key, '')) where state <> 'refused'`; indexes `(tenant_id, sale_id)` and `(tenant_id, unit_id)`. No foreign key to sale or unit. The content of the report is never stored, only its hash.
- **Q52.1402 Which registers.** The pack's `registers`: at most 20 of `{ key, name, countries, classes, kinds, facts, statuses?, link? }`. A register fits a unit of a sale when the unit's class is in `classes` and the country of the sale's legal entity in `countries`. No pack names one today; a company adds its own in the setting `registers` (module `sales`), the same form, for reports by hand only. A company's own key begins with `own_`.
- **Q52.1403 Facts.** `facts` is chosen from the closed list `REGISTER_FACTS` in `packages/sales/src/registers.ts` (new): `unit.class`, `unit.identifier.<kind>`, `unit.usage`, `sale.day`, `sale.number`, `buyer.name`, `buyer.address`, `buyer.country`, `buyer.number`, `buyer.kind`, `company.name`, `company.number`. `registerPayload(facts, values)` is pure; its hash is SHA-256 over the canonical JSON. A price or a cost is no fact.
- **Q52.1404 Proposed after a handover.** `sales.register.list({ saleId } | { unitId })` answers the reports, and a proposal for each delivered unit and register that fits and has no live report of kind `new_owner`. A proposal is worked out by reading; nothing is stored and nothing is sent. The job `registers.on_delivered` tells the seller once a sale (`sales.register_due`). A unit sold to a company of our own is proposed too: the owner changes.
- **Q52.1405 Preparing.** `sales.register.prepare({ saleId, unitId, registerKey, kind, onDay?, statusKey?, commandId })`, action `report`: reads the facts with the person's own store, writes the draft with the hash and answers `{ reportId, hash, facts: { key, value }[], missing: { fact, link }[], provider: null | { name, costs } }`. A fact the person may not see is `missing` as `not_visible`. A live report of that kind is answered as it is. `onDay` is preset to the day of the handover and is not in the future (`wrong_day`). Refused: `not_delivered` for `new_owner`, `register_does_not_fit`, `unknown_status`.
- **Q52.1406 Sending.** `sales.register.send({ reportId, expectedHash, expectedVersion, commandId })`, action `report`, always by a person: only a `draft`, nothing missing, a supplier bound to the purpose `register_report`; `expectedHash` is what the person saw. The change writes `sending`, `sent_by` and the job. Refused: `facts_changed`, `facts_missing`, `not_connected`, `supplier_stopped`, `report_not_open`.
- **Q52.1407 The job `registers.send`.** `{ reportId }`. It builds the facts again with the store of `sent_by`; another hash or a lost right: back to `draft` and one notice. It adds 1 to `tries` and writes `tried_at` in a change of its own **before** the call, and sends with the report's id as key. The answer: `confirmed`, `sent` (taken, not decided yet), or `refused` with its code. No answer, an answer it cannot read, or a run that finds `tried_at` newer than the press: `unclear`. **It never sends a second time by itself.**
- **Q52.1408 The job `registers.find`.** For `unclear` and `sent`: asks the register by our reference after 5 and 30 minutes, 2, 12 and 24 hours, then daily for 14 days. Found: the state it says, with `external_ref`. Each time `asked_at` and `found` are written. After the last time one notice.
- **Q52.1409 After "unclear".** A person looks at the register and either writes the number down (`.byHand`), or presses "send again": `sales.register.send` on an `unclear` report, allowed only when `found` is `not_there` and `asked_at` is later than `tried_at`; it uses the same key and says before what a double report can mean. Refused else: `still_unclear`.
- **Q52.1410 By hand.** `sales.register.byHand({ saleId, unitId, registerKey, kind, onDay, number, statusKey?, reportId?, expectedVersion?, commandId })`, action `report`: state `by_hand`, `external_ref` = the number (1 to 200 characters), `on_day`. From nothing, `draft`, `refused` or `unclear`; never over `sending`, `sent` or `confirmed` (`report_not_open`). The page shows the register's address from `link` and the facts to copy.
- **Q52.1411 The adapter.** `RegisterReporter { key, countries, classes, kinds, costs, connector, check(payload), send(call, payload, key), find(call, key) }`, `defineRegisterReporter` in `packages/server/src/registers/reporters.ts` (new); answers are parsed by a strict schema without names. The stand-in `pretended` answers, refuses, loses and doubles on demand and is refused in production. The purpose `register_report` is one line in TIP7's list, so the choice per branch and the stop for one supplier are TIP7's screens and switches.
- **Q52.1412 A sale that is undone.** `sale.undone` changes no report. A `draft` is no longer offered; for one that was sent the panel says "the register still has the buyer: tell it", proposes `status` with the status `back` when the register has it, and the way by hand. One notice.
- **Q52.1413 Rights and traces.** Reading: who may read the unit and the sale. The named action `report` on the type `sale`. The event `register.report.changed` `{ reportId, state }`; the audit row has the register, the kind and the hash; the call's log holds no body; no log and no error holds a fact.
- **Q52.1414 Forgetting.** A line in the eraser `sales`: `answer` of the person's reports is emptied; number, day and state stay. A marked value in KSAL13. The table is not rewound, so nothing is brought back.
- **Q52.1415 Screen.** Register (screen 22), and the section "Registers" on `/settings/sales` for the company's own `registers`.

## Questions answered

- **Q52.1416 Why does the app not send by itself?** The person answers for it to an authority, and a wrong report cannot be called back.
- **Q52.1417 The buyer is corrected after the report.** The panel compares the stored hash with that of today's facts and says "something has changed since the report"; what to do is the person's choice.
- **Q52.1418 Two people send at once.** The row's lock and version: the second gets `report_not_open`.
- **Q52.1419 A sale with three units, or handed over in parts.** One report a unit and register; proposed as each is delivered.
- **Q52.1420 A restore.** A report stays, so nothing is sent twice. One whose sale or unit is gone stands in no panel; the runbook's page for a restore says how staff list them.
- **Q52.1421 The buyer is erased while a draft is open.** The facts are other ones now: `facts_missing` or `facts_changed`, nothing is sent.
- **Q52.1422 The feature is off with a report on its way.** Both jobs are defined with the feature `core`, because the runner drops a job whose feature is off. `registers.find` goes on, so an answer is not lost. `registers.send` with the key off puts a report that was not tried back to `draft`.
- **Q52.1423 The installer.** No units, no panel, no query.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (reports) | 1,000 reports with answers lost, late and doubled and the worker killed after each write: 0 sent twice by themselves, 0 left in `sending` after the next run, each lost one `unclear` until it is found | `--only KSAL4` |
| KSAL13 (`answer`) | 0 marked values after erasing, also after a restore; 0 names in rows, jobs, events and logs | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.register` is on and a register is known. Then the sale and the unit show which report is due, with a way to send it or to write down its number.

## Independent review

**Opus, high** (no money, no new way past a right, no page without a session). Attack: a second sending by a killed job, a second press, a restore or a supplier's timeout; a fact the presser may not see; a person's data in a row, a job, an event, a log or an error; ids of another sale's unit; the stand-in in production.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/registers/**`, `packages/sales/src/registers.ts`, `packages/api-contract/src/schemas/registers.ts`, the panel `register` on the places `sale` and `unit` (all new), migrations 5268 to 5271, `tenant.register_reports`, the named action `report`, the jobs `registers.send`, `registers.find` and `registers.on_delivered`, the notices `sales.register_due` and `sales.register_unclear`, the setting `registers`, the purpose `register_report`, the key `sales.register`. One member in the pack section `sales`.

## Out of scope

Any real register (`docs/HUMAN_TODO.md` 52-4, question C52-2); asking a register about a unit (TIP7); reports to an authority about money; plates and papers; sending without a person.

## Decisions taken by default

- The purpose at TIP7 is `register_report`, a new one: its `register` asks questions, and a company may have one supplier for asking and another for telling.
- The job reads the facts again and compares the hash; so no copy of the buyer's data stands in the row.
- "Send again" after `unclear` is a person's act, and only after the register said that it has nothing; design 6.9 says only that it is never sent again by itself.
- `kinds`, `name`, `statuses` and `link` are added to the pack's `registers`; design 11 has `key`, `countries`, `classes`, `facts`.
- A company can name its own registers for reports by hand, since no pack has one yet.

## Early starts

S01, S02 and S03 (pure half) against stand-ins once TSAL8 and TIP8 are in `main`; S04 needs TIP7.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL14S01 | Table, registers and facts | 5268, eraser line, the pack's member `registers`, setting, `REGISTER_FACTS`, `registerPayload` | each check and the unique index; a register with an unknown fact, class or country refused; the hash does not depend on the order; `answer` emptied | opus, high | opus, high | Q52.1401 to Q52.1403, Q52.1414 |
| TSAL14S02 | Proposing, preparing, by hand | `sales.register.list`, `.prepare`, `.byHand`, `registers.on_delivered` | own company as buyer; delivered in parts; hidden fact; future day; twice with one command; by hand over a sent one; notice once; no unit: no query | opus, high | opus, high | Q52.1404, Q52.1405, Q52.1410, Q52.1413, Q52.1417, Q52.1419, Q52.1423 |
| TSAL14S03 | The adapter | `defineRegisterReporter`, stand-in, the purpose in TIP7's list | each fault on demand; refused in production; an answer with a name in it is cut; stopped for all; none bound | opus, high | opus, high | Q52.1411 |
| TSAL14S04 | Sending | `sales.register.send`, `registers.send` | two at once; facts changed between press and job; presser left; buyer erased; killed before, during and after the call: one arrives; feature off meanwhile; the assistant asks first | opus, high | opus, high | Q52.1406, Q52.1407, Q52.1416, Q52.1418, Q52.1421, Q52.1422 |
| TSAL14S05 | Finding, and what comes later | `registers.find`, "send again", `sale.undone` | found, not found, late; again refused before "not there"; undone before and after; restored in between | opus, high | opus, high | Q52.1408, Q52.1409, Q52.1412, Q52.1420 |
| TSAL14S06 | Screen: register | screen 22 of design section 16, the section on `/settings/sales` | component tests of every state; `e2e/sales-register.spec.ts` (new); by hand on a phone, sent on a desk; a register of one's own made and used | opus, high | opus, high | Q52.1415 |
| TSAL14S07 | Measuring | KSAL4, KSAL13 (this track's parts) in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL14S08 | Acceptance and documents | ARCHITECTURE, HOWTO "Add a register", the runbook's line for a restore, pictures of the screen for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/registers/` | opus, high | opus, high | all |
| TSAL14S09 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | opus, high | all |

## Acceptance of the track

1. A boat is handed over: the sale proposes the report to the register that fits its class and country; nothing is sent before a person presses (09.09).
2. The answer is lost: the report says "unclear", is found by our reference, and arrived once (09.09).
3. Without a supplier the number and the day are written by hand and stand on the sale and the unit (09.09).
4. The company is restored to before the report: it is not sent again.
5. No row, job, event or log of the track holds the buyer's name.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5268 runs; no variable is needed; nothing changes until `sales.register` is on.
