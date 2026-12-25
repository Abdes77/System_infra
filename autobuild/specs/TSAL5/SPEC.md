# Spec of track TSAL5: the handover

Part 52 (`docs/design/part-52.md`, sections 3 (D7, D21 to D23), 4, 4.3 to 4.6, 5.2, 5.3, 6 (its head), 6.2 (handover), 6.8 (signing), 6.9 (handover), 6.11, 6.12, 7, 9, 10, 11, 13 (14), 14, 16 (screen 19)). Before a thing is handed over, the app shows what still stands in the way: money, signatures, checks, papers, the list to tick. One button hands it over, only when nothing that must be done is open, or with a right and a reason. The customer signs a receipt that says what was given (build report 09.08).

Step ids are `TSAL5S01` and so on; requirement ids `Q52.5<nn>`. Migrations 5255 to 5258. Feature key `sales.delivery`, off. Branch `claude/final-build-tsal5`.
Needs: TSAL8, TSAL11 and TPREP1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL8: `deliverSale(c, { saleId, unitIds, on, at, source })` with its gates (`askGates`), `sales.handOver`, `defineSaleEnding`, `sale_units`, the hook of `rt_sale`, `system.ts`, `settings.ts`, the actions `deliver` and `override`, the pack section `sales`, the page `sales`, the eraser `sales`, followers, `agreedTermsOf(tx, saleId)` → `{ sha256, from } | null` (Q52.834). Through it TSAL0: `storeMadeFile`, `redactLater`, `tools/kpi/sales.mjs`.
- TSAL1: `changeHold`, `clashesOf`, `availabilityOf`.
- TSAL11 (designed, design 6.8): `requestSignature(c, { file: { id, sha256 }, signers, source, methods?, language? })` → `{ requestId }`, `cancelSignature(c, { source })`, `registerSignatureSource`, events `signature.completed { source, fileId, sha256, signedFileId? }`, `signature.declined`, `signature.expired`, `signature.cancelled`; the panel of signing.
- TPREP1 (designed, `docs/design/part-50.md` 5.1): `startChecklist(c, TemplateRef & { id?, subject, fillerId?, title? })`, `checklistOf(ctx, id)`, `lockChecklist(c, { id, by })` (refuses `not_complete`), `ensureChecklistTemplate`, the part `ChecklistFill` of `@erp/blocks`; key `checklists.core`.
- Part 48 (designed): `unitForSale` (`arrived`, `on_hold`, `expectedOn`), `addUnitReading`, `unitClass`, the field `usage_measure`.
- Not needed to begin, each behind `packages/server/src/sales/ports.ts`: invoices of a sale (TSAL10), signed agreements (TSAL4), customer checks (TSAL13), `registerCoversForSale(ctx, { saleTypeId, saleId, deliveredOn })` (part 53).
- In `main`: `renderDocumentPdf` (`packages/server/src/print/render.ts`), queue `pdf`, block `packages/blocks/src/blocks/calendar/`, mock-up `autobuild/designs/vanyre/mockups/BlockCalendar.dc.html`.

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

- **Q52.501 Table.** `5255_sale_delivery.sql`: `tenant.rt_sale_delivery`, record type `sale_delivery`, restore `restore`, `rows: 'system'`, `mapAll`, entry in `typed-tables/sales.ts`. Read `via` the sale.

| Columns | Field type |
| --- | --- |
| `sale` (required, `onDelete: block`); `units` (optional, at most 50) | reference to `sale`; multiReference to `unit` |
| `planned_at`; `place`; `person`; `note` | dateTime; text, 300; text, 200: who receives it; longText, 2,000 |
| `handled_by` | user who hands over |
| `state` | choice `planned`, `ready`, `done`, `cancelled` |
| `checklist_run_id` | uuid as text: the checklist of part 50 |
| `readings` | jsonb, `{ [unitId]: string }`, a decimal number each |
| `items` | jsonb, at most 60 of `{ key, text?, count, given }`: keys, papers, things |
| `receipt_file`; `receipt_state` | attachment, one; choice `none`, `making`, `made`, `asked`, `signed`, `declined`, `failed` |
| `override_reason`, `override_by`, `overridden` | text, 500; user; jsonb: keys of needs that were passed over |
| `delivered_on`, `done_at` | date, dateTime |

  Indexes `(tenant_id, sale, id)`, `(tenant_id, state, planned_at, id)`, `(tenant_id, handled_by, state, planned_at)`, all `where deleted_at is null`.
