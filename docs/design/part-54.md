# Part 54: service, work orders and staff time

Design of 23 December 2026 (chain D), fitted on 24 December to the final design of part 48 (`d412a6926`), part 50 (`e724335c2`), parts 49, 53, 55 and 57 (`91442ed28`), on 25 December to parts 52 and 56 (`docs/design/part-52.md` 5.4), and to the rule that a screen is built with its feature. What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-54.json`, their specs `autobuild/specs/TWRK<n>/SPEC.md`. Requirement ids are `Q54.<n>`, KPI ids `KWRK<n>`, migrations 5400 to 5499. Facts about code are of main `d156b873f`; code on a branch is named with its branch.

## 1. In plain words

**For an ordinary user.** A work order is one job: what is to be done, for whom, on which unit if there is one, by when. You open it, add the tasks, photos and the reading of the meter, and move it from "open" to "done". The person who does the work sees the day's jobs on a phone, presses start and stop, and sees no prices or costs if the company does not want that. The planner sees who is free, who is away and where two jobs overlap. The office sends the customer an estimate, sees the answer for each line, and turns finished work into one draft invoice. Staff write to each other, alone or in a group, with files and links to records.

**For an admin.** Everything is off until the company's plan has it. The admin sets the kinds of jobs, the rates, ready-made jobs, working hours and days off, who may see prices, costs and other people's time, and who approves time and leave. The module works without the sales modules: a cleaning company, an installer or an office repair service uses it with no unit at all.

**For the owner's staff.** Staff put the module's features into plans, as with every feature. They can stop the module for every company at once on the page part 49 builds (`/operations/stops`, track TBUY6). Staff never see the messages, times or jobs of a company outside the recorded support access that exists today, and private messages not even then.

Two companies as a test of every decision here: a **boat yard** that sells boats and repairs its own and its customers' boats; and an **installer of heating systems** that sells no units.

## 2. What exists already and what is reused

| Needed | Exists today | What this part does with it |
| --- | --- | --- |
| Records with fields, rights, history, files, numbers | `packages/records/src/contract.ts` (18 field types), `autoNumber`, `onDelete`, `record_versions` | Orders, lines, slots, ready-made jobs and rates are record types. No second store |
| Real tables for busy record types | T15D on `claude/final-build-t15d`: `packages/records/src/model/typed-tables.ts`, system columns, `mapAll` | Seven tables use it. Its `document` flag is not used: it knows only draft and posted |
| A module's record types in a workspace | Part 48, D1 and 10.3: a pinned layer per module | `templates/modules/work/` |
| One write with audit row and outbox entry | `commitChange`, `packages/db/src/write-path.ts` | Every write |
| Hiding prices and costs | Tags of a field and `tags: hidden` in a role (`docs/contracts/permissions.md` 1.3) | Tags `price` and `cost` on the fields. No code of ours hides anything |
| Fine rights | Named actions (`docs/HOWTO.md`, "Add a named action") | All our rights beyond read and change. A module's role has no `grants` (part 48, D5) |
| Working hours, days off, free time, time zones | `packages/scheduling/src/{hours,slots,time}.ts` | Used per person instead of per company |
| Appointments of the company | `packages/server/src/schedule/holds.ts`: one calendar per company, no person | Not touched |
| Lists, boards, forms, tabs on the screen | `packages/blocks/src/blocks/{list,board,form,detail,tabs}` | Lists and forms as they are. The board writes a field by `updateRecord`; the state of an order is not a field a person writes, so our board is a block of its own made of the same parts |
| Panels of other modules | Part 48, 10.5: `registerRecordPanel`, block `module_panels` (TIP14) | The order's page has the block with the place `work_order`; our panels stand on `unit`, `customer`, `person` and `invoice` |
| Comments, mentions, replies on a record | `packages/server/src/comments/`, feature `records.comments` | Talk about one job stays there. `parseMentions` is reused in messages |
| Notices, e-mail digests, push | `packages/server/src/notifications/` | New kinds are defined, nothing else |
| Live updates | Change feed with a subject per user, `packages/runtime/src/data/feed.ts` | Messages use it |
| Files with virus check | `tenant.file_objects`, 25 MB, links of 60 seconds | Photos; files in messages through part 50's `takeFiles` (TPREP1S07) |
| PDF | `renderDocumentPdf`, `packages/server/src/print/render.ts` | Estimate, job sheet, service report |
| Checklists, links for people without an account | Part 50: TPREP1, TPREP4 | Used, never copied (5.2) |
| Amounts and tax | `packages/money`, `packages/tax` (`lineNet`, `calculateDocument`) | Estimate totals. No tax rate is typed |
| Invoices, stock, ledger | T15I, TFIN13, T16C, T17S, T18A, TFIN12 (being built or planned) | Called, never copied. **This part writes nothing into the ledger** (D16) |
| Settings of a module | `packages/server/src/settings-module/modules.ts` | One module `work`, one `messages` |
| Working without a connection | T21A to T21C: creating and changing records can wait in a queue; files cannot | Notes and ticks on lines work offline for orders of one's own branch, through the ordinary procedures; not for a worker lent from another branch (section 7). Photos on an order do not (photos in a checklist will, with TPREP6). Start and stop do not; they accept an earlier time instead |

**Messages between staff (TWRK6), said plainly.**

- *What the platform has.* You can write under a record, answer, mention a colleague. The colleague gets a notice. There is an inbox for customers. There is a conversation with the AI for one person.
- *What the plan asks (B 02.08).* Direct and group messages, with files, mentions and links to records; a mention opens the right thing; a file someone may not see stays closed.
- *What is missing.* A conversation that belongs to people instead of to a record, and files in it.
- *The smallest thing that closes it.* Three tables (conversation, members, messages) and eight procedures. Mentions, notices, files, record names and live updates are the ones that exist. A message to a shared mailbox is left out: that is what the customer inbox and mentions of a group on a record already do.

## 3. Decisions

| # | Choice | Reason | Rejected |
| --- | --- | --- | --- |
| D1 | **Eleven tracks instead of six.** The report and the answer by link leave TWRK2 (now TWRK7); recording time leaves TWRK3 (TWRK8); suppliers' catalogues leave TWRK4 (TWRK9); reminders leave TWRK5 (TWRK10), and so do loans (TWRK11) | Each piece that waits for another part no longer holds up what does not. Costs on own units wait for part 50, loans for part 52: neither waits for the other now | Keeping six: the first estimate could not be created before inspection, e-signature and stock places exist |
| D2 | A work order is a record on a typed table | Rights, history, lists, export, offline, the assistant and each user's own fields come for free. Large companies have millions of lines | Own tables with own screens: everything above built again |
| D3 | **The state of an order is written by one procedure**, `work.orders.move`; the field is a system column | Finishing books costs, moves a stage and plans a reminder. That must happen once and with a check | An ordinary field: every import, workflow or app could finish an order without the check |
| D4 | One neutral list of eight states. A pack changes the words, never the list | Reports, reminders and billing rely on them | States per company: every rule would have to be configured |
| D5 | Work, parts, outside work and fees are lines of one table, with a kind | One estimate, one invoice, one total | A table per kind |
| D6 | **A line knows its invoice.** Billing writes the invoice id into a system column under a lock on the order; a line with an invoice cannot be billed again or changed | It is the guard against billing twice, with no extra table. Every way to bill (also TFIN9's) uses the same function | A table of billings beside the lines: a second truth |
| D7 | "Closed" is not "billed". The money side is a second system column, `bill_state` | An internal job is closed and never billed. Part of a job can be billed first | One state for both |
| D8 | An estimate is a numbered version with its own stored PDF. While it is open its lines cannot change; it must be withdrawn first | What the customer answers is what the customer saw | Copying the lines into the estimate: a second copy of record data with its own rights |
| D9 | The answer is per line | A customer accepts the repair and declines the polish | Yes or no to everything |
| D10 | Overlaps are shown, not forbidden. They are calculated each time the plan is read | Two short jobs beside each other are normal. A calculated flag is never out of date | Refusing: planners would write wrong times. A stored flag: wrong after the first change made elsewhere |
| D11 | Everybody who plans sees that a person is away, and only the person and the approvers see why | A reason can be an illness, which is health data (GDPR article 9) | A note visible to planners |
| D12 | A person's time can never be approved by the same person, nor their leave. A company of one can switch that off | Approved time costs money | Trust only |
| D13 | Clocking in: a screen of the company shows a code that changes every 30 seconds; the person scans it with their own signed-in phone | No badge reader, no biometrics, no new way to sign in | Fingerprint or face (GDPR article 9); position of the phone |
| D14 | The code proves that someone was near the screen in the last minute, nothing more. We say so | A photo sent to a friend works for up to 60 seconds | Claiming more |
| D15 | A part taken out is one stock move with the job as its source. A return is a **receipt at exactly the cost the part left with**, dated today | An issue has no price of its own: it leaves at the average of the moment. So a part of a taken quantity can only come back right as a receipt, and the same way serves the whole, a closed month and a changed average | Reversing the move and taking the rest again: the rest would leave at today's average |
| D16 | **On an own unit this part books its own work and parts from stock, and nothing else.** Outside work, transport and fees reach the unit through the supplier's bill (TBUY5), the transport order (TPREP5) or by hand | Each cost has one owner, so it cannot be counted twice, by construction and not by an agreement about warnings. Part 53's TFIN12 books units in the ledger from supplier bills and proves its own balance; a second source on the same account would break that proof | Booking `outside` too and offering to replace it when the bill comes: three parts would have to find each other's entries |
| D17 | **One entry per order and kind.** When the sum changes, the whole entry is taken back and a new one written, in one change. Only when its month is closed is the difference a second entry, dated today, and only when a person says so | `reverseUnitCost` copies the rate, so nothing is left in another currency (part 48, A48-54-5; part 50 does the same, its D30) | Booking every difference; an entry per hour worked |
| D18 | **What follows from an order is remembered in rows and done by looking.** A row per order and follower says that something is to be done; the job reads the order as it is now and makes the world match (4.4) | Events may come late, twice or in another order; a job may be killed; the runner drops jobs of a feature that is off, and a restore drops waiting jobs. A row survives all of it, and a person can see what waits and why | One job per event with a key each: five ways to lose work, and each needs its own repair |
| D19 | Reminders are planned when a job is finished, one row per unit and rule. A later visit replaces the row. By default staff are told; writing to customers is a setting and needs TSAL15 | One reminder per visit needs no search through history (B 13.09). Unwanted advertising is forbidden in many countries | A daily search over all jobs; sending at once |
| D20 | Messages have their own tables; they are not records | An admin can give themself any right on a record type. Then private messages would be open to every admin | A record type "conversation"; the customer inbox |
| D21 | Messages are never rewound by a restore (`keep`) | They are not the company's records. A restore of last week's records must not take away what people wrote since, nor bring back what they removed or what was erased | `restore` with a replay of every removal |
| D22 | **The stop for all companies is part 49's** (`platform.module_stops`, TBUY6): keys `work` and `messages` | One switch, not two. This part's own `platform.feature_stops` is dropped | Building the same thing twice |
| D23 | An internal order may stand on any unit; its cost goes on a unit only while the unit is ours | A free repair for a customer is an internal job on a customer's unit. Refusing it would also tell people whose the unit is | Refusing internal orders on units of others |
| D24 | The cost of an hour is kept per legal entity, in that entity's currency | No exchange rate is needed for a cost, ever | One cost per person converted by the day's rate |
| D25 | Public holidays are entered or imported as days off | The library with the dates of all countries (`date-holidays`) is partly under CC BY-SA, which our licence rule does not allow | Taking the library |

## 4. Data

Tenant tables start their primary key with `tenant_id`, are protected with `select tenant_fn.protect('tenant.<name>')`, take ids from `newId()`, keep amounts as minor units with a currency and times in UTC. Migrations are additive. "Typed" means: a record type of T15D's registry in `packages/records/src/model/typed-tables/work.ts`; users read it through the record store. "Rows: system" means that only our procedures write rows (T15D's `rows: 'system'`), after they checked the person's right.

| Migration | Table | Kind | Main columns | Restore | Track |
| --- | --- | --- | --- | --- | --- |
| 5400 | `tenant.rt_work_order` | typed, `mapAll` | see 4.1 | restore | TWRK1 |
| 5401 | `tenant.rt_work_line` | typed, `mapAll` | see 4.2 | restore | TWRK1 |
| 5402 | guard `tenant_fn.work_lock_guard` | trigger on both | see 4.3 | | TWRK1 |
| 5403 | `tenant.work_follow` | own | key `(tenant_id, order_id, follower)`; `wanted` and `done` (whole numbers), `state` (`waiting`, `done`, `stopped`), `reason` (a code), `wanted_at`, `next_at` | restore | TWRK1 |
| 5404 | `tenant.work_erasures` | own | key `(tenant_id, kind, type_id, id, for_id)` (a record's id is unique only within its type; `member` has a fixed type); kind `subject` (the person's record) or `member` (the user's id): the person, with `at` and `fields` (ids of the company's own fields ever emptied for them, per type); kind `record`: a record emptied for `for_id`, with `at`, empty when a replay wrote the row (an order can have one for its customer and one for its contact) | **keep** | TWRK1 |
| 5410 | `tenant.rt_work_estimate` | typed, rows: system | order, version, state (`open`, `answered`, `withdrawn`, `replaced`), valid until, total and currency, file and its SHA-256, answered at, by whom (text), how (`staff`, `link`, `signature`), comment | restore | TWRK2 |
| 5420 | `tenant.work_people` | own | `user_id`, weekly hours (JSON of `packages/scheduling`), time zone, branch, capacity in percent, active | restore | TWRK3 |
| 5421 | `tenant.work_people_costs` | own | key `(tenant_id, user_id, legal_entity_id, valid_from)`; cost per hour and its `currency`, which is the entity's | restore | TWRK3 |
| 5422 | `tenant.rt_work_absence` | typed, rows: system | person, kind, from, to, state (`asked`, `approved`, `declined`, `cancelled`), note, decided by and at | restore | TWRK3 |
| 5423 | `tenant.rt_work_slot` | typed, rows: system | order, person, start, end, note | restore | TWRK3 |
| 5424 | column `slots` on `rt_work_order` | additive, `optional`, system | ids of at most 100 slots, for the worker's right (section 7) | | TWRK3 |
| 5430 | `tenant.rt_work_time` | typed, rows: system | person, kind (`job`, `internal`, `attendance`), order, start, end, minutes, state (`running`, `draft`, `submitted`, `approved`, `declined`), entered later, note, cost, decided by and at | restore | TWRK8 |
| 5431 | `tenant.work_stations` | own | name, branch, secret (32 bytes, sealed as connection secrets are), active | **keep** | TWRK8 |
| 5440 | `tenant.rt_work_part` | typed, rows: system | line, product, warehouse, quantity, state (`held`, `taken`, `returned`, `released`), move id, `returns` (the taken row a return belongs to), cost (money) | restore | TWRK4 |
| 5442 | column `given_value` on the stock move's line | additive, `optional`, system | the value of a receipt that is a return (A16-54-3) | | TWRK4, if T16C has not brought it |
| 5450 | `tenant.work_unit_costs` | own | key `(tenant_id, order_id, kind, no)`; kind `work` or `part`; `no` is 1, and higher only for a difference booked in a later month; `round`, `cost_id` (part 48's entry that stands now, or empty), `amount`, `currency`, `holding_id`, `day`, `accepted` | restore | TWRK5 |
| 5400 | column `holding` on `rt_work_order` | `optional`, system | the holding that bears the cost (6.7); filled by TWRK5, read by the guard from the start | | TWRK1 |
| 5455 | `tenant.rt_unit_loan` | typed, rows: system | order, unit, to whom, out at, due at, back at, readings, rate per day, state (`out`, `back`, `cancelled`) | restore | TWRK11 |
| 5460 | `tenant.staff_threads` | own | kind (`direct`, `group`), title, `direct_key`, founder, `last_at` | **keep** | TWRK6 |
| 5461 | `tenant.staff_thread_members` | own | thread, user, joined at, left at, read up to, muted | **keep** | TWRK6 |
| 5462 | `tenant.staff_messages` | own | thread, author, text, files (ids, at most 10), at, removed at | **keep** | TWRK6 |
| 5470 | `tenant.rt_work_report` | typed, rows: system | order, version, state (`draft`, `signed`), checklist ids, file and SHA-256, signed by, at, how | restore | TWRK7 |
| 5490 | `tenant.work_reminders` | own | rule, subject type and id, order, due on, state (`planned`, `told`, `sent`, `settled`, `replaced`, `refused`), next reading, `rule_version` | restore | TWRK10 |

**19 tenant tables, no platform table** (`tenant.redactions` of `privacy/` is TSAL0's, 5208, which TWRK1 needs; 5409 stays free). Numbers per track: TWRK1 5400 to 5409, TWRK2 5410 to 5419, TWRK3 5420 to 5429, TWRK8 5430 to 5439, TWRK4 5440 to 5449, TWRK5 5450 to 5454, TWRK11 5455 to 5459, TWRK6 5460 to 5469, TWRK7 5470 to 5479, TWRK9 5480 to 5489 (none used), TWRK10 5490 to 5499. No other design, spec or branch uses 54xx.

Ordinary record types without a table of their own (JSON records): `work_job` (ready-made job) and `work_job_line`, `work_rate` (price per hour, with currency and branch), `work_day_off` (date, branch, name), `work_advice` (recommendation), `work_reminder_rule`. They are small and changed by ordinary editing.

### 4.1 The order

`number` (`WO-000001`), `title`, `kind` (`customer`, `internal`), `order_type` (choice with colours), `priority` (low, normal, high, urgent), `description`, `customer` (company), `contact` (person), `unit` (all three optional), `branch`, `legal_entity` (required, filled with the branch's), `responsible` (user), `planned_start`, `due_at`, `reading_in`, `reading_out`, `currency`, `photos`, `files`.

System columns: `status`, `started_at`, `finished_at` (the latest finish), `first_finished_on` (day of the first finish, in the entity's zone), `closed_at`, `bill_state` (`none`, `open`, `ready`, `part`, `billed`, `not_billed`), `billed_on`, `billed_minutes`, `billed_net` (money, tag `price`), `bill_count`, `holding` (6.7), `origin_type`, `origin_id`, `origin_key` (unique per company where set). "Done, not billed" is the filter `status = done` and `bill_state` in `ready`, `part`.

States and the only moves:

| From | To |
| --- | --- |
| `open` | `planned`, `in_progress`, `cancelled` |
| `planned` | `open`, `in_progress`, `cancelled` |
| `in_progress` | `waiting_parts`, `waiting_approval`, `done`, `cancelled` |
| `waiting_parts`, `waiting_approval` | `in_progress`, `cancelled` |
| `done` | `in_progress` (reopen), `closed` |
| `closed` | `done` by a person with `finish`, only while no line has an invoice (an internal order closed too early); else by the billing follower alone (6.3) |
| `cancelled` | none |

**Cancelling** is refused while a part is taken (`parts_taken`), a clock runs (`time_running`), a line has an invoice (`line_billed`) or a loan is out (`loan_open`). In the same change it releases held parts, withdraws an open estimate and ends its links by the follower `links`. Approved time stays: it was worked. Its cost stays off a unit (6.7: a cancelled order bears nothing).

An order of kind `internal` never reaches an invoice: `bill_state` stays `none` and every way to bill refuses with `internal_order` (B 13.02). `kind`, `legal_entity` and `unit` cannot change once a line has an invoice, a part was held or taken, time was recorded, a loan is out or a cost was booked (`order_in_use`); `currency` not once a line has a price (`has_prices`).

### 4.2 The line

`order`, `position`, `kind` (`work`, `part`, `outside`, `fee`), `description`, `quantity`, `unit_label`, `unit_price` (money, may be empty), `discount_percent`, `tax_code`, `supply` (goods or services; proposed by the kind: `part` is goods, all others services), `unit_cost` (money), `billable`, `product`, `rate`, `planned_minutes`, `done` (tick), source (supplier key, reference, time of the latest update).

System columns: `left_with` (the posted invoice line that had this line's product, 6.6), `part_cost` (money, tag `cost`: what the taken parts really cost per unit, written by TWRK4), `approval` (`none`, `asked`, `approved`, `declined`), `estimate`, `invoice`, `invoice_line`, `origin_line` (of a ready-made job).

`below_cost` is a computed field: net price per unit less than `part_cost`, or than `unit_cost` while there is none, empty when the two currencies differ. The store hides a computed field from whoever may not see one of its inputs (`docs/contracts/permissions.md` 1.4).

**Unpriced** means: `billable` and `unit_price` empty. Zero is a price. An unpriced line stops billing with `unpriced_work` and the line's position, until it gets a price or `billable` is taken off (B 13.04).

**Which track maps what.** Columns whose target type comes later are `optional` in the registry, or TWRK1 could not publish its types: `unit` (part 48), `product` (T15I) and `rate` (`work_rate`). TWRK2 maps `rate` in S01 and `product` in S07, with T15I in `main`.

### 4.3 What cannot be changed or removed

**References.** `customer`, `contact`, `unit`, `product` and `rate` are references with `onDelete: block`. `line.order` is `cascade`: an order nobody has used goes with its lines, and the guard refuses the others. `invoice`, `invoice_line`, `left_with`, `estimate` and `origin_line` are **ids in system text columns, not references**: a reference would stop the deletion of a draft invoice. So the platform's delete rules never write into an order or a line. (TFIN13's check `draft-sources.mjs` sees these columns; the table is registered as the source `work`.) The trigger `tenant_fn.work_lock_guard` refuses, for everybody but the system write path, the erase path (4.5) and `erp_migrator` (which `restore_swap` and `purge_tenant` run as; `0250_records_storage_state.sql` is the pattern). **It compares every column but the computed ones, and `extra` in full**, since a company's own fields live there. The platform writes computed values, also into `extra`, after an order is closed (`updateComputed` in `store/computed.ts`); for tables with `owner` or with a guard of this kind it sets `erp.computed_write` = `on` around exactly that update, and then, and only then, the guard lets `extra` and computed columns pass. (A company's own formula over the tick of a billed line would change `extra` in an ordinary write; that tick is then refused, readable.) Its codes (`line_billed`, `estimate_open`, `line_approved`, `order_closed`, `order_in_use`) are added to `GUARD_CODES` of `packages/records/src/store/system-fields.ts`, so that the store gives a readable answer. It refuses:

1. any change or removal of a line that has an invoice (`line_billed`), is in an open estimate (`estimate_open`) or was approved by the customer (`line_approved`; `work.lines.reopen` takes the approval back first, with an audit row). The tick `done` and the `position` may change;
2. any change of an order that is closed or cancelled (`order_closed`), and new, changed or removed lines on it;
3. removal of an order that was ever billed or has a holding that bears its cost (`order_in_use`): it reads only `bill_count` and `holding` of the order's own row, so migration 5402 is never written again for a later track.

**Everything else that keeps an order alive is a reference.** Every child type but the line, that is estimate, slot, time, part, loan and report, has `order` with `onDelete: block`, written out in the type (the store's default is not `block`); a part has `line` with `block` too. So the store itself refuses to remove an order that has one (`REFERENCED`). Each track that brings a child type has that case among its tests. An order that must go is cancelled.

So deleting a draft invoice frees the lines and leaves the order (B 13.03).

**The order first, then its lines, everywhere.** T15D locks a document before its lines (`document-locks.ts`), because a trigger that locks the parent after the line ends in a deadlock with whoever works from the parent. Orders are no documents (they have no draft and posted), so the registry of typed tables gets one more member, `owner: { table, column }`: the store locks the owner `for share` before it locks, writes or adds a row of the line table, exactly as `lockWithParents` does, without a document's state. The trigger then finds the lock taken and sees the order as it is. The same step lets system writes work on a table that is no document (`typeOn`). Step TWRK1S02; asked of TIP2S01 (A48-54-10), which proves system writes on such tables: whichever is first adds it in this form.

### 4.4 What follows from an order: `work_follow`

A **follower** is a small piece of code that makes one thing outside the order match the order: `billing` (6.3), `links` (6.2), `own_costs` and `stage` (6.7), `reminders` (6.8). A module of this part registers it with `defineOrderFollower({ key, feature, catchUpDays, lock?: 'none', run(c, order) })` in `packages/server/src/work/follow.ts` (TWRK1S10a), which holds the registration only: the core (wanting, doing, sweep, trying again) is `packages/server/src/follow/`, made by TSAL0 (part 52, 4.4, A54-52-3). TWRK1 registers its table `work_follow` there and writes no core of its own: **TWRK1 needs TSAL0** (decided by the chain session of chain F on 25 December 2026), which is small, needs only TUI01 and comes first.

- **Wanting.** Whoever changes something a follower looks at calls `wantFollow(c, orderId, key)` in the same change: `wanted = wanted + 1`, `state = 'waiting'`, `next_at` = now, `wanted_at` = now only when nothing was open, and one event `work.follow.wanted { orderId, follower }`. It takes **no lock on the order**, and `work_follow` has no foreign key to it (a foreign key would take one). So a change that already holds an invoice or a unit may call it. Several at once: sorted by order, then follower.
- **Doing.** The job `work.follow` first asks for the follower's feature and the stop `work`; off or stopped: it ends and the row keeps waiting. Then, in one change: lock the order; read the row without locking it and keep its `wanted` as `seen`; `done` = `seen`: nothing to do; else run the follower on the order **as it is now**; last, `done = seen`, and `state = 'done'` **or `'stopped'`** only where `wanted` is still `seen`, else it stays `waiting`. A wish that arrives meanwhile is thus never swallowed. Eight copies of the job do the work once, and a killed one leaves the row waiting. **`links` has `lock: 'none'`**: a customer's answer holds the link and then takes the order, so this follower may never hold the order while it ends a link. It reads which versions are over and ends their links; ending twice does nothing. Without that lock two copies can end in the wrong order, so it writes `done = greatest(done, seen)`. Each run leaves one event `work.followed { orderId, follower, state }`, since a change must have one.
- **A refusal** (a closed month, a unit nobody finds) is an answer: `stopped` with a code, shown on the order in words, with *Try again* (`work.follow.retry`). The follower runs inside a **savepoint**: a refusal rolls back to it, so nothing half done is kept, and only the row's state is written. **A failure** (database, network) is repeated by the queue as every job; when that is used up the row still waits, and the sweep takes it within the hour.
- **An order that was removed** meanwhile: the row ends as `done`.
- **What `work.orders.move` wants.** To `done`: `billing`, `own_costs`, `stage`, `reminders`. Away from `done` or `closed` by a person: `stage`. To `cancelled`: `links`, `own_costs`, `stage`. The system's own move from `closed` back to `done` after a full credit is no finish: `finished_at` stays, no event `work.order.finished`, and nothing is wanted.
- **Finding what was missed.** The schedule `work.follow_sweep` runs hourly for companies that have `work.orders`. It asks only for followers whose feature is on: `state = 'waiting' and follower = any(<on>) and next_at <= now order by next_at limit 500`, by a partial index on (tenant, follower, next_at), wants the job for each and moves `next_at` an hour on. A full page answers "again", so 5,000 orders are asked for in ten pages and not in ten hours. It takes the rows `for update skip locked`: it goes by time, others by order, and may never wait for them. So rows of a feature a company never had stand in nobody's way, and the oldest come first. It is the one answer to a lost job, a feature that was off, a stop and a restore.
- `work.follow` and the handlers that only call `wantFollow` are defined with the feature `core`, because the runner marks a job of a feature that is off as done (`packages/jobs/src/run.ts`), and with `stop: 'work'` where TBUY6 is in `main`.

**What is caught up when a feature comes back, and what is not.** The age is that of `wanted_at`: the time of the **oldest** wish not yet done. A new wish on a row that is `waiting` or `stopped` leaves it as it is, so one late approval does not make a cost of 200 days ago look new. It counts whether the feature was off for a month, was never on before, or a restore brought the row back.

| Follower | Caught up | Older |
| --- | --- | --- |
| `billing`, `links` | always, whatever the age: they only say what is true now | |
| `own_costs` | up to 90 days, and only into an open month | `stopped`, `too_old`; *Try again* books it |
| `stage` | up to 30 days, on a card that is still open | `stopped`, `too_old`: people have moved the card by hand meanwhile |
| `reminders` | the plan is made for a visit of any age, but a date that has passed is written as `settled`, `past`. **Nothing is ever sent to a customer when `due_on` is before today** in the legal entity's zone, for whatever reason it is late (off, stopped, restored); staff get one notice a day with the number | |

A notice or an e-mail is never made by catching up; only `work.reminders.due` sends, and it looks at the date again.

**For whom a follower acts.** `c` is built by the job, never by the caller.

| Follower | Acts as |
| --- | --- |
| `billing`, `reminders` | the system, with the stores `module` and, for `billing`, `invoices` of `system.ts` (section 20) |
| `own_costs` | `unitsJobChange` (part 48): no person |
| `stage`, `links` | the person who last moved the order or ended the version (kept in the order's audit), through `principalOf`; when that person is gone or may not, the order's responsible, then its maker; none: `stopped`, `no_person`, and *Try again* acts for whoever presses it. A50-54-3 asks for a change without a person |

### 4.5 When a person must be forgotten

| Data | What the eraser `work` does |
| --- | --- |
| Orders whose `customer` or `contact` is the person's record | `title` becomes the number; `description`, `photos`, `files` emptied and the files deleted. The links stay: T12I empties the record itself. Lines stay: what was done, without a person in it, and the basis of invoices |
| Estimates of these orders | file deleted; who answered and the comment emptied; total, state, time and SHA-256 stay |
| Reports of these orders | file deleted, name of who signed emptied. Checklists on the order: part 50's own eraser, called for the order |
| Notes of slots and of time on these orders | emptied: "gate code 4711, ask for Kari" is about the customer |
| Loans and reminders of the person | borrower and note emptied; reminders removed. While a loan is out the erasure is refused |
| **Comments** on all these records | body and mentions emptied **and the comment marked deleted**, so that a form still open is refused (`emptyComments(tx, records)`, new in `packages/server/src/comments/`; comments carry no files) |
| The company's **own fields** with the tag `personal`, on records of every type of the module, lines too | emptied; their ids are kept, see below |
| History and audit of all these records | T12I, from the list we write (A12-54-2) |

**The principle.** What an erasure emptied is remembered in a table that no restore rewinds. After a restore the same core empties it again, inside the swap. An erasure and a swap of one company never overlap. History and audit are not ours: we give T12I a list of records and fields, and it blanks every row of them, whatever its time.

**What is stored.** `tenant.work_erasures` (5404, `keep`): one row per person (`subject` or `member`) with `at` and `fields`, the ids of the company's own fields ever emptied for them, per type, which only grows; one row `record` per record emptied, with `at`. `at` is the `now()` of the erasure or second pass that emptied the record or a comment on it; a second pass sets no person's `at`; like a replay it may add to `fields`. A replay changes no `at`, and a row it adds has none. For history and audit, `privacy/` keeps one list for all modules, `tenant.redactions`, written through `redactLater(tx, { forId, typeId, id, fieldIds })` (A12-54-2).

**The lock.** An erasure takes `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))` before its first row lock and in the transaction that erases; not granted: `restore_running`, try again later. The swap takes the same lock whole, directly after its run's own lock and before `lockBeforeSwap` (`packages/server-admin/src/restore/swap.ts`). Undoing a restore goes through the same swap, so it needs no second line. The lock stands in the thin function around the core; a replay, whose transaction holds it whole, calls the core itself.

**One core**, `erase(tx, person, also?)` in `packages/server/src/work/erase.ts`, one transaction:

1. **The set:** the orders that hang on the person now and the records in `also`; an order **always with everything that hangs on it now**; deleted records of every type too, since a deletion keeps the values. Orders are locked first, by id.
2. **It empties** what the table names, with SQL on the module's own typed tables, since most of these orders are closed. It sets `erp.work_erase` = `on` before and empties it after; only this file sets it and only the guard reads it (a check). From `extra`, on records of **every** type of the module, it removes the ids in `fields`, those the published schema tags `personal`, the stored values of all formulas that are text, and every key that schema does not know; it adds them to `fields`. The schema is read through `tx`, never through the loader's cache: inside a swap that is the restored one, already published again, and with the old one harmless fields would go. A type the schema does not have is no error.
3. **It brings the rest in line:** stored formulas are calculated again (`computeStored` with `{ system: true }`, or one over two currencies would throw; one that is calculated by a job stays empty until its record is next calculated); files released; all rows of these records in the search and record index deleted and, for live records of a known type, written anew, since the index keeps entries of fields it no longer knows; the unique keys of the removed fields deleted; each record's `version` raised, so that an open form or a waiting phone is refused. For that to hold after a restore too, the rule is: after a swap no record of the tenant has a version a client could have seen before the swap. It is asked of the restore itself (A12-54-3); only if that is not in `main` when TWRK1S14a is built, the core raises versions inside a swap by 1,048,576 as a fallback.
4. **It hands over:** a row `record` each, `redactLater` for each with its type's text fields and `fields`, the event `formula.values.changed`, and the job `work.erasures.after` two minutes later.

**As an erasure** it first refuses `loan_open`, `draft_open` (a draft invoice holds the person in `buyer` and is part 15's; a posted one stays, as the law asks) and `too_large`, and it alone sets the person's `at`. Called by a replay or the second pass it refuses nothing. (The set is `also` alone, without the person's other orders, whenever the second pass calls, and when a replay calls for a record whose person's row is not later; the `fields` are then those of the person the pass runs for or the row names.) `too_large` names the number of orders when they are more than the caller's time allows: 5 seconds from the API, 30 in a worker (2,000 orders are the target; TWRK1S14a measures); then staff run the runbook's tool, whose transaction may take 50 seconds.

**The second pass** `work.erasures.after` (feature `core`, no stop, under the shared lock) catches what was being saved in that very moment: the core for what hangs on the person now, or on an order that hangs on them now, and has no row for them itself; the comments, not yet marked deleted, on the records that hang on the person now or on such an order; and the release of files once more. It takes only what was **created** not later than the erasure's `at` plus one minute, whenever it was last changed or linked, so that a job that runs late empties nothing new. Refused by the lock, it runs again later.

**What it writes for others.** A core with only `tx` writes no row of the change log and no `record.updated`: no workflow and no webhook starts, neither from an erasure nor from a restore. Open pages see it at their next load; after a restore the swap itself tells them all.

**Until T12I exists nothing blanks history or audit.** `redact_values` is not built, and there is no call that staff could make instead. The list fills, the old text stays in both, and the erasure is not reported as done.

**A member who leaves or is erased.** Planning and time keep the user's id; T12I shows it as "Erased person". `registerMemberEraser({ key, erase(c, { userId }) })` (A12-54-1, accepted, board order 256) runs the same core for a row `member`: hours, cost per hour and future slots are removed, a slot together with the order's `slots` and its link rows; kind and note of absences, notes of past slots and of time are emptied; dates and times stay, since a company must be able to show recorded working time; text and files of the messages they wrote are erased, the places stay. A member who merely leaves: a running clock is ended by the approver by hand, future slots show "no longer here" on the plan.

Whether a company must keep a signed report in spite of the wish is a question of law that T12I decides before it calls the erasers.

`packages/server/src/privacy/erasers.ts` does not exist yet: TSAL0, which TWRK1 needs, makes it in part 50's form unless TPREP1 or T12I was there before, and with it the list of A12-54-2.

### 4.6 What a restore does

| Tables | Kind | Why that is right |
| --- | --- | --- |
| Orders, lines, estimates, time, absences, parts, loans, reports, `work_unit_costs`, `work_people`, `work_people_costs`, `work_reminders`, `work_follow` | `restore` | They go back together with the invoices, the units' costs and the records they speak about, from one snapshot. Stock and invoices are `guard` tables: when they changed since, the restore is refused as a whole, so an order never points at a move that is not there, and no draft invoice ever comes back |
| `work_erasures`, `work_stations`, the three tables of messages | `keep` | What was erased does not come back, nor does an old secret or a station switched off; messages are not rewound (D21) |

**The replay** `work.erasures` (`packages/server-admin/src/restore/work-erasures.ts`, `registerRestoreReplay`, in `REPLAY_REQUIRED`), inside the swap: **everything that was emptied after the restore point less one minute is emptied again**: the core for each person whose row is later than that, and for each record whose row `record` is later than that, also when its person's row is not. For every order it empties it calls part 50's core for checklists (A50-54-4). Nothing else: it changes no `at`, resets nothing and treats nothing specially. The minute is there because `at` is when an erasure began, and it may commit up to 50 seconds later.

So each case follows from the principle. An order unlinked or deleted between the point and the erasure is found by the link it has again; one linked only after the point, by its row. A loan is no exception: an erasure is refused while one is out, so a loan that a restore shows as out was already back; staff write the return again. History comes back with a restore, and T12I's own replay makes its whole list pending again.

**What this does not guarantee.**

- **Too much can be emptied:** what staff wrote on these records between an erasure and a restore point less than a minute after it or after its second pass, or before that pass has run (two minutes, more when it had to wait); the whole of an older record that was linked to the person, or hung on one of their orders, before that pass has run; a record that is somebody else's at the restore point but was emptied for the person since; and what was written before a second erasure in a restored world that is then undone.
- **In history and audit** the old and new values of these fields are blanked for all time on these records, also of text written after the erasure, at every run of the redaction. Who changed what and when stays, and so do the record's present values. The same holds for an order that a replay found and an undone restore gave back unlinked; its present text comes back, for it was never emptied before.
- **An order once linked** to the person and never emptied for them may speak about somebody else by now. It is left, and the runbook has the query that lists such orders from their history. Descriptions of lines are left too: what was done, and the basis of invoices.
- **A loan that a restore shows as out** has no borrower's name.
- **Copies elsewhere:** a printed job sheet for its seven days (`packages/server/src/print/outputs.ts`); files newer than the restore point whose removal had not ended; `restore_stage` of a restore prepared and never carried out (the runbook says to end it); sent mail, delivered webhooks, conversations with the assistant, a phone's own copy until it connects. **Runs of a company's workflows** keep what a step read or an AI answered about an order: runs 400 days, their steps 90 (`packages/server/src/jobs/workflows-cleanup.ts`), and a restore brings them back.
- **Text typed again** after the erasure by somebody who still had it before them, beyond the refused save.

**What else a restore leaves to do.**

- A swap that waits for a long erasure, or has much to empty again, can reach its own time limit. Nothing is lost: it stops at `needs_command` and staff resume it; the runbook says so.
- Rows of `work_follow` that waited at the restore point wait again, and the sweep takes them, or, while the feature is off, when it is on again (4.4). An estimate or report without a file wants its PDF again, **but never one that has a row `record`** (6.11).
- A reminder already `sent` could be sent twice: `work.reminders.due` looks into the sent mail (`keep`) by its key first. A stage in part 50 and a hold in part 52 go back with the snapshot.
- A message whose file row is gone says "This file is no longer there"; a file row that came back and belongs to no message is released by the daily sweep of TWRK6S07.
- A link for an estimate is `keep`: an ended one never comes back, and one newer than the restore point finds no estimate and is closed (`view` answers `null`).


## 5. What part 54 needs from others, and what it gives

`c` is a change that is already open: `{ tx, db, schema, store, actor }`. `ctx` only reads, with the rights of the person in it. `Subject` is `{ typeId, id }`, `Money` is `{ amount, currency }` in minor units. All calls to neighbours go through **one file of ours**, `packages/server/src/work/ports.ts`: a line per neighbour and a stand-in for tests. The names below are the neighbours' own, read in their designs; a track checks them in the code when it starts.

### 5.1 Part 48 (`docs/design/part-48.md` 10; answered, nothing assumed)

| What | Exact form | Used by |
| --- | --- | --- |
| The module's layer | `templates/modules/work/module.json` and `objects/*.json`: `key: "work"`, `rank: 40`, `requires: {}`, `when: { <field unit, panel nodes>: ["unit"] }`, `types`, `extensible: { work_order: { class: null }, work_line: { class: null } }`, `tables`. Roles without `grants`. The column of the field `unit` is `optional: true`. Tested with `composeStack(['work'])` and `composeStack(['unit', 'work'])` of `@erp/config/testing` | TWRK1S04, each track with types |
| Words | `defineWord('work_order', { en, sv })` in `packages/industry-packs/src/words/work.ts`; `$t(words:work_order.many)`; `wordsOf(ctx, language)` | TWRK1S04 |
| Pack section | `defineSection('work', 'work', schema, neutral)` in `src/sections/work.ts`; read with `packSection(ctx, 'work', { classKey })` when it is about a unit, `packSections(ctx, 'work')` for a list of all | TWRK1S05, TWRK2, TWRK9, TWRK10 |
| Finding a unit | `findUnits(ctx, { identifier })`: at most 10; one with `released: true` only once had that identifier and is never chosen by itself | TWRK1S12, S17 |
| Whose it is | `unitHolder(ctx, unitId, at)`: `own`, `other` with `ownerTypeId`, `ownerId`, or `unknown` (also when the reader may not see it). `unitHoldings(ctx, unitIds)`, at most 200 | TWRK1S12, TWRK5S02, TWRK10S04 |
| Readings | `addUnitReading(c, { unitId, value, at, source, key })` answers `{ accepted: true, lowerThanLast }` | TWRK1S12, TWRK11 |
| Costs | `addUnitCost(c, { unitId, kind, amount, legalEntityId, date, holdingId, source, key, note? })` answers `{ id, repeated }`; `reverseUnitCost(c, { costId, key, note? })` answers `{ id, repeated }`. **Always with `holdingId`.** Kinds used: `work`, `part` | TWRK5 only |
| Its rule D21 | Work a customer pays for is never passed to `addUnitCost`. Our follower refuses by the order's kind, not by its caller's word | TWRK5 |
| Locks | Our own rows, then `lockIdentifiers`, then `lockUnits`. Part 48 never takes a caller's lock. We never call part 50 or part 15 while a unit is locked | all |
| Without a person | `unitsJobCtx(tx, why)` for reading, `unitsJobChange(tx, db, { why, requestId })` for writing (A48-50-6, accepted, board order 227; in `main` since pull request 193, section 18 of `part-48.md`; TWRK5S02 looks at TIP2's code first) | TWRK5S02 |
| Panels | `registerRecordPanel({ on, key, feature, labelKey, order, needs, Component })`, block `module_panels` with `on: 'work_order'` (TIP14) | TWRK1S16a, S17 and later screens |

We do not call `moveUnitState`: a job never writes a unit's state. We do not call `registerSaleOwner` or `setUnitPurchaseCost`: we neither sell nor buy. `unit.cost.added` is not needed.

### 5.2 Part 50 (`docs/design/part-50.md` 5; answered)

| What | Exact form | Used by |
| --- | --- | --- |
| Checklists on an order | `startChecklist(c, TemplateRef & { id?, subject, fillerId?, title? })`, `checklistOf`, `checklistsOn`, `lockChecklist(c, { id, by })` answers `{ version }` or refuses `not_complete`; `ensureChecklistTemplate(c, { originKey: 'work.<pack>.<key>', name, doc })`; the parts `ChecklistFill` and `ChecklistView` | TWRK7 |
| Links for people without an account | `defineLinkAction({ key, feature, input, output, maxDays, maxUses, title, view, run })`, `createActionLink(c, { action, subject, expiresAt, language?, replaces? })`, `revokeActionLinks`. The mechanism is part 50's: 32 random bytes, only the SHA-256 is stored, the token stands behind `#`, limits per address and link, opening changes nothing | TWRK7 |
| The stage | `finishStep(c, { subject, stepId, source })`, `reopenStep(c, { subject, stepId, source, reason })`, `stepsOn(ctx, subject)` | TWRK5S04 |
| Forgetting a person, files outside records | `registerPersonEraser`; `takeFiles`, `releaseFiles`, `registerFileHolder` in `packages/server/src/files/take.ts` | TWRK1S14a, TWRK6S05 |

**What part 50 asks, answered:**

| Asked | Answer |
| --- | --- |
| A54-1 `openJobForStep` | **Yes**, in **TWRK2S02**, where ready-made jobs are: `openJobForStep(c, { workTemplateId, subject, step, key }): Promise<{ id: string } \| null>`. It makes an internal order with the lines of the ready-made job, the unit when the subject is one, and `origin_type`, `origin_id`, `origin_key` from `step` and `key`. The same `key` gives the same order again. `null`: no such ready-made job, or no legal entity can be found. Whichever of TWRK2 and TPREP2 merges second adds the line `setJobOpener(openJobForStep)` |
| A54-2 finish and reopen from the present state | **Yes**: the follower `stage` (6.7). Q54.504 now says: "finishes the step again when the order itself had reopened it" |
| A54-3 `daysOff(db, { orgUnitId, from, to }): Promise<string[]>` | **Yes**, exactly so, in TWRK3S08a: the days off of the branch and those of all branches, as `YYYY-MM-DD`, sorted, each once, at most 366 days asked |
| A54-4 `module_panels` with `work_order` | **Yes**, in **TWRK1S16a** (they name TWRK2) |
| A54-5 costs of outside work never hold a transport ordered there | **Yes, by construction**: this part never books outside work, transport or fees on a unit (D16) |

### 5.3 Parts 15, 49, 52, 53, 55 and 57

| Part | What | Used by |
| --- | --- | --- |
| 15 (T15Q) | `createDraftInChange(c, { legalEntityId, currency, customerId \| null, buyer?, lines, … })` answers `{ id, lineIds, events }`; refuses `buyer_incomplete`, `unknown_entity`, `no_lines`. A private person is invoiced with `customerId: null` and `buyer` | TWRK2S08 |
| 53 (TFIN13) | `defineDraftSource({ key: 'work', owns, moved, removed })`; `removeDraftInChange`; `creditedLines` | TWRK2S09a, S09b |
| 53 (TFIN9) | We register `defineBillingSource({ typeKey: 'work_order', read, claim, release })`. `read` is `billableWork(ctx, ids)` in the shape `BillableItem` (one per order, `part` as in A53-54-2, each line with `sourceLineId`); `claim` is `claimBilling(c, { invoiceId, items })` and refuses `already_billed` with the invoice's id; `release(c, { invoiceId, items, reason })` concerns only these orders and does nothing the second time. **One invoice for several jobs is TFIN9's**, deposits are TFIN6's | TWRK2S08, S09 |
| 53 (TFIN5) | `setLineUnit(c, { invoiceLineId, unitId, role: 'other' })` for each line of an order with a unit, if TFIN5 is in `main` | TWRK2S08 |
| 53 (TFIN12) | Books units in the ledger from supplier bills. We write no ledger entry (D16) | |
| 49 (TBUY6) | `defineModuleStop({ key, title, features, reading: 'goes_on' })` for `work` and `messages`; `defineJob` with `stop`; the error `MODULE_STOPPED` | TWRK1S09, TWRK6S08 |
| 52 (TSAL1) | `holdUnit(c, { unitId, purpose: 'job' \| 'loan', from, to, source })`, `releaseUnit(c, { source, at })`, inside our change; a second release does nothing | TWRK11 |
| 52 (TSAL11, TSAL15) | `requestSignature(c, { file, signers, source })`, event `signature.completed { source, fileId, sha256 }`; `mayContact(ctx, subject, 'service_reminder')` and `recordContact(c, …)` in the change that sets `sent`, with the row's id as key: `mayContact` alone starts no interval and gives no `stopUrl` for the letter | TWRK7S06, TWRK10S05 |
| 55 | TRNT5 uses `work.orders.open` and the event `work.order.moved`. TRNT4 calls `setPartPlaces(read)` with ids only | TWRK1, TWRK4 |
| 57 (TFIG3) | `capacityTotals` (TWRK3S08a), `attendanceTotals`, `workTimeTotals`, `attendanceEntries`, `workTimeEntries` (TWRK8S07b), `billedTimeTotals` (TWRK2S10), `partsSalesTotals` (TWRK4S07), `openWork(ctx, { orgUnitId? })` (TWRK1S07). Totals take `{ from, to, by: 'user' \| 'orgUnit' \| 'day', orgUnitId? }` and answer minutes, split at midnight of the legal entity's day; `partsSalesTotals` takes `by: 'orgUnit' \| 'month'` and answers money. **In the form of TFIG3's Q57.63**: they use the policy and the store in the `ctx` they are given and do not ask again for a named action or a setting; for other persons TFIG3 passes what its own check allowed. Our own procedures ask for `people_figures` and `figures.people` themselves before they call them. There is **one** setting `figures.people`, part 57's (TFIG6); whichever of TWRK8 and TFIG6 is first makes it in part 57's form | |

### 5.4 Needs for the board, in exact wording

| Id | To | Wording | Until then |
| --- | --- | --- | --- |
| A00-54-1 | keeper (chain A) | "Part 54 brings 61 procedures and 19 tables into K1, which stands at 240 of 240 seconds. The split of `kpi:k1` (board order 65) must be in main before the second track of part 54 closes." | TWRK1 measures; a track that would pass the limit waits with its closing |
| A12-54-2 | T12I (chain A) | "`privacy/` has one list for all modules: the table `tenant.redactions` (`keep`) and `redactLater(tx, { forId, typeId, id, fieldIds })`, which upserts one pending row per `forId`, type and record and takes the union of the fields (`forId` is the erased person: the id of the subject's record, or the member's user id); whichever of TPREP1, TWRK1 and T12I is first makes both. `redact_values(type, id, fieldIds)` blanks these fields in every row of `record_versions` and of both audit tables for that record, whatever its time, also when the record is deleted or no longer exists, and a field the schema does not know by its id. The `redact` operation works the pending rows off, each in a transaction that first takes `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))` (not granted: stop until the next operation), then takes the pending row `for update` before it blanks, so that fields a `redactLater` adds meanwhile are not lost, and marks the row done in that same transaction. A replay hook `privacy.redactions` (in `REPLAY_REQUIRED`) sets every row pending inside every swap; the handler of `tenant.restore.applied` asks for the operation, and so does an erasure. An erasure is reported as done when no row with its `forId` is pending. T12I's own replay calls no registered eraser. This replaces every earlier wording (board orders 269, 271 and 285)." | TWRK1S14a makes the table and `redactLater`; the rows wait, and nothing blanks history or audit (4.5) |
| A12-54-3 | The restore (T12E, T12I, chain A; board orders 310 and 313) | "After a swap no record of the tenant has a version a client could have seen before the swap: every record the swap replaces gets a version above the greatest it had live, as the swap already does for the configuration. Otherwise a phone or an open form that holds version N meets version N again with other content, and its save passes the check; that concerns every restored record, not only an erased one. Read in the code, not reproduced: chain C's test shows whether it is so." | The eraser alone raises the versions of the records it empties inside a swap by 1,048,576 (4.5); other restored records stay as they are today |
| A48-54-10 | TIP2S01 (part 48) | "The registry of typed tables gets `owner?: { table, column }`: the store locks that row `for share` before a row of the table, as `lockWithParents` does for documents, and asks no document state. `typeOn` lets `insertSystemRows`, `writeSystemColumns` and `readChildren` work on a table with system columns that is no document. New: `removeSystemRows(c, { typeId, ids })` for tables with `rows: 'system'`. `updateComputed` sets `erp.computed_write` = `on` for its own statement on a table with `owner` or a guard." | TWRK1S02 adds it |
| A48-54-11 | TIP2S07 (part 48) | "`unitReadings(ctx, unitId, { from? }): Promise<{ measure: string; amount: string; at: Date }[]>`, newest first, at most 200, empty for a caller to whom `usage_amount` is hidden. And in words what `unitHolder` answers for a consigned unit; part 54 reads it as: never `own` for a loan or a reminder, and a cost goes by `unitHoldings`." | TWRK10: a rule by usage falls back to months |
| A15-54-1 | T15Q (chain C) | "`createDraftInChange` (part 53 calls it Q15.104, step T15QS04) is needed by TWRK2S08 with `customerId: null` and `buyer`, inside our change and without a commit of its own. Main's copy of T15Q's spec has neither the requirement nor the step: please bring both to main before T15Q starts that far." | TWRK2S01 to S07 are built; S08 waits |
| A16-54-1 | T16C, T17S (chain C) | "One hook in the posting of a stock move: `registerStockHolds(read: (tx, pairs: { warehouseId: string; productId: string }[], move: { sourceTypeId: string \| null; sourceId: string \| null }) => Promise<Map<string, bigint>>)`: the quantity held by others per pair, asked after the balance rows are locked; a move that would leave less than that on hand is refused with `reserved`. A `count` and an `adjustment` are never refused: what is not there cannot be held. No reader registered: nothing changes." | TWRK4S04 adds the hook itself, one call, with T16C's tests unchanged |
| A16-54-3 | T16C (chain C) | "`NewMoveLine` takes `value?: { amount: number; currency: string }` on a receipt, in place of `unitCost`: it is kept in a new optional system column `given_value` of the stock move's line, and `toPlanLines` uses it as the line's value instead of `valueOf(qty, unitCost)`." | TWRK4S06 adds it, additive (migration 5442), with T16C's tests unchanged |
| A49-54-1 | TBUY5, TBUY6 (chain C) | "Part 54 never books a cost of kind `outside`, `transport` or `fee` on a unit. A supplier's bill for work on a job reaches the unit through the split of the bill (`rt_buying_bill_share`) and nowhere else. Asked, not needed: in the split, a unit can be found by the number of a work order (`WO-…`); we give `unitOfOrder(ctx, number): Promise<{ orderId: string; unitId: string; holdingId: string \| null } \| null>`." | The person chooses the unit, as for every bill |
| A49-54-2 | TBUY6 (chain C) | "Two keys are registered by part 54: `work` with every feature `work.*`, and `messages` with `messages.staff`, both `reading: 'goes_on'`. `platform.feature_stops` of part 54 is dropped." | Staff take the features out of the plans |
| A50-54-1 | TPREP2 (chain D) | "The reopening reason we send is the code `order_reopened`, not a text." | The code is shown as it is |
| A50-54-2 | TPREP1 (chain D) | "Whichever of TPREP1, TWRK1 and TWRK6 is first makes `packages/server/src/privacy/erasers.ts` and `packages/server/src/files/take.ts` in the form of part 50's 5.2; the others only add their line." | as worded |
| A50-54-3 | TPREP2, TPREP4 (chain D) | "`finishStep`, `reopenStep`, `stepsOn` and `revokeActionLinks` can be called from a job without a person, as part 48 allows with `unitsJobChange`." | The followers `stage` and `links` act for a person (4.4) |
| A50-54-4 | TPREP1 (chain D) | "`eraseChecklists` is a core that takes `tx` and the subject (or an id), with a thin function around it that takes `c`, so that a replay inside a restore can call it for a subject that is not on part 50's own list. The core takes no lock of its own (the thin function does), and it does not throw for a subject without checklists. Called again for a subject it emptied before, it changes nothing and does not throw." | The replay leaves such an order's checklists and writes an audit row with its id |
| A52-54-1 | TSAL1 (chain C) | "`holdUnit(c, { unitId, purpose: 'job' \| 'loan', from: Date, to: Date \| null, source })` answers `{ held: true }` or `{ held: false, reason: 'unit_taken' }`, takes the unit's lock itself, in the caller's change; `to: null` holds until `releaseUnit(c, { source, at })`, which does nothing the second time." | TWRK11 waits |
| A52-54-2 | TSAL11 (was TSAL4) | "`requestSignature(c, { file: { id, sha256 }, signers, source })` and the event `signature.completed { source, fileId, sha256 }`; a request can be taken back with `cancelSignature(c, { source })`." | The report is signed on paper or on the screen. **TWRK7 no longer needs it**: its step S06 is built when TSAL11 is there, by whichever comes second |
| A52-54-3 | TSAL15 (was TSAL7) | "`mayContact(ctx, { typeId, id }, purpose: 'service_reminder'): Promise<boolean>`: refusal and shortest interval." | Reminders reach staff only. **TWRK10 needs no track of part 52**; a rule for customers cannot be switched on before |
| A53-54-1 | TFIN9, TFIN13 (chain C) | "`claim` locks the orders by id and must be called **before** any lock on a unit or a stock balance. `moved`, `removed` and `release` of part 54 lock no order and change no line: they write down that the order is to be looked at again, and the lines are freed a moment later, or at once by the next `read` or `claim` of that order. So they may be called while units are locked, as at the posting of a credit note." | as worded |
| A53-54-2 | TFIN9 (chain C) | "An order can be billed in more than one go. `read` gives `part` = `''` the first time and `'2'`, `'3'` … afterwards, so your unique link per job and part holds." | Later bills of one order go the ordinary way (`work.billing.create`) |
| A57-54-1 | TFIG3 (chain C) | "Attendance and time are TWRK8's, capacity is TWRK3's, billed time is TWRK2's: parts sold are TWRK4's: TFIG3 needs TWRK8 and TWRK4 as well." | TFIG3's tracks file names both, or its figures from us stay behind stand-ins that say "not there yet" |
| A12-54-1 | T12I (chain A) | "`privacy.eraseMember` calls a second register beside `registerPersonEraser`: `registerMemberEraser({ key, erase(c, { userId }) })` in the same file, in the same change." | Staff run it from the runbook (4.5) |

## 6. Server

Code: `packages/server/src/work/` and `packages/server/src/messages/`; contracts `packages/api-contract/src/contract/{work,messages}.ts`. `packages/server/src/work/system.ts` is the only file that writes system columns (section 20). Creating and editing orders, ready-made jobs, rates, days off, advice and rules is **ordinary editing of records** through the procedures that exist. Lines can be edited that way too; the order's page uses `work.orders.lines` and `work.lines.save` for the reason in section 7. Slots are written by our procedure only.

Every procedure of ours follows the same order: feature on; the person's own store reads the record (else `not_found`); `allows(type, action, id)`; lock the order; look again; write through the system store; audit row and event in the same `commitChange`. What comes back is read with the **person's own** store, never with the system store. **Locks, always in this order:** person (time only); orders by id; their lines (4.3); stock balances; identifiers; units; the rest, `work_follow` last. A procedure that needs none of one kind leaves it out. **Whatever is called from an invoice's change or a unit's change locks no order**, it only wants a follower. The answer by link is the one case in which something comes before the order: part 50's link row; nothing of ours touches a link row while it holds an order (6.2).

### 6.1 Procedures

Class is the assistant's (section 9): r = read, w = write, a = always asks, n = never. "Action" is a named action on `work_order` unless another type is named.

| Procedure | Feature | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `work.orders.open`: order with lines, from a ready-made job, a unit or another module, in one command | `work.orders` | create order | w | TWRK1 |
| `work.orders.move` `{ id, to, expectedVersion }` | `work.orders` | action `move`; to `done`, `closed` and back also `finish` | w; cancel: a | TWRK1 |
| `work.orders.summary`: possible moves with what stands in the way, money state, what waits (`work_follow`) | `work.orders` | read order | r | TWRK1 |
| `work.orders.lines`, `work.lines.save`: the lines of one order for whoever may read or change that order (section 7) | `work.orders` | read order; update order | r, w | TWRK1 |
| `work.follow.retry` `{ orderId, follower, today?, accept? }`; `today` only where the row stands at `month_closed`, `accept` only at `changed_by_hand`, else `not_applicable` | `work.orders` | action `finish`; for `own_costs` also the tag `cost` | w | TWRK1 |
| `work.jobs.apply` | `work.estimates` | update order | w | TWRK2 |
| `work.estimates.send`, `.withdraw` | `work.estimates` | action `estimate` | a, w | TWRK2 |
| `work.estimates.answer`: staff write down what the customer said | `work.estimates` | action `estimate` | a | TWRK2 |
| `work.lines.reopen` | `work.estimates` | action `estimate` | a | TWRK2 |
| `work.billing.preview` | `work.billing` | action `bill` | r | TWRK2 |
| `work.billing.create`: one draft invoice for one order | `work.billing` | action `bill` and create invoice | a | TWRK2 |
| `work.billing.skip`: closed without an invoice, with a reason from a list (`goodwill`, `warranty`, `billed_elsewhere`, `mistake`) | `work.billing` | action `bill` | a | TWRK2 |
| `work.people.list`, `.set` | `work.planning` | action `people` | r, a | TWRK3 |
| `work.slots.save`, `.remove` | `work.planning` | action `plan` on the order, read by the caller | w | TWRK3 |
| `work.planning.board`: people, slots, away, days off, capacity, overlaps | `work.planning` | action `plan` | r | TWRK3 |
| `work.planning.suggest`: free times | `work.planning` | action `plan` | r | TWRK3 |
| `work.absence.ask`, `.cancel` | `work.planning` | every member, own | w | TWRK3 |
| `work.absence.decide` | `work.planning` | action `approve` on `work_absence` | a | TWRK3 |
| `work.time.start`, `.stop` | `work.time` | own time, on an order one may read | w | TWRK8 |
| `work.time.save`, `.submit`, `.remove` | `work.time` | own time, not approved | w, w, a | TWRK8 |
| `work.time.decide` | `work.time` | action `approve` on `work_time` | a | TWRK8 |
| `work.time.day`: my jobs, my running time | `work.time` | own | r | TWRK8 |
| `work.time.totals` | `work.time` | own; others with action `approve` | r | TWRK8 |
| `work.time.toLine`: a line's hours from the approved time | `work.time` | update order | w | TWRK8 |
| `work.stations.list`, `.set` | `work.attendance` | action `people` | r, a | TWRK8 |
| `work.stations.code` | `work.attendance` | action `station` | n | TWRK8 |
| `work.attendance.clock` | `work.attendance` | own | n | TWRK8 |
| `work.parts.choose` `{ orderId, lineId?, productId, quantity?, commandId }`: a product onto a line, new or existing (`fillPart`, 6.6) | `work.parts` | update order | w | TWRK4 |
| `work.parts.hold` | `work.parts` | action `parts` | w | TWRK4 |
| `work.parts.release` | `work.orders` | action `parts` | w | TWRK4 |
| `work.parts.take`, `.giveBack` | `work.parts` | action `parts` | a | TWRK4 |
| `work.parts.toLine`: a line's quantity from what was taken | `work.parts` | update order | w | TWRK4 |
| `work.parts.holds`: which orders hold a product | `work.parts` | read product | r | TWRK4 |
| `work.loans.out`, `.back`, `.cancel` | `work.loans` | action `lend` | a | TWRK11 |
| `work.reports.build`, `.sign` | `work.reports` | action `report` | w, a | TWRK7 |
| `work.estimates.link`: address for the customer | `work.reports` | action `estimate` | a | TWRK7 |
| `work.sources.search`, `.take` | `work.catalogues` | action `parts` or `estimate` | r, w | TWRK9 |
| `work.reminders.list`, `.settle` | `work.reminders` | action `remind` | r, w | TWRK10 |
| `messages.threads`, `.open`, `.change` (title, members, leave, mute), `.list`, `.send`, `.remove`, `.read`, `.file` | `messages.staff` | member of the conversation | r, w, a, r, a, a, w, r | TWRK6 |

61 procedures for tenants, none for staff. K1 has 240 today and is near its time limit, so ordinary editing gets none of ours, and each track measures K1's time in its measuring step.

### 6.2 Estimates

`send` works in one change: refuse unpriced lines; number the version; mark the earlier open one `replaced`; set the chosen lines to `asked`; queue the job that makes the PDF. The estimate can be handed out only when its file exists. `answer` takes `{ estimateId, approve: lineIds, decline: lineIds, by, how }`, must name every line of the version once, and works once: a second answer gets `estimate_answered`. All approved lines together can be more than the company's limit for an answer without a signature; then `how` must be `signature`.

A setting says whether work may start before an answer (default yes) and from which amount an answer is needed before billing (default none).

**When an estimate ends** (withdrawn, replaced, answered by staff, order cancelled) its link must end too. The link's row is locked before ours when a customer answers, so we never end a link in the same change that holds our row: the change wants the follower `links`, and that follower calls `revokeActionLinks` in a change that holds no row of ours (`lock: 'none'`, 4.4). **Making a link** (`work.estimates.link`) locks no order either, since `replaces: true` ends earlier link rows; it reads the version, makes the link and wants `links`, so a link made in the very moment a version ends is ended too. In between the link finds an estimate that is not `open` and answers "This has been answered or changed". A `run` never relies on the link being alive; it looks at the version under the order's lock.

### 6.3 Billing

`work.billing.create`: lock the order; take the billable lines without an invoice that are not declined and not asked; refuse with `unpriced_work`, `approval_needed`, `internal_order` or `nothing_to_bill`; create the draft with `createDraftInChange` through the caller's own store; `claimBilling` writes `invoice` and `invoice_line` into the lines. All in one change, so there is never an invoice without marked lines or the reverse. **A person who may not see prices cannot bill** (`prices_hidden`): the amounts would be on the invoice.

**Goods or services.** Every draft line carries `supply`: `goods` for lines of kind `part`, else what the line says. Without it an invoice line counts as a service, and a part sold to a business in another EU country would land in the wrong box. Lines of kind `outside` propose services; the person changes it when the supplier sold a thing.

**Who is invoiced.** `customer` (a company): `customerId`. Else `contact` (a person): `customerId: null` and `buyer` with name, address, country and e-mail as the caller may read them; what is missing is answered as `buyer_incomplete` with the names of the fields. Neither: `no_customer`. The invoice of a private person carries no link to the person; the order does.

**Amounts.** Each line goes over as quantity, unit price, discount and tax code, and the invoice calculates with `packages/tax`. Nothing is added up here and sent as a sum, so no rounding of ours reaches an invoice. The estimate uses the same calculation; when the tax code or rate changed between answer and invoice the invoice is right and the preview says that the total differs from the estimate.

**When the invoice changes.** An invoice is posted and credited while its units are locked, so nothing in its change may lock an order (A53-54-1). `moved`, `removed`, `release`, the posting, and the job `work.on_records` for a deleted invoice or a deleted invoice line only want the follower `billing`. That follower, under the order's lock, **settles** the order from the invoices as they are:

| It finds | It writes |
| --- | --- |
| A line whose invoice line is gone, or on a deleted draft | `invoice` and `invoice_line` empty: the line is free |
| A line whose invoice line now stands on another draft (drafts put together keep the ids of their lines) | the new `invoice` |
| All lines of the order on a posted invoice credited in full | these lines free; it can be billed again. **Only a `closed` order goes back**, to `done`; one in work stays where it is |
| A freed part line whose **posted** invoice line had a product | that invoice line into `left_with` (6.6) |
| `not_billed` (closed by `.skip`) | nothing, until a person moves the order again |
| A part of them credited | figures only |
| Posted, and lines left / nothing left to bill | `bill_state` `part` / `billed`; `billed_on`, `billed_minutes`, `billed_net`; `billed` and `done`: the order is `closed` |

**Credited in full** means: for every line of the order on that invoice, the net amounts of the credit lines that point at it (`creditedLines` of each **posted** credit note whose `credits` is this invoice, several added up) reach the line's net amount, **and at least one posted credit line points at one of these lines**: an invoice with nothing but lines at 0.00 would else count as credited without any credit note, and be billed without end. One per invoice, not per line, or a line at 0.00 beside others would hold the order for good. **Read in one statement**: our lines, their invoice lines and the invoices these stand on now. Read in two, a line could be seen on a draft that is put together with another a moment later, be freed, and be billed twice.

The same function `settle` runs first in `work.billing.preview` (in memory), `work.billing.create` and `claimBilling` (written, under their lock), so a person who deletes a draft and presses "bill" again a second later never waits. Every move to `done` wants `billing` too: an order that was billed while it was in progress closes itself when it is finished. Events may come late, twice or in another order.

A deleted draft cannot be brought back: the record store has no way to undo a deletion. If one is ever built, the restored line is refused where our line is already on another invoice; that sentence stands in the spec of TWRK2 for whoever builds it.

`billed_minutes`: a work line with a rate counts its quantity in hours, else its `planned_minutes`. `billed_net` is the sum of the posted lines less credited ones, in the order's currency.

### 6.4 Planning

`packages/scheduling` gets one pure file, `people.ts`: `dayPlan({ hours, daysOff, away, slots, from, to })` gives, per person and day, minutes available, planned and over, and the pairs of slots that overlap. Days are days in the person's time zone, so the day the clocks change has 23 or 25 hours. An approved absence takes its exact span out of the capacity; a requested one does not (B 13.07).

### 6.5 Time

At most one running entry per person for work and one for attendance: two partial unique indexes, so no race can break it. `start` on another job stops the running one in the same change if `switch: true`, else answers `time_running`. Both accept an earlier time, at most 24 hours back, marked `entered later`. An entry that runs longer than 16 hours is shown as forgotten and cannot be submitted before its end is corrected. Nothing stops by itself: an invented end would be a false record.

The cost of an entry is written at approval: minutes times the person's cost per hour **in the order's legal entity** on that day, rounded once, half away from zero, in that entity's currency (D24). No cost is set for that entity: the entry is approved, its cost is empty, and the order says "cost of an hour missing"; it is never zero by itself. On a unit of our own `own_costs` then stops with `cost_missing`; when the cost is set, *Try again* fills the empty costs of the order's approved entries and books them. Approved entries cannot change. When the approved hours of an order exceed those on its lines, billing shows the warning `hours_not_billed`, and *Use the approved hours* on a work line (`work.time.toLine`) writes what no other work line covers yet into its quantity (a fixed price covers its planned minutes), in hours with two decimals, rounded up; a person can change it. Someone with `approve` can take an approval back, with an audit row, as long as the order is not closed.

The code at the entrance: `HMAC-SHA-256(secret, station id, number of the 30-second window)`, 10 characters. The current and the previous window are accepted. Wrong codes: 10 per person and 10 minutes, then `too_many`. The screen is shown by a signed-in member whose role has the action `station` and nothing else.

### 6.6 Parts

`hold` locks the stock balance (T16C's own lock), compares on hand less what other orders hold, and writes a row. `take` posts one issue move with the row as its source, in the same change, and keeps the cost at which it left. `giveBack` makes a row of its own, `returned`, that names the taken one, and posts one **receipt** with that row as source: the quantity that comes back at its share of the cost it left with, dated today. T16C's receipt takes a price per unit in whole cents, and 2 of 3 pieces that left for 10.00 are 6.67, which no such price gives; so the line of a receipt gets a value of its own (A16-54-3). The last piece brings the rest of the cost, so taken less returned is exact to the smallest unit. An issue is booked with the reason `sale` for a customer's order and `internal_use` for an internal one, the receipt with `return` and `internal_use`, so that T16L puts both on the same account. More than was taken and not yet returned is refused. A row whose line has an invoice cannot go back: a credit note comes first.

**Whose rights.** A module's role has no right on stock moves, so a worker cannot post one with their own store. After our own checks (action `parts` on the order; the warehouse is one the person may read, or stands in the setting `partsWarehouses` of the order's branch, and belongs to the order's legal entity) the move is made with the store `stock` of section 20 (`person: false`). The answer holds no cost.

Choosing a product copies its unit, purchase cost and selling price into the line (B 14.01). A mechanic sees neither price nor cost, and the store drops hidden values that a person sends without a word. So `fillPart` reads and writes them with the module's own stores after the caller's right on the line was asked, and its answer names only the fields the caller may see; otherwise every part a mechanic picks would stop the bill as unpriced and be missing in the list below cost. A part bought for the job alone is a line of kind `outside` with its cost typed in, without stock.

**One issue, not two.** T16I can take the goods of a posted invoice out of stock by itself. A line of an order whose parts were taken must not leave the stock again: a draft line **with parts taken and not all given back** goes to the invoice as goods **without** `productId`, with the product's name as text, so T16I has nothing to move. **A part line nobody took keeps its product**, whether TWRK4 is not there yet, `work.parts` is off or the person went on past the question: then T16I takes it out of stock as for every invoice. `partsTaken(tx, lineIds)` in `work/ports.ts` says for which lines **more was taken than came back** (a line whose parts all came back counts as not taken); it looks at rows and not at the feature, and answers none until TWRK4 registers it. What is lost for a taken line: a revenue account set on that one product; the sale goes to the account for goods. The settings page says so. **Once a line is on an invoice, a draft too, its parts stand still**: `hold`, `take` and `giveBack` first run `settle` under the order's lock, also with `work.billing` off, so that a draft deleted a moment ago stands in nobody's way, and then refuse `line_billed`. Otherwise a part taken after the draft was made would leave the stock once with the order and once with the invoice. And a line with parts **held and not taken** cannot be billed (`parts_held`, not to be waved through): the posting would be refused by the hold itself. The person takes them or lets them go first.

**Credited, and billed again.** T16I takes goods out for a posted invoice and does not put them back for a credit note (part 16, D18). So `settle` writes the posted invoice line into `left_with` whenever it frees a part line whose **posted invoice line had a product** (a line with taken parts had none there, so it gets no mark); it does not look for a stock move then, because T16I issues by a job and may leave its move as a draft (Q16.33). **From then on that line goes to every invoice without `productId`**: a rule of `claimBilling` (TWRK2S08), with or without TWRK4. The mark is never taken off, by nobody: T16I's job may still be on its way or its draft be posted later, and a line billed with the product again would then leave twice. The preview says "This part was on invoice 1043 with its product; where stock follows invoices it leaves for that invoice. To take it or bill it with its product, add a new line and remove this one." `hold` and `take` refuse such a line with `goods_left` and the same words (TWRK4). A deleted draft or drafts put together leave no such mark, since nothing had left. The order's line keeps the product for lists and figures. A product line that nobody took from stock, without `left_with`, stops billing with the warning `part_not_taken`; the person takes it or goes on, and then it is billed with its product. When something was taken, not all of it came back, and the difference is **not the line's quantity**, billing stops with `part_quantity_differs`, with both numbers and the button *Bill what was taken*, which sets the quantity (`work.parts.toLine`); a person who means it goes on with `accept`; the question says that the stock does not change for the difference, since the line leaves without its product.

**A taken part that comes back after a partial credit** cannot be given back here, since its line stays billed: the receipt is booked in stock by hand, and the order's part cost is not corrected.

**When a feature is off, does its billing check still speak?** One that **refuses** (`parts_held`) looks at rows and always runs, as does the rule for `left_with`. One that only **asks** (`part_not_taken`, `part_quantity_differs`, `hours_not_billed`) runs only while its feature is on.

**The period.** A taking dated in a closed month is refused by T16C (`period_locked`); a return is always dated today.

### 6.7 Own units

**Which orders.** Kind `internal`, not cancelled, finished at least once, and with a **holding that bears the cost**: the unit's `own` or `consigned` holding on the day the order was made, else on the day of the first finish. None: nothing is booked and the order says "This unit is not ours, so it has no cost there" (D23). The holding is found once, with `unitHoldings`, and written into the order's system column `holding`. A sale afterwards changes nothing: a repair begun before the sale, or under warranty after it, stays with the holding it was made for.

**What should stand** (`ownCosts`, pure): `work` = sum of the costs of approved entries; `part` = sum of the costs of taken rows. An order that is reopened keeps what stands; a cancelled one should have nothing.

**The follower `own_costs`**, wanted by finishing, cancelling, time decided and parts taken or given back after the first finish:

1. order locked; read entries and rows; per kind, *target* = what should stand, *standing* = the sum of `work_unit_costs`; equal: nothing to do;
2. the row to change is the one with the highest `no` that is not `accepted` and whose month is open, both for the order's legal entity and for the holding's (`assertPeriodOpen`, area `sales`; the margin belongs to the holding's company). The first row has the day of the first finish in the legal entity's zone. Only accepted rows: a new row, dated today. No row with an open month: `stopped`, `month_closed`. *Book it today* (`work.follow.retry` with `today: true`) then writes a further row, `no` + 1, with today's date and the difference;
3. `lockUnits`; its new amount = target less the **other** standing rows; `reverseUnitCost` for its entry, key `work:<order>:<kind>:<no>:<round>:back`; `addUnitCost` with the new amount, the holding, the order's legal entity as `legalEntityId`, key `work:<order>:<kind>:<no>:<round + 1>`; an amount of zero is only the taking back, and one below zero is right too: the target can fall below what a person accepted, and part 48 takes negative amounts; the row with the new `cost_id`, `amount` and `round`. All in one change.

Sums are in the order's legal entity's currency, which is the currency of entries and moves; no rate is used here. Part 48 converts into the holding's currency. When an entry of ours was taken back by hand in the unit's costs, `reverseUnitCost` refuses; the follower then stops with `changed_by_hand` and touches nothing. *Leave it as it is* (`work.follow.retry` with `accept: true`) marks the row `accepted`: it counts as standing with its amount, has no entry, and is **never again the row to change**; a later difference goes into a new row, `no` + 1. Example: 100 booked, taken back by hand, accepted; 20 more approved: 20 is booked, not 120.

**Nobody else books this work.** `outside`, `fee` and transports are not booked here (D16); the page shows them with "comes with the supplier's bill". TFIN12 takes nothing from us; the ledger does not know own work, as part 53 says.

**The follower `stage`** looks at the order as it is. It has an origin that is a step (`openJobForStep`), or its ready-made job is the `workTemplateId` of exactly one open step of the unit (`stepsOn`): then `done` or `closed` calls `finishStep`, any other state but `cancelled` calls `reopenStep` with `order_reopened`, the order as source both times. `reopenStep` opens only what this order had finished. So finishing again after a reopen **finishes the step again when the order itself had reopened it**, and moves nothing when a person moved the step meanwhile. `cancelled` calls neither, unless the order had finished the step: then `reopenStep`. `checklist_missing` and `photos_missing` are **no refusal**: part 50 has written down that our work is done and finishes the step itself when the checklist is complete, so the change must stay. The follower is `done` and the order shows "The work is done. The checklist is missing". `unknown_step` and `card_ended` are "nothing to do".

### 6.8 Reminders

The follower `reminders`, wanted by finishing: for each rule that fits, it marks an earlier `planned` row of the same unit and rule `replaced` and writes one with the new date. A partial unique index allows one `planned` row per rule and subject. Without a unit the subject is the customer or contact. A date falls on the last day of the month if the month is shorter. `work.reminders.due` runs daily for companies that have the feature: it takes rows whose date, less the days of notice, has come, looks again whether the unit is still the customer's (`unitHolder`), and tells staff, or sends an e-mail if the rule says so and `mayContact` agrees.

### 6.9 Messages

A direct conversation has the key of its two people, sorted, unique per company: opening it twice gives the same one. A group has at most 50 members; anyone in it can add people and leave, only its founder or, if gone, its oldest member can remove others. New members see messages from the moment they joined. Text is plain, at most 10,000 characters. A record link is stored as `#[type/record]`; its name is looked up for each reader with their own store, and someone without the right sees "a record you cannot open" and no name, type or picture. A mention reaches only people who are in the conversation. A file is handed out only after the check that the reader is a member who may see that message, and only when the virus check is clean. A removed message keeps its place and time; its text is erased and its files are deleted.

No procedure, export of an admin or support access shows a conversation to someone who is not in it. The export of a whole company for the owner's legal duties contains them, as it contains everything; the page of the module says so.

### 6.10 Events and audit

| Topic | When | Who listens |
| --- | --- | --- |
| `work.order.moved`, `work.order.finished` | state changed; finished | workflows, parts 50, 55 and 57 |
| `work.follow.wanted` | something is to follow | our job only; offered to no workflow, webhook or live update |
| `work.estimate.sent`, `.answered` | | PDF job, notices, part 52 |
| `work.time.decided`, `work.absence.decided` | | notices, part 57 |
| `work.part.taken`, `.returned` | | part 57 |
| `work.report.signed`, `work.loan.back` | | parts 50, 52 |
| `messages.sent` | with the feed subject of each member | live update, notices |

Events carry ids, never text, prices or names. Each procedure that writes leaves one audit row: `work.<thing>.<action>` with ids and the old and new state. For messages the audit row says that members changed or a message was removed, never what it said; sending writes `messages.sent` with the conversation's id only. Audit rows about absence never carry the kind or the note.

### 6.11 Jobs

| Job | Queue | Starts | Twice or killed |
| --- | --- | --- | --- |
| `work.follow` | automation | `work.follow.wanted`; *Try again* | 4.4: one row, `done` = the value seen |
| `work.follow_sweep` | automation | hourly | only wants what waits |
| `work.on_records` | automation | `record.deleted` and `invoicing.document.posted` only, never every saved record | calls `wantFollow` only, for orders whose lines name that invoice or line; one indexed read and an end for every other company |
| `work.erasures.after` | bulk, feature `core`, no stop | two minutes after an erasure or a replay | the second pass (4.5); under the shared lock, else again later |
| `work.estimate_pdf`, `work.report_pdf` | pdf | estimate sent, report built | stores the file in one change with the record locked: only if none is set, the record has the version the job read, and no row `record` stands (4.5) |
| `work.reminders.due` | bulk | daily | first works out rows made with an older version of their rule; state looked at again; mail by key |
| `messages.sweep` | bulk | daily | keeping time, files without a message |

### 6.12 The module's feature off, or stopped for all

| What is open | While it is off or stopped | When it comes back |
| --- | --- | --- |
| Orders, lines, estimates, plans | Our pages, menu items and **procedures** are gone (`MODULE_STOPPED` with the notice under a stop, where reading goes on). The records stay (part 48, D2): whoever has the right still finds, exports and changes orders and lines through the ordinary procedures for records, and the guard and the system columns hold there as always | Followers bring up to date what was changed meanwhile |
| A clock that runs | Runs on: nobody invents an end. After 16 hours it is `forgotten` | The person corrects the end |
| Parts held for orders | Stay held: T16C's hook reads the rows, whatever the feature says, so nobody sells what is promised. An admin who gives the module up releases them first; the settings page says how many there are. `work.parts.release` belongs to `work.orders`, so it works while only `work.parts` is off; with the whole module off the runbook has the call for staff (`releaseHolds`, by company) | As they were |
| A unit held by a job or lent | Stays held (TSAL1's row) | The return is written |
| Lines on a draft invoice | The invoice belongs to part 15 and goes on. `removed`, `moved` and `release` run without asking our feature; the follower waits | Lines and `bill_state` are settled by the sweep, within the hour, or at once by the next billing |
| Links to customers | Part 50 answers "Not available at the moment"; an answer is not taken | They work until their end date |
| Followers | Rows wait (4.4), also through a restore | The sweep takes them, oldest first, within the hour; what is too old is in the table of 4.4 |
| Reminders | None goes out | A row whose `due_on` is before today is told to staff in one notice with the number, **never** sent to a customer |
| Erasing a person, a restore, removing files | Never wait for a feature or a stop | |

## 7. Who may do what

Rights are role rules checked on the server. The module brings five roles as a start (`for: "choose"`), which a company can change or ignore, and one for admins with everything of the module's own types **but the kind and note of absences** (tag `absence_reason`), because part 48 gives that role by itself to everybody who may manage members. Only the person and those with `approve` see why somebody is away; the worker's and the manager's role show the tag, all others hide it. That is a default and no lock: an admin who may change roles can show the tag to themself, with an audit row, and a support sign-in as an approver reads what that approver reads. Every finer right is a named action; a module's role has no `grants` (part 48, D5). Named actions on `work_order` (13 of at most 20): `move`, `finish`, `estimate`, `bill`, `plan`, `people`, `parts`, `lend`, `report`, `remind`, `station`, `people_figures`, `export`. On `work_time` and `work_absence`: `approve`.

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
| `people` (hours, cost per hour), `people_figures` | no | no | no | yes |

The fifth role, **Entrance screen**, has only `station` with a read rule that matches no order.

**"Planned on".** Part 12's link rules follow a type's **own** reference fields, one step, so a rule cannot walk from a slot to its order. The order therefore has the system column `slots` (a multi-reference, at most 100 ids). The worker's rule on orders is `via: slots`, and on `work_slot` it is `person = user.id`: `read` for orders of another branch, `update` for all.

- **Slots are written by one procedure**, `work.slots.save`. The caller needs the action `plan` on the order, asked of the caller's own store, for the order the slot leaves and the one it goes to. Both orders are locked by id and their `slots` written in the same change, so the right begins and ends at once. The store does not check whether a person may read the record a reference names; with ordinary editing a planner could point somebody else's slot at a foreign order. That is why slots are not ordinary records.
- **What a planned worker sees inside the order.** Lines and parts hang on the order, and a rule for them would need two steps. `work.orders.lines` and `work.lines.save` (and the lists of parts, estimates and reports) therefore read through a **store for one order** (`packages/server/src/work/order-store.ts`): the caller's own policy, in which, for the module's child types that the caller's role allows at all, the **link rule over `order`** is replaced by "belongs to this order" (a condition a company itself put on lines, for instance "no lines of kind fee", stays and must hold as well), after the caller's own store has read the order; and that of `create` and `update` only after it has allowed `update` on the order. Fields and tags stay as they are, so hidden prices stay hidden. The page uses it **only where the caller's own rights do not reach the lines** (`work.orders.lines` answers `own: false`); everybody else edits lines through the ordinary procedures, which are the ones that can wait without a connection (T21C). Its lists and searches elsewhere show a lent worker no lines; the order's page does.
- **When a slot goes.** An order of another branch disappears at once. An order of the own branch stays readable, as all of them are, and can no longer be changed. A slot that is merely **past** keeps both rights until the order is closed: that is meant, since people finish the paperwork a day later.

**What "no figures about persons" means, and what it does not.** `figures.people` governs the **ready-made** figures of **recorded** time: totals and planned against worked per person in `work.time.totals`, on screen 12 and in part 57. The plan (screen 8, `dayPlan`) shows planned of available minutes per person whatever the setting, since nobody can plan without it. Nor does the setting hide the entries: whoever may approve time must be able to read it (`permissions.md` 3.11: an action needs `read`), so an approver sees each entry of the people of their branch, and finds these entries in ordinary lists and in the general totals of the app, which can add up any field a person may see, in exports, through the public API and through the assistant. The settings page and C54-1 say so in plain words. **The stricter way costs five or six steps:** `approve` cannot stay an action on `work_time`; the right moves and the roles change; a store for the approver; screen 12 through procedures; `work.time.toLine` and `hours_not_billed` through the module's store; part 57's `workTimeEntries` and `workTimeTotals` (its Q57.63 changes); a right and an export for wages; KWRK3's cases; an independent review.

A procedure that would need a hidden field says so instead of leaking it: a worker who takes a part below cost gets no message about it; the service manager sees it in the list (B 14.07). `below_cost`, `billed_net` and the totals carry the tags of what they are made of.

## 8. Scale and reliability

- **5,000 companies.** Two timed jobs: `work.reminders.due`, daily, and `work.follow_sweep`, hourly, both only for companies with the feature and both one read of a partial index when there is nothing to do. Everything else starts from an event of one company.
- **Large companies.** Orders, lines, time and parts have indexes that start with `tenant_id` and then branch and state, order, or person and start. The board reads at most 100 people and 31 days.
- **Killed or run twice.** Sections 4.4 and 6.11. Every state change locks one order and is one transaction.
- **Normal pages.** No new request, no new query and no new code in the first load for pages without the module. Messages add one subject to the live update that is already asked for.
- **Off for one company** (at most 30 seconds) **or for all** (TBUY6, at most 10 seconds): 6.12.
- **A supplier that is down.** Only `work.sources.search` answers `source_unavailable` after 8 seconds. Orders, parts and billing do not call suppliers.
- **Old data.** Orders, time and reports are business records and stay as long as invoices do. Messages: C54-2.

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
| `states` | words for the eight states | the eight keys only |
| `orderTypes` | key, word, colour from the design tokens | 30 |
| `jobs` | ready-made jobs with minutes and lines, **without prices** | 200 |
| `checklists` | points of a report by order type, turned into a template of part 50 with `ensureChecklistTemplate`, `originKey` `work.<pack>.<key>` | 20 |
| `reminders` | proposed rules: order type or class, months 1 to 60 or usage | 30; they start switched off |
| `sources` | keys of suppliers for technical data, from the registry in code | 10 |

The general word is `work_order` in the pack's words, not in this section. Extra fields of order and line are the pack's ordinary fields (part 48). The section is a schema of `packages/industry-packs/src/sections/work.ts` and can give **nothing else**: no feature, no right, no state, no code, no formula, no price, rate or tax, no address of a server (part 48, D11). Without a pack the neutral value holds: no jobs, one order type, the module's own words.

TWRK1S05 writes the section for the three packs that part 48 builds: `boats` ("yard job"), `vehicles` ("work order") and `services` ("visit"; it has no unit, and this module is its core). TIP4 proves `services` with a sample until then.

## 11. Limits

| What | Limit |
| --- | --- |
| Lines per order | 500 |
| Estimate versions per order | 50 |
| Lines of a ready-made job | 100 |
| Photos and files per order | 25 MB each, 20 per field (the store's limit) |
| Slots per order | 100 |
| People on the board, days | 100, 31 |
| Slots per person and day | 50 |
| Absence: length, notice back | 366 days, 90 days |
| Time entry: length, earlier start | 16 hours, 24 hours with `start`; 31 days with `save` |
| Approving at once (time) | 200 entries |
| Stations per company | 50 |
| Code at the entrance | 60 seconds, 10 wrong tries in 10 minutes |
| Part rows per line | 50 |
| Open loans per order | 5 |
| Link for an estimate | until its end date, at most 60 days; one answer |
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
| 6 | Writing `status`, `invoice`, `approval` or `cost` through ordinary editing, an import, the public API or a workflow | System columns: the store refuses them to a person, and on an order and its lines our own guard (4.3) holds the rest; T15D's trigger is for documents only | KWRK3 |
| 7 | Billing the same work twice from two windows, or through TFIN9 at the same time | Lock on the order and D6 | KWRK1 |
| 8 | Approving one's own time or leave, also through a changed `person` | The person of the entry is compared with the caller; `person` cannot change | KWRK5 |
| 9 | Recording time for a colleague | `start`, `stop` and `clock` have no person in their input | KWRK5 |
| 10 | A planner or the assistant asks why someone is away | Only spans leave the server; kind and note are read with the reader's own rights on absences | KWRK3 |
| 11 | Reading a conversation by its id, its file's id, a feed subject, a search or an export; an admin adds themself | Membership is checked in the same query; a file is found only through its message; only members add; messages are not in search | KWRK6 |
| 12 | A link in a message to a record the reader may not see | Looked up as the reader | KWRK6 |
| 13 | A mention used to reach or probe people outside | Only members; an unknown id is plain text | KWRK6 |
| 14 | Deleting an order to hide a cost or a cash job | Guard 4.3 number 3 for billed orders and booked costs; `onDelete: block` of estimate, slot, time, part, loan and report for the rest; cancelling leaves an audit row | KWRK1, and a case in each track with a child type |
| 15 | A slot on an order its maker may not read, to open it to oneself or a friend | Slots are written by `work.slots.save` only, which asks the caller's own rights on both orders; no ordinary editing of slots (section 7) | KWRK3 |
| 16 | Widening one's rights through the store for one order | It is made only after the order was read with the caller's own store, for that one id, for child types the role allows at all, and keeps every hidden field (section 7) | KWRK3 |
| 17 | A bill for a customer's work booked as a cost of a unit, or the same work on the unit twice | The follower judges the order itself: `internal` only; outside work is never booked here (D16) | KWRK14 |
| 18 | Goods leaving the stock twice, on the order and on the invoice | A line with taken parts goes to the invoice as goods without the product, or T16I leaves it out; a line on an invoice can no longer be taken (6.6) | KWRK7 |
| 19 | Finding out whose a unit is, or that costs exist, by trying an internal order | It is allowed on every unit; "not ours" is said only to who may see the holder (`unitHolder` answers `unknown` otherwise) | KWRK3 |
| 20 | Choosing the day or month a cost lands in | The day is the first finish, a system column; *Book it today* needs `finish` and the tag `cost` and leaves an audit row | KWRK14 |
| 21 | Taking more parts than exist, or parts held for another job | Lock on the balance; hook in the posting of T16C | KWRK7 |

**A customer through a link**

| # | Attack | Defence | Proven by |
| --- | --- | --- | --- |
| 22 | Guessing or changing a link | Part 50's links: 32 random bytes, only the SHA-256 is stored, the token stands behind `#` and so in no log; one estimate, one answer; limits per address and per link | KWRK8 |
| 23 | Answering an old version, a changed price, or lines of another order | The answer names the version; its lines cannot change while it is open; ids outside it are refused as a whole | KWRK8 |
| 24 | Answering twice, or both by link and by staff | One answer under the lock on the order | KWRK8 |
| 25 | Reading more than the estimate through the link | The page shows a fixed list of fields of that version: no cost, no notes of staff, no names of workers, no other jobs | KWRK8 |
| 26 | A forwarded link: someone else accepts | It proves possession only. The page asks for a name, staff see when and how; above the company's limit a signature is needed (6.2) | KWRK8, a test of the limit |
| 27 | A link that still opens after the version was withdrawn, or after a restore | The version is looked at under the order's lock, whatever the link says; an ended link is `keep` (4.6) | KWRK8 |
| 28 | A link made by someone who has since lost the right or left | Part 50 looks at the maker's membership when it is used; the company sees it as ended and makes a new one | KWRK8 |
| 29 | Text typed by the customer that is code or a trap for the assistant | At most 2,000 characters, shown as text, marked as from outside | KWRK8 |

## 13. KPIs

All run with `node tools/kpi/work.mjs --only KWRK<n> --gate`. The file is made by whichever of TWRK1 and TWRK6 measures first.

| KPI | Target | How it is measured | Track |
| --- | --- | --- | --- |
| KWRK1 once only | 0 double effects in 1,000 rounds of 8 callers at once finishing, billing and deleting; every line on at most one invoice | two processes on one database | TWRK1 (finish), TWRK2 (bill) |
| KWRK2 speed at size | with 1,000,000 orders and 5,000,000 lines, one company holding 200,000 orders: list page p95 at most 300 ms, `move` at most 200 ms, board of 100 people and 14 days at most 400 ms. **Measured as the worker**, whose link rule over `slots` is the slowest, and as the service desk | filled with `insert … select … from generate_series`, as `tools/perf/seed.ts` does | TWRK1, TWRK3 |
| KWRK3 hidden stays hidden | 0 hidden prices, costs or reasons in every answer, error, event and PDF of the module, for the 4 roles and the admins' role; 0 system columns written by ordinary editing | every procedure with every role, marked values searched in the raw answers | TWRK1, then each track adds its cases |
| KWRK4 the plan is right | 0 differences in 10,000 random weeks against a slow second calculation, with days off, absences and changes of the clock | pure test | TWRK3 |
| KWRK5 time is right | 0 people with two running entries in 500 rounds at once; minutes exact; 0 self-approvals; 0 codes accepted after 60 seconds or from another station | two processes, moved clock | TWRK8 |
| KWRK6 messages | 0 of 2,000 attempts by non-members succeed; sending p95 at most 200 ms; shown in an open conversation within 6 s, elsewhere within 16 s, in 95 % of cases | real server, 200 people | TWRK6 |
| KWRK7 parts reconcile | after 2,000 random holds, takes and returns: stock, holds and cost of every order exact, also after billing with T16I on; 0 holds above stock; one part followed from purchase to job | against T16C and T17S | TWRK4 |
| KWRK8 answers by link | 0 of 1,000 forged, old, foreign or second answers accepted; one of 8 answers at once | real server | TWRK7 |
| KWRK9 killed half-way | killed after each write and started again, or run twice: same final state, 0 double costs, files or reminders | fault at every step of section 6.11 | each track with a job |
| KWRK10 costs others nothing | 0 more requests and queries, and at most 1 kB more code in the first load, on pages without the module; 0 more jobs per saved record, 1 per deleted record | compared with the base commit | TWRK1, TWRK6 |
| KWRK11 off and on | one company off and on again, and the stop `work` for all: what was finished meanwhile is followed up within the hour after it comes back, once; 0 rows lost in 1,000 orders, also when 2,000 rows of features never switched on wait beside them; back after 200 days (the test writes old times into `wanted_at` and `due_on`, since nobody can move the database's `now()`), and restored while off: exactly what 4.4 says is caught up, and 0 messages to customers; a clock, a hold and a draft invoice are as they were | running server, old times in the rows | TWRK1, then each track with a follower |
| KWRK12 reminders | 10,000 visits: one reminder each, 0 after a newer visit; the daily job for 5,000 companies with 20 due each at most 15 min with 4 workers | moved clock | TWRK10 |
| KWRK13 suppliers | supplier silent, slow, wrong or hostile: answer within 9 s, 0 other procedures slower than 10 %, 0 secrets in logs | stand-in with faults | TWRK9 |
| KWRK14 own units | in 1,000 random orders with late time, returns, reopening, cancelling, a sale in between and a closed month: the unit's standing entries of kinds `work` and `part` from orders equal a second calculation, on the right holding; 0 entries from customer orders; 0 customer invoices from internal ones | against TIP3 | TWRK5 |
| KWRK15 forgotten stays forgotten | after erasing 100 customers and 20 members, and after a restore to a point before it, **also when an order had been unlinked from the person or deleted between the point and the erasure**, when a field was tagged `personal` only after the point, and after a second restore: 0 texts lost that were written after the erasure (but for the cases design 4.6 names), 0 marked names, texts or files of theirs in the tables and files of the module and in the search index, and every record with an old text in history or audit on the list for redaction (with A12-54-2 in `main`: 0 there too); invoices' basis unchanged | marked values searched in the database and the object store | TWRK1, then each track with personal data |

## 14. Feature keys

All new, all off, each in `packages/config/src/features.ts`:
`work.orders` (needed by all other `work.` keys), `work.estimates`, `work.billing`, `work.planning`, `work.time`, `work.attendance`, `work.parts`, `work.own_units`, `work.loans`, `work.reports`, `work.catalogues`, `work.reminders`, `messages.staff`.

Without `invoicing` there is no `work.billing`; without stock no `work.parts`. A key whose need is missing counts as off and says why in the settings. **A workshop alone** (B 13.01) has `work.orders`, `work.estimates`, `work.planning`, `work.time` and invoices, and no sales module: TWRK1's acceptance runs exactly that company.

**Module stops** (TBUY6): `work` with every key `work.*`, `messages` with `messages.staff`.

## 15. Tracks

| Track | Name | Needs | Steps | May start early |
| --- | --- | --- | --- | --- |
| TWRK6 | Messages between staff | TUI01 | 13 | S01 to S08 need nothing; held only by order 61 |
| TWRK1 | Work orders | TIP2, T15D, TIP14, TUI01, TSAL0 | 24 | S06 (pure) at once; S01 to S03, S07 to S11 when T15D is in main; S10a, S10b and S14a when TSAL0 is in main (the core of followers, erasers, redactions) |
| TWRK2 | Ready-made jobs, estimates, billing | TWRK1, T15I, T15Q, TFIN13 | 17 | S01 to S06 without T15I, T15Q and TFIN13 |
| TWRK3 | Planning, people, absence | TWRK1 | 15 | S01 (pure) at once |
| TWRK8 | Time and clocking in | TWRK3 | 15 | S05 (pure) at once |
| TWRK4 | Parts on a job | TWRK2, T16C | 12 | S01 and S02 when TWRK2 is in main |
| TWRK7 | Service report; the customer's answer by link | TWRK2, TPREP1, TPREP4 | 14 | S01, S02, S04 when TWRK2 is in main |
| TWRK5 | Costs and stage of own units | TWRK4, TWRK8, TIP3, TPREP2 | 9 | S01 (pure) at once |
| TWRK11 | Loans; units kept by a job | TWRK1, TSAL1 | 7 | S02 against the stand-in when TWRK1 is in main |
| TWRK9 | Suppliers' catalogues and technical data | TWRK2, TIP7 | 10 | S01, S02 at once |
| TWRK10 | Service reminders | TWRK1 | 10 | S01 (pure) at once |
**11 tracks, 146 steps.** The first cut had 75, the design before the fit 108. What was added in the fit: a step for every screen (23), followers, forgetting and restore, the opener for part 50, the functions for part 57.

"May start early" means building on the branch. It is safe because those steps touch no code that the missing need will bring: they are pure, have tables of their own, or talk to a stand-in in `ports.ts`. No track merges before its needs, and by order 61 none is released before TIP2 and TIP8 are in main or in the lane as code.

**What can be built before which track of part 48 is in `main`** (on the branch, released by the chain session):

| Before | What |
| --- | --- |
| TIP1, nothing of part 48 needed | TWRK6 whole but for its two screens, which need TUI01; TWRK1S06 (pure); TWRK3S01; TWRK8S05; TWRK5S01; TWRK9S01, S02; TWRK10S01 |
| TFIN13 (part 53; its tracks file is not in `main` yet, so `coord.mjs` keeps TWRK2 closed until it is) | TWRK2S01 to S08, once TWRK1, T15I and T15Q are there |
| TIP8 (needs TIP1; T15D for the tables) | TWRK1S01 to S03 and S07 to S11 on test objects; S02 adds what TIP2S01 has not brought yet |
| TIP2, after TIP8 | TWRK1S04, S05, S13, S14a, S14b; and with them TWRK2S01 to S06, TWRK3S02 to S08, TWRK8S01 to S07 |
| TIP14 | with TUI01: every screen that is a block on a page; the order's page (TWRK1S16a, S16b, S17) |
| TIP3, after TIP2 | nothing but TWRK5S02 onwards waits for it (costs); TWRK11 needs TSAL1, which needs TIP2 only |
| TIP7 | TWRK9S03 onwards |
| TIP4 | nothing waits: the lines in the three packs are written in TWRK1S05 and join TIP4's packs when both are there |

**Who else must know.** TFIG3 needs TWRK8 as well as TWRK2, TWRK3 and TWRK4. TFIN9 uses `claimBilling`. TSHO11 (online booking) uses `work.orders.open` and `work.planning.suggest`, TSHO12 (requests of partners) `work.orders.open`. TRNT5 uses `work.orders.open`.

**Merging two customers (part 52, A00-52-2).** Once `TSAL6` is in `main`, the tables of this part with a pair of type and record id get part 52's `registerRecordMerger` or a line why not (check `merge-tables`). `TSAL6` writes the lines for the tables that are in `main` that day; a later track writes its own.

## 16. Screens

A screen is built with its feature (rule 16 of `autobuild/RULES.md`); none is left for later and no line goes into `autobuild/UI_DEFERRED.md`. For each one: the parts of `autobuild/designs/vanyre/` (the board is named), every state (loading, empty, error, locked, no right, not connected), from 360 points wide and on a desk, both text directions, keyboard and screen reader (WCAG 2.2 AA), texts in the catalog in English and `ar-XB`, what may be pressed from the server's `can`, and a case in `pnpm test:a11y`. One browser file per screen with one flow (screens 2 and 13 are built in two steps and have one per step); a track adds at most 60 seconds of browser time; the other states are component tests. Blocks are in `packages/blocks/src/blocks/work/` and `.../messages/`, get data only through hooks of `@erp/blocks`, and name their feature. The menu, the shell and the tokens are not changed; a page or a settings route is one line in TUI01's lists.

**1. Orders** (TWRK1S15; `BlockBoard`, `LeadsDesktop`, `LeadsMobile`). *Who*: read orders. Page with two views: the list (the existing block) with branch, state, type, responsible, due; and the block `work_board`, a column per state with its count, a card with number, title, unit, due, who, and a mark for "late" and "waiting for". Dragging calls `work.orders.move`; a column where the card may not go is greyed while dragging, and a refusal says what stands in the way. Phone: one state at a time with a row of states above. *Empty*: "No orders yet" with *New order*. `e2e/work-orders.spec.ts`.

**2. An order** (TWRK1S16a: head, moves, *What waits*, comments, history, files and `module_panels`; TWRK1S16b: the lines; `BlockDetail`), blocks `work_order_head` and `work_lines`, the block `module_panels` with `on: 'work_order'`. Head: number, title, state as word and colour, the next move as the main button, the others in a menu, each with what stands in the way. Lines: add, change, tick, sort; prices and costs only when the server sends them; "unpriced" as a mark. *What waits*: a quiet row per stopped follower with its reason and *Try again*. Comments, history and files are the blocks that exist. *Locked*: a closed order is read only and says why. Phone: head stays, lines as cards. `e2e/work-order.spec.ts`, `work-order-lines.spec.ts`.

**3. New order, and orders elsewhere** (TWRK1S17; `BlockForm` in a drawer). First "For a customer" or "For ourselves", then the unit by any identifier (a unit that once had it says so and is not chosen), customer proposed from the holder, title, type, due. Opened from the list, a unit, a customer, a person. The panel `work_orders` (order 40) on `unit`, `customer` and `person`: open orders first, then done ones, *New order*. `e2e/work-open.spec.ts`.

**4. Settings: work orders** (TWRK1S18; `NavSettingsV2`): `/settings/work`. *Who*: `customize`. The settings of Q54.110 in plain words with their effect, order types, what the industry brought. Later tracks add a section each. `e2e/work-settings.spec.ts`.

**5. Ready-made jobs and rates** (TWRK2S11; `LeadsDesktop`, `BlockForm`). Two lists with a form; a job shows its lines and minutes and "3 lines have no price yet". On an order: *Add a ready-made job*. `e2e/work-jobs.spec.ts`.

**6. Estimate** (TWRK2S12; `BlockForm`, `BlockDetail`), panel `work_estimates` (order 20) on `work_order`. Choose lines, valid until, see the total, send; versions with state and PDF; *Write down the answer*: per line yes or no, name, how. A line without a price is named and stops the button. `e2e/work-estimate.spec.ts`.

**7. Billing one order** (TWRK2S13; `BlockForm`), a drawer from the order's head, and the panel `work_billed` (order 40) on `invoice`: which orders are on it. What will be billed, what is left out and why, who is invoiced, the total, "6 hours worked, 4 billed", "3 taken, 4 on the line" with a button that puts it right; *Make a draft invoice*, *Close without an invoice* with a reason. Several orders at once is TFIN9's page. `e2e/work-billing.spec.ts`.

**8. The plan** (TWRK3S09; `BlockCalendar`), block `work_plan`. *Who*: `plan`. Rows are people, columns days (one day, a week, two weeks): slots, "Away" without a reason, days off, a bar with planned of available, overlaps outlined with a word, not by colour alone. Orders without a time stand beside and are dragged in; the same by keyboard (*Plan …* opens a form with free times from `suggest`). Phone: one person or one day. `e2e/work-plan.spec.ts`.

**9. People, hours and days off** (TWRK3S10; `NavSettingsV2`): `/settings/work/people`. *Who*: `people`. Hours, time zone, branch, capacity, cost per hour and legal entity with "valid from"; days off by branch. `e2e/work-people.spec.ts`.

**10. Leave** (TWRK3S11; `BlockForm`), page *Leave*. Everybody: my requests, *Ask for leave*, *Cancel*. With `approve`: requests to decide with who else is away then. Kind and note only to the person and who decides. `e2e/work-leave.spec.ts`.

**11. My day** (TWRK8S08; `LeadsMobile`), block `work_day`, for the phone first. Today's jobs in order, one large *Start*, the running one on top with its time and *Stop*; *I started earlier*; *Enter time*; "You forgot to stop yesterday" with the correction. No price or cost anywhere. *Not connected*: jobs are readable, start and stop say that they need a connection and offer *Enter time* afterwards. `e2e/work-day.spec.ts`.

**12. Time to approve** (TWRK8S09; `LeadsDesktop`). *Who*: `approve`. Each entry by itself, under its person and day: order, from, to, entered later, forgotten. **No sum per person and no comparison of planned with worked** while `figures.people` is off; with it on, both appear for those with `people_figures`. Choose, *Approve*, *Send back* with a word. `e2e/work-approve.spec.ts`.

**13. Entrance** (TWRK8S10a, stations S10b; frame of `SignIn`; `NavSettingsV2` for `/settings/work/stations`). The screen: company, time, a large code to scan with the same characters below, seconds left; nothing else. The phone: scan or type, *In* or *Out*, what was written. *Not connected*: the code disappears and says so. `e2e/work-entrance.spec.ts`, `work-stations.spec.ts`.

**14. Parts of a job** (TWRK4S08; `BlockForm`), panel `work_parts` (order 30) on `work_order`. Choose, where it lies and how many are free, *Hold*, *Take*, *Give back*; "Held for WO-000123" or "for another order". Phone: scan or type the number. `e2e/work-parts.spec.ts`.

**15. Below cost** (TWRK4S09; `LeadsDesktop`). *Who*: read lines with the tag `cost`. A view of lines with branch, order, price, cost, who; the tick "seen". `e2e/work-below-cost.spec.ts`.

**16. Cost on the unit** (TWRK5S05; `BlockDetail`), panel `work_unit_cost` (order 50) on `work_order`, needs the tag `cost`. Work and parts booked, the unit and since when; "Outside work comes with the supplier's bill"; what is stopped, with *Try again*, for a closed month *Book it today*, for an entry changed by hand *Leave it as it is*; which stage was finished. `e2e/work-unit-cost.spec.ts`.

**17. Loan** (TWRK11S04; `BlockForm`), panel `work_loans` (order 60) on `work_order`. Out: unit, to whom, due, reading, rate. Back: time and reading, the fee that follows. "Late since yesterday". Phone first. `e2e/work-loan.spec.ts`.

**18. Report and advice** (TWRK7S10; `BlockDetail`), panel `work_report` (order 70) on `work_order`, panel `work_advice` (order 50) on `unit`. Checklists with `ChecklistFill`, photos to choose, advice, next service, preview, *Sign* on the screen or *Signed on paper*; versions. `e2e/work-report.spec.ts`.

**19. The customer's answer** (TWRK7S11; frame of `SignIn`), a view of part 50's page `/a` in `apps/portal/src/action/views/`, and *Send a link* on the estimate. Per line yes or no, name, a word, *Send my answer*, then what was answered; "This has been answered or changed" for every ended version. No account, no cookie; the portal's bundle test holds. `e2e/work-estimate-link.spec.ts`.

**20. Supplier search** (TWRK9S07; `BlockForm` in a drawer on the lines). Text or unit, what the source says with its name and time, *Take*. *Locked*: no source connected, with the way to the settings. `e2e/work-sources.spec.ts`.

**21. Reminders** (TWRK10S07; `LeadsDesktop`, `BlockForm`). *Due soon* with *New order* and *Done with it*; *Rules*, those of the industry off until switched on. `e2e/work-reminders.spec.ts`.

**22. Messages** (TWRK6S09; `LeadsDesktop`, `LeadsMobile`): conversations on one side, the open one on the other; on a phone one after the other. Unread as a number, mentions marked, a record as a chip or "a record you cannot open", files with "being checked", *Remove*. `e2e/messages.spec.ts`.

**23. New conversation, members, settings** (TWRK6S10; `BlockForm`, `NavSettingsV2`). Choose people, a title for a group; add, leave, mute, remove; `/settings/messages`: how long messages are kept and the sentence that the export of the whole company contains them. `e2e/messages-members.spec.ts`.

Staff of the owner have no screen of ours: the stops are on part 49's page.

## 17. For the owner

Questions with their defaults are C54-1 to C54-6 in `docs/OPEN_QUESTIONS.md`; nothing waits for them. Work that needs a person is under "Part 54" in `docs/HUMAN_TODO.md`: a contract with a supplier of parts or technical data (until then only the stand-in answers and `work.catalogues` stays off), and a lawyer's look at time, leave and messages before `work.time`, `work.attendance` and `messages.staff` are sold in a country.

## 18. Not built

Native apps; Swedish at once; booking by customers online (TSHO11); deposits (TFIN6) and one invoice for several jobs (TFIN9); storage places (TRNT4); mass mail to due customers (TSAL7); own work and parts of an own unit in the ledger (D16; part 53 leaves it out as well: the unit's margin has it, the books do not); payroll and holiday accounts (a balance of leave days is not kept); position of phones, fingerprints, faces; calls and video; end-to-end encryption of messages; messages to customers from here (the inbox); a workflow step that moves an order (a workflow can react to the events); a fixed list of public holidays; repair times of our own; photos on an order without a connection.

## 19. Corrections to the plan and to other parts

- `autobuild/tracks/part-54.json` follows section 15.
- Part 50 names TWRK1 for `openJobForStep` and TWRK2 for the panels; it is TWRK2 and TWRK1 (5.2).
- TFIG3 (part 57): add TWRK8 to its needs. TSHO11 (part 56, online booking; first planned as TSHO4) needs TWRK3, TSHO12 (requests of partners) its own needs in `autobuild/tracks/part-56.json`. Those files belong to their chains and are not changed here.
- The numbers of the build report 13.06 and 13.07 go to TWRK8 and TWRK3; 13.08 to TWRK11; 13.09 to TWRK10; 14.02 to TWRK9; 14.05 to TWRK7.

## 20. Frozen clauses

**One clause changes, in TWRK1 step S02.** `docs/contracts/permissions.md` 6.1 lists the files that may import `@erp/records/system`, and 6.2 says how many entries `system-importers.allow.json` has. Added: `packages/server/src/work/system.ts`.

- *Why it cannot be avoided.* Sections 4.1 to 4.3 need columns that no person can write: the state, the invoice of a line, the customer's approval. T15D gives such columns and writes them only through `@erp/records/system`. The inbox and the schedule have the same kind of file for the same reason.
- *How far it goes.* One file for the whole part. It gives three stores, each limited by `restrictStore`, and nothing else: **`module`** (the module's own types, read and write), **`invoices`** (invoice, invoice line, **read only**; for `settle`, 6.3) and **`stock`** (products and warehouses read only, stock moves and their lines written; for `take`, `giveBack` and `fillPart`, 6.6). Every other type is refused, and so is a write through the reading ones. A store whose types are not in the workspace does not exist. All three are made and reviewed in TWRK1S03 on test objects. The list of types in `stock` is written before T16C's posting code can be read, so **TWRK4S05 may correct that list, and nothing else, under the same kind of independent review**. Each is used only after the caller's own store has allowed the action, or by a follower. What a person gets back is filtered by the caller's own hidden fields.
- *Its own review.* Independent review on Fable before the merge; a `CONTRACT` line in `docs/DECISIONS.md`; the test `system-importers.test.ts` keeps its rule, only its list grows by one.

`packages/records/src` (the member `owner`, `GUARD_CODES`) changes no clause: T15D's clauses speak of documents, and a table with `owner` is none. If TWRK1S02 finds one that does, it records it.

No isolation test and no probe changes: new tables and procedures only add cases. If T15D adds an entry first, the count in 6.2 is one higher; the sentence is written then.
