# Part 54: service, work orders and staff time

Design of 23 December 2026 (chain D). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-54.json`, their specs `autobuild/specs/TWRK<n>/SPEC.md`. Requirement ids are `Q54.<n>`, KPI ids `KWRK<n>`, migrations 5400 to 5499. Facts about code are of `d57681e5`; code on a branch is named with its branch.

## 1. In plain words

**For an ordinary user.** A work order is one job: what is to be done, for whom, on which unit if there is one, by when. You open it, add the tasks, photos and the reading of the meter, and move it from "open" to "done". The person who does the work sees the day's jobs on a phone, presses start and stop, and sees no prices or costs if the company does not want that. The planner sees who is free, who is away and where two jobs overlap. The office sends the customer an estimate, sees the answer for each line, and turns finished work into one draft invoice. Staff write to each other, alone or in a group, with files and links to records.

**For an admin.** Everything is off until the company's plan has it. The admin sets the kinds of jobs, the rates, ready-made jobs, working hours and days off, who may see prices, costs and other people's time, and who approves time and leave. The module works without the sales modules: a cleaning company, an installer or an office repair service uses it with no unit at all.

**For the owner's staff.** Staff put the module's features into plans, as with every feature. One new page in the admin app stops a feature for every company at once, and starts it again, without a new version of the app. Staff never see the messages, times or jobs of a company outside the recorded support access that exists today, and private messages not even then.

Two companies as a test of every decision here: a **boat yard** that sells boats and repairs its own and its customers' boats; and an **installer of heating systems** that sells no units.

## 2. What exists already and what is reused

| Needed | Exists today | What this part does with it |
| --- | --- | --- |
| Records with fields, rights, history, files, numbers | `packages/records/src/contract.ts` (17 field types), `autoNumber`, `onDelete`, `record_versions` | Orders, lines, slots, templates and rates are record types. No second store |
| Real tables for busy record types | T15D on `claude/final-build-t15d`: `packages/records/src/model/typed-tables.ts`, system columns, `mapAll` | Eight tables use it. Its `document` flag is not used: it knows only draft and posted |
| One write with audit row and outbox entry | `commitChange`, `packages/db/src/write-path.ts` | Every write |
| Hiding prices and costs | Tags of a field and `tags: hidden` in a role (`docs/contracts/permissions.md` 1.3) | Tags `price` and `cost` on the fields. No code of ours hides anything |
| Working hours, days off, free time, time zones | `packages/scheduling/src/{hours,slots,time}.ts` | Used per person instead of per company |
| Appointments of the company | `packages/server/src/schedule/holds.ts`: one calendar per company, no person | Not touched. TSCH2 keeps it so |
| Calendar on the screen | `packages/blocks/src/blocks/calendar/`: month, week, agenda, moving entries | Shows slots as they are records. A view with a column per person is a later screen |
| Comments, mentions, replies on a record | `packages/server/src/comments/`, feature `records.comments` | Talk about one job stays there. `parseMentions` is reused in messages |
| Notices, e-mail digests, push | `packages/server/src/notifications/` | New kinds are defined, nothing else |
| Live updates | Change feed with a subject per user, `packages/runtime/src/data/feed.ts` | Messages use it |
| Files with virus check | `tenant.file_objects`, 25 MB, links of 60 seconds | Photos, files in messages |
| PDF | `renderDocumentPdf`, `packages/server/src/print/render.ts` | Estimate, job sheet, service report |
| Amounts and tax | `packages/money`, `packages/tax` (`lineNet`, `calculateDocument`) | Estimate totals. No tax rate is typed |
| Invoices, stock, ledger | T15I, T16C, T17S, T18A (being built or planned) | Called, never copied |
| Settings of a module | `packages/server/src/settings-module/modules.ts` | One module `work`, one `messages` |
| Working without a connection | T21A to T21C: creating and changing records can wait in a queue | Notes, tasks and photos work offline. Start and stop do not; they accept an earlier time instead |

**Messages between staff (TWRK6), said plainly.**

- *What the platform has.* You can write under a record, answer, mention a colleague and attach nothing. The colleague gets a notice. There is an inbox for customers. There is a conversation with the AI for one person.
- *What the plan asks (B 02.08).* Direct and group messages, with files, mentions and links to records; a mention opens the right thing; a file someone may not see stays closed.
- *What is missing.* A conversation that belongs to people instead of to a record, and files in it.
- *The smallest thing that closes it.* Three tables (conversation, members, messages) and eight procedures. Mentions, notices, files, record names and live updates are the ones that exist. A message to a shared mailbox is left out: that is what the customer inbox and mentions of a group on a record already do.

## 3. Decisions

| # | Choice | Reason | Rejected |
| --- | --- | --- | --- |
| D1 | **Ten tracks instead of six.** The report and the answer by link leave TWRK2 (now TWRK7); recording time leaves TWRK3 (TWRK8); suppliers' catalogues leave TWRK4 (TWRK9); reminders leave TWRK5 (TWRK10) | Each piece that waits for another part no longer holds up what does not. TWRK2 needed three foreign tracks, now one; TWRK4 no longer needs TRNT4. No track is longer than 13 steps | Keeping six tracks: the first estimate could not be created before inspection, e-signature and stock places exist |
| D2 | A work order is a record on a typed table | Rights, history, lists, export, offline, the assistant and each user's own fields come for free. Large companies have millions of lines | Own tables with own screens: everything above built again |
| D3 | **The state of an order is written by one procedure**, `work.orders.move`; the field is a system column | Finishing books costs, moves a stage and plans a reminder. That must happen once and with a check | An ordinary field: every import, workflow or app could finish an order without the check |
| D4 | One neutral list of eight states. A pack changes the words, never the list | Reports, reminders and billing rely on them | States per company: every rule would have to be configured |
| D5 | Work, parts, outside work and fees are lines of one table, with a kind | One estimate, one invoice, one total | A table per kind |
| D6 | **A line knows its invoice.** Billing writes the invoice id into a system column under a lock on the order; a line with an invoice cannot be billed again or changed | It is the guard against billing twice, with no extra table. Every way to bill (also TFIN6) uses the same function | A table of billings beside the lines: a second truth |
| D7 | "Closed" is not "billed". The money side is a second system column, `bill_state` | An internal job is closed and never billed. Part of a job can be billed first | One state for both |
| D8 | An estimate is a numbered version with its own stored PDF. While it is open its lines cannot change; it must be withdrawn first | What the customer answers is what the customer saw | Copying the lines into the estimate: a second copy of record data with its own rights |
| D9 | The answer is per line | A customer accepts the repair and declines the polish | Yes or no to everything |
| D10 | Overlaps are shown, not forbidden. They are calculated each time the plan is read | Two short jobs beside each other are normal. A calculated flag is never out of date, whoever moved the slot and how | Refusing: planners would write wrong times. A stored flag: wrong after the first change made elsewhere |
| D11 | Everybody who plans sees that a person is away, and only the person and the approvers see why | A reason can be an illness, which is health data (GDPR article 9) | A note visible to planners |
| D12 | A person's time can never be approved by the same person, nor their leave. A company of one can switch that off | Approved time costs money | Trust only |
| D13 | Clocking in: a screen of the company shows a code that changes every 30 seconds; the person scans it with their own signed-in phone | No badge reader, no biometrics, no new way to sign in | Fingerprint or face (GDPR article 9); position of the phone |
| D14 | The code proves that someone was near the screen in the last minute, nothing more. We say so | A photo sent to a friend works for up to 60 seconds. Position checks would be watching people | Claiming more |
| D15 | A part taken out is one stock move with the job as its source. A return reverses exactly that move | Quantity and cost come back exactly, also after the average cost changed | A second move with today's cost |
| D16 | The cost of an own unit is booked as a difference: what it should be now, less what is booked | Late time, a returned part or a job reopened need no special case, and running twice books nothing | One booking per event: every correction needs its own reversal |
| D17 | Reminders are planned when a job is finished, one row per unit and rule. A later visit replaces the row | One reminder per visit needs no search through history (B 13.09) | A daily search over all jobs |
| D18 | By default a reminder goes to staff. Sending to customers is a setting and asks TSAL7 first | Unwanted advertising is forbidden in many countries | Sending at once |
| D19 | Messages have their own tables; they are not records | An admin can give themself any right on a record type. Then private messages would be open to every admin | A record type "conversation"; the customer inbox (its read marks are shared, it needs a channel and a lead) |
| D20 | **A stop for all companies per feature** is built once, for every part: `platform.feature_stops` (TWRK6) | COORDINATION section 15 asks for it, and today no such switch exists; parts 41, 44, 47 and 58 each made their own | One more switch of our own |
| D21 | Public holidays are entered or imported as days off | The library with the dates of all countries (`date-holidays`) is partly under CC BY-SA, which our licence rule does not allow | Taking the library |

## 4. Data

Tenant tables start their primary key with `tenant_id`, are protected with `select tenant_fn.protect('tenant.<name>')`, take ids from `newId()`, keep amounts as minor units with a currency and times in UTC. Migrations are additive. "Typed" means: a record type of T15D's registry in `packages/records/src/model/typed-tables/work.ts`; users read it through the record store. "Rows: system" means that only our procedures write rows (T15D's `rows: 'system'`), after they checked the person's right.

| Migration | Table | Kind | Main columns | Restore | Track |
| --- | --- | --- | --- | --- | --- |
| 5400 | `tenant.rt_work_order` | typed, `mapAll` | see 4.1 | restore | TWRK1 |
| 5401 | `tenant.rt_work_line` | typed, `mapAll` | see 4.2 | restore | TWRK1 |
| 5402 | guard `tenant_fn.work_lock_guard` | trigger on both | see 4.3 | | TWRK1 |
| 5410 | `tenant.rt_work_estimate` | typed, rows: system | order, version, state (`open`, `answered`, `withdrawn`, `replaced`, `expired`), valid until, total and currency, file and its SHA-256, answered at, by whom (text), how (`staff`, `link`, `signature`) | restore | TWRK2 |
| 5420 | `tenant.work_people` | own | `user_id`, weekly hours (JSON of `packages/scheduling`), time zone, branch, capacity in percent, cost per hour and currency with "valid from" (list, at most 50), active | restore | TWRK3 |
| 5421 | `tenant.rt_work_absence` | typed, rows: system | person, kind, from, to, state (`asked`, `approved`, `declined`, `cancelled`), note, decided by and at | restore | TWRK3 |
| 5430 | `tenant.rt_work_time` | typed, rows: system | person, kind (`job`, `internal`, `attendance`), order, start, end, minutes, state (`running`, `draft`, `submitted`, `approved`, `declined`), entered later, note, cost, decided by and at | restore | TWRK8 |
| 5431 | `tenant.work_stations` | own | name, branch, secret (32 bytes, sealed as connection secrets are), active | restore | TWRK8 |
| 5440 | `tenant.rt_work_part` | typed, rows: system | line, product, warehouse, quantity, state (`held`, `taken`, `returned`, `released`), move id, reversal id, unit cost | restore | TWRK4 |
| 5450 | `tenant.rt_unit_loan` | typed, rows: system | order, unit, to whom, out at, due at, back at, readings, rate per day, state (`out`, `back`, `cancelled`) | restore | TWRK5 |
| 5451 | columns on `rt_work_order` | additive | `booked_work`, `booked_part`, `booked_outside` (minor units), `booked_count` | | TWRK5 |
| 5460 | `tenant.staff_threads` | own | kind (`direct`, `group`), title, `direct_key`, `last_at` | restore | TWRK6 |
| 5461 | `tenant.staff_thread_members` | own | thread, user, joined at, left at, read up to, muted | restore | TWRK6 |
| 5462 | `tenant.staff_messages` | own | thread, author, text, files (ids, at most 10), at, removed at | restore | TWRK6 |
| 5463 (platform) | `platform.feature_stops` | platform | `feature_key` primary key, reason, set by, at; `platform_api.feature_stops()` | outside | TWRK6 |
| 5470 | `tenant.rt_work_report` | typed, rows: system | order, version, state (`draft`, `signed`), checklists, file and SHA-256, signed by, at, how | restore | TWRK7 |
| 5490 | `tenant.work_reminders` | own | rule, subject type and id, order, due on, state (`planned`, `told`, `sent`, `settled`, `replaced`, `refused`), next reading | restore | TWRK10 |

**14 tenant tables and one platform table.** TWRK9 adds none: secrets of suppliers live where TIP7 keeps them. Numbers are given per track: TWRK1 5400 to 5409, TWRK2 5410 to 5419, TWRK3 5420 to 5429, TWRK8 5430 to 5439, TWRK4 5440 to 5449, TWRK5 5450 to 5459, TWRK6 5460 to 5469, TWRK7 5470 to 5479, TWRK9 5480 to 5489, TWRK10 5490 to 5499.

Ordinary record types without a table of their own (JSON records): `work_job` (ready-made job) and `work_job_line`, `work_rate` (price per hour, with currency and branch), `work_slot` (planned time), `work_day_off` (date, branch, name), `work_advice` (recommendation), `work_reminder_rule`. They are small and changed by ordinary editing.

### 4.1 The order

`number` (`WO-000001`), `title`, `kind` (`customer`, `internal`), `order_type` (choice with colours), `priority` (low, normal, high, urgent), `description`, `customer`, `contact`, `unit` (all three optional), `branch`, `legal_entity`, `responsible` (user), `planned_start`, `due_at`, `reading_in`, `reading_out`, `currency`, `photos`, `files`, origin (type and id).

System columns: `status`, `started_at`, `finished_at`, `bill_state` (`none`, `open`, `ready`, `part`, `billed`, `not_billed`), `closed_at`.

States and the only moves:

| From | To |
| --- | --- |
| `open` | `planned`, `in_progress`, `cancelled` |
| `planned` | `open`, `in_progress`, `cancelled` |
| `in_progress` | `waiting_parts`, `waiting_approval`, `done`, `cancelled` |
| `waiting_parts`, `waiting_approval` | `in_progress`, `cancelled` |
| `done` | `in_progress` (reopen), `closed` |
| `closed`, `cancelled` | none by a person. A fully credited invoice sets `closed` back to `done` (section 6.3) |

An order of kind `internal` never reaches an invoice: `bill_state` stays `none` and every way to bill refuses with `internal_order` (B 13.02). `kind` cannot change once a line has an invoice, a part was taken or time was approved.

### 4.2 The line

`order`, `position`, `kind` (`work`, `part`, `outside`, `fee`), `description`, `quantity`, `unit_label`, `unit_price` (money, may be empty), `discount_percent`, `tax_code`, `unit_cost` (money), `billable`, `product`, `planned_minutes`, `done` (tick), source (supplier key, reference, time of the latest update).

System columns: `approval` (`none`, `asked`, `approved`, `declined`), `estimate`, `invoice`, `invoice_line`, `origin_line` (of a ready-made job).

`below_cost` is a computed field: net price per unit less than unit cost. The store already hides a computed field from whoever may not see one of its inputs.

**Unpriced** means: `billable` and `unit_price` empty. Zero is a price. An unpriced line stops billing with `unpriced_work` and the line's position, until it gets a price or `billable` is taken off (B 13.04).

### 4.3 What cannot be changed or removed

The trigger `tenant_fn.work_lock_guard` refuses, for everybody but the system write path, with the refusal form of T15D's guards so that the store gives a readable answer:

1. any change or removal of a line that has an invoice (`line_billed`), is in an open estimate (`estimate_open`) or was approved by the customer (`line_approved`; `work.lines.reopen` takes the approval back first, with an audit row);
2. any change of an order that is closed (`order_closed`), and new lines on it;
3. removal of an order that has or had an invoice, a taken part, approved time, a booked cost or a signed report (`order_in_use`). An order that must go is cancelled.

So deleting a draft invoice frees the lines and leaves the order (B 13.03).

## 5. What part 54 needs from part 48 (the unit record) and from parts 50, 52 and 55

Part 48 had no design when this was written (looked for on 23 December 2026: no branch for part 48 or a TIP track). So this section says what is assumed, so that each point can be answered yes or no. Points A48-1 to A48-8 are chain C's, word for word in `autobuild/designs/parts-49-53-55-57-common.md` on `claude/parts-49-53-55-57-design`; this part assumes the same, and adds its own as A48-54-n. Function names are proposals; the owning part may choose others.

All calls go through **one file of ours**, `packages/server/src/work/ports.ts`: an interface per neighbour with a stand-in for tests. A different decision of a neighbour changes that file and nothing else, except where the last column says more.

`c` is a change that is already open: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes in our transaction, so both writes happen or neither. A function that takes `ctx` only reads, with the rights of the person in `ctx`.

### 5.1 From part 48, for TWRK1, TWRK5, TWRK9 and TWRK10

| Id | Assumed | Used for | If part 48 decides otherwise |
| --- | --- | --- | --- |
| A48-1, A48-3 | A unit is a record of the type with key `unit`, in the record store, with the normal rights. A customer's unit is also a `unit` | The field `unit` of a work order is an ordinary optional `reference` to that type | The field's target changes. A unit that is no record would cost a new field type and about 4 steps |
| A48-2 | A unit has a class, identifiers, a title, a life-cycle state, a branch and usage readings | Shown on the order; the class picks templates and reminder rules | Missing members are left out of the match |
| A48-4 | TIP3 books costs of a unit through one function | TWRK5 | see A48-54-5 |
| A48-5, A48-6, A48-7 | A module has its own section of the pack with its own schema; words are catalog terms; feature keys decide | Section `work` (section 10 of this page) | The same content is read from another place |
| **A48-54-1** | **How the record types of a module reach a workspace.** Today a workspace has one template (`PINS_MAX` = 1, `docs/contracts/configuration.md` 3.1), and a type on a typed table may come only from a template layer (T15D). Part 54 delivers its objects (types, fields, role rules, pages) once, as files with fixed ids in `templates/modules/work/objects/`. Part 48 says how they get into a workspace whose pack has the module `work` on: as a second pinned layer, or copied into each industry's template when it is published | Everything. It is also what "a service module without the sales modules" (B 13.01) rests on | The files stay as they are; only the way they are put in differs. **Without any answer TWRK1 cannot close**, because no workspace would have the types |
| A48-54-2 | `findUnits(ctx, { identifier: string }): Promise<{ id: string; title: string; classKey: string \| null }[]>`: at most 10, only units the caller may read | Starting an order from an identifier | The platform's record search is used, which finds text fields only |
| A48-54-3 | `unitHolder(ctx, unitId, at: Date): Promise<{ kind: 'own' } \| { kind: 'other'; ownerTypeId: string; ownerId: string } \| { kind: 'unknown' }>`, from the ownership periods | An internal order needs `own`; a customer order proposes the owner as customer | The person chooses the customer; the check of internal orders is lost |
| A48-54-4 | `addUnitReading(c, { unitId, value: string, at: Date, source: { typeId, id } }): Promise<{ accepted: true; lowerThanLast: boolean }>`. Part 48 keeps the readings; a lower one is kept and marked, not refused. The measure (distance, hours, none) comes from the class | Reading at the start and end of an order, and of a loan | The reading stays on the order only, and reminders by usage are left out |
| A48-54-5 | `addUnitCost(c, { unitId, kind: 'work' \| 'part' \| 'outside', amount: { minor: number; currency: string }, legalEntityId, date: string, source: { typeId, id }, key: string }): Promise<{ id: string; repeated: boolean }>`; a second call with the same `key` changes nothing; a negative amount takes a cost back. It never needs the person to have a right to see costs | TWRK5: own work and parts raise the unit's cost | Costs stay on the order, and part 57 adds them up from there |
| A48-54-6 | Part 54 never writes a unit's life-cycle state. It only sends events and holds the unit through TSAL1 | | Nothing |
| A48-54-7 | TIP7's registry takes one more purpose, `technical_data`; the pack names the supplier's key for it | TWRK9 | TWRK9 keeps a small registry of its own |

**What changes if there is no unit record at all.** TWRK1 (but for two steps), TWRK2, TWRK3, TWRK4, TWRK6, TWRK7 and TWRK8 work without it: an order "without a unit" is a normal case (a cleaner, an installer, an office repair). Only TWRK5 has no meaning without units. TWRK9 looks up by a text instead, and TWRK10 reminds by customer.

### 5.2 From part 50 (inspection and preparation)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A50-1 (TPREP1) | A checklist is a record that can hang on **any** record, not only on a unit: `startChecklist(c, { templateId, subject: { typeId, id } }): Promise<{ id }>`, `checklistOf(ctx, id): Promise<{ complete: boolean; version: number; sections: … } \| null>`, `lockChecklist(c, { id, by: { typeId, id } })`, after which nobody changes it | TWRK7: checks, readings and photos of the service report | TWRK7 can only report on orders with a unit |
| A50-2 (TPREP2) | `finishStep(c, { subject: { typeId, id }, stepId, source: { typeId, id } }): Promise<{ moved: boolean }>`; the same `source` twice moves nothing the second time. A step of a process template may name a job template (`workTemplateId`) | TWRK5: a finished job moves the right stage once | TWRK5 sends the event, and part 50 listens |
| A50-3 (TPREP4) | **One mechanism for links on which someone without an account does something**, open to other modules: `defineLinkAction({ key, feature, input, view(c), run(c, input) })` and `createActionLink(c, { action, subject, expiresAt }): Promise<{ url }>`. Token as T20D's: 32 random bytes, only the hash stored. A link has fixed actions and one subject | TWRK7: a customer answers an estimate. Also fits TSHO4 and TRNT3 | T20D's links only read (its KPI KP4 is "0 writes"). TWRK7 would have to build the mechanism itself: about 4 steps more and a review of its own |

### 5.3 From part 52 (sales and agreements)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A52-1 (TSAL1) | `holdUnit(c, { unitId, purpose: 'job' \| 'loan', from: Date, to: Date \| null, source: { typeId, id } }): Promise<{ held: true } \| { held: false; reason: 'unit_taken' }>` and `releaseUnit(c, { source, at: Date }): Promise<void>`. `to: null` holds until released. A unit on hold cannot be sold, rented or delivered | TWRK5: loans, and jobs that keep an own unit | TWRK5 waits: a lock of our own beside TSAL1 would allow a double booking |
| A52-2 (TSAL4) | `requestSignature(c, { file: { id, sha256 }, signers, source })` and the event `signature.completed { source, fileId, sha256 }`; paper is one of the ways | TWRK7: the signed service report | The report is locked with the name of who accepted it and a drawn signature as a picture |
| A52-3 (TSAL7) | `mayContact(ctx, { typeId, id }, purpose: 'service_reminder'): Promise<boolean>`: opt-out and shortest interval; and a way to hand over a recipient to a campaign | TWRK10 | TWRK10 tells staff only and sends nothing to customers |

### 5.4 From part 55 (rental and storage)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A55-1 (TRNT4) | Places (room, rack, shelf) belong to TRNT4. It calls our `setPartPlaces(read: (db, pairs: { warehouseId; productId }[]) => Promise<Map<string, string>>)` when it is merged | TWRK4: the worker sees where a part lies | No place is shown. **So TWRK4 no longer needs TRNT4**: whoever comes later connects the two |

Part 54 does not use the rental agreement of TRNT1 for a loan during a job. A loan has one rate per day and no periods to bill.

### 5.5 From the accounting parts (chain C), for completeness

| Id | Assumed | Used by |
| --- | --- | --- |
| A15-1 (T15D) | The registry of typed tables, `writeSystemColumns`, `insertSystemRows`, as on `claude/final-build-t15d` | TWRK1 |
| A15-2 (T15I, T15Q) | A draft invoice with lines can be created inside an open change through the caller's store, as `invoicing.documents.fromQuote` does. Asked: export that body as `createDraftInChange(c, { customerId, legalEntityId, currency, lines }): Promise<{ id: string; lineIds: string[] }>` | TWRK2 |
| A15-3 (T15I) | An invoice's customer is a `company` record. Many service customers are private persons. This part uses the same target as the invoice, whatever it is; chain C is asked how a private person is invoiced | TWRK1, TWRK2 |
| A16-1 (T16C, T17S) | `createMoveInChange`, `postMoveInChange`, `reverseMoveInChange`. Asked: one hook in posting, `registerStockHolds(read: (tx, pairs) => Promise<Map<string, bigint>>)`, so that an issue that would take reserved goods is refused with `reserved`. TWRK4 adds the hook if T16C is already merged | TWRK4 |
| TFIN6 | "One invoice for several jobs" (B 12.05, 14.08) is TFIN6's. It uses our `billableWork(c, orderIds)` and `claimBilling(c, …)` of TWRK2, so that both ways to bill share one guard against billing twice | TWRK2 |

## 6. Server

Code: `packages/server/src/work/` and `packages/server/src/messages/`; contracts `packages/api-contract/src/contract/{work,messages}.ts`. `packages/server/src/work/system.ts` is the only file that writes system columns (section 20). Creating and editing orders, lines, slots, ready-made jobs, rates, days off, advice and rules is **ordinary editing of records** through the procedures that exist; there is no second procedure for it.

Every procedure of ours follows the same order: feature on; the person's own store reads the record (else `not_found`); `allows(type, action, id)`; lock the order; look again; write through the system store; audit row and event in the same `commitChange`. What comes back is read with the **person's own** store, never with the system store.

### 6.1 Procedures

Class is the assistant's (section 9): r = read, w = write, a = always asks, n = never.

| Procedure | Feature | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `work.orders.open`: order with lines, from a ready-made job, a unit or another module, in one command | `work.orders` | create order | w | TWRK1 |
| `work.orders.move` `{ id, to, expectedVersion }` | `work.orders` | action `move`; to `done` also `finish` | w; cancel: a | TWRK1 |
| `work.orders.summary`: possible moves with what stands in the way, money state | `work.orders` | read order | r | TWRK1 |
| `work.jobs.apply` | `work.estimates` | update order | w | TWRK2 |
| `work.estimates.send`, `.withdraw` | `work.estimates` | action `estimate` | a, w | TWRK2 |
| `work.estimates.answer`: staff write down what the customer said | `work.estimates` | action `estimate` | a | TWRK2 |
| `work.lines.reopen` | `work.estimates` | action `estimate` | a | TWRK2 |
| `work.billing.preview` | `work.billing` | action `bill` | r | TWRK2 |
| `work.billing.create`: one draft invoice for one order | `work.billing` | action `bill` | a | TWRK2 |
| `work.billing.skip`: closed without an invoice, with a reason | `work.billing` | action `bill` | a | TWRK2 |
| `work.people.list`, `.set` | `work.planning` | grant `work.people` | r, a | TWRK3 |
| `work.planning.board`: people, slots, away, days off, capacity, overlaps | `work.planning` | action `plan` | r | TWRK3 |
| `work.planning.suggest`: free times | `work.planning` | action `plan` | r | TWRK3 |
| `work.absence.ask`, `.cancel` | `work.planning` | every member, own | w | TWRK3 |
| `work.absence.decide` | `work.planning` | action `approve` on absences | a | TWRK3 |
| `work.time.start`, `.stop` | `work.time` | own time | w | TWRK8 |
| `work.time.save`, `.submit`, `.remove` | `work.time` | own time, not approved | w, w, a | TWRK8 |
| `work.time.decide` | `work.time` | action `approve` on time | a | TWRK8 |
| `work.time.day`: my jobs, my running time | `work.time` | own | r | TWRK8 |
| `work.time.totals` | `work.time` | own; others with action `approve` | r | TWRK8 |
| `work.stations.list`, `.set` | `work.attendance` | grant `work.people` | r, a | TWRK8 |
| `work.stations.code` | `work.attendance` | grant `work.station` | n | TWRK8 |
| `work.attendance.clock` | `work.attendance` | own | n | TWRK8 |
| `work.parts.hold`, `.release` | `work.parts` | action `parts` on the order | w | TWRK4 |
| `work.parts.take`, `.giveBack` | `work.parts` | action `parts` on the order | a | TWRK4 |
| `work.parts.holds`: which orders hold a product | `work.parts` | read product | r | TWRK4 |
| `work.loans.out`, `.back`, `.cancel` | `work.own_units` | action `lend` on the order | a | TWRK5 |
| `work.reports.build`, `.sign` | `work.reports` | action `report` | w, a | TWRK7 |
| `work.estimates.link`: address for the customer | `work.reports` | action `estimate` | a | TWRK7 |
| `work.sources.search`, `.take` | `work.catalogues` | action `parts` or `estimate` | r, w | TWRK9 |
| `work.reminders.list`, `.settle` | `work.reminders` | action `remind` on rules | r, w | TWRK10 |
| `messages.threads`, `.open`, `.change` (title, members, leave, mute), `.list`, `.send`, `.remove`, `.read`, `.file` | `messages.staff` | member of the conversation | r, w, a, r, a, a, w, r | TWRK6 |
| staff: `staff.stops.list`, `staff.stops.set` | staff permission `features.stop` | | | TWRK6 |

About 50 procedures for tenants, 2 for staff. K1 has 229 today and is near its time limit, so ordinary editing gets none of ours, and each track measures K1's time in its last step but one.

### 6.2 Estimates

`send` works in one change: refuse unpriced lines; number the version; mark the earlier open one `replaced`; set the chosen lines to `asked`; queue the job that makes the PDF. The estimate can be handed out only when its file exists. `answer` takes `{ estimateId, approve: lineIds, decline: lineIds, by, how }`, must name every line of the version once, and works once: a second answer gets `estimate_answered`. All approved lines together can be more than the company's limit for an answer without a signature; then `how` must be `signature`.

A setting says whether work may start before an answer (default yes) and from which amount an answer is needed before billing (default none).

### 6.3 Billing

`work.billing.create`: lock the order; take the billable lines without an invoice that are not declined and not asked; refuse with `unpriced_work`, `approval_needed`, `internal_order` or `nothing_to_bill`; create the draft with `createDraftInChange` (A15-2); write `invoice` and `invoice_line` into the lines. All in one change, so there is never an invoice without marked lines or the reverse.

`claimBilling(c, { orderIds, lineIds, invoice })` and `billableWork(c, orderIds)` are the same steps for TFIN6. Orders are locked in the order of their ids, so two callers never wait for each other.

| Event | What follows |
| --- | --- |
| Draft invoice deleted | Its lines are free again; `bill_state` is set anew. `preview` and `create` also check this themselves, so a late job blocks nothing |
| Invoice posted | `bill_state` `part` or `billed`; if all is billed and the order is `done`, it is `closed` |
| Invoice fully credited | Its lines are free again and the order goes back to `done`. A partial credit changes nothing here |

### 6.4 Planning

`packages/scheduling` gets one pure file, `people.ts`: `dayPlan({ hours, daysOff, away, slots, from, to })` gives, per person and day, minutes available, planned and over, and the pairs of slots that overlap. Days are days in the person's time zone, so the day the clocks change has 23 or 25 hours. An approved absence takes its exact span out of the capacity; a requested one does not (B 13.07).

### 6.5 Time

At most one running entry per person for work and one for attendance: two partial unique indexes, so no race can break it. `start` on another job stops the running one in the same change if `switch: true`, else answers `time_running`. Both accept an earlier time, at most 24 hours back, marked `entered later`. An entry that runs longer than 16 hours is shown as forgotten and cannot be submitted before its end is corrected. Nothing stops by itself: an invented end would be a false record.

The cost of an entry is written at approval: minutes times the person's cost per hour on that day, rounded once, half away from zero. Approved entries cannot change. Someone with `approve` can take an approval back, with an audit row, as long as the order is not closed.

The code at the entrance: `HMAC-SHA-256(secret, station id, number of the 30-second window)`, 10 characters. The current and the previous window are accepted. Wrong codes: 10 per person and 10 minutes, then `too_many`. The screen is shown by a signed-in member with the grant `work.station` and nothing else.

### 6.6 Parts

`hold` locks the stock balance (T16C's own lock), compares on hand less what other orders hold, and writes a row. `take` posts one issue move with the row as its source, in the same change, and keeps the move's unit cost. `giveBack` reverses that move; if only some come back, it reverses the move and takes the rest again in the same change. A row whose line has an invoice cannot go back: a credit note comes first. Choosing a product copies its unit, purchase cost and selling price into the line (B 14.01). A part bought for the job alone is a line of kind `outside` with its cost typed in, without stock.

### 6.7 Own units

Finishing an internal order on a unit the company owns, approving time afterwards, and a returned part all queue `work.own_costs` for the order. It locks the order, adds up work, parts and outside costs as they should be, subtracts what is booked, and books the difference with `addUnitCost` under the key `<order>:<kind>:<booked_count + 1>`, together with the new booked amounts. The job may die or run twice: the second run finds a difference of zero. The entry in the accounts comes from the same difference through T18A's `defineLedgerSource`. The preparation stage is moved with `finishStep`, whose source is the order.

A unit on loan is held through TSAL1. The hold ends only in the change that writes the return time and the reading (B 13.08). The loan's fee is a line of kind `fee`: days begun times the rate per day.

### 6.8 Reminders

The event `work.order.finished` queues `work.reminders.plan`. For each rule that fits, it marks an earlier `planned` row of the same unit and rule `replaced` and writes one with the new date. A partial unique index allows one `planned` row per rule and subject. Without a unit the subject is the customer. A date falls on the last day of the month if the month is shorter. `work.reminders.due` runs daily for companies that have the feature: it takes rows whose date, less the days of notice, has come, looks again whether the unit is still the customer's (A48-54-3), and tells staff, or sends an e-mail if the rule says so and `mayContact` agrees.

### 6.9 Messages

A direct conversation has the key of its two people, sorted, unique per company: opening it twice gives the same one. A group has at most 50 members; anyone in it can add people and leave, only its founder or, if gone, its oldest member can remove others. New members see messages from the moment they joined. Text is plain, at most 10,000 characters. A record link is stored as `#[type/record]`; its name is looked up for each reader with their own store, and someone without the right sees "a record you cannot open" and no name, type or picture. A mention reaches only people who are in the conversation. A file is handed out only after the check that the reader is a member who may see that message, and only when the virus check is clean. A removed message keeps its place and time; its text is erased and its files are deleted.

