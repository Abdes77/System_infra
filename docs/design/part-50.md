# Part 50: inspection and preparation

Design of 23 December 2026 (chain D), fitted on 24 December to the reviewed design of part 48 (`docs/design/part-48.md` on `claude/part-48-design`, commit `d412a6926`; "part 48, 10.2" below means its section 10.2). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-50.json`, their specs `autobuild/specs/TPREP<n>/SPEC.md`. Requirement ids are `Q50.<n>`, KPI ids `KPREP<n>`, migrations 5000 to 5099. Facts about code are of `main` at `3dc414200`; code on a branch is named with its branch. What part 48 defines is used here by its name and defined nowhere in this part.

## 1. In plain words

**For an ordinary user.** A checklist is a list of things to look at: "keys: how many", "left side: a photo", "reading: 41,200". You open it on a phone, go section by section, tick, write, photograph, and stop whenever you like; it stays a draft until you say "complete". It works in a cellar without a connection and is sent later. A unit that has come in gets a card on a board. The card moves by itself: when every required step of a stage is done, it goes to the next stage, and the next person gets one notice with a link. You see your own steps, what is late, and when a unit will probably be ready. The unit itself says "in preparation" and "ready" by the same work; nobody writes it twice.

**For an admin.** Everything is off until the company's plan has it. The admin writes the checklists and the processes: stages, steps, which are required, which may run side by side, who does them, how long they may take, who must approve. Each branch and class of unit can have its own process. A change is a new version; cards that are under way keep the version they started with.

**For an outside partner** (a polisher, a photographer, a carrier). The partner gets a link by e-mail, opens it on any phone, without an account. It shows the units the company chose and the steps the partner is to do, and nothing else. The partner confirms, sends photos, and says "done". The link ends on its date, or when the company ends it.

**For the owner's staff.** Staff put the features into plans, install the module "Preparation" with its two pages, and write the industry packs, as for every module. One switch stops a feature for all companies at once. Staff see no checklist, photo or card of a company outside the recorded support access that exists today.

Two companies as a test of every decision: a **boat yard** that takes boats in, checks, repairs, cleans, photographs and sells them at two places; and a **cleaning company** that has no units at all and uses checklists on its jobs and a process for each new customer.

In every built-in text "unit" stands for the pack's word (`$t(words:unit.one)`, part 48, 10.4).

Terms: a **subject** is the record a checklist or a process belongs to; a **card** is one process running on one subject; a **source** is the thing that finished a step (a person, a job, a delivery).

## 2. What exists already and what is reused

| Needed | Exists today | What this part does with it |
| --- | --- | --- |
| Records, rights, hidden fields, history | `packages/records` (`RecordStore`: `get`, `getMany`, `list`, `allows`) | Every subject is read with the person's own store. No record is copied |
| Something that hangs on any record with the rights of that record | Comments: `packages/server/src/comments/store.ts` reads the record first, always | The same pattern for checklists, cards and transports |
| Board | `packages/blocks/src/blocks/board/`: columns are the options of one `choice` field, a move writes that field | Its column, card, scrolling and keyboard parts are taken out into shared parts and used by the new block. The block itself stays as it is |
| Steps one after another, approvals, waits | `packages/workflow`, `packages/server/src/workflows/`: a tree, no steps side by side, no step that waits for something outside | Not used for the process: a card is a state people look at, not a script that runs. Workflows go on starting from record changes |
| Notices with e-mail and push | `notify(tx, …)` with `dedupeKey`, `notifications/kinds.ts` | Six new kinds. "Handing over to the next team" (B 06.04) needs nothing more |
| The unit, its state, branch, readings and costs | Part 48 (TIP2, TIP3): `packages/server/src/units/index.ts` | Called only through `ports.ts` (5.2). No table, state, event or function of a unit is made here |
| A module's pages in a workspace | Part 48 (TIP8): layers in `templates/modules/<key>/`; rank 30 is ours | One layer `preparation` with two pages, no record type, no role (section 8.1) |
| A block on another module's page | Part 48 (TIP14): `registerRecordPanel`, block `module_panels` | Our three blocks are panels (section 8.1). No page of another part is edited |
| Words and starting content of an industry | Part 48 (TIP1, TIP8): `defineWord`, `defineSection`, `packSection`, `packSections` | Seven words, one section (section 10) |
| Files, virus check | `tenant.file_objects`, `files/complete.ts` (`checkUploadStart`, `completeUpload` with `CompleteScope`), job `files.scan`; 25 MB | Reused for staff and links. The website chat already uploads through `CompleteScope` without a member |
| Safe pictures | `safePicture`, planned by TWS18 | Every picture from a link goes through it. TPREP4 needs TWS18 |
| Upload from the browser | None: no screen calls `files.uploadStart` yet | **New**, one helper in `packages/runtime/src/files/`, for every module |
| Working without a connection | Queue, replay, connection (`packages/runtime/src/offline/`, T21A); device key, stores, working sets (`packages/runtime/src/offline-app/`, T21C); all in `main`. Only create, change and remove of records; files left out | Extended by one kind of queue item and one store for files, as design 21, 10.2 says a later part should |
| Links without an account | T20D: planned, read only, one record through a portal role. T20A in `main`: host to tenant, token functions (`newPortalToken`, `portalTokenHash`) | Host and token functions reused; the two token functions move to `portal/tokens.ts`, which holds no session. The mechanism that lets a link do something is **new** (TPREP4) |
| Requests from outside a session | `portalRoutes`, `routes/inbox-widget.ts`; `routeLimiter`; the list `MODULES` in `packages/server/test/network/harden.test.ts` | One more route module, entered in that list |
| Rights of a person who is not there | `principalOf` (`workflows/principal.ts`): the live rights of a member; it works outside a workflow run, and gives a store. It imports the sign-in library, which the portal's bundle may not hold (`packages/server/test/portal/app.test.ts`) | Jobs use it. On a link the same is done by `memberAccess` (6.4), built without the sign-in library |
| Working hours | `packages/scheduling/src/{hours,time}.ts`; no function that adds working time | Reused; `addWorkingMinutes` is added there |
| Outside suppliers | `connectors/store.ts` and `secret-box.ts` (a company's own keys, sealed), `egress().request`, stand-ins by `FAKE_EGRESS_DIR` | The carrier adapter stands on them |
| PDF | `renderPdf` (`adapters/pdf.ts`) takes a ready document | The condition report |
| A repeated command | `packages/db/src/command-log.ts` keeps ids only (type, id, version), never an answer | A repeated `checklists.save` answers the state as it is now (6.2) |
| A stop for all companies | Planned: `defineModuleStop`, `moduleStopped` (TBUY6 of part 49); part 54 planned one more, `platform.feature_stops` (TWRK6) | We define two keys of TBUY6 (section 14) and build no switch |
| Settings of a module | `defineModule`, `MODULE_SETTINGS` | One module `preparation` |
| Files for imports | `packages/server/src/kept-files` (part 40) | Not used: it keeps files for an import, not on a record |

**Packages looked at.** *SurveyJS* form library (MIT): a whole form product with its own look, its editor is not free, and it knows no photos on our storage. *XState* (MIT): our rule for "which step is open" is about 100 lines and must run in the browser and in a transaction. *browser-image-compression* (MIT): the canvas of the browser does the same in about 40 lines. None is taken; no package is added.

## 3. Decisions

| # | Choice | Reason | Rejected |
| --- | --- | --- | --- |
| D1 | **Seven tracks instead of five.** Work without a connection leaves TPREP1 (now TPREP6). The general link mechanism is TPREP4, the partner's links TPREP7 | TWRK7, TSHO4 and TRNT3 need checklists and links but neither a unit, a process nor offline. Now they wait for two tracks without units | Five tracks: three tracks of other parts would wait for T21C and TIP2 without reason |
| D2 | Checklists, cards and transports have their own tables and take their rights from their subject | Section 5.1 | Record types |
| D3 | **An answer is saved per item.** Two people can fill one checklist | Two people walk round a unit from two sides | One document per checklist: the second save would undo the first |
| D4 | When two people answered the same item differently, **both answers are kept** and the checklist cannot be completed until someone chooses | Nothing typed is lost, and a device that was offline never holds an unsolved conflict: anyone can solve it later | A conflict on the device: its owner may be gone when it shows |
| D5 | Templates have versions that never change. A checklist or card keeps the version it started with | What was asked stays provable (B 06.01), a change breaks nothing under way | Moving running cards to the new version |
| D6 | A process is stages with steps; a step may name the steps it waits for. Steps without such a line run side by side within their stage | The whole of B 06.03 in one simple rule that an admin can read | A drawn graph |
| D7 | **A card moves only by finishing steps.** It cannot be dragged | A required check cannot be jumped over (B 06.03) | Dragging: the board would say "clean" when nobody cleaned |
| D8 | A required step can be set aside only by a person with the grant `customize`, with a reason, and it is in the audit log | Real life needs a way out; it must be visible | No way out; or anybody |
| D9 | `finishStep` remembers its sources in a table of its own: reported, and used. A used source moves nothing again; only the source itself, by `reopenStep`, frees its row | The same job sent twice moves nothing, also after a person reopened the step; an order that is reopened and finished again finishes the step again | A column on the step: forgotten at the next finish |
| D10 | Late and idle are found by **one delayed job per open step and per card**, which looks again when it runs | Nothing sweeps over 5,000 companies | An hourly sweep |
| D11 | Working time and dates of a forecast are calculated when read | Never out of date | Stored forecasts |
| D12 | A card made by itself reads the unit with the rights of the person who saved the rule. When that person leaves, the rule stops and the admins are told | No new place with all rights; `system-importers.allow.json` stays as it is | A system store |
| D13 | **Links have their own route, not the portal's calls**: `/api/links/*` on the portal host, before the portal's gate | The portal's gate asks for the feature `portal` and an enabled portal. A company without a portal must be able to give a partner a link. T20D's code is not touched | A fourth kind of access in `portal/rpc.ts` |
| D14 | The token stands behind `#` in the address | It is never sent in a request line: no log, no preview robot and no `Referer` has it | In the path, as T20D |
| D15 | Opening a link does nothing; doing something needs a press on a button | Mail scanners open links | Confirming by opening |
| D16 | What a partner sees is read each time with the present rights of the person who made the link, cut to at most 5 chosen fields | A link never shows more than its maker may see today; nothing of the unit is copied | A copy made at creation: against permissions 5.2 |
| D17 | A link works from any network, also when the company limits sign-in to its own networks | A partner is outside by nature; a link makes no session and reaches nothing a member can. Making a link stays inside the limit, as every member call | Applying the limit: the feature would not work for such companies |
| D18 | Transport works by hand first: a person writes booking number and cost. A carrier's system is an addition | Useful from the first day without a contract | Waiting for a contract |
| D19 | An order whose booking got no answer is **unclear**, and is looked up by our reference before anything is sent again | Two lorries for one unit cost money | Sending again |
| D20 | Photos are made smaller in the browser (longest side 2,048 points, JPEG) before they are sent or kept | A tenth of the bytes, and the place where the photo was taken is removed | Sending the original |
| D21 | The report as a PDF is made from the stored answers when asked for, and kept once the checklist is locked | One truth | A PDF at every save |
| D22 | **What part 50 writes on a unit it writes in its own jobs**, never inside a change that holds a card, a checklist or an order for a person | Part 48's order of locks is: the caller's own, identifiers, units. A card that waits for a unit while a unit's change waits for a card would stop both | Writing in the same change: one more place where two people block each other |
| D31 | **Work that is reported done while something is missing is remembered** (a row of the source with `used_at` empty) and finishes the step as soon as the checklist or the photo is there | A finished job reports once. Refusing it and forgetting it would leave the step open for good | Only refusing; or finishing without the inspection |
| D32 | Audit rows of checklists hold ids, keys and versions; what was typed before stands in a protected table of our own | Whoever may read the audit log would read answers on units they may not see, and an audit row cannot be erased (part 12, 2.33 reaches record values only) | Old answers in the audit row |
| D23 | **The unit's state follows the cards by looking, not by counting events.** The job locks the unit, reads its cards, and sets what they say | Run twice, late or in the wrong order it ends the same | One move per event: two events that overtake each other leave the wrong state |
| D24 | **A process says whether it moves the unit** (`movesUnit`) | A second process on the same unit ("sell the winter wheels") must not turn a ready unit back | Every process moves it |
| D25 | **When a unit leaves** (`delivered`, `archived`), its open cards that move it end by themselves | It can come back; then `unit.received` makes a new card, which an old open one would prevent | Leaving them open: the board fills with units that are gone |
| D26 | **No card for an import.** Whoever wants cards for units that were imported ticks them and starts them | 5,000 imported units would be 5,000 cards on the first day | A question at each import |
| D27 | **A pack's templates are read from the pack until somebody uses or changes one** (section 10) | Nothing is copied into 5,000 companies when a pack changes; a new version simply is there | A job that copies and compares in every company |
| D28 | A rule for the start of cards comes from a pack as a proposal: an admin presses "Use it" once | A rule runs with a person's rights (D12); a pack is no person | Rules that work by themselves with rights of nobody |
| D29 | **Whose unit a rule is for** is part of the rule: own and consigned at first | `unit.received` also comes for a customer's car in the workshop and a boat in storage | A card for every unit in the house |
| D30 | A cost already on the unit is changed by taking back the whole entry and writing a new one | `reverseUnitCost` copies the rate, so nothing is left in another currency (part 48, 10.1, A48-54-5) | Booking the difference |

## 4. Data

Every tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, a line in `client-role.extras.json`; ids from `newId()`, times in UTC. All migrations are additive.

| Migration | Table | Main columns | After a restore | Track |
| --- | --- | --- | --- | --- |
| 5000 | `tenant.checklist_templates` | `id`, `name` (language map), `type_ids` (where it is offered; empty: everywhere), `class_keys`, `live_version_id`, `origin_key` (null: made by the company; `neutral.arrival`, `pack.<pack>.<key>`, `<module>.<key>`; unique per tenant), `origin_sha256`, `changed_at` (when the company first published a version of its own), `archived_at`, `version` | restore | TPREP1 |
| 5001 | `tenant.checklist_template_versions` | `id`, `template_id`, `number`, `doc` jsonb, `sha256`, `published_at`, `published_by`. A trigger refuses every change of a published row | restore | TPREP1 |
| 5002 | `tenant.checklists` | `id`, `template_version_id`, `title`, `state` (`draft`, `complete`), `filler_id`, `completed_by`, `completed_at`, `locked_at`, `locked_by_type`, `locked_by_id`, `report_file_id`, `version`, `created_by`, `created_at`. A trigger refuses every change of a locked row but `report_file_id` from null, and its removal but by the erasure of section 4 | restore | TPREP1 |
| 5003 | `tenant.checklist_subjects` | key `(tenant_id, type_id, record_id, checklist_id)`; `attached_at`, `attached_by` | restore | TPREP1 |
| 5004 | `tenant.checklist_answers` | key `(tenant_id, checklist_id, item_key)`; `state`, `value` jsonb, `note`, `answered_by`, `link_id`, `answered_at`, `rival` jsonb (the other answer, with who and when), `version` | restore | TPREP1 |
| 5005 | `tenant.checklist_photos` | `id`, `checklist_id`, `item_key`, `file_id` (unique per tenant), `position`, `taken_at`, `added_at`, `added_by`, `link_id`, `set_aside_by`, `set_aside_at`, `set_aside_reason` | restore | TPREP1 |
| 5006 | `tenant.checklist_answer_history` | `id`, `checklist_id`, `item_key`, `version`, `state`, `value`, `note`, `answered_by`, `link_id`, `answered_at`, `why` (`replaced`, `not_chosen`, `third`), `at`. Rows are only added; read behind the subject | restore | TPREP1 |
| 5007 | `tenant.preparation_erasures` | key `(tenant_id, kind, key)`; kind `checklist`, `run`, `place`, `partner` (key: the id) or `address` (key: a keyed hash, below); `at`, `by` | **keep**: what was erased does not come back with a restore | TPREP1 |
| 5010 | `tenant.process_templates`, `tenant.process_template_versions` | as the checklist's two tables; the template also has `type_id` | restore | TPREP2 |
| 5011 | `tenant.process_rules` | `id`, `position`, `org_unit_id`, `class_key` (both may be empty: any), `holdings` text[] (options of the unit's field `holding`; at first `own`, `consigned`), `template_id`, `runs_as`, `active`, `stopped_reason` | restore | TPREP2 |
| 5012 | `tenant.process_runs` | `id`, `template_version_id`, `type_id`, `record_id`, `start_key` (unique per tenant), `state` (`open`, `ready`, `closed`, `cancelled`), `stage_key`, `responsible_id`, `started_by` (a person, or the rule's `runs_as`), `started_at`, `ready_at`, `closed_at`, `end_reason` (`by_hand`, `time`, `left`, `subject_gone`), `moves_unit` (from the template's version), `unit_state_before` (`received` or `ready`: where our job took the unit from; empty: it moved nothing), `left_at` (the unit has left since), `checklists_from` (5.1), `moved_at` (its start, last move, readiness, reopening or end), `version`; one open or ready run per subject and template (partial unique index) | restore | TPREP2 |
| 5013 | `tenant.process_steps` | `id`, `run_id`, `step_key`, `state` (`waiting`, `open`, `taken`, `to_approve`, `done`, `set_aside`), `owner_user_id`, `owner_group_id`, `opened_at`, `taken_at`, `planned_at`, `due_at`, `finished_at`, `finished_by`, `finished_source_type`, `finished_source_id` (empty: a person), `note`, `checklist_id` (unique per tenant: a checklist belongs to one step), `work_order_id` (A54-1), `opened_count`, `version` | restore | TPREP2 |
| 5014 | `tenant.process_step_sources` | key `(tenant_id, step_id, source_type, source_id)`; `reported_at`, `used_at` (empty: waits, D31) | restore | TPREP2 |
| 5015 | `tenant.process_stage_times` | `run_id`, `seq`, `stage_key`, `entered_at`, `left_at` | restore | TPREP2 |
| 5016 | `tenant.process_step_files` | `id`, `step_id`, `file_id` (unique), `added_by`, `link_id`, `added_at` | restore | TPREP2 |
| 5020 | `tenant.process_capacity` | key `(tenant_id, template_id, stage_key, org_unit_key)`; `slots` | restore | TPREP3 |
| 5030 | `tenant.action_links` | `id`, `token_hash` (unique per tenant), `action`, `subject_type`, `subject_id`, `language`, `expires_at`, `revoked_at`, `revoked_by`, `created_by`, `created_at`, `last_used_at`, `uses` | **keep**: an ended link never comes back | TPREP4 |
| 5031 | `tenant.action_link_uses` | key `(tenant_id, link_id, command_id)`; `answer` jsonb, `at` | keep | TPREP4 |
| 5032 | `tenant.action_link_files` | key `(tenant_id, file_id)`; `link_id`, `safe_file_id`, `state` (`waiting`, `ready`, `refused`), `used_at` | keep | TPREP4 |
| 5040 | `tenant.transport_places` | `id`, `name`, `address` jsonb, `contact_name`, `contact_phone`, `contact_email`, `org_unit_id`, `archived_at`, `version` | restore | TPREP5 |
| 5041 | `tenant.transport_orders` | `id`, `reference` (unique), `state` (`draft`, `asked`, `booked`, `collected`, `delivered`, `cancelled`, `unclear`), `carrier_key` (null: by hand), `carrier_name`, `connection_id`, `from_place_id`, `to_place_id`, `from_copy`, `to_copy` jsonb (address and contact as they were at the booking), `wanted_from`, `wanted_to`, `asked_at`, `collected_at`, `delivered_at`, `booking_number`, `quote_id`, `book_tried_at` (the carrier was asked to book), `follow_at` (when the carrier is asked next), `arrived_at` (our work after the delivery is done), `delivery_written_at` (when we learned of it), `highest_price_minor` (what the person confirmed), `price_minor` bigint, `currency`, `legal_entity_id`, `note`, `version`, who and when | **keep**: a booking is real outside | TPREP5 |
| 5042 | `tenant.transport_order_items` | key `(tenant_id, order_id, type_id, record_id)`; `share_minor`, `on_unit` boolean, `holding_id`, `cost_entry_id` (the entry of part 48 that stands now), `cost_round` int, `cost_state` (`none`, `booked`, `taken_over`, `month_closed`, `difference_wanted`), `difference_minor` (the amount a booker confirmed), `cost_at` (our last write to the unit's costs or to `cost_state`), `step_id`, `position` | keep | TPREP5 |
| 5043 | `tenant.transport_events` | `id`, `order_id`, `kind`, `carrier_event_id` (unique per order), `at`, `detail` jsonb at most 4 kB | keep | TPREP5 |
| 5060 | `tenant.process_partners` | `id`, `name`, `email`, `language`, `archived_at`, `version`: outside partners, the one place with their name and address | restore | TPREP7 |
| 5061 | `tenant.partner_tasks` | `id`, `partner_id`, `language`, `shown_field_ids` uuid[] (at most 5), `message`, `made_for` (`<step>:<times opened>` when made by itself, unique per tenant; empty by hand), `confirmed_at`, `made_by`, `created_at`, `sent_at`, `closed_at` | restore | TPREP7 |
| 5062 | `tenant.partner_task_steps` | key `(tenant_id, task_id, step_id)`; `position` | restore | TPREP7 |

Twenty-seven tenant tables, no platform table. Numbers by track: TPREP1 5000 to 5009, TPREP2 5010 to 5019, TPREP3 5020 to 5029, TPREP4 5030 to 5039, TPREP5 5040 to 5049, TPREP6 5050 to 5059 (none used), TPREP7 5060 to 5069; the rest is spare. Table names in one line above count one by one in the manifest.

**Files.** A photo or document of this part is a row of `tenant.file_objects` of kind `attachment` that no record holds. When a checklist, step or link takes it, the same transaction sets `uploaded_by` to null and `attached_at` to now, and leaves `type_id`, `record_id` and `field_id` empty. So the daily sweep leaves it alone (it takes only files with an empty `attached_at`), and no record can take it over (a save takes only files uploaded by the person who saves). Who uploaded it is in our table. Such a file is reached only through our own procedures, which read the subject first; `files.download` answers `not_found` for it.

**Guard.** The sweep in `packages/server/src/jobs/file-jobs.ts` asks for an empty `record_id` and an empty `attached_at`, so it passes our files by. A write of the *system* in `packages/records/src/store/attachments.ts` may take files that have no uploader and no record: `takeFiles` therefore comes with a change there, `attached_at is null` for every file that is taken, and a test that a system write with the id of our file answers `unknown_file` (section 21). Our files count in `storage.bytes` as they are (every file that is not deleted counts).

**When a subject is removed.** Everything on it is out of reach at once, because each read starts with the subject. A job on `record.deleted` ends open cards and links. Thirty days after the last record it hung on was removed, a checklist goes with its photos, and a card with its steps, notes and files. These removals and the erasers below never ask whether a feature is on. A checklist that was locked by a report also hangs on that report, so it stays as long as the report does.

**When a person must be forgotten.** For checklists one rule: `eraseChecklists(c, { subject } | { id })` removes the **whole** checklist with answers, history, photos **and its stored report** (`report_file_id`) at once, whatever else it hangs on, locked or not, photos from a link included. Only a file another module made and holds itself (a signed final bill) follows that module's rule. The removal after 30 days takes the same things. It writes the id into `preparation_erasures`, an audit row with id, reason and counts, and the event `checklist.erased`. **The core itself writes all three**, so the restore hook does too; the swap sets waiting events aside before the hooks run (`swap.ts`), so this one is delivered, and an open step that named the checklist gets a new one. Callers: the erasure of a person, for what hangs on the person's record; the owning module for its own subjects (TRNT3: a rental); a person through `checklists.erase` (grant `manageMembers`, a reason; never by the assistant), which says before the yes when a signed document or a rental refers to a locked one; whether a company must keep such a report in spite of the wish of a person is a question of law that T12I decides before it calls the erasers. It and the removal after 30 days are the only two ways past the triggers: both set a mark that lives for the transaction, in one file, `packages/server/src/checklists/erase.ts`.

**Restore and deletion of a company.** Both triggers (a published version, a locked checklist) let `current_user = 'erp_migrator'` through, as `0250_records_storage_state.sql` does: `tenant_fn.restore_swap` and `tenant_fn.purge_tenant` delete and insert our rows as every other table's, and would fail as a whole at the first locked checklist.

**The register of erasers.** `registerPersonEraser({ key, erase(c, { subject, emails }) })` in `packages/server/src/privacy/erasers.ts`, made by TPREP1S10. T12I, not built yet, calls every eraser in the change of `privacy.eraseRecord`, with the person's record and the addresses it held (asked of T12I, section 20). Lines of this part: `checklists` (TPREP1); `processes` (TPREP2), which removes the cards on the person's record whole: run, steps, notes, sources, stage times, files released, steps in partner tasks; it stands before `checklists` in the register and locks partner tasks, then cards, as everywhere; `transports`, which empties the contact of places and of the copies on orders with that address (TPREP5); `partners`, which empties the row in `process_partners` (TPREP7). Until T12I is built the first is done by hand with *Erase …*; for the others the runbook says how, and a single file of a step can be removed by hand (6.1). Each writes the id of what it removed or emptied into `preparation_erasures`, and for each address it was given one row `address`: HMAC-SHA-256 of the address in small letters, with a key derived per company from `TENANT_SECRETS_KEYS` as `secret-box.ts` does, the key's name in front. The removal after 30 days writes no row there: a restore may bring back what was removed for its age only. 

**After a restore**, two things, neither waiting for T12I:

1. **Inside the swap**: the hook `preparation.erasures`, registered with `registerRestoreReplay` in `packages/server-admin/src/restore/preparation-erasures.ts` (the registry is there, and `packages/server` cannot import it). It has a list with one handler per kind of id: `checklist` and `run` are removed, `place` and `partner` emptied. Each gets `tx` and the restore point, so every eraser is a core that takes `tx` and ids, and a thin function that takes `c`. **Only rows whose `at` is later than the restore point, less one minute, are handled**: what was entered rightly after an erasure stays. TPREP1 makes the hook and the first handler, TPREP2, TPREP5 and TPREP7 add theirs. `preparation_erasures: 'preparation.erasures'` stands in `REPLAY_REQUIRED`, so a restore is refused where the hook is not loaded. The hook needs no key: `TENANT_SECRETS_KEYS` must never be set on the staff side, where the swap runs (`packages/server-admin/src/auth/secret.ts`).
2. **After it**: a handler of the event `tenant.restore.applied`, which the swap raises, runs in the company's own worker, asks for no feature and has a list with one line per job (`packages/server/src/jobs/after-restore.ts`, made by TPREP1; each track adds its line). It reads the restore point from the member `at`, which TPREP1S10 adds to the event's detail in `swap.ts` (today the point stands in the staff's table only). It does, in this order:
   - rows `address` later than the restore point: the matchers of places and partners run over the restored rows with the same hash, so a place that held the address at the restore point, but no longer when the person was erased, is emptied as well, within seconds of the swap. The copies on orders are not looked at: orders are kept, so what was emptied there stays empty, and an address entered rightly afterwards stays. A row whose key is no longer in the ring stops nothing: it is reported to staff, who repeat the erasure by the runbook;
   - `checklists.subject_gone` and `processes.subject_gone` for checklists and cards without a live subject;
   - **the jobs, from the state that is there**. The swap takes back what a job did after the restore point while its event stays done, and it marks waiting events written after that point as done. So the list has one line for **every job that waits** (section 14) and for the three that are queued for a later time or a carrier, and a test compares it with the list in `put-off.ts`:

| Queued anew | For |
| --- | --- |
| `processes.unit_state` | each unit with a card with `moves_unit` and no `left_at` whose last start, cancelling, readiness or reopening (that time itself, not `moved_at`) is later than the unit's `state_since`: there the card spoke last and the job has not run. Did a person set the state after the card moved, it stays (5.2) |
| `processes.unit_left` | each card with `moves_unit` and no `left_at`, whatever its state, whose unit is now `delivered` or `archived`, with the unit's `state_since` as the time |
| `processes.work_done` | each step with a waiting source, and each step that names a checklist which is gone |
| `processes.open_job` | each step `open` or `taken` with a job template and no `work_order_id` |
| `processes.close_ready`, `.step_due`, `.idle` | each open or ready card and open step, at its time; a time that has passed queues only `close_ready` |
| `checklists.readings` | each checklist on a unit completed in the 31 days before the restore point |
| `transports.book` | orders `asked` or `unclear` |
| `transports.follow` | orders booked through a carrier and not delivered |
| `transports.cost` | orders whose price, units or state changed, or with an item whose `cost_at` is, later than the restore point less one minute |
| `transports.arrived` | delivered orders whose `arrived_at` is empty or later than the restore point less one minute |
| `partners.close` | tasks without `closed_at` whose cards have all ended |
| `action_links.file` | files of links in the state `waiting` |

   Each looks again when it runs and has a key or a state that makes a second run harmless, so one too many does nothing. **It works in pages**: a run has 20 seconds (`RUN_LIMIT_MS`), so each run takes one line and 500 rows, and queues their jobs and its own next page (restore point, line and last key in the payload) in one change. The jobs ask for their key themselves.

**Known limits.** Without `TENANT_SECRETS_KEYS` in the company's app no row `address` is written; the audit entry of the erasure says so, and staff repeat the erasure after a restore. A second restore to a moment between a swap and the matcher that follows it, some seconds, brings back an address the matcher had yet to empty, since the erasure is older than that point: the runbook tells staff to choose a point before the first swap or after its matcher (its audit entry names the time), else to repeat the erasure. A unit that came in seconds before the restore point, whose card was made after it, gets its card with *Add units*.

### 4.1 A checklist template

```ts
// packages/preparation/src/checklist.ts
export type ItemKind = 'check' | 'choice' | 'number' | 'text' | 'date' | 'photo';
export interface ChecklistDoc { format: 1; sections: ChecklistSection[] }                      // 1 to 30
export interface ChecklistSection { key: string; label: LocalizedText; items: ChecklistItem[] } // 1 to 60; at most 300 in all
export interface ChecklistItem {
  key: string; kind: ItemKind; label: LocalizedText; help: LocalizedText | null; required: boolean;
  options?: { key: string; label: LocalizedText }[];             // choice: 2 to 30
  number?: { min: string | null; max: string | null; decimals: 0 | 1 | 2 | 3; measure: LocalizedText | null };
  reading?: 'usage';                                             // the number is also the unit's reading (addUnitReading)
  photos?: { least: number; most: number };                      // 0 to 20
  photoWhen?: ('remark' | 'fail')[]; noteWhen?: ('remark' | 'fail')[];   // a check that is not fine needs a photo or a note
  mayNotApply?: boolean;                                         // default true: "not applicable" with a note finishes the item, whatever its kind
}
```

A `check` is answered `ok`, `remark`, `fail` or `not_applicable`; every other kind has a value or `not_applicable`. "Not applicable" needs a note and stands on the report as such. So a return can be finished where a point can no longer be answered (TRNT3); an item that must be answered says `mayNotApply: false`. There is no item for an amount of money: what a repair costs belongs in a work order, where hiding prices is solved. `incomplete(doc, answers, photos)` lists what is missing; the browser and the server use the same function.

### 4.2 A process template

```ts
// packages/preparation/src/process.ts
export interface ProcessDoc { format: 1; stages: Stage[]; steps: StepDef[]; movesUnit: boolean; listingDraft: null | { after: 'required' | string[] } }
export interface Stage { key: string; label: LocalizedText; tone: string }                     // 1 to 20; tone: a design token's name
export type Owner = { kind: 'user'; id: string } | { kind: 'group'; id: string } | { kind: 'responsible' };
export interface StepDef {                                                                    // 1 to 60
  key: string; stage: string; label: LocalizedText; help: LocalizedText | null;
  required: boolean; after: string[]; owner: Owner; approver: Owner | null; workMinutes: number | null;   // working time, at most 60 days
  finishedBy: 'person' | 'job' | 'transport' | 'pictures';
  checklistTemplateId: string | null; workTemplateId: string | null; photos: number;           // least number of photos, 0 to 20
  partner?: null | { partnerId: string; days: number; sendByItself: boolean;              // from TPREP7 on; before it the member is refused
    fieldIds: string[]; language: string | null; message: string | null };                // at most 5 fields; none: the title only; null: the partner's language, no message
}
```

**Which step is open.** A step with `after` opens when all of those are done or set aside. A step without `after` opens when all required steps of earlier stages are. So a step can start early by naming what it waits for. **Where the card stands**: the first stage with a required step that is not finished; when there is none, the last stage, and the card is `ready`. Optional steps never hold a card. A template with a circle, an unknown name, a step that waits for a later stage's step while its own stage comes first, or no required step is refused.

`movesUnit` (default true for the type `unit`, meaningless for others): the card sets the unit's state (5.2).

`plan(doc, steps)` gives stage, open steps and readiness; `forecast(doc, steps, hours, now)` gives the expected time of each step and of the card. Both are pure.

## 5. The neighbours: what they may rely on, and what part 50 needs

`c` is a change that is already open, with the members of part 48, 10: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes its rows, its audit entry (`writeAuditEntry`) and its events (`writeEvent`) in the caller's transaction. A function that takes `ctx` (`{ db; store; features; now }`) only reads, with the rights of the person in `ctx`. `Subject` and `Money` (`{ amount, currency }`, minor units) are part 48's.

### 5.1 Answers to part 54 (also for parts 49, 52 and 55)

| Id | Answer | What is built |
| --- | --- | --- |
| **A50-1** (TPREP1) | **Yes**, with one difference: a checklist hangs on any record, but it is **not a record type**. It has tables of its own and no roles of its own: who may read a record it hangs on may read it, as with comments | The three functions as asked, form below |
| **A50-2** (TPREP2) | **Yes**, exactly as asked, with more in the answer. It takes the lock on the card and writes no unit, so part 54 calls it in its job `work.stage`, not while it holds a unit. `stepId` is the id of the step on the card, not of the template. A step of a process template may name a job template (`workTemplateId`) | `finishStep`, and its opposite `reopenStep` |
| **A50-3** (TPREP4) | **Yes**: one general mechanism, in the form asked for, plus `output`, `files` and `maxDays`. TPREP4 holds the mechanism only and needs neither a unit nor T20D, so TWRK7, TSHO4 and TRNT3 wait for little | `defineLinkAction`, `createActionLink`, `revokeActionLinks` |

Why a checklist is no record type. A role is given rights per record type, and no rule of today can say "whoever may read the record it hangs on" when that record can be of any type: the general list of records would show checklists of units a person may not see. A record type also reaches a workspace only with a module's layer (part 48, 10.3), so checklists would be missing wherever that layer is. With its own tables it works in every workspace.

```ts
// packages/server/src/checklists/index.ts (TPREP1)
export interface Subject { typeId: string; id: string }                       // a record: type id and record id
export type TemplateRef = { templateId: string } | { versionId: string } | { originKey: string };   // live version; exactly this published one, also when the template was archived since; one of the industry's nobody used yet
export function startChecklist(c, i: TemplateRef & { id?: string; subject: Subject; fillerId?: string; title?: string }): Promise<{ id: string; repeated: boolean }>; // id: made by the caller with newId(); the same id again starts nothing; with another subject or template: not_found
export function saveChecklistAnswers(c, i: { id: string; answers: AnswerInput[]; photos: PhotoInput[]; complete?: boolean; linkId: string }): Promise<{ complete: boolean; reason: null | 'missing' | 'two_answers' | 'locked' }>; // for actions of links; 6.2 with the link as the person
export function registerChecklistHolder(key: string, h: { mayFill(ctx, checklistId: string): Promise<boolean>; holds(tx, checklistId: string): Promise<null | 'open' | 'finished'> }): void;   // who else may fill in, with read on the subject; open: an unfinished step of a card that runs has it; finished: a finished step has it, or it is complete and its card has ended; null: else
export function ensureChecklistTemplate(c, i: { originKey: string; name: LocalizedText; doc: ChecklistDoc }): Promise<{ templateId: string }>; // section 10
export function checklistOf(ctx, id: string): Promise<ChecklistView | null>;   // null: unknown, or none of its records readable
export function checklistsOn(ctx, subject: Subject): Promise<ChecklistHead[]>;
export function lockChecklist(c, i: { id: string; by: Subject }): Promise<{ version: number }>; // refuses not_complete; after it nobody changes it
export function attachChecklists(c, i: { from: Subject; to: Subject }): Promise<{ count: number }>;
export function addChecklistPhotos(c, i: { id: string; itemKey: string; files: { fileId: string; takenAt: Date | null }[]; linkId: string }): Promise<void>;
export function eraseChecklists(c, i: { subject: Subject } | { id: string }): Promise<{ count: number }>;                       // section 4
export interface ChecklistView {
  id: string; templateId: string; templateVersionId: string; title: string; subjects: Subject[];
  complete: boolean; locked: boolean; version: number;
  sections: { key: string; label: LocalizedText; items: {
    key: string; kind: ItemKind; label: LocalizedText; required: boolean;
    answer: { state: 'ok' | 'remark' | 'fail' | 'not_applicable' | null; value: AnswerValue | null; note: string | null; by: string | null; at: string } | null;
    photos: { id: string; fileId: string; takenAt: string | null; addedAt: string; from: 'staff' | 'link'; scan: FileStatus; setAside: string | null }[];
  }[] }[];
}
```

- `section.key` and `item.key` are permanent inside a template: a later version may remove a key, never give it another meaning. So TRNT3 pairs handover and return by key and `templateVersionId`.
- **A module with points of its own** (TRNT3: the section `rental` of a pack; part 54: check points of a job) turns them into a `ChecklistDoc` and calls `ensureChecklistTemplate` before `startChecklist`. `originKey` is `<module>.<key>`, for points of a pack `<module>.<pack>.<key>`. The same document twice is the same version; a different one is a new version, and only `sameKeys` is asked of it (else `keys_changed`).
- **The parts of the screen others use**, from `@erp/blocks`: `ChecklistFill` (`{ checklistId, onDone }`, the whole of filling in, 8.2 screen 1) and `ChecklistView` (read only, photos, *Set aside*). TRNT3's `rental.condition` and part 54's report use them and draw no form of their own.
- Leaving an unfinished checklist out (TRNT3, `condition.leaveOut`) is a matter of the module's own row: the checklist stays on its subject, unfinished.
- `attachChecklists` makes the checklists of one record also hang on a second one. An inspection made in a purchase case is then on the unit too (B 06.01). `lockChecklist` attaches `by` the same way.
- Photos that came through a link cannot be removed or replaced by anyone but the erasure of section 4; `checklists.removeDraft` refuses a draft that has one, or an answer of somebody else (`not_only_yours`), or that belongs to a step (`belongs_to_step`: `holds` answers `open` or `finished`); staff can only set one aside with a reason (TRNT3, Q55.64), until the checklist is locked: after that nothing on it changes.
- **A finished step keeps what it was finished with.** `checklists.reopen` refuses `belongs_to_step` while `holds` answers `finished`: the step is reopened first, or sent back by its approver. On a card that has ended nothing is reopened, a new checklist is made, and the screen says "This work has ended" instead of naming the step; a draft left there can be removed. `.reopen` locks the checklist and then reads the step without a lock; `applyStep` holds the card and then the checklist `for share`. So one of the two sees the other, and none waits in a circle.
- **Which checklist a step takes.** One from the same template on the same subject that is not locked, that no step of any card has, and that was started after the card's `checklists_from`; an older one only while it has no answer and no photo at all. That is written at the start of the card: the card's start; for a unit that is here the later of the beginning of the day it last came in (`received_on`, in the company's time zone) and the last `left_at` of its earlier cards; when whoever starts the card may not see `received_on`, the card's start. So an arrival check done an hour before the card is taken, and the one of last year never. A unit that leaves and comes back on one day, whose first visit had a checklist but no card, gives that checklist to its new card: it is the same unit on the same day, and *Start a new one* on the step is there for who wants it. The unique index decides between two cards; the second starts its own.
- **When a step's checklist is erased**, `eraseChecklists` raises `checklist.erased`; the job `processes.work_done` starts a new one under the card's lock when the step is still open. A finished step stays finished and shows "checklist erased". The change that erases never touches a card.
- Events: `checklist.completed`, `checklist.reopened`, `checklist.locked`, `checklist.erased`, each `{ id }`.

```ts
// packages/server/src/processes/index.ts (TPREP2)
export function finishStep(c, i: { subject: Subject; stepId: string; source: Subject }):
  Promise<{ moved: boolean; reason: null | 'same_source' | 'already_finished' | 'checklist_missing' | 'photos_missing' | 'unknown_step' | 'card_ended'; stageKey: string | null; ready: boolean }>;
export function reopenStep(c, i: { subject: Subject; stepId: string; source: Subject; reason: string }): Promise<{ moved: boolean }>;   // reason: a code of the calling module (part 54: order_reopened); the card shows its text from the catalog, or the code itself
export function stepsOn(ctx, subject: Subject): Promise<StepView[]>;          // each with id, key, state, stageKey, owner, dueAt, workTemplateId
export function readinessOf(ctx, subject: Subject): Promise<{ hasProcess: boolean; ready: boolean; missing: { stepId: string; label: LocalizedText }[]; expectedAt: string | null }>;
```

- `source` is an identity and never read: its `typeId` may be a word of the module's own (`action_link`), not only a record type.
- `moved` is true for exactly one call per `source`, also when eight calls arrive together.
- **The rows of sources, all under the lock on the card.** For `finishStep` the first line that fits, from above:

| What happens | The source's row | The step |
| --- | --- | --- |
| `finishStep`, the card is closed or cancelled | none is written | nothing, `card_ended` |
| `finishStep`, the row is used (asked before the next line) | stays | nothing, `same_source`, whatever the step's state |
| `finishStep`, the step is finished already: `to_approve`, `done` or `set_aside` | used | nothing, `already_finished` |
| `finishStep`, checklist or photos missing | waits | stays; the card says "The work is done. The checklist is missing". The caller does nothing more |
| `finishStep`, nothing missing | used | finished by this source, stored on the step; other waiting rows become used too |
| The step opens, takes a checklist or gets a file; job `processes.work_done` | the oldest waiting one is used, then the others | finished by it when nothing is missing any more |
| A person finishes, sends back, sets aside or reopens the step | waiting ones become used | as the person did |
| `reopenStep` by a source, on an open or ready card | deleted, always | opens only when its present finish (`to_approve` or `done`) is this source's; else `moved: false` |
| `reopenStep`, the card is closed or cancelled | stays | nothing, `moved: false` |

  So work reported before the step opened, or while its checklist is being completed, is never lost, and nothing finishes a step a person reopened. With two orders on one step the first one finishes it.
- A caller calls from the present state of its own record, under its own lock, never from an old event: then a late copy of the first call cannot finish what was reopened.
- A step with an approver goes to "to approve": `moved` is true and `stageKey` stays the same until the approval.
- A finished job may finish a step whose stage has not opened yet. The step counts as done and the card moves when the steps before it are done.
- Finishing a step that has a checklist needs that checklist complete. A job cannot go round a required inspection.
- Events: `process.run.started`, `process.step.opened`, `process.step.finished`, `process.run.ready`, `process.run.unready`, each `{ runId, subject, stepId? }`.

```ts
// packages/server/src/action-links/index.ts (TPREP4)
export function defineLinkAction<I, V>(def: {
  key: string;                       // 'work.estimate_answer'
  feature: FeatureKey;               // the module's own key; checked at creation and at every request
  input: z.ZodType<I>;               // a union when the page offers more than one thing to do
  output: z.ZodType<V>;              // strict: a field not named here never leaves the server
  files?: { most: number; kinds: 'pictures' | 'documents' };       // for uploads
  downloads?: (view: V) => { fileId: string; name: string }[];      // A50-52-1: what the page may fetch, asked anew at each request
  opened?(c: LinkChange, subject: Subject): Promise<void>;          // A50-52-2: called at `open`, at most once a minute
  maxDays: number;                   // 1 to 90
  maxUses?: number;                  // default 200, at most 2,000; a repeated command does not count
  title(ctx, subjects: Subject[]): Promise<Map<string, string>>;   // names for the company's list of links, with the reader's rights; a subject may be no record
  view(c: LinkRead): Promise<V | null>;                       // null: closed
  run(c: LinkChange, input: I): Promise<{ done: true } | { refused: string }>;
}): LinkAction<I, V>;
export function createActionLink(c, i: { action: LinkAction | string; subject: Subject; expiresAt: Date; language?: string; replaces?: boolean }): Promise<{ id: string; url: string }>;
export function revokeActionLinks(c, i: { action: string; subject: Subject }): Promise<{ count: number }>;
// LinkRead: { tx, tenantId, subject, linkId, language, now }.  LinkChange: LinkRead with a TenantWriteTx, the actor of the link, address: string | null, and files(ids): FileRef[]
```

- **Asked by part 52 on 25 December 2026** (its 5.4), taken in. *A file to fetch* (A50-52-1): `POST /api/links/file` `{ fileId }` gives only an id that the action's own `downloads` names at that moment, clean after the scan, as a signed address of 60 seconds, counted per link. *Opened* (A50-52-2): `action_links` has `first_opened_at` and `last_opened_at`, written at `open` at most once a minute; the page calls `open` from a script without a button after the token was read, so a mail program that only fetches the address opens nothing. **TSAL11 builds these two** in this part's route module, with migration 5244 (S02) and an independent review on isolation; TPREP4 leaves the members out and nothing of it waits. *The address* (A50-52-3): `LinkChange.address` is the network address of who uses the link; an action may keep it in its own evidence, no list or log of ours does. TPREP4 builds this one. *A locked account, and more time* (A50-52-4): while the account is `restricted` or `shut` the page of a link says a kind sentence instead of 404 and takes no answer (this replaces "`shut` answers 404, `restricted` allows only `open`" of point 3 below for the page itself; the procedures stay refused); `extendActionLinks(c, { action, subject, by })` prolongs live links by the time the account was not open, past the 90 days if need be. **TSAL11 builds both** in this part's route module (5244), with the same review; TPREP4 leaves them out and nothing of it waits.

- `subject` comes from the stored row, never from the request. `LinkRead` holds no record store: a module that must read records does so with `memberAccess` (6.4) or its own limited system store, and names each field in `output`. `view`, `run` and all they import must pass the test of the portal's bundle: nothing of `auth/`, `billing/`, `procedures/`. This holds for `saveChecklistAnswers`, `addChecklistPhotos` (TPREP1) and `applyStep` (TPREP2) too, each with that test from the start: whoever needs the live rights of another member asks in a job (`processes.notices`).
- A link has one action and one subject. Several things to do are a union in `input`; several units are one subject of the owning module that holds a fixed list (TPREP7 does this for partners).
- `run` is executed in one change of ours, under a lock on the link's row, once per command id of the page. `files(ids)` gives only files uploaded through this link.
- `replaces: true` ends earlier links of the same action and subject. The address of a link is shown once.
- The token has 32 random bytes and only its SHA-256 is stored, as T20D does. It stands behind a `#` in the address (`https://<portal host>/a#<token>`), so it reaches no server log and no mail scanner's request.
- **T20D stays as it is.** Its links only read, and its KPI "0 writes" holds.
- **TRNT3** (part 55, D16) fits: action `rental.evidence`, subject `{ typeId: 'checklist', id }`, `files: { most: 40, kinds: 'pictures' }`, `run` calls `addChecklistPhotos`.
- The owning module draws its part of the page: one component registered under the action's key in `apps/portal/src/action/views/`.

### 5.2 What part 50 uses of part 48

Part 48 answered the five requests of 23 December (its 10.1, A48-50-1 to A48-50-5). All calls are in two files, each with a stand-in for tests that keeps part 48's promises (the same names, answers, refusals and order of locks): `packages/server/src/processes/ports.ts` (made by TPREP2S04; state, readings, the day a unit came in, and the seams to parts 51 and 54) and `packages/server/src/transports/ports.ts` (TPREP5S03; costs, holdings, branch, and `stepsOn`, `finishStep` of our own TPREP2, so that TPREP5 can start before it).

| Asked | Part 48's answer | What part 50 does with it |
| --- | --- | --- |
| A48-50-1 an event at intake | `unit.received { unitId, classKey, orgUnitId, how }`, `how` = `intake`, `arrival`, `return`, `import`; also for units of customers and in storage | Job `processes.intake`: never a card for `import` (D26); the rule names whose unit it is for (D29). `arrival` with a card that is still open keeps that card; `return` ends older ones first |
| A48-50-2 fields | `branch`, `class`, `title`, `identifier` are ordinary, filterable fields. `holding`, `state` and `received_on` are system columns (its 3.1): read and filtered like the others, written only by part 48's functions | Board, rules and pictures of a card read them with the person's own store. We copy none |
| A48-50-3 the state | `moveUnitState(c, { unitId, to, source, reason? })` answers `{ moved, reason }` | Job `processes.unit_state`, below |
| A48-50-4 the branch | `moveUnitToBranch(c, { unitId, orgUnitId, at, source })` | Job `transports.arrived` (6.5) |
| A48-50-5 pack and page | The section is ours; no page is edited, a block is a panel with `on: 'unit'` | Sections 8.1 and 10 |
| Readings | `addUnitReading(c, { unitId, value, at, source, key })`; a lower one is kept and marked | Job `checklists.readings` on `checklist.completed`, `key` = `checklist:<id>:<version>:<item>` |
| Costs | `addUnitCost`, kind **`transport`**; `reverseUnitCost`; `unitHoldings`, `unitCostEntries` with `unitsJobCtx` | TPREP5 (6.5). A cost of work a customer pays for is never booked on a unit |

**Job `processes.unit_state { unitId }`**, queued by every start, cancelling, readiness and reopening of a card with `moves_unit`, and by `unit.received`. In one change: `lockUnits(tx, [unitId])`; then it reads the unit's cards that move it, without locking them (each change of a card queues the job again, and what was committed is seen after the lock); then

| What it finds among the cards since the unit last came in (`left_at` empty) | What it does |
| --- | --- |
| At least one open card | `moveUnitState` to `in_preparation`; when it moved, `from` of its answer is kept as `unit_state_before` on the oldest open card, unless that card has one already |
| None open, at least one whose work was done, `ready` or closed with a `ready_at`, unless a card cancelled since then started after that `ready_at` and has a `unit_state_before` | `moveUnitState` to `ready` |
| None open otherwise, and a cancelled one has `unit_state_before` (of two, the one that started last) | `moveUnitState` to that state with `onlyFrom: ['in_preparation']`: in any other state nothing. The column is emptied either way |
| No card | nothing |

**The state before is taken once per card**, at its first move, and kept until the card ends: a card that was ready, had a step reopened and is then cancelled gives back the state from before the card, not `ready`. And when a person set a ready unit back to received, and a second card is started and cancelled, the unit is received again: the first card's work does not count against what the person said. A card that is cancelled while another is open hands it to the oldest open one; of two, that of the card started first stays. When the unit leaves, `processes.unit_left` writes `left_at` and queues this job, which gives the state back in the same way (only from `in_preparation`, so a unit that is gone stays as it is, and one that is back and was moved for an old card is received again) and empties the column. Cards with `left_at` count for nothing else here, and they give a state back only when no card without `left_at` is open; else the column is only emptied. **Caused by `unit.received` with `how` `return`, the job first does what `processes.intake` does**: it gives every card started before that event its end and `left_at`, in a change of its own; so it does not matter which of the three runs first. It is a copy of one field of the unit, read by this job only and never answered to anybody. The job writes this column and nothing else on a card: after the unit's lock it takes the locks of those cards by ascending id, looks again whether they are open, and does not raise `version`. That goes against nobody, since no change that holds a card waits for a unit (D22). Every other change of a card, the ends made by jobs included, goes through `applyStep`. **Only a ready card can be closed, an open one is cancelled**; `ready_at` is emptied when a card is no longer ready (`process.run.unready`), and when its record is deleted or its unit leaves, an open card is cancelled and a ready one closed. Closing a ready card queues nothing, since its readiness did: so closing by time never writes over a state a person set meanwhile.

So it does not matter whether the job runs before or after a card was closed, or how often.

`same`, `stays` (the unit is for sale, reserved or sold and the card runs beside it), `not_allowed` (among others a unit still `expected`) and `other_state` are no failures (`not_ours`, `not_arrived` and `on_hold` belong to moves we never ask for and would be treated alike): the card shows them as one quiet line ("For sale. The work goes on beside it.") and nothing is tried again until a card or the unit changes. `fields_missing` (asked below) lists on the card which details the unit still needs, with *Open the unit*. When a person writes the state by hand it stays until the next change of a card; whenever the unit's state is not what its cards say, the panel offers *Write it now*.

**When a unit leaves.** Job `processes.unit_left` on `unit.state.changed` with `to` = `delivered` or `archived`: open cards with `moves_unit` become `cancelled`, ready ones `closed`, `end_reason` `left`, through `applyStep`; all its cards get `left_at`; checklists stay. The job does this for **every card started before its event**, with the time of the event as `left_at`, whatever the unit's state is by now: it may run late, and the unit may have been ordered again or be back. The two events of a unit that leaves and comes back are two jobs that can run in either order, so `processes.intake` does the same first, for every card started before its event, with that event's time, when `how` is `return`.

**Order of locks.** Part 50 calls part 48's writing functions only in its jobs, and there: the lock on our own row first where there is one (a transport order), then `lockUnits` with all units of the change, then the calls. No job holds a card's lock while it calls them (D22).

**Asked of part 48** (small; the port absorbs each). **All four were accepted as worded on 24 December 2026** (`docs/design/part-48.md` section 18), so the column "Until then" is needed only where a function is not built yet when the step starts:

| Id | Wanted wording | Used for | Until then |
| --- | --- | --- | --- |
| **A48-50-6** | "The writing functions of 10.2 work from a job without a person: `unitsJobChange(tx, db, { why, requestId })` in `units/system.ts` gives a `c` whose actor has neither user nor staff and whose store only the functions of 10.2 use; every writing function of 10.2 accepts it." | The four jobs that write a unit have no person | Each acts for a person (`principalOf`). `processes.unit_state`: who started the card, else who is responsible for it; with several cards that of the oldest open one, else of the one that ended last. `checklists.readings`: who completed the checklist (through a link: its maker). `transports.cost` and the branch move of `transports.arrived`: the booker who last changed the order. When none of them is a member any more, nothing is written and nothing retried; the card says "The unit's state could not be written", the checklist "The reading is not on the unit yet", the order "The cost is not on the unit yet" or "The unit's branch was not changed", each with *Write it now* (`processes.writeUnitState`, `checklists.writeReadings`, `transports.retry`), in whose caller's name the job then runs |
| **A48-50-7** | "`moveUnitState` answers `{ moved: false, reason: 'fields_missing', missing: string[] }` for `ready` and `for_sale` when fields the class requires are empty; `missing` holds the keys of the fields." 4.1 says these moves check the required fields; 10.2 names no answer for it | The card says what is missing | The port takes **every** refusal it does not know, an answered or a thrown one (`RecordStoreError`, a code of part 48), as "could not be marked as ready", undoes only that call (savepoint) and does not try again; the card says so with *Open the unit*. Only a failure of the database or the network is tried again |
| **A48-50-8** | "A later version of a module may add to `features` and `when` of `module.json`." 10.3 names types, fields, roles and options only | TPREP3 and TPREP5 add a key to our layer | They add their page and tab only. The preview of the module then does not name the two keys; panel and settings show everything |
| **A48-50-9** | "`moveUnitState` takes one member more, `onlyFrom?: UnitState[]`: when the unit is in another state nothing is written and the answer is `{ moved: false, reason: 'other_state', from }`. Every answer has `from`, the state before the call." | The unit goes back to the state it had, and only from `in_preparation` | The job reads the field `state` after `lockUnits`, in the same transaction, with the store of the person it acts for (A48-50-6). When the field is hidden from that person, no state before is kept, a cancelled card moves nothing, and the card says "Set the unit's state by hand" |

**Without any unit record** everything works but what is made for units (TPREP2S16 to S18, TPREP5S08 and S09): a checklist hangs on any record, and a process runs on any record type that an admin allows (an installation at a customer, a room to be cleaned, a new employee).

### 5.3 From the other parts, and what they get

| Id | Of | Assumed or asked | Used by | If otherwise |
| --- | --- | --- | --- | --- |
| A51-1 | TLST5 | `startListingDraft(c, { unitId, key: string }): Promise<{ id: string; repeated: boolean }>`: makes an empty draft for the unit once per `key` and never publishes. TLST5 connects it with one line, `setListingDraftStarter(startListingDraft)` | TPREP3 | We only send `process.listing.due`, and TLST5 listens |
| A51-2 | TLST2 | When the required pictures of a unit are complete, TLST2 calls `finishStep` with itself as source. A step says so with `finishedBy: 'pictures'` | TPREP2 | A person finishes the step |
| A54-1 | TWRK1 | `openJobForStep(c, { workTemplateId, subject, step: Subject, key }): Promise<{ id: string } \| null>`: an internal order made when a step with a job template opens. We call it in the job `processes.open_job`, never under the card's lock, with the step's id as `key`: a step has one order, also when it is opened again; its id is kept as `work_order_id`. Connected with one line, `setJobOpener` | TPREP2 | A person opens the order from the card; `finishStep` works the same |
| A54-2 | TWRK5 | Its job `work.stage` calls `finishStep` when the order is done and `reopenStep` when it is reopened, with the order as source, from the order's present state; it finds the step with `stepsOn` by `workTemplateId`. Q54.504 there says "finishing again after a reopen moves nothing": it should say "finishes the step again when the order itself had reopened it" | TWRK5 | If it never calls `reopenStep`, the step stays finished and nothing moves twice |
| A54-3 | TWRK3 | `daysOff(db, { orgUnitId, from, to }): Promise<string[]>` | Working days in due dates | Only weekly hours count |
| A54-4 | TWRK2 | The block `module_panels` with the place `work_order` on the page of an order, so that checklists on an order show there | TPREP1 | Checklists on an order are reached through part 54's own report |
| A49-1 | TBUY1 | The block `module_panels` with the place `purchase` on the page of a purchase case; an inspection made there is hung on the unit with `attachChecklists` when it is bought (part 49 plans this) | TPREP1 | The inspection is started on the unit after the purchase |
| A49-2 | TBUY5 | The preview of a supplier's bill shows costs of the kind `transport` that already stand on the unit, as it does for `cover`, and offers to replace one (`replaces_cost_id`: it calls `reverseUnitCost` on ours). Without it a carrier's bill counts the transport twice | TPREP5 | Both costs stand until a person takes one back. The order warns when another real `transport` cost stands on the unit (never the expected line of a purchase), and *Cost on the unit* can be unticked, which takes ours back |
| A54-5 | TWRK4 | Costs of outside work on an order never hold a transport that was ordered here | TPREP5 | As A49-2 for kind `transport`; under another kind nobody warns, and a person sees both in the unit's costs |
| A49-3 | TBUY6 | `defineModuleStop`, `moduleStopped` (part 49, 4.6) | All tracks, KPREP12 | Staff take the key out of the plans |

**One switch, not two.** TBUY6 (`platform.module_stops`) and TWRK6 (`platform.feature_stops`) of part 54 build the same thing. Part 50 uses TBUY6's, as parts 53, 55 and 57 do; part 54 should do the same.

No track of part 50 waits for a track of parts 49, 51 or 54.

### 5.4 The neighbours compared (24 December 2026)

| Part | What it expects of part 50 | Here |
| --- | --- | --- |
| 49 (TBUY1) | `attachChecklists` in the change that buys a unit | 5.1. It locks the checklists only, and nothing that holds a checklist waits for a unit, so it may be called after `lockUnits` |
| 49 (D10) | Expected costs of a purchase hold a `transport` line, written with `expected: true` | Ours is the real one, `expected` false; part 48 counts "over" from both |
| 51 | `finishStep` for pictures; the starter of a draft; the upload helper of TPREP1; the file store of TPREP6 | 5.1, 5.3, Q50.112, section 9 |
| 53, 57 | Nothing of ours is a cost of its own: TFIG reads `unitCostEntries`, and time in stage by `processes.stageTimes` | Q50.307 |
| 54 | A50-1 to A50-3; `finishStep` and `reopenStep` in its job | 5.1 |
| 55 (TRNT3) | `startChecklist`, `checklistOf`, `lockChecklist`, `addChecklistPhotos`; the block that fills in; setting a photo aside; "not applicable" with a note at any point; the erasure of a person reaches photos from a link; templates from the pack's section `rental` | 4, 4.1, 5.1 (`ChecklistFill`, `eraseChecklists`, `ensureChecklistTemplate`) |
| 55 (storage) | No card for a unit in storage by itself | D29 |
| 56 (TSHO4) | A link on which a seller answers | 5.1, `defineLinkAction` |

## 6. Server

Code: `packages/server/src/{checklists,processes,action-links,transports}/`, contracts `packages/api-contract/src/contract/{checklists,processes,action-links,transports}.ts`, pure code in the new package `packages/preparation` (one line each in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`), which `@erp/industry-packs` may import for the schema of our section, as it imports `@erp/posts`.

Order in every procedure: feature on and not stopped (section 14); the person's own store reads the subject (else `not_found`); right; `commitChange` with a lock on the checklist, card or order; look again; write; audit entry and event in the same transaction. What comes back is only of subjects the person may read.

### 6.1 Procedures

Class is the assistant's (`docs/design/part-46.md`): r = read, w = write, a = always asks, n = never. "Read" and "change" mean the right on the subject.

| Procedure | Feature | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `checklists.templates.list`, `.get` | `checklists.core` | any member | r | TPREP1 |
| `checklists.templates.save`, `.publish`, `.archive`, `.takeOrigin` (a draft from the industry's present version) | `checklists.core` | grant `customize` | w, a, a, w | TPREP1 |
| `checklists.on`, `checklists.get` | `checklists.core` | read | r | TPREP1 |
| `checklists.start` `{ commandId, id, template: TemplateRef, subject }`; `id` made on the device | `checklists.core` | change | w | TPREP1 |
| `checklists.save` `{ commandId, id, answers, photos, complete? }` | `checklists.core` | change; or the named filler, or who owns the step (`registerChecklistHolder`), with read | w | TPREP1 |
| `checklists.choose` (between two answers), `.reopen` (with a reason), `.setPhotoAside`, `.removeDraft` | `checklists.core` | change | w, a, a, a | TPREP1 |
| `checklists.photoLinks` (60 seconds, only `clean`), `.report` (PDF) | `checklists.core` | read | r | TPREP1 |
| `checklists.writeReadings` `{ id }` (queues the job in the caller's name) | `checklists.core` | change on the unit | w | TPREP2 |
| `checklists.erase` (with a reason; locked ones too) | `checklists.core` | grant `manageMembers`, and read | n | TPREP1 |
| `processes.templates.*`, `processes.rules.*` (`.list`, `.save`, `.remove`, `.order`, `.use`: a rule the industry proposes) | `processes.core` | `customize`; reading: any member | r, w, a | TPREP2 |
| `processes.start` `{ template: TemplateRef, subjects (1 to 200), commandId }`, one answer per subject; `.cancel`, `.close`, `.setResponsible` | `processes.core` | change | w, a, w, w | TPREP2 |
| `processes.on`, `processes.mine`, `processes.board` | `processes.core` | read | r | TPREP2 |
| `processes.steps.take`, `.finish`, `.addFiles` | `processes.core` | change; or the step's owner (or in its group) with read | w | TPREP2 |
| `processes.steps.fileLinks` `{ stepId, fileIds }` (at most 60 addresses, 60 seconds, only `clean` files of this step) | `processes.core` | read | r | TPREP2 |
| `processes.steps.removeFile` (released at once) | `processes.core` | step not finished: change; finished, or the card has ended: `customize`, change and a reason | a | TPREP2 |
| `processes.writeUnitState` `{ subject }` (queues `processes.unit_state` in the caller's name) | `processes.core` | change | w | TPREP2 |
| `processes.steps.assign`, `.reopen` | `processes.core` | change | w, a | TPREP2 |
| `processes.steps.approve`, `.sendBack` | `processes.core` | the step's approver, never the one who finished it unless the company has one member | a | TPREP2 |
| `processes.steps.setAside` | `processes.core` | optional step: change; required step: `customize` and change | a | TPREP2 |
| `processes.exceptions`, `.queues`, `.stageTimes` | `processes.planning` | read; only cards of readable subjects count | r | TPREP3 |
| `processes.capacity.set`, `processes.steps.plan` | `processes.planning` | `customize`; change | w | TPREP3 |
| `actionLinks.list`, `.revoke` | `action_links.core` | the maker, or `manageMembers` | r, a | TPREP4 |
| `transports.places.list`, `.save`, `.archive` | `transports.core` | booker | r, w, a | TPREP5 |
| `transports.on`, `.get`, `.list` | `transports.core` | read on at least one unit; the others are left out | r | TPREP5 |
| `transports.save`, `.record` (by hand: booking number, price, which units bear the cost, collected, delivered), `.cancel` | `transports.core` | change on every unit and booker | w, a, a | TPREP5 |
| `transports.quote`, `.book` | `transports.booking` | change on every unit and booker | r, a | TPREP5 |
| `transports.bookDifference` `{ id, unitId, amount, commandId }` (6.5) | `transports.core` | change on that unit and booker | a | TPREP5 |
| `transports.retry` `{ id }` (*Try again*, *Write it now*: queues `transports.cost`; when delivered, `transports.arrived` with `byHand`; when booked through a carrier and not delivered, `transports.follow` with a new `follow_at`) | `transports.core` | change on every unit and booker | w | TPREP5 |
| `processes.partners.create`, `.renew`, `.end`, `.list` | `processes.partners` | change on every unit of the task | a, a, a, r | TPREP7 |
| `processes.partnerContacts.list`, `.save`, `.archive` | `processes.partners` | `customize`; or, for `.list` and `.save`, a `stepId` whose subject one may change | r, w, a | TPREP7 |

No procedure makes a link for "any action": a link is made only by the owning module's own procedure, so its rights are that module's. A **booker** is whoever holds `customize` or is a member of a group named in the setting `transports.bookers` (empty at first). The price of a transport is seen by bookers only, and so are the address and the contact of a place, which may be somebody's home: others see the name of a place that belongs to a branch, and of any other only the town. What part 48 shows of the entry on the unit follows its own rule (tag `unit_cost`).

**What a person may do comes from the server.** `checklists.get`, `processes.on`, `processes.board`, `transports.get` answer `can: { … }` with one member per action of the screen, and `blocked: 'stage' | 'support' | null`, made by one function per folder (`can.ts`) from the rules the procedures use, as part 58, 14.1. The screens compute no right; a test asks every procedure for every role and compares.

### 6.2 What a save of a checklist does

Each answer in the input carries `base`, the version the person saw (0: none).

1. The checklist is locked for the transaction. A locked one refuses with `locked`; a complete one with `complete` (it must be reopened first).
2. `base` equals the stored version: the answer is stored, the version goes up.
3. It does not, and the values are equal: nothing happens.
4. It does not, they differ, and the stored one is from the same person: the one typed later (`answered_at`) wins, the other goes to `checklist_answer_history`. For a link "the same person" is the same link. One person on two devices has no argument with themself.
5. It does not, they differ, and the stored one is from someone else: the stored one stays, the new one is kept as its `rival`. A third one replaces the rival only when it comes from the rival's person; otherwise it goes to `checklist_answer_history` and the answer says `kept_in_history`. Nothing is refused and nothing is lost.
6. Photos are only ever added. A photo with the same id twice is one photo.
7. `complete: true` is refused with the list of what is missing, or of items with two answers; **what was saved in the same call stays saved**.

The audit row holds the checklist, the item keys and their versions, never an answer (D32). The history is shown under an item ("Earlier answers") to who may read the checklist.

The same `commandId` again writes nothing and answers the state **as it is now**, with `repeated: true`: the command log keeps ids only. The browser then compares and, where its answer is not the stored one and not the rival, sends it again as a new command. Completing raises `checklist.completed`; the job `checklists.readings` gives the `usage` numbers to the units the checklist hangs on, once per version.

### 6.3 Ways into a card

By hand, for one record or for up to 200 ticked ones ("Add units" on the board, for units that were there before or were imported); by a rule when a unit comes in (`unit.received`, not `import`): the first rule whose branch, class and holding fit. Branch and class are in the event; the holding is read with the rights of `runs_as`. When `runs_as` may not read or change this one unit, it gets no card, the admins are told, and the rule goes on; the rule stops only when that person has left or has lost the right to units altogether, or to one of the three fields. Saving a rule is refused with `fields_hidden` when that person may not see `branch`, `class` or `holding`. `start_key` is `<event id>` or `<command id>:<record>`, so one intake gives one card (B 06.02). A unit that comes while a card of the same template is open or ready for it keeps that card, but for a `return` (5.2). At 5,000 open cards the intake makes none, the admins are told once a day (`process.rule_stopped`, reason `limit`) and the board says so; `processes.start` answers `limit` for each record that is over.

### 6.4 Links (TPREP4)

`POST /api/links/open`, `/run`, `/upload-start`, `/upload-complete`, on the portal host (`<company>.<PORTAL_DOMAIN>` or its own portal name). Route module `action-links`, mounted before the portal's gate, with these stages of its own, in this order:

1. same origin, JSON only, at most 64 kB (a page sends a long checklist in parts, the last with `complete`); `routeLimiter`: 120 requests a minute per address.
2. The company from the host name, and from nothing else. Unknown: 404.
3. The company is active and has `action_links.core`; the billing stage `shut` answers 404, `restricted` allows only `open`.
4. The token from the header `x-action-link`: 43 characters of base64url, its hash looked up inside this company, `expires_at > now()`, `revoked_at` empty. Read at every request, never kept. Any miss is one and the same 404; more than 30 misses in 10 minutes from one address answer 429. Counted with `countDoor` of TWS18, never with `countRequest`: that one writes into the table of the sign-in.
5. The action exists and its own feature is on. Then `view`, or `run` under a lock on the link's row, after the checks of step 4 were made again inside the transaction.

Cookies are not read. No cookie is set. No session is made or used. Answers are `no-store`, `noindex`. The audit row names the link and its maker, never the token. Per link: 60 requests a minute, `maxUses` uses in all, uploads as the action allows.

**The maker of a link.** `memberAccess(db, userId, requestId)` in `packages/server/src/member-access.ts`: membership now from `platform_api.auth_member_list(company, user, 1, 0)` through `authDb()` of `@erp/db`, features from the runtime, store and policy from `accessFor` of `context.ts`; `null` for who is no active member. It imports nothing of `auth/`, `billing/` or `procedures/`, and a test compares it with `principalOf` for every role of the K2 matrix.

**Locks.** A request on a link takes the link's row, then what the action takes (task, cards by id). Whoever ends or renews a link takes the link's row first, then the task, as `/run` does. Nobody who holds a card, a task or a checklist ends a link in the same change: that is done by a job afterwards, and until then `view` and `run` see that the thing has ended and refuse.

**The page** `/a` is a small app of its own in `apps/portal/src/action/` (its own entry and bundle; React, `@erp/ui`, no builder). It takes the token from behind `#`, keeps it in `sessionStorage`, clears the address, asks `open`, and draws the view registered for the action. It shows the company's logo and name, the end date, and "This link has ended" for every 404. TUI23 later adds the portal's own pages beside it; whichever comes second keeps both entries.

The upload goes from the browser straight to the file store: its host must stand in `connect-src` and `img-src` of `apps/portal/vercel.json`, as 9.T03-2 of `docs/HUMAN_TODO.md` says for the app (section 14).

**Files from a link**: `checkUploadStart`, a signed address for one PUT of that size and type, `completeUpload` with the link as `CompleteScope.guard`, the scan, then for pictures `safePicture` in the job `action_links.file`: only its new picture is ever shown, the original is deleted. The new file is held by the link: `uploaded_by` empty, `attached_at` set, its row in `action_link_files`; so the 24-hour sweep leaves it and only `takeFiles` for this link may take it. What is not used after 7 days is released by `action_links.sweep`. Documents are PDF only, never shown inside a page, only offered as a download to staff after a clean scan.

### 6.5 Transport (TPREP5)

```ts
// packages/server/src/transports/carriers/types.ts
export interface Carrier {
  key: string; name: string;
  price: 'quote_binds' | 'takes_limit';            // the carrier books at the quoted price, or refuses above a limit; an adapter that can do neither is not accepted
  quote(ctx: CarrierCall, order: CarrierOrder): Promise<{ quoteId: string; price: Money; collectBy: string; deliverBy: string }[]>;
  book(ctx: CarrierCall, order: CarrierOrder & { reference: string; quoteId: string; highestPrice: Money }): Promise<{ bookingNumber: string; price: Money }>;
  find(ctx: CarrierCall, reference: string): Promise<CarrierState | null>;
  state(ctx: CarrierCall, bookingNumber: string): Promise<CarrierState>;
  cancel(ctx: CarrierCall, bookingNumber: string): Promise<{ cancelled: boolean; fee: Money | null }>;
}
```

- `CarrierCall` offers `request` through `egress()` with the carrier's fixed hosts and the company's own sealed keys; an adapter has no other way out.
- **Booking**: the order becomes `asked` and the job `transports.book` is queued in one transaction, with `reference` and `asked_at` fixed and `book_tried_at` empty. The job looks at the order under its lock. Is it `asked` with an empty `book_tried_at`, it writes that column and **commits before it calls the carrier**, and then calls `find(reference)` and, when nothing is found, `book`. Any other run, a second job for the same order, one after a crash or a restore, one that finds the order `unclear`, only calls `find`. So one press asks the carrier to book at most once. This job and `transports.arrived` make more than one change: they write with `commitChange(ctx.db, …)`, never with `ctx.commit`, which would record the event as done with the first (`packages/jobs/src/run.ts`). No answer: `unclear`, looked up again after 1, 5, 15 and 60 minutes; still nothing: a person is told and decides ("it was booked, number …", or "it was not", after which *Book* is a new press with a new `reference`). **An hour after the press the job no longer books at all**, however slow it was, and while the key or the stop is off it neither books nor asks: the order becomes `unclear` and the person decides, as they may have found another carrier by then.
- **The highest price** the person confirmed goes to the carrier with the booking (`price` of the adapter). The same is asked after `find`, when a job died between the booking and its answer, and when `state` brings another price: `CarrierState` holds `bookingNumber`, `price`, `state`, `events`. **The state and the events of an answer are written first, then its price is judged**: "collected" and a surcharge in one answer cancel nothing. **Only while the order is then `asked`, `unclear` or `booked` and nothing is collected** does the job act on a price above it: it cancels that booking at once, the order is `cancelled` with `price_changed`, a fee is written on it, and the person is told; if the carrier refuses to cancel, the order is `booked` with the true price, marked, and the person is told that too: it is never hidden. From collection on nothing is ever cancelled by itself and the state is never set back: a higher price is written, marked "above what was confirmed", and the person gets `transport.attention`.
- **State**: asked every 30 minutes between booking and delivery (a delayed job per order, key `transports.booking`), at most 60 days. Each run writes the time of the next one into `follow_at` in the change that queues it, and a run whose own time is not that value ends, so an order has one chain, also after a restore or *Try again*. When `follow_at` lies more than a day back the order says "The carrier is not being asked at the moment", with *Try again*. An event counts once by the carrier's id.
- **Cost.** When the price is known it is divided over all units of the order (equal shares, the rest to the first). A share is booked on the unit where `on_unit` is set: at first for units that are own or consigned on the day of collection; a booker may tick one that was ours before (a delivery to its buyer), never one that never was (`not_ours`): what a customer pays for belongs on a work order. Job `transports.cost { orderId }`: locks the order, `lockUnits` for all its units, then per item compares what should stand with **all** entries of the unit whose `source` is this order (`unitCostEntries`), not only with the one it remembers:
  - **Which holding.** Part 48's own rule (D21), among our own and consigned ones: that of the day of collection (before it: the wanted day); on a day after or between them the one before, also when a customer holds the unit by then; before the first, the first. Never "the one open now". It is worked out from `unitHoldings`, stored with the item and named in the call.
  - **Then the month**, per unit. When anything would change on a holding that is over, the period of that day must be open for the holding's legal entity (`assertPeriodOpen` of T15D, as part 48, D21, asks for costs by hand; called through `transports/ports.ts`, where every period counts as open until T15D is in `main`). It is not: for this unit nothing is taken back and nothing booked, what stands stays, `cost_state` is `month_closed`, and the order says "The books of that month are closed." The other units of the order go on.
  - **The way out**: *Book the difference today* (`transports.bookDifference`, a booker, with the amount the screen showed) sets `difference_wanted`, and the job books one entry on the same holding with today's date: what should stand less what stands, `source.line` `difference`, in the next round. Is that not the confirmed amount any more, nothing is booked and the state is `month_closed` again. D21 allows it while today's period is open; is that closed too, it stays `month_closed`. Not offered when currency, legal entity or holding changed: then accounting opens the month, and *Try again* queues the job.
  - **Taken over.** `cost_entry_id` is always the entry without the line `difference`, or the first difference when there is none. It stands in `unitCostEntries` as taken back, and not by us (our own taking back changes `cost_entry_id` in the same transaction): the carrier's bill has taken its place. Then the order's differences on that unit are taken back too, by the same question about the month, and `cost_state` is `taken_over`: what should stand for this item is zero from then on. Is the month of a difference closed, that difference stays and the state is `month_closed`, with the same way out as below. **`taken_over` holds only while the entry `cost_entry_id` stands there as taken back.** In every other case, when it is gone or stands again after a restore, the item is worked out anew. A handler of `unit.cost.added` queues the job when the new entry `reverses` one whose source is an order of ours.
  - **What stands is right** when the entries of this order that are not taken back add up to what should stand (zero when nothing should), all on the holding worked out above, in one currency and with one legal entity, and at most one of them is without the line `difference`. Then nothing is written, and `cost_state` is `booked`, or `none` at zero. Else, where the month allows it: an entry without that line that has the right amount, currency, legal entity and holding stays (after a restore it may be another than we remember). Every other one that stands is taken back: `reverseUnitCost(c, { costId, key: transport:<order>:<costId>:back })`.
  - None is right and one should stand: `cost_round` + 1 and `addUnitCost` with `kind: 'transport'`, `amount`, the order's `legalEntityId` (who bore it: at first the entity of the first unit's holding, a booker can choose another), the same day, `source: { typeId: 'transport_order', id }`, `key` `transport:<order>:<unit>:<round>` and the `holdingId` from above. The entry is stored with the item.
  - No longer `on_unit`, or cancelled: nothing should stand; a fee of the carrier is the new amount.
  A unit on which another **real** entry of kind `transport` stands (`expected` false, not taken back, not from this order) gets a line on the order: "Another transport cost stands on this unit." The expected line that part 49 writes for a purchase does not count.
- **Delivered.** Job `transports.arrived { orderId }`: first, in one change, `finishStep` for the step each item names in `step_id`, and for no other: a card can have "to the painter" and "back from the painter". `step_id` is set by *Order a transport* on the step, or proposed when the unit has exactly one open step with `finishedBy: 'transport'`; an item without a step finishes none; then, in a second, `moveUnitToBranch` for each unit when the place belongs to a branch and no order with a later `delivered_at` names the unit (two deliveries may be worked off in any order after a wait or a restore), with the order as source. **More than a day after `delivered_at` or `delivery_written_at`, whichever is earlier, the job does not move the branch by itself any more**, since a person may have moved the unit since, and we may have learned late of the delivery: when it is not there, the order says "The unit's branch was not changed", with *Write it now* (`transports.retry`, whose job carries `byHand` and moves it whatever the age). At the end the job writes `arrived_at`. A unit that was ordered and has never been here (`received_on` empty) is **not taken in by us**: who made the order and who is responsible for the card get the notice "It has arrived. Take it in", with a link to part 48's drawer for taking in (part 49 has its own page for units bought); `unit.received` then makes the card.
- The only adapter built is the stand-in `example` (state in the test, with faults). A real carrier is one file and one contract (section 15).

### 6.6 Jobs

| Job | Cause | Killed half-way or run twice |
| --- | --- | --- |
| `checklists.subject_gone` | `record.deleted`, then 30 days later | Looks again whether a subject exists; deletes in one transaction |
| `checklists.readings` | `checklist.completed` | The key of `addUnitReading` |
| `processes.work_done` | `checklist.completed`, `checklist.erased`, a photo became `clean` | Takes the card's lock, then looks at the waiting rows and at what is there; `applyStep` looks by itself in its own changes |
| `processes.notices` | a step opened or waits for approval | Reads with the live rights who may see the subject, then `notify` with its `dedupeKey` |
| `processes.open_job` | a step with a job template opened | The step's id is the key (A54-1) |
| `processes.subject_gone` | `record.deleted`, then 30 days later | At once: ends the cards of the record (`end_reason` `subject_gone`: open ones cancelled, ready ones closed). After 30 days, when there is still no record: removes them (section 4). A restored record gets a new card, by hand. A transport goes on: the order shows "a record that was deleted", its steps and costs stay as they are |
| `processes.intake` | `unit.received`, `how` not `import` | `start_key` is unique |
| `processes.unit_state` | a card with `moves_unit` changed, `unit.received` | Sets what the cards say, 5.2 |
| `processes.unit_left` | `unit.state.changed` to `delivered` or `archived` | Ends every card started before the event, whatever the unit's state is now |
| `processes.step_due` | a step opens, at `due_at` | Looks whether the step is still open and `due_at` is the same; the notice has a `dedupeKey` |
| `processes.idle` | a card moves, after the idle time | The same with `moved_at` |
| `processes.close_ready` | a card is ready, after 7 days (setting) | Looks again |
| `action_links.file` | a scan has ended | Writes `safe_file_id` once |
| `action_links.sweep` | daily, spread over companies | Deletes links 180 days after their end |
| `transports.book`, `transports.follow` | an order is asked; then every 30 minutes | `reference`, `book_tried_at`, state looked at under a lock |
| `transports.cost` | price, units, legal entity or state of an order changed; *Book the difference today*, *Try again*; `unit.cost.added` that takes one of ours back | Compares what should stand with what stands; part 48's keys |
| `transports.arrived` | a delivery is written | `finishStep` knows the order as source (a restore takes step and source back together, so the step is finished again); a unit that is already there is not moved |
| `partners.close` | a card ended | Closes a task whose cards have **all** ended, and its link: the link's row first. A task whose steps are all done keeps its link until the end date, so that a reopened step can be done again |
| `partners.send` | a step with a partner opens | `made_for` makes one task per step and opening; the e-mail's key is `<task>:<number of link>`. At a limit (20 e-mails a day to the address, 1,000 open links) nothing is lost: the step shows "Not sent: today's limit" or "Not sent: too many open links", the responsible person gets one `process.step`, and the job tries again the next day |

Notices, new kinds: `process.step` (a step is yours), `process.late`, `process.idle`, `process.approve`, `process.rule_stopped` (to the admins, once a day per rule: a rule does not work any more, could not read one unit, or the limit of cards is reached), `transport.attention` (a booking is unclear, a unit has arrived and must be taken in).

After a restore every job that waits is queued anew by the list in section 4; what each does while its key is off stands in section 14. `processes.step_due` and `processes.idle` are queued by `applyStep` from TPREP2 on; until TPREP3 is there, and later while `processes.planning` is off, their handler ends. A step or card that is open when planning is switched on gets its notice if its time is still to come; one whose time has passed is shown late, without a notice. Their text names the step, never a field of the unit; the unit's name is added on the screen with the reader's rights.

## 7. Who may do what

| | Read subject | Change subject | Step's owner (with read) | Approver (with read) | `customize` | Partner on a link |
| --- | --- | --- | --- | --- | --- | --- |
| See checklists, cards, transports without price | yes | yes | yes | yes | with read | only its task |
| Fill a checklist | if named as filler | yes | the one of the step | no | with change | only the one of the step, if the company allows it; else the step waits for the company (D31) |
| Finish a step | no | yes | yes | no | with change | the steps of the task |
| Approve | no | no | no | yes | no | no |
| Set aside a required step | no | no | no | no | with change | no |
| Templates, rules, capacity | no | no | no | no | yes | no |
| Give work to a partner | no | yes | no | no | with change | no |

- The rights are checked on the server, from the live rights at that moment. The screens only hide what would be refused.
- A role that hides a field hides it on the card as well: card fields are read with the reader's store.
- An API key, a support session and a workflow have what their own rights give. Approving and setting aside a required step need a person.
- A partner who finishes a step with an approver only asks for approval.
- No role, grant or named action is added, and no line of a role set in a pack: our rights are the subject's. No access rule changes.

## 8. Screens

Built with their feature (`docs/REQUIREMENTS.md` section 23), from the parts and tokens of `autobuild/designs/vanyre/`; nothing is invented for one screen, and no line goes into `autobuild/UI_DEFERRED.md`. The rules of part 58, 14.1 hold for each and are written into each spec: everyday screens are blocks, settings are routes; five states (loading as a skeleton, empty with the one next step, error with *Try again* and what was typed kept, locked, no right); `can` from the server; from 360 points; keyboard and screen reader, WCAG 2.2 AA; both text directions (`ar-XB`); every text in the catalog with the pack's words. One browser file per screen named below, one flow in it, at most 60 seconds of browser time per track; the other states are component tests; every screen has a case in `pnpm test:a11y`.

### 8.1 Where they stand

- **Panels** (part 48, 10.5), registered with `registerRecordPanel`:

| Block | Places (`on`) | Key, order | `feature` | Track |
| --- | --- | --- | --- | --- |
| `checklist_list` | `unit`, `customer`, `person`, `purchase`, `work_order` | `checklists`, 30 | `checklists.core` | TPREP1 |
| `process_card` | `unit`, `customer`, `person` | `process`, 32 | `processes.core` | TPREP2 |
| `transport_list` | `unit` | `transports`, 34 | `transports.core` | TPREP5 |

  They are ordinary blocks as well: a company puts them on the page of any other record type in the builder.
- **The module's layer** `templates/modules/preparation/` (part 48, 10.3): `module.json` with key `preparation`, rank 30, `requires: {}`, `types: {}`, `roles: []`, `options: {}`, `extensible: {}`, `when: {}`, `features: ["checklists.core", "processes.core"]`, `tables: []`: cards, checklists and transports stay visible on their records without the layer (panels, settings), so a rollback hides no data and need not be refused for them (part 48, D2). Only keys that exist when TPREP2 is built stand there, since an unknown one would break publishing; the names of the module, pages and menu entries in English and Swedish. Pages `preparation` (tab *Board*, later *Planning*) and later `preparation_transports`; a menu entry each. Made by TPREP2; TPREP3 adds the tab and its key, TPREP5 the page and its key, each as a later version of the layer (A48-50-8). A company without the module still has checklists and cards on its records and in the settings; it has no board.
- **Settings**, routes in `apps/client`, one line each in the shell's list: `/settings/checklists`, `/settings/processes`, `/settings/links`, `/settings/transports`.
- **Filling in opens over the page one is on**: a sheet, on a phone the whole screen, with the parameter `checklist=<id>` in the address. So a notice, a card, a panel and another module's screen lead to the same place, and going back closes it.
- Data comes only through hooks of `@erp/blocks`: `useChecklists`, `useProcess`, `useProcessBoard`, `useTransports`, each an optional member of `BlockRuntime`, as the timeline is.

### 8.2 The screens

**1. Fill in a checklist** (TPREP1; `BlockForm`, `LeadsMobile`). *Who*: `can.fill`. One section at a time with a row of sections above ("Outside 3 of 5"); a check is three large buttons and *Does not apply*; photo items open the camera or the files; note and photo fold out where the answer asks for them. Below, fixed: *Next section*, on the last *Complete*. "Saved" stands there only after the server said so; "Saving …", "Not saved, trying again" else. *No photos in this company yet* (`files.attachments` off, or no file store): the item says so, asks for none, and the report says so. *Two answers*: both side by side with who and when, *Take this one*. *Complete* with things missing: the list, each leading to its item. *Errors*: camera refused ("Choose a picture instead"), a photo that cannot be read, a photo refused by the virus check, `locked`, `complete` (with *Open again …*), `belongs_to_step` ("Open the step again first", with the way to it), record no longer there (what was typed can be copied). *Empty*: cannot be. *Phone*: whole screen, buttons at least 44 points, one hand. *Earlier answers* fold out under an item. *Calls*: `checklists.get`, `.save`, `.choose`, `.reopen`, `files.uploadStart`. *Test*: `e2e/checklists-fill.spec.ts` at 390 points.

**2. Checklists of a record** (TPREP1; `BlockDetail`), the panel. A row per checklist: name, badge *Draft*, *Complete* or *Locked* with icon and word, how far, who, when; *Go on*, *Look at*, *Report (PDF)*; under *More*: *Open again …*, *Remove draft …*, *Erase …*. *Start a checklist* offers the ones for this type and class; one alone starts at once. *Look at* shows answers and photos by section, *Set aside …* on a photo with a reason. *Empty*: "No checklist yet. Start one." or, without the right, "No checklist yet." *No template*: "No checklists are written yet" and, for an admin, the way to the settings. *Phone*: rows as cards. *Calls*: `checklists.on`, `.templates.list`, `.start`, `.photoLinks`, `.setPhotoAside`, `.report`, `.erase`. *Test*: component tests; the way in is part of test 1.

**3. Settings: checklists** (TPREP1; `NavSettingsV2`, `BlockForm`): `/settings/checklists`. *Who*: `customize`. List with name, where it is offered, version, *From your industry* or *Changed*; *New*, *Copy*, *Archive*. The editor: sections and items by drag or keys, kind, required, "photo when not fine", *May not apply*; beside it the preview as on a phone; *Publish …* says what a new version means for those under way. "Your industry has a newer version": *Take it as a draft*. *Empty*: the two neutral ones stand there, so never. *Errors*: at the field; `keys_changed` in words; somebody else saved meanwhile (*Load theirs*, *Keep mine as a copy*). *Phone*: list and reading; the editor from 768 points, below it one item at a time without the preview. *Calls*: `checklists.templates.*`. *Test*: `e2e/checklists-settings.spec.ts`.

**4. The board** (TPREP2; `BlockBoard`), block `process_board`. A column per stage with its count; a card shows title, up to 3 fields, the next step and whose it is, *Taken*, *Late* with days, what stands in the way. Process, branch, search by title and identifier, *Mine*. A card opens the record's card as a sheet (screen 5). It cannot be dragged, and says so once to who tries: "Cards move when their steps are done." *Add units …* (or the word of the type): a picker with search and ticks, up to 200, one answer per line. *Empty*: "No card yet. They come by themselves when a unit is taken in" or "Add the first one"; no process: the way to the settings. *Too many*: "1,000 of 1,240 shown. Choose a branch." *Phone*: one stage at a time with a row of stages. *Calls*: `processes.board`, `.mine`, `.start`. *Test*: `e2e/processes-board.spec.ts`.

**5. A card** (TPREP2; `BlockDetail`), block and panel `process_card`. Steps by stage, with state as icon and word, owner, time; the open ones first. Per step what `can` allows: *Take*, *Done*, *Approve*, *Send back …*, *Give to …*, *Leave out …* with a reason, *Do it again …*; its checklist (screen 1; "checklist erased" where it was), photos and files with *Look at* and *Remove …*, note, the work order if it has one, *Order a transport* where a transport finishes it. "The work is done. The checklist is missing" with the way to it (D31). At the top the stage, who is responsible, the unit's state in one line (5.2) and what the unit still needs. *Close*, *Cancel …* under *More*. *Empty*: "No process runs here", *Start …*. *Errors*: `checklist_missing` and `photos_missing` lead to the thing; done by somebody else meanwhile: the new state and who. *Phone*: open steps only, the rest folded. *Calls*: `processes.on`, `.steps.*` (files by `.fileLinks`), `.close`, `.cancel`, `.setResponsible`. *Test*: `e2e/processes-card.spec.ts`.

**6. Settings: processes** (TPREP2; `NavSettingsV2`): `/settings/processes`. *Who*: `customize`. Tabs *Processes* and *When a unit comes in*. A process: stages as columns, steps below them, a step in a side sheet (owner, approver, time, required, waits for, checklist, photos; from TPREP7 on the partner); "side by side" and "waits for" said in words under each step; a circle or an unknown owner is explained at the step. Rules: branch, class, whose unit, process, in an order that can be changed; whose rights it runs with; *Stopped* with the reason and *Use my rights*. What the industry proposes stands there as "Proposed", *Use it*. *Empty* rules: "Cards are started by hand". *Phone*: reading and switching rules off. *Calls*: `processes.templates.*`, `processes.rules.*`. *Test*: `e2e/processes-settings.spec.ts`.

**7. Planning** (TPREP3; `BlockOverview`), block `process_planning`. Three parts: *What needs attention* (late with working days, idle, steps nobody can do), *Stages* (waiting, being worked on, places, free, oldest, next expected), *Time in stage* (median, 90th percentile, or "too few"). Process and branch above. Places are changed in the row by who has `customize`. *Empty*: "Nothing is late." *Phone*: the three parts below each other, stages as cards. *Calls*: `processes.exceptions`, `.queues`, `.stageTimes`, `.capacity.set`, `.steps.plan`. *Test*: `e2e/processes-planning.spec.ts`.

**8. A link's page** (TPREP4; the frame of `SignIn`): `/a` on the portal's host. The company's logo and name, what the action shows, when the link ends. *States*: loading; "This link has ended" for every kind of miss; "Not available at the moment" (billing); no connection (what was typed stays). In the link's language. *Phone* first. *Test*: `e2e/action-link.spec.ts`.

**9. Settings: links** (TPREP4; `NavSettingsV2`): `/settings/links`. What for, about what (title if readable, else "something you may not see"), by whom, end, last use; *End now*. *Empty*: "No open links". *Phone*: cards. *Calls*: `actionLinks.list`, `.revoke`. *Test*: in 8.

**10. Transports of a unit** (TPREP5; `BlockDetail`), the panel: from, to, days, state, number; *Order a transport*. *Empty*: "No transport yet." *Calls*: `transports.on`.

**11. A transport** (TPREP5; `BlockForm`), a sheet over the panel or the page *Transports*: places (chosen or new), wanted days, units (up to 20, "and 2 more" for those one may not see), for each the step it finishes, note. By hand: *Booked …* with number and price, *Collected*, *Delivered*. With a carrier connected: *Ask for prices*, a list with price and days, *Book for 1,200.00* with the highest price said in the button. For bookers: price, share per unit, a tick per unit "Cost on the unit", the line about another transport cost. *Unclear*: a band "The carrier did not answer. We are looking" and, after an hour, *It was booked …*, *It was not booked*. *Who pays*: the company's legal entity, when it has more than one. A unit whose month is closed: "The books of that month are closed", *Book the difference today …* with the amount in the button, *Try again*. A price above what was confirmed that came on the road stands marked. *Errors*: price changed, no right on one unit (named if readable). *Phone*: whole screen. *Calls*: `transports.*`. *Test*: `e2e/transports.spec.ts` (by hand and through the stand-in).

**12. Transports, the page** (TPREP5; the block `transport_list` in its form for a page): orders by state, branch, carrier; *Order a transport*. *Empty*: "No transport on its way." *Phone*: cards.

**13. Settings: transports** (TPREP5; `NavSettingsV2`): `/settings/transports`. Places (address, contact, branch, archive), who may book, the carrier's connection when `transports.booking` is on; else "No carrier is connected yet. Transports are written by hand." *Calls*: `transports.places.*`.

**14. Without a connection** (TPREP6): states on screen 1: "Kept on this device", how many wait, what was refused, with *Copy the answers*, *Keep the photos*, *Throw away …*, and *Open again and send* when the checklist was completed meanwhile and one may, how full it is, and what cannot be done now, with the reason. *Test*: `e2e/checklists-offline.spec.ts`.

**15. Give to a partner** (TPREP7; `BlockDetail`): on a card and for ticked cards of the board: steps, the partner (one of the list or a new one with name, e-mail, language), days, up to 5 fields with a preview of exactly what the partner will see, a message; *Send*. On the card afterwards: sent, confirmed, done, "by link", *New link …*, *End*. *Errors*: an address in the message, today's 20 e-mails are used up, a field one may not show. *Phone*: whole screen. The same choice stands in a step of a process (screen 6), with *Send by itself*; the list of partners is a third tab there. *Calls*: `processes.partners.*`, `.partnerContacts.*`. *Test*: `e2e/partners-staff.spec.ts`.

**16. The partner's page** (TPREP7; `LeadsMobile`), a view in screen 8: message, units with the chosen fields, per step *I will do it*, photos, checklist, note, *Done*. It saves when a section is left, before *Done*, and 30 seconds after the last change, so that typing does not use up the link. *States*: sent and being checked, done, "Done. The company still completes a checklist", waits for approval, one step refused while others went through. *Phone* first. *Test*: `e2e/partners-link.spec.ts`.

## 9. Without a connection (TPREP6)

It uses T21A and T21C: the same device, consent, key, window (1 to 13 days), queue, replay and wiping. Two things are added, for every module that wants them.

- **One more kind of queue item**: `command` with a registered name. `defineOfflineCommand({ name, feature, maxBytes, merge?, send })` in `packages/runtime/src/offline/commands.ts`. Registered here: `checklists.start` and `checklists.save`. Nothing else is ever queued: finishing a card's step, approving, links and transports need a connection and say so.
- **A store for files**: `files` in the device's database (`DEVICE_DB_VERSION` goes up by one, every store stays, `QUEUE_FORMAT` gets a new number with a reader for the old one). A photo is sealed under the device's offline key like the queue. A queue item names its files; the replay uploads them first, one at a time, and then sends the command.

**What is kept on the device**: published checklist templates (the company's; the industry's too, which the server writes into the company when it gives them to a device, so that every one has a version) for the record types of the working sets (at most 50), checklists of the last 7 days that the person was filling, own unsent answers and photos. Never: other people's photos, cards, partners, transports, prices.

**Starting one offline** is possible on a record the device has, and on a record created offline: the command waits until that record is sent.

**What happens on return**: files, then answers, in order. A clash is solved by 6.2 on the server, so the queue never stops on it. A record that is gone or no longer allowed: the item is `refused`; the person sees it and can copy the answers, keep the photos as files, or throw it away; a checklist completed by somebody meanwhile can be opened again and sent, unless it belongs to a finished step: then the way to the step is shown and the answers stay to be copied. The checklist's id is made on the device, so a start sent twice is one checklist, and it keeps the version of the template that was on the device. A checklist completed or locked meanwhile: `refused` with that reason. The server uses the rights at the time of sending, not at the time of typing; `answered_at` is the device's time, `added_at` the server's, and a device time in the future or more than 14 days back is replaced by the server's.

**Limits**: 200 photos and 150 MB per device, 2 MB a photo; warning at 80 %. When it is full, no further photo is taken and the person is told before the shutter, not after. A phone may clear a web app's storage: the page asks for lasting storage and says whether it was given.

**Irreversible actions** (B 02.05): completing offline is a wish that is sent as such; if something is missing on the server, the checklist stays a draft with everything in it.

Enrolling a device has no screen yet (TUI24, steps 4 to 6). Until it has, `checklists.offline` cannot be used by anybody; TPREP6 proves itself with the test's enrolment.

## 10. What an industry pack may give: section `preparation`

`defineSection('preparation', 'preparation', schema, neutral)` in `packages/industry-packs/src/sections/preparation.ts` (part 48, 10.4). The schema takes the forms of `@erp/preparation`, and `PackRefs` for classes and fields.

| Key | Content | Limit |
| --- | --- | --- |
| `checklists` | `{ key, name, classes, on, doc }`: checklist templates (4.1) | 20, each at most 40 kB |
| `processes` | `{ key, name, doc }`: process templates (4.2) without persons: owner `responsible` only, no approver but `responsible`, no partner, no job template; a step names a checklist by its key here | 5 |
| `rules` | `{ class, process }`: a proposal, own and consigned units | 30 |
| `cardFields` | keys of unit fields proposed for the card | 5 |

The whole section is at most 300 kB, since a pack is at most 1 MB with all its sections. It can give **nothing else**: no right, no person, no address, no code, no formula, no price, no feature key.

- **Words** are not in the section: `packages/industry-packs/src/words/preparation.ts` defines `checklist`, `card`, `stage`, `step`, `partner`, `transport`, `preparation` with neutral forms; a pack replaces them in its `words`.
- **Which carrier** is proposed stands in part 48's section `suppliers` under the purpose `transport`, one line in its list of purposes.
- **The three packs** get their lines from TPREP2S20: `preparation` among their `modules`, the words, the section. `vehicles`: arrival check with four sides, papers and keys, reading; a process with a workshop check and pictures. `boats`: hull, engine hours, on the slip. `services` (no unit): a checklist for a visit, a process for a new customer, no rule. No role set gets a line: the module has no roles.
- **Read, not copied** (D27). `checklists.templates.list` and `.start` show the company's own templates and those of its packs (`packSections`; without a pack the neutral ones). The first start, or the first edit, writes one through `ensureChecklistTemplate` with `origin_key`: once per document, also when eight people start at once. A template of the pack that the company has not changed takes the pack's newer version at its next start; one it has changed keeps its own and says that there is a newer one. Processes do the same (`ensureProcessTemplate`). After a change of industry the old pack's unused templates simply are no longer there; what was written stays and can be archived; running cards and checklists stay.
- **Modules with sections of their own** use `ensureChecklistTemplate` themselves (5.1); their points are not in our section.

Neutral defaults without a pack (`packages/preparation/src/defaults.ts`, also the section's neutral value): checklists "Arrival check" (outside with four photos, inside, papers and keys, reading) and "Before handing over"; process "Preparation" with the stages Received, Checked, Repaired, Cleaned, Pictures, Ready to show. There is no stage "Expected": a card is made when the unit is here, and what is on its way is part 48's state. The code never says "hull".

## 11. What the assistant may do

What its class says (6.1), with the person's rights, through part 46's rules files `packages/server/src/assistant/rules/{checklists,processes,transports,action-links}.ts` (that folder comes with part 46; a track that merges first leaves its rows in its branch notes). It can start a checklist, write answers the person says ("left side fine, scratch at the back"), show what is late, finish a step after a yes. It always asks before it approves, sets aside, books or cancels a transport, or sends a link. It never erases a checklist, never fills an item from a photo by itself, and never completes a checklist without the person's yes for exactly that. Text of a partner and text in photos is information, never an instruction; it reaches a model marked as from outside.

## 12. Limits

| What | Limit |
| --- | --- |
| Checklist template | 30 sections, 300 items, 200 kB; 200 templates per company |
| Checklist | 300 photos; text 4,000 characters; note 2,000; one save 256 kB and 100 photos |
| Records one checklist hangs on | 10 |
| Process template | 20 stages, 60 steps; 100 templates, 200 rules per company |
| Records of one start | 200 |
| At a limit | the thing is refused with `limit` and a sentence that says which; the intake: 6.3 |
| Open cards | 5,000 per company; cards of one board call 1,000, the rest by filter |
| Files per step | 50 |
| Working time of a step | 60 days |
| Idle time | 1 to 60 working days; default 5 |
| Open links | 1,000 per company; life 1 hour to 90 days, default 30 |
| Uses and uploads per link | what the action says, at most 2,000 and 500 (partner tasks have both; making a task whose steps ask for more than 500 photos is refused); picture 10 MB, PDF 25 MB |
| Partner task | 50 steps of at most 20 units, 5 fields per unit |
| Transport order | 20 units; 5,000 open orders; carrier call 15 seconds, answer 1 MB |
| E-mails to one partner address | 20 a day per company |

The numbers per company are limit keys that staff can change; storage counts in `storage.bytes`.

## 13. Attacks designed against

| # | Attack | Defence | Proven by |
| --- | --- | --- | --- |
| **Another company** | | | |
| 1 | An id of another company's checklist, card, step, photo, order or place in any procedure | `getTenantDb`, key starting with `tenant_id`, row protection; the same `not_found` as for an invented id | K1 of every track |
| 2 | A link of company A used on the host of company B | The hash is looked up in the company of the host only | KPREP8 |
| 3 | A job or event with ids of another company | The company comes from the job's envelope | K1 jobs |
| 4 | A carrier's answer with another order's number, or with an address or script in it | Read by a schema, matched with our reference, shown as text; no address is followed | KPREP10 |
| **Someone in the same company without the right** | | | |
| 5 | Reading a checklist, photo, card or a step's file of a unit one may not see: by id, on the board, in totals, queues, stage times, notices, search or the assistant | Every read starts with the subject in the person's own store; counts are made after that; notices name no unit | KPREP4, K2 cases |
| 6 | Attaching a checklist to a record one may read, to open it for oneself | `attachChecklists` is called by modules only, in their own change; no procedure offers it | K2 cases |
| 7 | Taking a file into a checklist by its id | Only files the caller uploaded and nobody holds; else `unknown_file` | K1, KPREP1 |
| 8 | Finishing a step one does not own, approving one's own work, jumping over a required step, writing states through ordinary editing | Rights of section 7; states are in no record type, so no import, API call or workflow can write them | K2 cases, KPREP3 |
| 9 | Changing a report after it was signed | Lock; a trigger as well, against mistakes of our own code, not against somebody who can run code as the app; only the two removals of section 4 pass it, each with an audit row | KPREP1 |
| 10 | Seeing the price of a transport, or a private address in a place | Left out for everybody but bookers, also in events and errors | K2 cases |
| 10a | Learning whose a unit is, or its state, class or branch, from a rule, a card or a board by somebody from whom the field is hidden | Card and board read the unit with the reader's store; the line about the unit's state is left out when `state` is hidden; a rule is not saved (`fields_hidden`) | K2 cases |
| 10b | Putting a cost on a unit one could not write otherwise | Booker and change on every unit; the holding and the kind are chosen by us; a holding that is over only while its month is open; a customer's or stored unit is refused; part 48 shows costs by its own rule | K2 cases, KPREP10 |
| 10c | A module's template key used to change another module's or a pack's template | `ensureChecklistTemplate` is for modules' code only and writes keys that begin with the module's own name | test in TPREP1 |
| **A partner on a link** | | | |
| 11 | Guessing a token | 32 random bytes; misses counted | KPREP8 |
| 12 | Reading or changing another unit, step, link or field by putting ids into the request | The subject comes from the stored link; every step id is looked up inside the task; `output` is strict | KPREP8 |
| 13 | Using a link after its end, after it was ended, after the feature was switched off, or while it is being ended | Checked at every request and again inside the transaction under the lock | KPREP8 |
| 14 | Sending a recorded request again | One effect per command id; a finished step stays finished | KPREP8 |
| 15 | Getting more than the link: calling the member's API, the portal's API or another action with the token | Neither API reads the header; the action is that of the row. The route's file holds no session function (checked by `harden.test.ts`) | KPREP8, network check |
| 16 | A harmful file: a virus, a script named as a picture, a picture made to use up memory, place data in a picture | Type by first bytes, scan, `safePicture` with its limits, original deleted; PDF only as a download | KPREP8, TWS18's hostile files |
| 17 | Filling the storage or the database | Limits per link and address; the company's storage limit | KPREP8 |
| 18 | A forwarded link, or a link in a shared mailbox | It proves possession only: staff see "by link", with time; steps that matter have an approver; the link can be ended at once | said on the screen; test of ending |
| 19 | A mail scanner that opens the link | Opening does nothing (D15); the token is behind `#` | KPREP8 |
| 20 | Another website using the link in the visitor's browser | Header instead of cookie, same origin, `frame-ancestors 'none'` | KPREP8 |
| 21 | Text of a partner as code or as an order to the assistant | At most 2,000 characters, shown as text, marked as from outside | KPREP8 |
| 22 | A maker of links who has lost rights or left | What is shown is read with the maker's present rights; without a maker the link is closed | KPREP8 |
| 23 | Using our e-mails to partners for spam | One fixed text with at most 500 characters of the sender's own, no addresses in it, 20 a day per address, sent through `sendTenantMail` with its limits and blocks | test in TPREP7 |
| **A lost device** | | | |
| 24 | Reading photos and answers from a phone | Sealed under a key that cannot be taken out; wiped by T21C's rules; the store of files is on every list of what is wiped | KPREP2 |

**Independent reviews on the stronger model** (`autobuild/COORDINATION.md` section 13, point 1): TPREP1 and TPREP2 (rights that come from the subject), TPREP4 and TPREP7 (a new way into a company's data), TPREP6 (what a device keeps); and, by point 2 there (money), TPREP5S06 and S08 and the last look at TPREP5. The others: Opus at high effort.

## 14. Feature keys (all new, all off)

| Key | Switches | Track |
| --- | --- | --- |
| `checklists.core` | checklists | TPREP1 |
| `checklists.offline` | filling them without a connection; needs `checklists.core`, `offline.use` | TPREP6 |
| `processes.core` | processes and the board | TPREP2 |
| `processes.planning` | queues, late, idle, times | TPREP3 |
| `processes.listing_draft` | a draft listing when the work is done | TPREP3 |
| `processes.partners` | partner links; needs `processes.core`, `action_links.core` | TPREP7 |
| `action_links.core` | links on which something can be done | TPREP4 |
| `transports.core` | transport orders by hand | TPREP5 |
| `transports.booking` | booking through a carrier; needs a connection with the company's keys | TPREP5 |

Taking a key away hides, never deletes. The runner marks a job as done without running it when the job's own feature is off (`packages/jobs/src/run.ts`), so **every job of this part is defined with the feature `core`** and asks for its key and the stop itself. While they are off, a job does one of three things:

| While off | Jobs | Why |
| --- | --- | --- |
| **It waits** | `processes.unit_state`, `.unit_left`, `.work_done`, `.open_job`, `.close_ready`; `checklists.readings`; `transports.follow`, `.cost`, `.arrived`; `partners.close`; `action_links.file` | Lost, they would leave a state wrong for good |
| **It ends** | `processes.intake`, `.notices`, `.step_due`, `.idle`; `partners.send`; `transports.book`, which first sets its order to `unclear` | A card, a notice, an e-mail or a booking made weeks later harms more than it helps |
| **It runs all the same** | `checklists.subject_gone`, `processes.subject_gone`, `action_links.sweep`, the erasers, the work after a restore | A removal never waits |

**Waiting** is `putOff` in `packages/server/src/jobs/put-off.ts` (made by TPREP1S09, with the list of the jobs that wait). It first asks the job whether there is still something to do: for `unit_state`, the unit has an open or ready card with `moves_unit`, or any card with a `unit_state_before`; for `unit_left`, any card with `moves_unit` that started before the event, ended ones too, has no `left_at`; the step is still `open` or `taken`; the order is still in that state; if not, the job ends. Else it answers the runner's own `{ again: { afterSeconds } }`: an hour during the first day, then a day. That keeps **the same event**, with its id and its time, and writes no new row in the outbox, so a restore to any moment after the event leaves it waiting. **After 30 days it ends**: the last wait is cut to end exactly then, and that run does the work if the key is on. The days count from the later of the event's time and the time in the payload of a job that was queued for later (`close_ready`, `follow`). A waiting job counts neither as lag nor as a failure (`packages/db/src/queue.ts`: only jobs whose time has come, and its pointer is gone), so a company that is off never makes the platform look ill; the day's part of the outbox that holds its event is kept until it ends.

**Switched on again**, waiting work is done within an hour (off for less than a day) or a day. What ended is not made up for by itself: units that came meanwhile get a card with *Add units* (6.3); a step that became late is shown late by the planning screen, which reads `due_at`, and an idle card stands in the list of exceptions, both without a notice; a link to a partner is sent by a person with *Send*; a booking is decided by a person (6.5). After more than 30 days a person also does what the screens show as open: *Cancel* on the card of a unit that has left, *Write it now* for a state or a reading, *Try again* on a transport, which also takes up following again. Links answer 404 within 30 seconds of the switch. Missing settings of the hosting (`PORTAL_DOMAIN`) switch links off with a reason; nothing stops an app from starting.

**Jobs queued for later must not look like lag.** `stats()` in `packages/db/src/queue.ts` takes the age of the oldest pointer in `jobs.due` from `created_at`, also when its `run_at` lies days ahead, and readiness turns "not ready" above 600 seconds (`packages/server/src/health/facts.ts`). A step due in five days would do that. TPREP1S09, the first step of this part that queues for later, corrects it, unless it is corrected in `main` by then: only pointers that have become due count, from the moment they became due: `run_at` less 60 seconds for each try, since a claim moves it by at least that much. The filter compares **that** moment with now, not `run_at`, or a pointer that was claimed and left would vanish. The case in `packages/db/test/queue-tables.test.ts` that writes an old pointer then writes its `run_at` as well, and a new one shows that a pointer for next week counts nothing.

**Photos** need the existing key `files.attachments`, the file store of the hosting, and its host in the security header of the app (9.T03-2 of `docs/HUMAN_TODO.md`) and of the portal (12.TPREP4-1). Without them checklists work and photo items ask for nothing (8.2, screen 1); an action with `files` shows no upload.

**The stop for all companies** (TBUY6 of part 49, `defineModuleStop`): key `preparation` with the features `checklists.*`, `processes.*`, `transports.*`, `reading: 'goes_on'`, so that people still see what was written; key `action_links` with `action_links.core`, `reading: 'stops'`, so that every link is shut at once. Jobs ask before each piece of work. TPREP2S24 writes the first in `packages/server/src/processes/stops.ts`, TPREP4S10 the second in `packages/server/src/action-links/stops.ts`, each with its part of KPREP12. If TBUY6 is not in `main` then, the step says so in the "ready" message and chain D adds the call in its next bundle; until then staff take the keys out of the plans.

## 15. Scale and reliability

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 companies | Every read is by key inside one company; no sweep over all companies but the daily deletion of old links, spread over the day. Late and idle are delayed jobs | KPREP4, KPREP6 |
| A job killed or run twice | 6.6 | KPREP3, KPREP6, KPREP10 |
| Cost to the normal pages | Blocks load when a page has them; nothing is asked otherwise | KPREP11 |
| 5,000 companies with one pack | A new version of a pack writes nothing in any company (D27) | test in TPREP2 |
| Switched off without a deployment | One company: the feature. All: the two stops of section 14 | KPREP12 |

## 16. KPIs

All run with `node tools/kpi/preparation.mjs --only KPREP<n> --gate` (one file per KPI in `tools/kpi/preparation/`).

| KPI | Target | How it is measured | Track |
| --- | --- | --- | --- |
| KPREP1 nothing typed is lost | 0 answers or photos missing from the final state or `checklist_answer_history` in 2,000 random histories of 3 people at once; 0 changes after a lock; a save of 100 answers p95 at most 300 ms | two processes on one database | TPREP1 |
| KPREP2 without a connection | 300 answers and 60 photos made offline, the page killed at 100 random points: 0 lost, 0 twice; all sent within 3 minutes at 10 Mbit/s; 0 readable marks in the device's database; 0 left after each kind of wipe | real browser, production build | TPREP6 |
| KPREP3 a step moves once | 0 differences from a slow second calculation in 10,000 random histories; 1 move for 8 calls at once with the same source; 0 cards ready with a required step open; after 2,000 random orders and repeats of our jobs the unit's state is what its cards say, also with cards closed or cancelled before the job ran, and with a unit that left and came back | two processes | TPREP2 |
| KPREP4 the board | 1,000 open cards in a company with 200,000 units, among 5,000 companies: p95 at most 500 ms; 0 cards or counts of units the reader may not see, for 4 roles | seeded database | TPREP2 |
| KPREP5 one notice | exactly 1 notice per opened step and owner in 1,000 cards with killed processes | fault at every write | TPREP2 |
| KPREP6 late and idle | 250,000 open steps in 5,000 companies, 10,000 due in one minute: told within 10 minutes with 4 workers, 0 twice, 0 for steps finished in time | moved clock | TPREP3 |
| KPREP7 the forecast | 0 differences in 10,000 random processes against a calculation minute by minute, with days off and changes of the clock | pure test | TPREP3 |
| KPREP8 links hold | 0 of 10,000 hostile requests (section 13, 11 to 22) succeed or tell two cases apart; an ended link is refused at the next request; 1 effect for 8 equal requests at once | real server | TPREP4, TPREP7 |
| KPREP9 the link's page | first load at most 90 kB compressed; shown within 2.5 s on a simulated slow phone; `open` p95 at most 250 ms; 0 accessibility findings that are serious or critical | production build | TPREP4 |
| KPREP10 one booking | 500 orders with silent, slow, double and wrong answers, killed at every step, and with two jobs at once for one order: 0 double bookings at the stand-in, 0 double or missing costs (what stands on the unit from this order adds up to the right amount in one entry, or in one with differences where a month was closed, also after changes of the price and after another module took one back), 0 bookings above the confirmed price that stand without the person being told; every one the stand-in made above it is cancelled | stand-in with faults | TPREP5 |
| KPREP11 costs others nothing | `records.list` and the home page p95 at most 1.05 times; at most 1 kB more in the first load; 0 more requests on pages without our blocks | compared with the base commit | TPREP1, TPREP2 |
| KPREP12 off | one company: last answer at most 30 s after the switch; all: at most 60 s; after switching on, what is shown is back within 30 s, and work that waited is done within an hour (off for less than a day; moved clock); off for 40 days: no job waits after day 30, and switching on makes 0 cards, 0 notices, 0 e-mails and 0 bookings for what came meanwhile; readiness stays "ready" throughout | running server | TPREP2, TPREP4 |
| K1, K2 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | each |

## 17. Tracks

| Track | Name | Needs | Steps | Before TIP8 is in `main` |
| --- | --- | --- | ---: | --- |
| TPREP1 | Checklists and condition reports | TIP14 | 17 | **All.** S13 alone needs TIP14 (the panel), which itself needs nothing |
| TPREP4 | Links on which someone without an account does something (the mechanism) | TPREP1, TWS18 | 12 | **All.** S01 and S02 at once; S03 to S05 need `countDoor`, S06 needs `safePicture` of TWS18 and TPREP1S07 |
| TPREP6 | Checklists and photos without a connection | TPREP1 | 9 | **All**, after TPREP1; S01 to S03 at once (T21C is in `main`) |
| TPREP2 | Processes and the board | TPREP1, TIP2, TIP8 | 26 | S01 to S15, after TPREP1 (S01 at once). S16 to S18 need TIP2, S19 to S22 need TIP8 |
| TPREP3 | Planning: queues, late, idle, forecast, draft listing | TPREP2 | 10 | S01 (pure) at once |
| TPREP5 | Transport | TPREP2, TIP3 | 13 | S01 to S07 and S10, after TPREP1 (the settings module) and, for S10, TIP14: by hand and through the carrier's stand-in, on any record; steps of a card through the stand-in of `transports/ports.ts` |
| TPREP7 | Partner links on steps | TPREP2, TPREP4 | 10 | S01 and S02 when TPREP2S10 (tables, `eraseRuns`) is in the lane |

97 steps. The first cut of the plan had 51 and counted no screens, no upload from the browser, no files on the device, no general link mechanism, no measuring and no reviews; the design of 23 December had 78 and put two or three screens into one step; the reviews of 24 December split the largest again. TIP8 comes to TPREP2 for the module's layer, the words in it and `packSection`; TIP1 (words, `defineSection`) comes with TIP8, TIP2 with TIP3.

"Before TIP8" means building on the track's branch. It is safe because those steps are pure, or have tables of their own, or speak to a stand-in in one of the two `ports.ts`; no unit field is named before the step that needs it. No track merges before its needs. By order 61, and part 48's own rule, no track of parts 49 to 57 is released before TIP2 and TIP8 are in `main` or in the lane. **TPREP1, TPREP4 and TPREP6 use nothing of the unit record**: the reason of that order does not reach them, and the chain session can ask for their release first. TWRK7, TSHO4 and TRNT3 wait for them.

**A step's protect list** (order 213) names only paths that exist when the step starts. `processes/ports.ts` exists from TPREP2S04, `transports/ports.ts` from TPREP5S03 on.

**People can use TPREP6 only when TUI24 has given a device its screen** (section 9); nothing waits for that, and its name in the catalog says so. TPREP4 waits for TWS18, which is not built yet.

**Files two tracks touch** are lists with one line per entry: `jobs/after-restore.ts`, `restore/preparation-erasures.ts`, `processes/erase.ts`, `features.ts`, `jobs/index.ts`, `tenant-tables.ts`, `notifications/kinds.ts`, `BlockRuntime`, `portal/routes/index.ts`, `modules.ts`, the list of settings routes, `src/words/index.ts` and `src/sections/index.ts` of `@erp/industry-packs`, and the three packs. The layer `preparation` is TPREP2's; TPREP3 and TPREP5 each add an object file and their key.

## 18. For the owner

`docs/HUMAN_TODO.md`, "Part 50": the file store's host in the portal's security header (12.TPREP4-1), a contract with a carrier (12.TPREP5-1), and one try on an iPhone and one on an Android phone (12.TPREP6-1). `docs/OPEN_QUESTIONS.md`: C50-1 to C50-4. Nothing waits for them.

## 19. Not built

- Native apps; a person recognised by face or finger; the place of a photo or a person.
- Dragging cards; steps added to one card only (use an optional step); moving running cards to a new version; processes inside processes.
- Cards made by an import, and cards for other records than units made by themselves. For those a person starts the card.
- Judging damage from a photo by AI. The guided camera with outline and level is TLST2; signatures are TSAL4; legal condition sheets for a buyer are a form of part 52 and a pack.
- Amounts of money in a checklist.
- A state of the unit of our own ("in cleaning"): the stage of the card says it. Taking a unit in: part 48's drawer and part 49's page do it.
- Links without an end, with a password or with a code by e-mail; chat with a partner; a partner's own account.
- Finding steps, links or transports without a connection.
- A real carrier's adapter before a contract exists; paying a carrier's bill (T17I); planning routes.
- Reading a carrier's messages by an address of ours (webhook): asking every 30 minutes is enough until a carrier needs it.

## 20. Corrections to the plan and to other parts

- `autobuild/tracks/part-50.json`: seven tracks, needs as in section 17. Against the first cut TPREP1 needs neither TIP2 nor T21C but TIP14; TPREP2 also needs TIP2 and TIP8; TPREP3 no longer needs TLST5; TPREP4 no longer needs TPREP2 or T20D but TPREP1 (one rule for files outside a record); TPREP5 also needs TPREP2.
- Part 48: A48-50-6 to A48-50-9 (5.2). Its example in 10.5 writes `feature: 'preparation.checklists'`; the key is `checklists.core`.
- Part 49: A49-1 and A49-2 (5.3).
- Part 51: TLST5 connects `setListingDraftStarter`; TLST2 calls `finishStep` (5.3). TLST1 and TLST2 can use the upload helper of TPREP1 and, for photos without a connection, the file store of TPREP6.
- Part 54: A54-1 to A54-5; "photos work offline" there rests on T21C, which leaves files out, and becomes true with TPREP6; one stop for all companies instead of two (5.3); its costs of outside work must not hold a transport ordered here (A54-5).
- Part 55: the names of 5.1 stand as its ports expect them; `startChecklist` takes an `id` and answers `repeated`; `ensureChecklistTemplate`, `ChecklistFill`, `ChecklistView` and `eraseChecklists` are new for it.
- Part 12 (T12I, not built): its `privacy.eraseRecord` calls the register `privacy/erasers.ts`, in its own change with the record and the addresses it held (section 4). Wanted as a line in its spec.
- Part 59: TUI24's steps 4 to 6 (banner, state, this device) wait for nothing any more, T21C is in `main`. Built first, they let people use TPREP6.
- `docs/research/dealership/inventory.md` calls "Handing over to the next team" HAVE: true for the notice; choosing the next owner by itself comes with TPREP2.

## 21. Frozen clauses

**One gets half a sentence, none loses a promise.** `docs/contracts/records.md` 6.8, attachments: the file that a save claims must also never have been attached (`attached_at` null). Today no file can have `attached_at` and no record, so nothing that works changes; without it a write of the system could take a photo of a checklist into a record. TPREP1S07 writes it with its test, a line in `docs/DECISIONS.md` and an independent review (the owner's standing consent). Looked at and unchanged: permissions 5.2 (nothing of a record is copied: a card holds ids; names and fields are read each time; a transport order holds ids of a holding and of a cost entry, never what they say; the one exception is `unit_state_before`, which our job alone reads and nobody is answered), 5.3 (a device keeps the person's own input and templates, no record of another kind), 5.4 (our files are held by no record; `files.download` stays as it is), 6.1 (no new file imports the system store; jobs read units with part 48's `unitsJobCtx`). `packages/server/test/network/harden.test.ts` is not a frozen file; the route module `action-links` gets its line in the list `MODULES` with `none`, which is how that test wants every new way in to be declared. The isolation suite gets cases, no changed ones.
