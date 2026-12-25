# Spec of track TSAL13: customer checks

Part 52 (`docs/design/part-52.md`, sections 3 (D23), 4.4 (`agreements`), 4.5, 4.6, 5.3, 6.2 (won), 6.9 (customer checks), 6.11, 7, 9, 10, 13 (14 to 16), 16 (screen 21)). A company says when a customer must be checked and what waits until somebody has looked: winning the sale, the invoice, the handover. The seller sees only "waits for <reviewer>" or "passed", never that a check was not passed (build report 09.07).

Step ids are `TSAL13S01` and so on; requirement ids `Q52.<n>`. Migrations 5263 to 5267 (5267 is spare). Feature key `sales.checks`, off. Branch `claude/final-build-tsal13`.
Needs: TSAL8 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL0 (designed, 4.4, 4.5): `packages/server/src/follow/` (`wantFollow`, `defineFollower`), the register of erasers, `redactLater`, `@erp/sales`, the frame of `tools/kpi/sales.mjs`.
- TSAL8 (its spec, Q52.809, Q52.815, Q52.818, Q52.821, Q52.823): `askGates(c, { act: 'won' | 'invoice' | 'deliver', saleId, amount? })` → `{ state: 'ok' | 'open', reviewerId? }` in `packages/server/src/sales/gates.ts`, with an empty list that this track fills; a gate that throws counts as `open`. `deliverSale` refuses with `check_open`. `decideSale` does not refuse: it holds the units without an end, writes their prices into `sale_units`, leaves the sale `open` and answers `waits_for_check`; called again while it still waits, with nothing new, it writes nothing. The table `sale_follow`; the settings module `sales`; the layer `templates/modules/sales` with the named actions of the type `sale`.
- TSAL2: a yes accepts the offer and calls `decideSale`; the customer reads "thank you, we will come back to you". `openSaleInChange` of a module with `won` refuses the whole change with `check_open` instead; for a new buyer the module then calls `customerFromBuyerInChange`, `askCheckInChange` and, when it has passed, the sale again. TSAL10: `sales.invoice` asks the gate itself. TSAL5: the need `checks`; `sales.handOver` answers `use_delivery` while `sales.delivery` is on. None of them is needed; whichever comes second runs the other's doors of KSAL15.
- T15K (designed): `checkVatNumber(ctx, { vatNumber, requester?: { legalEntityId }, maxAgeDays? })` → `{ status: 'valid' | 'invalid' | 'unavailable', name, … }`, with its own evidence and daily limit. In `main` today: `packages/server/src/adapters/vies.ts`. Through a port; without T15K a tax number is looked up by hand.
- Outside calls: `defineConnector`, `callConnector` (`packages/server/src/connectors/`), which seal keys and log calls; a call names its `source`, checked in the database and in `tools/checks/connector-call-sources.mjs`; a setting that names a connection registers its use (`connectors/uses.ts`). `defineNotificationKind`, `commitNotify` (`packages/server/src/notifications/`). No outside call runs inside a transaction.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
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