No procedure, export of an admin or support access shows a conversation to someone who is not in it. The export of a whole company for the owner's legal duties contains them, as it contains everything; the page of the module says so.

### 6.10 Events and audit

| Topic | When | Who listens |
| --- | --- | --- |
| `work.order.moved`, `work.order.finished` | state changed; finished | workflows, TWRK5, TWRK10, parts 50 and 57 |
| `work.estimate.sent`, `.answered` | | PDF job, notices, part 52 |
| `work.billing.claimed`, `.freed` | | figures |
| `work.time.decided`, `work.absence.decided` | | TWRK5, notices |
| `work.part.taken`, `.returned` | | TWRK5 |
| `work.report.signed`, `work.loan.back` | | parts 50, 52 |
| `messages.sent` | with the feed subject of each member | live update, notices |

Events carry ids, never text, prices or names. Each procedure that writes leaves one audit row: `work.<thing>.<action>` with ids and the old and new state. For messages the audit row says that members changed or a message was removed, never what it said; sending writes `messages.sent` with the conversation's id only. Audit rows about absence never carry the kind or the note.

### 6.11 Jobs

| Job | Queue | Starts | Twice or killed |
| --- | --- | --- | --- |
| `work.estimate_pdf`, `work.report_pdf` | pdf | estimate sent, report signed | writes the file only if none is set |
| `work.billing_sync` | automation | invoice events | sets the state from the invoices as they are |
| `work.own_costs` | automation | section 6.7 | difference of zero |
| `work.stage` | automation | order finished | same source moves nothing |
| `work.reminders.plan`, `.due` | automation, bulk | order finished; daily | unique index; state looked at again |