- **Q52.502 Guard.** `5256_sale_delivery_guard.sql`: of a `done` or `cancelled` row nothing changes but `receipt_file`, `receipt_state`; nothing is deleted. `erp_migrator` and the eraser (`erp.sales_erase`) pass.
- **Q52.503 Forgetting.** The eraser `sales` empties `person` and `note` of every handover of the person's sales, and of a cancelled one also `place`, the texts of `items` and its unsigned receipt. The rest of a handover that is done is kept with its sale; a signed receipt is TSAL11's.
- **Q52.504 The register of needs.** `registerDeliveryNeed({ key, on, mayOverride?, start?, check(ctx, { saleId, unitIds, deliveryId }) })` in `packages/server/src/sales/needs.ts` (new), one per key. `on` is a feature key; off: the need is absent. `check` answers `{ state: 'ok' | 'open' | 'refused', text: { key, params? }, link? }`, reads and writes nothing, and runs as the system (`text` and `link` hold no amount and no customer's name). `start` is `must` or `may`, the value until somebody sets it. A `refused` need is never passed over, whatever `mayOverride` says. A check that throws or takes longer than 2 seconds is `open` with "could not be checked". At most 30 needs.
- **Q52.505 Must or may.** Setting `delivery_needs` of the module `sales`: per key `must`, `may` or `off`; not set: the pack's `deliveryNeeds`, else `start`. `checks` and `unit_here` are always `must`. `needsFor(ctx, …)` gives the needs in a fixed order with their weight; it is the only place that decides what is in the way: an `open` or `refused` need that is `must`.
- **Q52.506 Our needs.**

| Key | `on` | `ok` when | Start | May be passed over |
| --- | --- | --- | --- | --- |
| `unit_here` | `sales.delivery` | every unit has arrived; else `open` with the day it is expected | must | never |
| `checks` | `sales.checks` | TSAL13 says every check that the rules ask for handing over is passed; else always `open` with "waits for <reviewer>", also when one was not passed: only a reviewer learns that, on TSAL13's panel | must | never |
| `paid` | `sales.invoicing` | each line stands on a posted invoice and none has an open amount; or the setting `delivery_on_credit` is on (off by default; its text in Q52.519) | must | yes |
| `signed` | `agreements.signing` | at least one agreement of the sale is signed **for the terms agreed**, and none for these terms waits for a signature. It counts only when its `agreement_subjects` row for the sale has the `terms_hash` that `agreedTermsOf` gives, never compared with an offer directly; signed for other terms, or nothing agreed: `open`, shown as "signed for other terms" | must | yes |
| `no_other_use` | `units.availability` | no live use of another source now, a `job` included; a rental, loan or visit that is out with somebody else is `refused` | must | an `open` one |
| `checklist` | `checklists.core` | the checklist of this handover is complete, or the pack and the setting name none | may | yes |
| `papers` | `sales.delivery` | each paper that the pack's `papers` names for the unit's class is ticked in `items` | may | yes |

- **Q52.507 `sales.delivery.needs({ saleId, unitIds?, deliveryId? })`**, read of the sale: needs with state, weight, text, link (only for who may open it), whether this caller may pass over them, and what the page needs to begin: units still to hand over, papers and readings asked for.
- **Q52.508 Planning.** `sales.delivery.plan({ saleId, deliveryId?, expectedVersion?, unitIds?, plannedAt, place?, person?, note?, handledBy?, items?, readings?, cancel?, commandId })`, action `deliver`: a won sale (`sale_not_won`); units are its rows `sold` (`unknown_unit`), none in another open handover (`already_planned`); without `unitIds` all that are left; a sale without units has one handover without. The first call starts the checklist of the setting `delivery_checklist`, else of the pack's `deliveryChecklist`, on the sale with the id kept in the row. It does not write the sale's `planned_delivery`, on which the holds begin: when the day of the handover is earlier, the answer says so and the page offers `sales.reserveChange` (TSAL8), which refuses a day that meets a rental. `handled_by` gets one notice (`sales.delivery_planned`) when it is new, moved or cancelled, not for their own act. `cancel: true` ends it, its receipt and its signing.
- **Q52.509 Handing over.** `sales.delivery.deliver({ deliveryId, expectedVersion, on, readings, items, overrideReason?, commandId })`, action `deliver`. In one change and this order: lock sale and handover; needs anew; `lockChecklist` when the checklist is complete; then `deliverSale` for all its units in one call (with its gates) with the handover as source; `addUnitReading` for each with key `<delivery>:<unit>`; state `done`, `delivered_on`, `done_at`; follower `others`. Refused: `needs_open` with the list, `reading_missing` for a class with a measure, `already_done`, and what `deliverSale` refuses (`in_use`, `being_called_off`, `check_open`). After `deliverSale` has the units' locks, `no_other_use` is asked once more.
- **Q52.510 Passing over.** With the action `override` and a reason of at least 5 characters, needs that may be passed over do not refuse, and a reading may be missing. Kept: reason, person, keys; an audit row of its own; the page says "handed over in spite of …". Nothing passes over `checks`, `unit_here`, a hold of part 48, or a unit that is out.
- **Q52.511 One door.** While `sales.delivery` is on, `sales.handOver` refuses with `use_delivery`. `deliverSale` keeps its gates for every caller, so a check that is open stops each way.
- **Q52.512 The receipt.** `sales.delivery.receipt({ deliveryId, expectedVersion, method: 'link' | 'screen' | 'paper' | 'none', signer?, language?, commandId })`: the print template `sales_receipt` of the module (sale, units with identifier, day, readings, things given, who hands over and who receives; never a price, a cost or a need). It writes `making`; the job `sales.delivery_receipt` (queue `pdf`) makes the file once and stores it with `storeMadeFile`, whose `claim` writes `receipt_file` and state `made`, and asks TSAL11 with `requestSignature` for every method but `none` (`asked`). No file: `failed`, with "try again".
- **Q52.513 What is on the receipt is fixed.** Before the handover it moves the row to `ready`. A later change of units, readings or items takes it back to `planned`, cancels the signing and drops the file. `deliver` with other readings or items than the receipt's refuses with `receipt_differs`.
- **Q52.514 Signed first, or after.** `signature.completed` with our source writes `signed`; `declined` and `expired` write `declined`; `cancelled` writes `made` while the row says `asked`. Setting `delivery_receipt_first` (off): `deliver` then refuses with `receipt_unsigned`, which `override` passes over. Off: the receipt may be made and signed after the handover, from the facts of that day. While `signatures.core` is off the setting does not count, and only `none` is offered: the paper is printed.
- **Q52.531 The receipt as a source.** `sale_delivery` is registered with `registerSignatureSource` of TSAL11: `read` = reading the sale, `manage` = the action `deliver` on the sale, the title from the catalog with the sale's number, `owner` = `handled_by`, else who asked; `exists` is false for a cancelled one. And with `registerPapersSource` of TSAL4, so that the receipt stands among the papers of the sale and its units: the later of TSAL4 and this track does it. A receipt has no signer of the party `company`.
- **Q52.515 In parts.** A sale of three units can have three handovers. The sale's `delivered_on` comes with the last unit (TSAL8).
- **Q52.516 The sale ends.** `defineSaleEnding` with the key `delivery`: a sale that is undone cancels its open handovers.
- **Q52.517 What follows.** The kind `others.covers`, registered with `defineOther({ key, run, after? })` in `packages/server/src/sales/others.ts` (made by this track or TSAL9, whichever is first; each part is a kind of its own in `sale_follow`, with its own `done` and tries): `run` reads the sale, `after` (TSAL0, Q52.006) calls `registerCoversForSale` without a lock of ours when `cover.core` is on. The call may be repeated.
- **Q52.518 Pack.** The section `sales` gets `deliveryNeeds` (key to `must`, `may`, `off`), `deliveryChecklist` (key of a checklist template) and `papers` (by class: `{ key, label }`, at most 30). Neutral: none.
- **Q52.519 Screen.** Handover (screen 19): the panel `handover` on the place `sale` (order 40), a full page on the phone, and the tab "Handovers" of the page `sales` with days (`BlockCalendar`), own and branch. The settings of this track stand on `/settings/sales`. Beside `delivery_on_credit` stands: "A lender usually pays only after the handover. With this off, every sale that a lender pays needs somebody who may pass over a need, with a reason. Switch it on when you hand over before the money is there." The need `paid` says the same in one line when the sale's offer has a financing.

## Questions answered

- **Q52.520 The need was `ok` when the page was opened and is open now?** The list in the refusal is the new one; the page shows it and keeps what was typed.
- **Q52.521 Two people press "done"?** The sale's lock lets one through; the other gets `already_done` with who and when.
- **Q52.522 The unit is still in the workshop?** `no_other_use` is `open` because of the job. The job is finished, or somebody with `override` hands over; the job keeps its hold.
- **Q52.523 A reading lower than the last?** It is accepted and marked, as part 48 does.
- **Q52.524 The customer declines the receipt?** The handover stands if it is done; the sale shows "receipt declined". A new receipt can be made.
- **Q52.525 The seller has no right to read invoices?** They see "payment is open" without an amount and without a link.
- **Q52.526 An invoice is credited after the handover?** Nothing here changes; calling off is TSAL10's.
- **Q52.527 The key goes off with handovers planned?** Pages and procedures are gone, the rows stay, and `sales.handOver` works again without needs, but with the gates. A signed receipt that arrives meanwhile is still written.
- **Q52.528 A company of our own buys?** The same needs but `paid` and `signed`, which are absent then.
- **Q52.529 `on` is not today?** From the day the sale was won to today; `wrong_day` is `deliverSale`'s.
- **Q52.530 A restore between receipt and handover?** The handover goes back with the sale; the signed receipt is kept by TSAL11 and listed for staff (design 4.6).

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (handover) | plan, receipt, hand over and the follower stopped after each write: all or nothing; one receipt, one request for a signature, one reading a unit | `--only KSAL4` |
| KSAL13 (handover) | 0 marked names and notes of all handovers, places and receipts of cancelled ones, of an erased person, also after a restore | `--only KSAL13` |
| KSAL15 (handover) | with an open check: 0 of all doors hand over: `sales.delivery.deliver` with and without `override`, `sales.handOver` with the key on and off, `deliverSale` from another module, `units.move`, `units.setHolder` | `--only KSAL15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.delivery` is on. Then the button "handed over" of a sale opens the handover with what is still open.

## Independent review

**Fable, high**, because this gate protects money and a customer check: every door of KSAL15; what `override` reaches; a need that throws, is slow or belongs to a feature that is off; an amount, a name or the result of a check in a text, a state, an error or a link; ids of another sale's units, checklist or file. **Opus, high** for the receipt: other facts than those signed, two files, a signature that arrives late.

## Frozen clauses changed

None: the system store used is TSAL8's `sales/system.ts`. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/sales/{needs,needs-own,delivery,receipt,others}.ts` (`others.ts` with TSAL9), `packages/api-contract/src/contract/sales-delivery.ts` and `src/schemas/sales-delivery.ts`, `packages/blocks/src/blocks/sales/handover/**`, the print template `sales_receipt` in `templates/modules/sales/objects/` (all new); the type `sale_delivery`; migrations 5255 to 5258 (5257 and 5258 stay free); the key `sales.delivery`. Shared lines in TSAL8's `typed-tables/sales.ts`, `ports.ts`, `settings.ts`, `erase.ts`, `sections/sales.ts`, `rules/sales.ts` and in `/settings/sales`.

## Out of scope

The checks themselves (TSAL13), signing (TSAL11), covers (part 53), taking a payment, reports to a register (TSAL14), the return of a unit after a sale is called off (TSAL10), handing over a rental (part 55).

## Decisions taken by default

- `person` is who receives the thing (design 4.5 empties it); who hands over is `handled_by`; `note` is a column.
- The units of a handover stand on it, and there is a reading for each: `units` and `readings` in the place of one `usage_amount`.
- `ready` means: the receipt is made and what it says is fixed.
- A check of a need also gets the units and the handover, because a sale can be handed over in parts.
- Making a receipt that is sent to a customer asks first: class "always" for the assistant.
- Cancelling is a member of `.plan`, not a procedure of its own.
- "Paid" without an invoice is open: money on account counts when it is set off on a posted invoice.

## Early starts

S01 to S05 can be built once TSAL8 is on its branch with TSAL8S10, against stand-ins of TPREP1, TSAL10, TSAL4 and TSAL13. S06 and S07 need TSAL11's names. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL5S01 | Table, guard, eraser | 5255, 5256, registry entry, manifest, factory, eraser lines | registry equals migration; a done row changed; protection; restore and purge pass; an erased person with a done, a planned and a cancelled handover; the setting `erp.sales_erase` is empty afterwards | opus, high | opus, high | Q52.501 to Q52.503, Q52.530 |
| TSAL5S02 | The register of needs | `needs.ts`, setting, pack members | must, may, off; pack against setting; `checks` set to may stays must; one throws, one is slow; its feature is off; the 31st | opus, high | opus, high | Q52.504, Q52.505, Q52.518 |
| TSAL5S03 | Our seven needs | `needs-own.ts`, ports with stand-ins, `.needs` | every state of each; no invoice, part paid, credit allowed; signed for the agreed terms, for an older version, for a sale won by its units, still good after a later offer was written down and after a part was undone; job, rental, loan; a class without papers; a reader without invoices sees no amount; company of our own | opus, high | fable, high | Q52.506, Q52.507, Q52.522, Q52.525, Q52.528 |
| TSAL5S04 | Planning | `delivery.ts`, `.plan`, notices, checklist, `defineSaleEnding` | two plans for one unit; a day before the sale's delivery day; in parts; cancelled; same command twice; the sale undone | opus, high | opus, high | Q52.508, Q52.515, Q52.516 |
| TSAL5S05 | Handing over | `.deliver`, override, `use_delivery` | two at once; a need that opens in between; override with and without the right; override on a check and on a unit that has not come; no reading, a lower one; the third of three; every door of KSAL15 with a pretended gate | opus, high | fable, high | Q52.509 to Q52.511, Q52.520, Q52.521, Q52.523, Q52.527, Q52.529 |
| TSAL5S06 | The receipt | `receipt.ts`, template, job | no price on it; both directions of text; the job twice and killed; changed after it was made; other readings at the handover | opus, high | opus, high | Q52.512, Q52.513 |
| TSAL5S07 | The receipt is signed | connection to TSAL11, `delivery_receipt_first` | link, screen, paper, none; signed twice; declined; expired; late, after a cancel; cancelled in the panel of signing; who may remind, cancel and read, and who not; signing off | opus, high | opus, high | Q52.512, Q52.514, Q52.524, Q52.531 |
| TSAL5S08 | What follows | `others.ts`, part `covers` | supplier down; repeated; killed between the two changes; part 53 not there; no lock on the sale during the call; a credit afterwards changes nothing here | opus, high | opus, high | Q52.517, Q52.526 |
| TSAL5S09 | Screen: handover | screen 19 of design section 16, settings | component tests of every state; `e2e/sales-handover.spec.ts` (new): an open need, list ticked, signed on the screen, done, on a phone; not arrived; gone past with a reason; the text beside `delivery_on_credit` | opus, high | opus, high | Q52.505, Q52.519, Q52.520 |
| TSAL5S10 | Measuring | KSAL4, KSAL13, KSAL15 in `tools/kpi/sales.mjs`; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL5S11 | Acceptance and documents | ARCHITECTURE, HOWTO "Add a need of a handover", pictures of the screen for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/delivery.test.ts` (new) | opus, high | opus, high | all |
| TSAL5S12 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. A sold unit with an open invoice cannot be handed over; the list names payment, papers and the checklist with what is missing (09.08).
2. After payment, with keys and papers ticked, it is handed over: the customer holds the unit, the reading stands on it, the covers of the sale are registered once (09.08).
3. The customer signs the receipt on the screen; it names what was given, and the signed file cannot be changed (09.08).
4. Somebody with `override` hands over with papers missing and gives a reason; with a check in review or a unit that has not come nobody can.
5. Of a sale of three units two are handed over today and one next week; the sale is delivered with the third.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5255 and 5256 run; no variable is needed; nothing changes until `sales.delivery` is on.