- **Q52.1301 A check.** Migration 5263, `tenant.customer_checks` (**keep**): `tenant_id`, `id uuid`, `type_id uuid`, `record_id uuid` (the company or the person), `sale_id uuid null`, `source_kind text null` and `source_id uuid null` (both or none: who asked besides a sale, such as an online order), `kind text` (`company`, `tax_number`, `credit`, `identity`, `funds`, `licence`), `state text` (`asked`, `running`, `review`, `passed`, `not_passed`), `amount bigint null` and `currency text null` (both or none: up to what it was decided), `valid_until date null`, `result jsonb null` (closed form per kind, at most 8 kB), `evidence_file uuid null`, `reason text null` (at most 2,000), `provider text null`, `external_ref text null`, `asked_by uuid null` (empty: a module), `reviewed_by uuid null`, `decided_at timestamptz null`, `version integer`, `created_at`. Primary key `(tenant_id, id)`; unique `(tenant_id, record_id, kind, coalesce(sale_id, source_id, <zero id>)) where state in ('asked','running','review')`; indexes `(tenant_id, type_id, record_id, kind, created_at desc)`, `(tenant_id, sale_id)` and `(tenant_id, id) where state = 'review'`. No foreign key to a sale. `expired` is read from `valid_until`, never written.
- **Q52.1302 What was done.** Migration 5264, `tenant.customer_check_events` (**keep**): `tenant_id`, `id`, `check_id`, `what` (`asked`, `asked_again`, `sent`, `answered`, `evidence_read`, `decided`, `erased`), `state`, `by uuid null`, `at`. Ids and codes only; our code only adds.
- **Q52.1303 Rules.** Setting `check_rules` (module `sales`): at most 50 of `{ id, kind, stops: ('won' | 'invoice' | 'deliver')[], from?: { amount, currency }, payment?: ('transfer' | 'card' | 'cash' | 'financing' | 'other')[], customer?: 'company' | 'person', classes?: string[], countries?: string[] }`; all conditions given must hold; none given: always. `sales.checks.rules.save({ rules, settings, expectedVersion })` by an admin of the module. A new company has no rule, so nothing is stopped. `checksNeeded(facts, rules)` and `checkCounts(check, facts, today)` are pure, in `packages/sales/src/checks.ts` (new).
- **Q52.1304 Facts, on the safe side.** The amount is what is decided **now**: `askGates` gets `amount` from `decideSale` and `sales.invoice`, the **total with tax of the accepted offer**, services included; for a sale by hand without an offer the sum of the prices, or the typed amount. This track passes it when the follower calls `decideSale` again (Q52.1308). `deliver` reads the same total itself. Never the sale's `amount_with_tax` alone: a follower writes it later. Only without all of these it is `amount_with_tax`. In another currency than the rule's: the day's rate of `convertAmount`. No amount, no rate, no country, or a unit whose class cannot be read: the rule holds. Of several units one is enough. Migration 5265 adds the optional column and field `payment_way` (`transfer`, `card`, `cash`, `financing`, `other`) to the sale; a chosen financing of the accepted offer counts as `financing`; a rule that names ways holds while the field is empty, with the text "say how it will be paid".
- **Q52.1305 Whose check.** `company`, `tax_number`, `credit`: the sale's `customer`, else its `contact`. `identity`, `licence`, `funds`: its `contact`, else its `customer`. The one in `invoice_to` is not checked. A sale to a company of our own needs none.
- **Q52.1306 Which check counts.** The newest decided one of the party and kind: `passed`, `valid_until` empty or not before today in the legal entity's zone, `amount` empty or not below the sale's; `funds` only for the same sale. A later `not_passed` takes an earlier `passed` away. So a new amount or another customer asks the rules again by itself, and nothing is stored that could be forgotten.
- **Q52.1307 The gate.** `registerCheckGate({ key, ask(c, { act, saleId, amount? }) })`; ours is `customer_checks`. It reads under the sale's lock and writes nothing. While the feature is off it answers `ok`. The action `override` of a handover never goes past it. `reviewerId` is the person of the setting `check_contact`, else the first by id who has the action `review` on the sale: **the same person whatever the state is**, so a name that changes tells nothing.
- **Q52.1308 The sale goes on.** The follower `agreements` of `sale_follow` in `packages/server/src/sales/follow-agreements.ts` (made by the first of TSAL4 and this track, the second adds its part). Wanted by every decision about a check, by another customer, amount or way of paying, by new rules and when the feature goes off. A sale **waits** when it is open and has an accepted offer, or units held without an end with a price; with `won_when` `signed` it also needs `signed_on`. Then it calls `decideSale` again with the same units, prices and amount, which asks the gate anew. Two decisions at once: the sale's lock, won once. A sale by hand without units and without an offer keeps no amounts: the seller presses "won" again.
- **Q52.1309 Asking.** `sales.checks.ask({ typeId, recordId, saleId?, kind, number?, seen?: { paper, lastFour, endsOn }, fileId?, commandId })` for who may read the customer and update the sale. Always asked by a person: a check can cost money and touches somebody's private life. With a supplier for kind and country: `asked` and the job; without: `review` at once. `seen` is for `identity` and `licence`: kind of paper, exactly four characters, end date; who saw it and when is written by us.
- **Q52.1310 Asked by another module.** `askCheckInChange(c, { typeId, id, kind, source: { kind, id } })` → `{ checkId, state: 'open' | 'passed' }`, in the caller's change: a check that counts already is answered, else one is made with `source_kind` and `source_id`.
- **Q52.1311 Asking twice tells nothing.** A live check is answered as it is. When the newest one was **not passed**, who has not the action `review` gets the same answer as for a live one, byte by byte, and one event `asked_again` tells the reviewer. A new check after a "not passed" is begun by a reviewer.
- **Q52.1312 Suppliers.** `CheckProvider { key, kinds, countries, costs, ask(call, input, ourKey), find(call, ourKey) }` in `packages/server/src/customers/checks/providers.ts` (new), over `callConnector`; the choice per kind in the setting `check_suppliers` `{ kind, provider, connectionId }`. The stand-in `pretended` answers good, bad, late, lost and double on demand and is refused in production. Migration 5266 adds the call source `module` when it is not there. The page says before the press that a question costs money, and "not connected" with the way by hand.
- **Q52.1313 The job `checks.run`.** `{ checkId }`. `running` and our key (the check's id) are written **before** the call. A second run asks `find` first and never `ask` again; an answer that is not there yet is looked for after 1, 5 and 15 minutes, then each hour up to 72; then `review` with `result.answer` `none`, to be done by hand. An answer becomes `result` and `review`; one that comes after a decision is dropped. Time limit and pause for all as design 8.
- **Q52.1314 Tax number and company.** `tax_number` goes through `checkVatNumber`. *valid*, and the name fits the customer's (compared without case, spaces and legal form): `passed` for 30 days without a person, when the setting `check_auto_pass` names the kind (default: `tax_number`). A name that is missing or another, *invalid*, or a second *unavailable*: `review`. No other kind ever passes by itself.
- **Q52.1315 Deciding.** `sales.checks.decide({ checkId, outcome: 'passed' | 'not_passed', reason, validUntil?, amount?, expectedVersion, commandId })`: the action `review` on the type `sale` (for a check of a sale: on that sale) and reading the customer. `reason` is always required. Preset end: `company` and `credit` 90 days, `tax_number` 30, `identity` and `licence` the paper's end, `funds` none; `credit` and `funds` propose the sale's amount. Deciding again is allowed and is an event of its own. The same change wants `agreements` for the sale, or for the party's open sales (at most 200, by id), and raises `customer.check.decided` `{ checkId, kind, state }`, **for jobs of the platform only**: no workflow and no webhook of a company gets it.
- **Q52.1316 Two pairs of eyes.** Setting `four_eyes`, a list of kinds, default `funds`: who made the sale, is its seller or asked for the check cannot decide it (`four_eyes`), an admin neither.
- **Q52.1317 What a seller gets.** `sales.checks.list({ saleId } | { typeId, recordId } | { queue: 'review', cursor? })` answers per kind `{ kind, stops, state: 'open' | 'passed', asked: boolean, waitsFor, validUntil? }`; `asked` is true for a live check and for one that was not passed. The true state, `result`, `reason`, `provider`, how many checks there were and whether a file exists leave the server only for `review`. The queue needs `review`, 50 a page, by id.
- **Q52.1318 No other way out.** The audit row of a decision names the check and the kind, not the outcome; so do errors, logs, exports, search and the assistant's answers. `sales.check_review` goes to who has `review` on the sale, once a check. `sales.check_passed` goes to the seller; **after "not passed" the seller gets nothing**, and the reviewer sees "the seller is not told".
- **Q52.1331 No trace of a decision.** A decision wakes the follower whatever it was. After "not passed" that run writes nothing on the sale: no row, version, history, event or audit row (TSAL8, Q52.815), and `sales.get` never names the follower `agreements` among what waits, nor its tries. So sale, units, holds and their events are the same as before the decision.
- **Q52.1319 Evidence.** `sales.checks.evidence({ checkId, file?: true })`, action `review`: result, reason, what was seen, events; the file as an address of 60 seconds. **Every call writes an audit row** and an event. Never for the assistant. The file belongs to the check and to no record, so no other file procedure finds it. Setting `keep_identity_copies`, default off: `fileId` for `identity` and `licence` is then refused (`copy_not_allowed`) and the file deleted; switching it on needs a typed reason, which stands in the audit.
- **Q52.1320 For others.** `customerChecksOf(ctx, { typeId, id })` → `{ kind, state: 'open' | 'passed', validUntil? }[]`, one a kind, for a caller who may read the customer (TSAL12 asks `licence`, TSHO5 the rest).
- **Q52.1321 Forgetting and merging.** Eraser `customer_checks`: `result`, `reason`, `external_ref` emptied, the file deleted (`redactLater` of TSAL0 for the file); kind, days and state stay when the sale is kept, else the row goes. If TSAL6 is in `main`: `registerRecordMerger` for the table; else a line in the branch notes for `merge-tables`.
- **Q52.1322 Screens.** Panel on the sale and the customer; list for reviewers; rules, as a section of `/settings/sales` (screen 21).

## Questions answered

- **Q52.1323 A rule is added while sales are open.** It holds from the next act. Won sales stay won; `invoice` and `deliver` ask it.
- **Q52.1324 A check was passed and is taken back after the invoice.** Nothing is undone. The handover asks again.
- **Q52.1325 A draft invoice exists and its check becomes open.** The draft stays and can be posted by who has the right: the gate stands before a draft is made from a sale. Drafts put together (TFIN9) each came through it.
- **Q52.1326 Several small sales to stay below the amount.** Not added up by itself. The reviewer's page lists the customer's other sales of 12 months that the reviewer may read.
- **Q52.1327 A check is not passed and the sale waits.** The unit stays held. The reviewer or the sales leader loses the sale (`sales.lose`); the reviewer's page has the link.
- **Q52.1328 Nobody has `review`.** Rules cannot be saved (`no_reviewer`). The last one leaves later: the module's admins get the notice.
- **Q52.1329 The feature is switched off with checks open.** Nothing is stopped any more, and the rules page says so before. Sales that waited are won by the follower.
- **Q52.1330 A restore.** Checks are not rewound, so a "not passed" is never forgotten and a question never paid twice; `running` asks `find` first. A check whose sale is gone stays with the customer.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL15 | every door to won, invoice and handover with an open check: 0 pass. Doors: yes by link, portal and staff, by hand, last signature, follower, `openSaleInChange`; `sales.invoice`, `auto_invoice`; `sales.handOver`, `sales.delivery.deliver` with and without `override`, `deliverSale` from another module, the unit's page | `--only KSAL15` |
| KSAL4 (ask, run, decide) | stopped after every write: all or nothing at once, whole after the next run; 0 questions asked twice at the supplier | `--only KSAL4` |
| KSAL13 (checks) | 0 marked values after erasing, in rows and files, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

Doors of tracks that are not in `main` yet are run by the later track's measuring step.

## What changes for people using the app

Nothing until `sales.checks` is on and a rule is saved. Then a sale says which checks it needs and for whom it waits; reviewers get a list.

## Independent review

**Fable, high** (permissions). Attack: every way a seller, the customer, the assistant, an export, a notice that does not come, an audit row, a version of the sale, an event, a workflow, a log or the time an answer takes could tell "not passed" from "open"; a door round the gate; an amount that is not the one decided; deciding one's own; a check of another sale or party that counts; a passed check that outlives its amount or day.

## Frozen clauses changed

None: both tables have the ordinary rights of `docs/contracts/tenancy.md` 1.4. If the area gets a `system.ts`, it adds its line to `docs/contracts/permissions.md` 6.1 as design 20 says. If the work needs another clause, record it and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/customers/checks/**`, `packages/sales/src/checks.ts`, `packages/api-contract/src/schemas/customer-checks.ts`, the panel `customer_checks` (`checks` is TIP7's, on `unit`) on the places `sale`, `customer` and `person` (all new), migrations 5263 to 5267, `tenant.customer_checks`, `tenant.customer_check_events`, the column `payment_way`, the named action `review`, the job `checks.run`, the settings `check_rules`, `check_contact`, `check_suppliers`, `check_auto_pass`, `four_eyes`, `keep_identity_copies`, the key `sales.checks`. Shared, a few lines each: `sales/gates.ts`, `sales/follow-agreements.ts`.

## Out of scope

Real suppliers (`docs/HUMAN_TODO.md` 52-3); a check of the risk of a unit (TIP7); limits of credit over all open invoices; reports to an authority about money laundering; adding up sales.

## Decisions taken by default

- `expired` is read, not stored; `amount` and `currency` are added so that a check does not cover a larger sale.
- `source_kind` and `source_id` are added for `askCheckInChange`: an online order is no sale yet.
- A seller who asks again after "not passed" gets the answer of a live check: another answer would tell the outcome.
- `review` is a named action of the type `sale`, also for a check without a sale: the customer's type belongs to a template our code may not name.

## Early starts

S01, S02, S05 and S06 before TSAL8 is in `main`, against facts typed in the test; the port to T15K has a stand-in.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL13S01 | Tables | 5263, 5264, eraser and merger lines | each check; two live ones of a kind; erased with and without a kept sale: rows and file; restored: nothing rewound | opus, high | opus, high | Q52.1301, Q52.1302, Q52.1321 |
| TSAL13S02 | Rules, pure | `checksNeeded`, `checkCounts`, schemas | every condition alone and together; each fact missing; last day; larger amount; later `not_passed`; two currencies | sonnet, medium | opus, high | Q52.1303 to Q52.1306 |
| TSAL13S03 | The gate | `registerCheckGate`, 5265 | each door that is in `main`; a gate that throws; a rule from 100,000: 80,000 of goods and 50,000 of services, and services alone, by yes, by hand and at the invoice; the sale's old amount below it; feature off; `override`; the same reviewer in every state | opus, high | fable, high | Q52.1304, Q52.1307, Q52.1323 to Q52.1325 |
| TSAL13S04 | Asking, looking, rules | `sales.checks.ask`, `.list`, `.rules.save`, `askCheckInChange`, `customerChecksOf`, notices | a seller's answers of `.list` and `.ask` for `review` and `not_passed` equal byte by byte; no notice after "not passed"; audit row without outcome; asked twice; a module's source; no reviewer; 51 rules | opus, high | fable, high | Q52.1303, Q52.1309 to Q52.1311, Q52.1317, Q52.1318, Q52.1320, Q52.1328 |
| TSAL13S05 | Suppliers | providers, stand-in, 5266, `checks.run` | late, lost, double, killed after the call; decided meanwhile; stand-in refused in production; restored while running; a connection in use is not removed unnoticed | opus, high | opus, high | Q52.1312, Q52.1313, Q52.1330 |
| TSAL13S06 | Tax number and company | port to T15K, comparing names | valid with the name, without, with another; invalid; unavailable twice; daily limit reached; done by hand | opus, high | opus, high | Q52.1314 |
| TSAL13S07 | Evidence and deciding | `sales.checks.evidence`, `.decide` | without the action; own sale; decided by two at once; again; copy of a paper refused and gone; audit row at each look; assistant refused; no webhook and no workflow gets the event | opus, high | fable, high | Q52.1315, Q52.1316, Q52.1319, Q52.1326 |
| TSAL13S08 | The sale goes on | the follower `agreements`, part *checks* | two checks, the last one wins the sale; both at once; offer, by hand with units; lost meanwhile; `signed` without a signature; not passed: stays held; rows, versions, history, events and audit of sale, units and holds compared after `not_passed` and after `review`: equal; feature off | opus, high | opus, high | Q52.1308, Q52.1327, Q52.1329, Q52.1331 |
| TSAL13S09 | Screen: checks on a sale and a customer | screen 21 of design section 16, panel | component tests of every state; `e2e/sales-checks.spec.ts` (new); ask, review as another person, won | opus, high | opus, high | Q52.1322 |
| TSAL13S10 | Screen: list for reviewers, and rules | screen 21 of design section 16, the list, and the section on `/settings/sales` | component tests of every state; a rule read back as a sentence; the warning before switching off | opus, high | opus, high | Q52.1322 |
| TSAL13S11 | Measuring | KSAL4, KSAL13, KSAL15 (this track's parts) in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL13S12 | Acceptance and documents | ARCHITECTURE, HOWTO "Add a supplier for customer checks", pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/customers/` | opus, high | opus, high | all |
| TSAL13S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. The boat yard asks for the source of money above 100,000.00: such a sale is not won, invoiced or handed over until a second person has passed it (09.07).
2. The customer says yes by link meanwhile: the boat is kept, the page has no word of a check, and the sale is won when the check passes.
3. The installer checks a tax number: valid with the right name passes by itself; another name waits for a person (09.07).
4. A check that was not passed looks to the seller like one that is still open, on every page and in every notice.
5. A credit check passed up to 200,000.00 does not cover a sale of 300,000.00.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5263 to 5266 run (5266 only if the call source `module` is not there); no variable is needed; nothing changes until `sales.checks` is on.