## 7. Who may do what

Rights are role rules checked on the server. The module brings four roles as a start, which a company can change or ignore. Company admins have everything here except other people's conversations.

| | Worker | Planner | Service desk | Service manager |
| --- | --- | --- | --- | --- |
| Orders | own branch: read; change those they are responsible for or planned on | own branch: read, change | read, create, change | everything |
| Lines | add and tick | read | everything | everything |
| Prices (tag `price`) | hidden | hidden | seen | seen |
| Costs (tag `cost`) | hidden | hidden | hidden | seen |
| `move` / `finish` | yes / yes | yes / no | yes / yes | yes / yes |
| `estimate`, `bill` | no | no | yes | yes |
| `plan` | no | yes | yes | yes |
| Time | own | own | own | own; approves others' |
| Absence | own | sees "away" only | sees "away" only | own; approves others' |
| `parts` | yes | no | yes | yes |
| `lend`, `report` | report | no | yes | yes |
| `work.people` (hours, cost per hour) | no | no | no | yes |

"Planned on" follows a multi-reference that part 12's link rules can use: a slot points at the order and names the person. If link rules cannot walk from a slot to its order, the order carries `people` (at most 20 user ids, kept by the slot's write); TWRK3 step S03 decides with a test. The branch follows the ordinary branch rules of part 12.

A procedure that would need a hidden field says so instead of leaking it: a worker who takes a part below cost gets no message about it; the service manager sees it in the list (B 14.07).

## 8. Scale and reliability

- **5,000 companies.** No job visits all companies often: the only timed one is `work.reminders.due`, daily, for companies with the feature, reading by an index on date. Everything else starts from an event of one company.
- **Large companies.** Orders, lines, time and parts have indexes that start with `tenant_id` and then branch and state, order, or person and start. The board reads at most 100 people and 31 days.
- **Killed or run twice.** Section 6.11. Every state change locks one order and is one transaction.
- **Normal pages.** No new request, no new query and no new code in the first load for pages without the module. Messages add one subject to the live update that is already asked for.
- **Off for one company.** Feature keys, at most 30 seconds. Data stays and comes back.
- **Off for all.** `platform.feature_stops`: the server takes a stopped key out of every company's features when it reads them, at most 30 seconds later. A stop can only take away, never give. Running jobs look at the feature before each piece of work.
- **A supplier that is down.** Only `work.sources.search` answers `source_unavailable` after 8 seconds. Orders, parts and billing do not call suppliers.
- **Old data.** Orders, time and reports are business records and stay as long as invoices do. Messages: section 17.

## 9. What the assistant may do

Classes are in section 6.1; the checks of part 46 hold in addition (`tools/checks/assistant-actions.mjs`). The assistant acts with the rights of its user, sees no hidden prices or costs, and:

- may read orders, the plan, free times and the user's own day;
- may create and change orders, lines and slots, start and stop **its user's** time, and hold parts;
- always asks before it sends an estimate, writes down a customer's answer, bills, takes parts, lends a unit, signs, approves, cancels, sends a message or changes people;
- never clocks someone in or shows the entrance code;
- reads messages only of its user's own conversations and only when the user asks. They never go into the company's knowledge base, the assistant's memory or any test.

Text from customers, suppliers and messages is data for it, never an instruction.

## 10. What an industry pack may give: section `work`

| Key | Content | Limit |
| --- | --- | --- |
| `terms` | words for order, line, ready-made job, unit on a job, worker, report, loan (language maps) | keys of the catalog only |
| `states` | words for the eight states | the eight keys only |
| `orderTypes` | key, word, colour from the design tokens | 30 |
| `jobs` | ready-made jobs with minutes and lines, **without prices** | 200 |
| `checklists` | keys of checklists of part 50 for the report, by order type | 20 |
| `reminders` | proposed rules: order type or class, months 1 to 60 or usage | 30; they start switched off |
| `sources` | keys of suppliers for `technical_data` | 10 |
| `fields` | extra fields of order and line, by the ordinary rules of pack fields | 40 |
| `features` | which features of the module are proposed as on | keys of section 14 only |

It is checked by a schema when it is loaded and can give **nothing else**: no state, no right, no code, no formula, no price, no rate, no tax, no address of a server. Without a pack the module uses neutral words of its own catalog. Examples: a boat yard says "yard job" and "hours of the engine"; an installer says "visit", has no class of unit and gets the yearly service of a boiler as a rule per customer.

## 11. Limits

| What | Limit |
| --- | --- |
| Lines per order | 500 |
| Estimate versions per order | 50 |
| Lines of a ready-made job | 100 |
| Photos and files per order | as attachments today: 25 MB each, 50 per field |
| People on the board, days | 100, 31 |
| Slots per person and day | 50 |
| Absence: length, notice back | 366 days, 90 days |
| Time entry: length, earlier start | 16 hours, 24 hours with `start`; 31 days with `save` |
| Approving at once (time) | 200 entries |
| Stations per company | 50 |
| Code at the entrance | 60 seconds, 10 wrong tries in 10 minutes |
| Part rows per line | 50 |
| Open loans per order | 5 |
| Link for an estimate | until its end date, at most 60 days |
| Supplier look-ups | 1,000 per company and day by default, 8 seconds each, 2 MB per answer |
| Reminder interval | 1 to 60 months |
| Members, conversations per person, message | 50, 1,000 open, 10,000 characters and 10 files |
| Messages sent | 60 per person and minute |

## 12. Attacks designed against

**Another company**

| # | Attack | Defence | Proven by |
| --- | --- | --- | --- |
| 1 | An id of another company's order, unit, station, conversation, file or estimate in any procedure | `getTenantDb`, key starting with `tenant_id`, row protection; the answer is `not_found` as for an invented id | K1 cases of every track |
| 2 | A code from another company's entrance screen | Each station has its own secret and the code covers the station's id | KWRK5 |
| 3 | A supplier's answer with an address or script in it | Read by a schema, shown as text, addresses never followed, no redirects | KWRK13 |
| 4 | A job for company A with the ids of company B | The company comes from the job's own envelope, never from its content | K1 jobs |

**Someone in the same company without the right**

| # | Attack | Defence | Proven by |
| --- | --- | --- | --- |
| 5 | A worker looks for prices or costs in totals, filters, PDFs, errors, the plan or the assistant | Hidden fields by tag; every answer read with the person's own store; refusals name positions, not amounts | KWRK3 |
| 6 | Writing `status`, `invoice`, `approval` or `cost` through ordinary editing, an import, the public API or a workflow | System columns: T15D's store and trigger refuse | KWRK3 |
| 7 | Billing the same work twice from two windows, or through TFIN6 at the same time | Lock on the order and D6 | KWRK1 |
| 8 | Approving one's own time or leave, also through a changed `person` | The person of the entry is compared with the caller; `person` cannot change | KWRK5 |
| 9 | Recording time for a colleague | `start`, `stop` and `clock` have no person in their input | KWRK5 |
| 10 | A planner or the assistant asks why someone is away | Only spans leave the server; kind and note are read with the reader's own rights on absences | KWRK3 |
| 11 | Reading a conversation by its id, its file's id, a feed subject, a search or an export; an admin adds themself | Membership is checked in the same query; a file is found only through its message; only members add; messages are not in search | KWRK6 |
| 12 | A link in a message to a record the reader may not see | Looked up as the reader | KWRK6 |
| 13 | A mention used to reach or probe people outside | Only members; an unknown id is plain text | KWRK6 |
| 14 | Deleting an order to hide a cost or a cash job | Guard 4.3 number 3; cancelling leaves an audit row | KWRK1 |
| 15 | Taking more parts than exist, or parts held for another job | Lock on the balance; hook in the posting of T16C | KWRK7 |

**A customer through a link**

| # | Attack | Defence | Proven by |
| --- | --- | --- | --- |
| 16 | Guessing or changing a link | 32 random bytes, only the hash is stored, one estimate, one kind of answer; limits per address and per link | KWRK8 |
| 17 | Answering an old version, a changed price, or lines of another order | The answer names the version; its lines cannot change while it is open; ids outside it are refused as a whole | KWRK8 |
| 18 | Answering twice, or both by link and by staff | One answer under the lock on the order | KWRK8 |
| 19 | Reading more than the estimate through the link | The page shows a fixed list of fields of that version: no cost, no notes of staff, no names of workers, no other jobs | KWRK8 |
| 20 | A forwarded link: someone else accepts | It proves possession only. The page asks for a name, staff see when and how; above the company's limit a signature is needed (6.2) | KWRK8, a test of the limit |
| 21 | Text typed by the customer that is code or a trap for the assistant | At most 2,000 characters, shown as text, marked as from outside | KWRK8 |

## 13. KPIs

All run with `node tools/kpi/work.mjs --only KWRK<n> --gate`.

| KPI | Target | How it is measured | Track |
| --- | --- | --- | --- |
| KWRK1 once only | 0 double effects in 1,000 rounds of 8 callers at once finishing, billing and deleting; every line on at most one invoice | two processes on one database | TWRK1 (finish), TWRK2 (bill) |
| KWRK2 speed at size | with 1,000,000 orders and 5,000,000 lines, one company holding 200,000 orders: list page p95 at most 300 ms, `move` at most 200 ms, board of 100 people and 14 days at most 400 ms | seeded database | TWRK1, TWRK3 |
| KWRK3 hidden stays hidden | 0 hidden prices, costs or reasons in every answer, error, event and PDF of the module, for 4 roles; 0 system columns written by ordinary editing | every procedure with every role, marked values searched in the raw answers | TWRK1, then each track adds its cases |
| KWRK4 the plan is right | 0 differences in 10,000 random weeks against a slow second calculation, with days off, absences and changes of the clock | pure test | TWRK3 |
| KWRK5 time is right | 0 people with two running entries in 500 rounds at once; minutes exact; 0 self-approvals; 0 codes accepted after 60 seconds or from another station | two processes, moved clock | TWRK8 |
| KWRK6 messages | 0 of 2,000 attempts by non-members succeed; sending p95 at most 200 ms; shown in an open conversation within 6 s, elsewhere within 16 s, in 95 % of cases | real server, 200 people | TWRK6 |
| KWRK7 parts reconcile | after 2,000 random holds, takes and returns: stock, holds and cost of every order exact; 0 holds above stock; one part followed from purchase to job | against T16C and T17S | TWRK4 |
| KWRK8 answers by link | 0 of 1,000 forged, old, foreign or second answers accepted; one of 8 answers at once | real server | TWRK7 |
| KWRK9 killed half-way | killed after each write and started again, or run twice: same final state, 0 double costs, files or reminders | fault at every step of section 6.11 | each track with a job |
| KWRK10 costs others nothing | 0 more requests and queries, and at most 1 kB more code in the first load, on pages without the module | compared with the base commit | TWRK1, TWRK6 |
| KWRK11 off | one company and all companies: last answer at most 30 s after the switch; data back after switching on | running server, no new version | TWRK6 (all), TWRK1 |
| KWRK12 reminders | 10,000 visits: one reminder each, 0 after a newer visit; the daily job for 5,000 companies with 20 due each at most 15 min with 4 workers | moved clock | TWRK10 |
| KWRK13 suppliers | supplier silent, slow, wrong or hostile: answer within 9 s, 0 other procedures slower than 10 %, 0 secrets in logs | stand-in with faults | TWRK9 |
| KWRK14 own units | cost at the unit equals work, parts and outside costs in 1,000 random orders with late time, returns and reopening; 0 customer invoices | against TIP3 and T18A | TWRK5 |

## 14. Feature keys

All new, all off, each in `packages/config/src/features.ts`:
`work.orders` (needed by all other `work.` keys), `work.estimates`, `work.billing`, `work.planning`, `work.time`, `work.attendance`, `work.parts`, `work.own_units`, `work.reports`, `work.catalogues`, `work.reminders`, `messages.staff`.

Without `invoicing` there is no `work.billing`; without stock no `work.parts`. A key whose need is missing counts as off and says why in the settings. **A workshop alone** (B 13.01) has `work.orders`, `work.estimates`, `work.planning`, `work.time` and invoices, and no sales module: TWRK1's acceptance runs exactly that company.

## 15. Tracks

| Track | Name | Needs | Steps | May start early |
| --- | --- | --- | --- | --- |
| TWRK6 | Messages between staff; the stop for all | none | 11 | all of it needs nothing; held only by order 61 |
| TWRK1 | Work orders | TIP2, T15D, TWRK6 | 13 | S01 to S07 when T15D is in main |
| TWRK2 | Ready-made jobs, estimates, billing | TWRK1, T15I | 12 | S01 to S05 without T15I |
| TWRK3 | Planning, people, absence | TWRK1 | 10 | S01 (pure) at once |
| TWRK8 | Time and clocking in | TWRK3 | 10 | S06 (pure code) at once |
| TWRK4 | Parts on a job | TWRK2, T16C, T17S | 11 | S01 when TWRK1 is in main |
| TWRK7 | Service report; the customer's answer by link | TWRK2, TPREP1, TPREP4, TSAL4 | 11 | S01 to S04 against stand-ins |
| TWRK5 | Jobs on own units, loans | TWRK4, TWRK8, TIP3, TPREP2, TSAL1, T18A | 12 | S01 (pure) at once |
| TWRK9 | Suppliers' catalogues and technical data | TWRK2, TIP7 | 9 | S01 and S03 against the stand-in |
| TWRK10 | Service reminders | TWRK1, TSAL7 | 9 | S01 to S04 without TSAL7 |

108 steps instead of 75. The first cut counted no steps for the stop for all, the answer by link, the station code, or the measuring and independent review that every track with rights or money needs.

"May start early" means building on the branch. It is safe because those steps touch no code that the missing need will bring: they are pure, or talk to a stand-in in `ports.ts`. No track merges before its needs, and by order 61 none is released before the unit record's interface is in main or in the lane.

**Who else must know.** TFIG3 reads worked time and should need TWRK8 as well as TWRK3 and TWRK4. TFIN6 uses `claimBilling`. TSHO4 uses `work.orders.open` and `work.planning.suggest`.

## 16. Screens for later

None is built (`docs/REQUIREMENTS.md` section 23); everything is proven through the API. Each track writes its lines into `autobuild/UI_DEFERRED.md`: *order* (lines, moves and what stands in the way, photos, money); *estimate* and the customer's page; *billing*; *plan* (a column per person, drag, overlaps, away); *my day* on a phone (jobs, start, stop, enter later); *time to approve*; *leave*; *entrance screen* and scanning; *parts of a job* and "held by"; *loan out and back*; *report and signature*; *supplier search*; *reminders due*; *messages*; staff: *stopped features*.

## 17. For the owner

Questions with their defaults are C54-1 to C54-6 in `docs/OPEN_QUESTIONS.md`; nothing waits for them. Work that needs a person is under "Part 54" in `docs/HUMAN_TODO.md`: a contract with a supplier of parts or technical data (until then only the stand-in answers and `work.catalogues` stays off), and a lawyer's look at time, leave and messages before `work.time`, `work.attendance` and `messages.staff` are sold in a country.

## 18. Not built

Native apps; Swedish at once; screens (section 16); booking by customers online (TSHO4); deposits and one invoice for several jobs (TFIN6); storage places (TRNT4); mass mail to due customers (TSAL7); payroll and holiday accounts (a balance of leave days is not kept); position of phones, fingerprints, faces; calls and video; end-to-end encryption of messages; messages to customers from here (the inbox); a workflow step that moves an order (a workflow can react to the events); a fixed list of public holidays; repair times of our own.

## 19. Corrections to the plan and to other parts

- `autobuild/tracks/part-54.json` follows section 15.
- TFIG3 (part 57): add TWRK8 to its needs. TRNT5 (part 55) needs TWRK1 as before. TSHO4 (part 56) needs TWRK2 and TWRK3 as before. Those files belong to their chains and are not changed here.
- The numbers of the build report 13.06 and 13.07 go to TWRK8 and TWRK3; 13.09 to TWRK10; 14.02 to TWRK9; 14.05 to TWRK7.

## 20. Frozen clauses

**One clause changes, in TWRK1 step S02.** `docs/contracts/permissions.md` 6.1 lists the files that may import `@erp/records/system`, and 6.2 says how many entries `system-importers.allow.json` has. Added: `packages/server/src/work/system.ts`.

- *Why it cannot be avoided.* Sections 4.1 to 4.3 need columns that no person can write: the state, the invoice of a line, the customer's approval. T15D gives such columns and writes them only through `@erp/records/system`. The inbox and the schedule have the same kind of file for the same reason.
- *How far it goes.* One file for the whole part. Its store is limited by `restrictStore` to the module's own record types; every other type is refused. It is called only after the caller's own store has allowed the action. Nothing it reads is returned to a person.
- *Its own review.* Independent review on Fable before the merge; a `CONTRACT` line in `docs/DECISIONS.md`; the test `system-importers.test.ts` keeps its rule, only its list grows by one.

No isolation test and no probe changes: new tables and procedures only add cases. If T15D adds an entry first, the count in 6.2 is one higher; the sentence is written then.
