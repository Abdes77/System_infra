# Part 50: inspection and preparation

Design of 23 December 2026 (chain D). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-50.json`, their specs `autobuild/specs/TPREP<n>/SPEC.md`. Requirement ids are `Q50.<n>`, KPI ids `KPREP<n>`, migrations 5000 to 5099. Facts about code are of `main` at `7e474636`; code on a branch is named with its branch.

## 1. In plain words

**For an ordinary user.** A checklist is a list of things to look at: "keys: how many", "left side: a photo", "reading: 41,200". You open it on a phone, go section by section, tick, write, photograph, and stop whenever you like; it stays a draft until you say "complete". It works in a cellar without a connection and is sent later. A unit that has come in gets a card on a board. The card moves by itself: when every required step of a stage is done, it goes to the next stage, and the next person gets one notice with a link. You see your own steps, what is late, and when a unit will probably be ready.

**For an admin.** Everything is off until the company's plan has it. The admin writes the checklists and the processes: stages, steps, which are required, which may run side by side, who does them, how long they may take, who must approve. Each branch and class of unit can have its own process. A change is a new version; cards that are under way keep the version they started with.

**For an outside partner** (a polisher, a photographer, a carrier). The partner gets a link by e-mail, opens it on any phone, without an account. It shows the units the company chose and the steps the partner is to do, and nothing else. The partner confirms, sends photos, and says "done". The link ends on its date, or when the company ends it.

**For the owner's staff.** Staff put the features into plans and write the industry packs, as for every module. One switch stops a feature for all companies at once. Staff see no checklist, photo or card of a company outside the recorded support access that exists today.

Two companies as a test of every decision: a **boat yard** that takes boats in, checks, repairs, cleans, photographs and sells them at two places; and a **cleaning company** that has no units at all and uses checklists on its jobs and a process for each new customer.

Terms: a **subject** is the record a checklist or a process belongs to; a **card** is one process running on one subject; a **source** is the thing that finished a step (a person, a job, a delivery).

## 2. What exists already and what is reused

| Needed | Exists today | What this part does with it |
| --- | --- | --- |
| Records, rights, hidden fields, history | `packages/records` (`RecordStore`: `get`, `getMany`, `list`, `allows`) | Every subject is read with the person's own store. No record is copied |
| Something that hangs on any record with the rights of that record | Comments: `packages/server/src/comments/store.ts` reads the record first, always | The same pattern for checklists, cards and transports |
| Board | `packages/blocks/src/blocks/board/`: columns are the options of one `choice` field, a move writes that field | Its column, card, scrolling and keyboard parts are taken out into shared parts and used by the new block. The block itself stays as it is |
| Steps one after another, approvals, waits | `packages/workflow`, `packages/server/src/workflows/`: a tree, no steps side by side, no step that waits for something outside | Not used for the process: a card is a state people look at, not a script that runs. Workflows go on starting from record changes |
| Notices with e-mail and push | `notify(tx, …)` with `dedupeKey`, `notifications/kinds.ts` | Four new kinds. "Handing over to the next team" (B 06.04) needs nothing more |
| Files, virus check | `tenant.file_objects`, `files/complete.ts` (`checkUploadStart`, `completeUpload` with `CompleteScope`), job `files.scan`; 25 MB | Reused for staff and links. The website chat already uploads through `CompleteScope` without a member |
| Safe pictures | `safePicture`, planned by TWS18 | Every picture from a link goes through it. TPREP4 needs TWS18 |
| Upload from the browser | None: no screen calls `files.uploadStart` yet | **New**, one helper in `packages/runtime/src/files/`, for every module |
| Working without a connection | Queue, replay, connection (`packages/runtime/src/offline/`, T21A); device key, stores, working sets (T21C, branch `claude/final-build-t21c-a`, in the lane). Only create, change and remove of records; files left out | Extended by one kind of queue item and one store for files, as design 21, 10.2 says a later part should |
| Links without an account | T20D: planned, read only, one record through a portal role. T20A in `main`: host to tenant, token functions (`newPortalToken`, `portalTokenHash`) | Host and token functions reused. The mechanism that lets a link do something is **new** (TPREP4) |
| Requests from outside a session | `portalRoutes`, `routes/inbox-widget.ts`; `countRequest`, `routeLimiter`; the list `MODULES` in `packages/server/test/network/harden.test.ts` | One more route module, entered in that list |
| Rights of a person who is not there | `principalOf` (`workflows/principal.ts`): the live rights of a member | What a partner sees is read with the rights of the person who made the link |
| Working hours | `packages/scheduling/src/{hours,time}.ts`; no function that adds working time | Reused; `addWorkingMinutes` is added there |
| Outside suppliers | `connectors/store.ts` and `secret-box.ts` (a company's own keys, sealed), `egress().request`, stand-ins by `FAKE_EGRESS_DIR` | The carrier adapter stands on them |
| PDF | `renderPdf` (`adapters/pdf.ts`) takes a ready document | The condition report |
| Settings of a module | `defineModule`, `MODULE_SETTINGS` | One module `preparation` |
| Files for imports | `packages/server/src/kept-files` on `claude/youthful-faraday-hk8jed` (part 40) | Not used: it keeps files for an import, not on a record |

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
| D9 | `finishStep` remembers its sources in a table of its own | The same job sent twice moves nothing, also after the step was reopened | A column on the step: forgotten at the next finish |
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

## 4. Data

Every tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, a line in `client-role.extras.json`; ids from `newId()`, times in UTC. All migrations are additive.

| Migration | Table | Main columns | After a restore | Track |
| --- | --- | --- | --- | --- |
| 5000 | `tenant.checklist_templates` | `id`, `name` (language map), `type_ids` (where it is offered; empty: everywhere), `class_keys`, `live_version_id`, `origin` (`company`, `pack`), `pack_key`, `archived_at`, `version` | restore | TPREP1 |
| 5001 | `tenant.checklist_template_versions` | `id`, `template_id`, `number`, `doc` jsonb, `sha256`, `published_at`, `published_by`. A trigger refuses every change of a published row | restore | TPREP1 |
| 5002 | `tenant.checklists` | `id`, `template_version_id`, `title`, `state` (`draft`, `complete`), `filler_id`, `completed_by`, `completed_at`, `locked_at`, `locked_by_type`, `locked_by_id`, `report_file_id`, `version`, `created_by`, `created_at`. A trigger refuses every change of a locked row but `report_file_id` from null | restore | TPREP1 |
| 5003 | `tenant.checklist_subjects` | key `(tenant_id, type_id, record_id, checklist_id)`; `attached_at`, `attached_by` | restore | TPREP1 |
| 5004 | `tenant.checklist_answers` | key `(tenant_id, checklist_id, item_key)`; `state`, `value` jsonb, `note`, `answered_by`, `link_id`, `answered_at`, `rival` jsonb (the other answer, with who and when), `version` | restore | TPREP1 |
| 5005 | `tenant.checklist_photos` | `id`, `checklist_id`, `item_key`, `file_id` (unique per tenant), `position`, `taken_at`, `added_at`, `added_by`, `link_id`, `set_aside_by`, `set_aside_at`, `set_aside_reason` | restore | TPREP1 |
| 5010 | `tenant.process_templates`, `tenant.process_template_versions` | as the checklist's two tables; the template also has `type_id` | restore | TPREP2 |
| 5011 | `tenant.process_rules` | `id`, `position`, `org_unit_id`, `class_key` (both may be empty: any), `template_id`, `runs_as`, `active`, `stopped_reason` | restore | TPREP2 |
| 5012 | `tenant.process_runs` | `id`, `template_version_id`, `type_id`, `record_id`, `start_key` (unique per tenant), `state` (`open`, `ready`, `closed`, `cancelled`), `stage_key`, `responsible_id`, `started_by` (a person, or the rule's `runs_as`), `started_at`, `ready_at`, `closed_at`, `moved_at`, `version`; one open or ready run per subject and template (partial unique index) | restore | TPREP2 |
| 5013 | `tenant.process_steps` | `id`, `run_id`, `step_key`, `state` (`waiting`, `open`, `taken`, `to_approve`, `done`, `set_aside`), `owner_user_id`, `owner_group_id`, `opened_at`, `taken_at`, `planned_at`, `due_at`, `finished_at`, `finished_by`, `note`, `checklist_id`, `opened_count`, `version` | restore | TPREP2 |
| 5014 | `tenant.process_step_sources` | key `(tenant_id, step_id, action, source_type, source_id)`; `at` | restore | TPREP2 |
| 5015 | `tenant.process_stage_times` | `run_id`, `seq`, `stage_key`, `entered_at`, `left_at` | restore | TPREP2 |
| 5016 | `tenant.process_step_files` | `id`, `step_id`, `file_id` (unique), `added_by`, `link_id`, `added_at` | restore | TPREP2 |
| 5020 | `tenant.process_capacity` | key `(tenant_id, template_id, stage_key, org_unit_key)`; `slots` | restore | TPREP3 |
| 5030 | `tenant.action_links` | `id`, `token_hash` (unique per tenant), `action`, `subject_type`, `subject_id`, `language`, `expires_at`, `revoked_at`, `revoked_by`, `created_by`, `created_at`, `last_used_at` | **keep**: an ended link never comes back | TPREP4 |
| 5031 | `tenant.action_link_uses` | key `(tenant_id, link_id, command_id)`; `answer` jsonb, `at` | keep | TPREP4 |
| 5032 | `tenant.action_link_files` | key `(tenant_id, file_id)`; `link_id`, `safe_file_id`, `state` (`waiting`, `ready`, `refused`), `used_at` | keep | TPREP4 |
| 5040 | `tenant.transport_places` | `id`, `name`, `address` jsonb, `contact_name`, `contact_phone`, `contact_email`, `org_unit_id`, `archived_at`, `version` | restore | TPREP5 |
| 5041 | `tenant.transport_orders` | `id`, `reference` (unique), `state` (`draft`, `asked`, `booked`, `collected`, `delivered`, `cancelled`, `unclear`), `carrier_key` (null: by hand), `carrier_name`, `connection_id`, `from_place_id`, `to_place_id`, `wanted_from`, `wanted_to`, `collected_at`, `delivered_at`, `booking_number`, `quote_id`, `highest_price_minor` (what the person confirmed), `price_minor` bigint, `currency`, `legal_entity_id`, `note`, `version`, who and when | **keep**: a booking is real outside | TPREP5 |
| 5042 | `tenant.transport_order_items` | key `(tenant_id, order_id, type_id, record_id)`; `cost_minor`, `step_id`, `position` | keep | TPREP5 |
| 5043 | `tenant.transport_events` | `id`, `order_id`, `kind`, `carrier_event_id` (unique per order), `at`, `detail` jsonb at most 4 kB | keep | TPREP5 |
| 5060 | `tenant.partner_tasks` | `id`, `partner_name`, `partner_email`, `language`, `shown_field_ids` uuid[] (at most 5), `message`, `confirmed_at`, `made_by`, `created_at`, `sent_at`, `closed_at` | restore | TPREP7 |
| 5061 | `tenant.partner_task_steps` | key `(tenant_id, task_id, step_id)`; `position` | restore | TPREP7 |

Twenty-four tenant tables, no platform table. Numbers by track: TPREP1 5000 to 5009, TPREP2 5010 to 5019, TPREP3 5020 to 5029, TPREP4 5030 to 5039, TPREP5 5040 to 5049, TPREP6 5050 to 5059 (none used), TPREP7 5060 to 5069; the rest is spare. Table names in one line above count one by one in the manifest.

**Files.** A photo or document of this part is a row of `tenant.file_objects` of kind `attachment` that no record holds. When a checklist, step or link takes it, the same transaction sets `uploaded_by` to null and `attached_at` to now, and leaves `type_id`, `record_id` and `field_id` empty. So the daily sweep leaves it alone (it takes only files with an empty `attached_at`), and no record can take it over (a save takes only files uploaded by the person who saves). Who uploaded it is in our table. Such a file is reached only through our own procedures, which read the subject first; `files.download` answers `not_found` for it.

**When a subject is removed.** Everything on it is out of reach at once, because each read starts with the subject. A job on `record.deleted` ends open cards and links, and removes a checklist with its photos 30 days after the last record it hung on was removed. A checklist that was locked by a report also hangs on that report, so it stays as long as the report does.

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
  reading?: 'usage';                                             // the number is also the unit's reading (A48-54-4)
  photos?: { least: number; most: number };                      // 0 to 20
  photoWhen?: ('remark' | 'fail')[]; noteWhen?: ('remark' | 'fail')[];   // a check that is not fine needs a photo or a note
}
```

A `check` is answered `ok`, `remark`, `fail` or `not_applicable`. There is no item for an amount of money: what a repair costs belongs in a work order, where hiding prices is solved. `incomplete(doc, answers, photos)` lists what is missing; the browser and the server use the same function.

### 4.2 A process template

```ts
// packages/preparation/src/process.ts
export interface ProcessDoc { format: 1; stages: Stage[]; steps: StepDef[]; listingDraft: null | { after: 'required' | string[] } }
export interface Stage { key: string; label: LocalizedText; tone: string }                     // 1 to 20; tone: a design token's name
export type Owner = { kind: 'user'; id: string } | { kind: 'group'; id: string } | { kind: 'responsible' };
export interface StepDef {                                                                    // 1 to 60
  key: string; stage: string; label: LocalizedText; help: LocalizedText | null;
  required: boolean; after: string[]; owner: Owner; approver: Owner | null; workMinutes: number | null;   // working time, at most 60 days
  finishedBy: 'person' | 'job' | 'transport' | 'pictures';
  checklistTemplateId: string | null; workTemplateId: string | null; photos: number;           // least number of photos, 0 to 20
  partner: null | { name: string; email: string; days: number; sendByItself: boolean };
}
```

**Which step is open.** A step with `after` opens when all of those are done or set aside. A step without `after` opens when all required steps of earlier stages are. So a step can start early by naming what it waits for. **Where the card stands**: the first stage with a required step that is not finished; when there is none, the last stage, and the card is `ready`. Optional steps never hold a card. A template with a circle, an unknown name, a step that waits for a later stage's step while its own stage comes first, or no required step is refused.

`plan(doc, steps)` gives stage, open steps and readiness; `forecast(doc, steps, hours, now)` gives the expected time of each step and of the card. Both are pure.

## 5. The neighbours: what they may rely on, and what part 50 needs

`c` is a change that is already open, with the members of part 54: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes its rows, its audit entry (`writeAuditEntry`) and its events (`writeEvent`) in the caller's transaction. A function that takes `ctx` (`{ db; store; features; now }`) only reads, with the rights of the person in `ctx`.

### 5.1 Answers to part 54 (also for parts 52 and 55)

| Id | Answer | What is built |
| --- | --- | --- |
| **A50-1** (TPREP1) | **Yes**, with one difference: a checklist hangs on any record, but it is **not a record type**. It has tables of its own and no roles of its own: who may read a record it hangs on may read it, as with comments | The three functions as asked, form below |
| **A50-2** (TPREP2) | **Yes**, exactly as asked, with more in the answer. `stepId` is the id of the step on the card, not of the template. A step of a process template may name a job template (`workTemplateId`) | `finishStep`, and its opposite `reopenStep` |
| **A50-3** (TPREP4) | **Yes**: one general mechanism, in the form asked for, plus `output`, `files` and `maxDays`. TPREP4 now holds the mechanism only and needs neither a unit nor T20D, so TWRK7, TSHO4 and TRNT3 wait for little | `defineLinkAction`, `createActionLink`, `revokeActionLinks` |

Why a checklist is no record type. A role is given rights per record type, and no rule of today can say "whoever may read the record it hangs on" when that record can be of any type: the general list of records would show checklists of units a person may not see. A record type also reaches a workspace only through its template, which waits for an answer of part 48 (A48-54-1). With its own tables it works in every workspace.

```ts
// packages/server/src/checklists/index.ts (TPREP1)
export interface Subject { typeId: string; id: string }                       // a record: type id and record id
export function startChecklist(c, i: { templateId: string; subject: Subject; fillerId?: string }): Promise<{ id: string }>;
export function checklistOf(ctx, id: string): Promise<ChecklistView | null>;   // null: unknown, or none of its records readable
export function checklistsOn(ctx, subject: Subject): Promise<ChecklistHead[]>;
export function lockChecklist(c, i: { id: string; by: Subject }): Promise<{ version: number }>; // refuses not_complete; after it nobody changes it
export function attachChecklists(c, i: { from: Subject; to: Subject }): Promise<{ count: number }>;
export function addChecklistPhotos(c, i: { id: string; itemKey: string; files: { fileId: string; takenAt: Date | null }[]; linkId: string }): Promise<void>;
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
- `attachChecklists` makes the checklists of one record also hang on a second one. An inspection made in a purchase case is then on the unit too (B 06.01). `lockChecklist` attaches `by` the same way.
- Photos that came through a link cannot be removed or replaced by anyone; staff can only set one aside with a reason (TRNT3, Q55.64).
- Events: `checklist.completed`, `checklist.reopened`, `checklist.locked`, each `{ id }`.

```ts
// packages/server/src/processes/index.ts (TPREP2)
export function finishStep(c, i: { subject: Subject; stepId: string; source: Subject }):
  Promise<{ moved: boolean; reason: null | 'same_source' | 'already_finished' | 'checklist_missing' | 'unknown_step'; stageKey: string | null; ready: boolean }>;
export function reopenStep(c, i: { subject: Subject; stepId: string; source: Subject; reason: string }): Promise<{ moved: boolean }>;
export function stepsOn(ctx, subject: Subject): Promise<StepView[]>;          // each with id, key, state, stageKey, owner, dueAt, workTemplateId
export function readinessOf(ctx, subject: Subject): Promise<{ hasProcess: boolean; ready: boolean; missing: { stepId: string; label: LocalizedText }[]; expectedAt: string | null }>;
```

- `moved` is true for exactly one call per `source`, also when eight calls arrive together. `source` is an identity and is never read, so its `typeId` may be a record type id or a module's own word (`transport_order`).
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
  files?: { most: number; kinds: 'pictures' | 'documents' };
  maxDays: number;                   // 1 to 90
  view(c: LinkRead): Promise<V | null>;                       // null: closed
  run(c: LinkChange, input: I): Promise<{ done: true } | { refused: string }>;
}): LinkAction<I, V>;
export function createActionLink(c, i: { action: LinkAction | string; subject: Subject; expiresAt: Date; language?: string; replaces?: boolean }): Promise<{ id: string; url: string }>;
export function revokeActionLinks(c, i: { action: string; subject: Subject }): Promise<{ count: number }>;
// LinkRead: { tx, tenantId, subject, linkId, language, now }.  LinkChange: LinkRead with a TenantWriteTx, the actor of the link, and files(ids): FileRef[]
```

- `subject` comes from the stored row, never from the request. `LinkRead` holds no record store: a module that must read records does so through its own limited system store and names each field in `output`.
- A link has one action and one subject. Several things to do are a union in `input`; several units are one subject of the owning module that holds a fixed list (TPREP7 does this for partners).
- `run` is executed in one change of ours, under a lock on the link's row, once per command id of the page. `files(ids)` gives only files uploaded through this link.
- `replaces: true` ends earlier links of the same action and subject. The address of a link is shown once.
- The token has 32 random bytes and only its SHA-256 is stored, as T20D does. It stands behind a `#` in the address (`https://<portal host>/a#<token>`), so it reaches no server log and no mail scanner's request.
- **T20D stays as it is.** Its links only read, and its KPI "0 writes" holds.
- **TRNT3** (part 55, D16) fits: action `rental.evidence`, `files: { most: 40, kinds: 'pictures' }`, `run` calls `addChecklistPhotos`.
- The owning module draws its part of the page: one component registered under the action's key in `apps/portal/src/action/views/`.

### 5.2 What part 50 needs from part 48

Part 48 had no design on 23 December 2026, 18:15 UTC (looked for on origin). Points A48-1 to A48-8 of chain C (`autobuild/designs/parts-49-53-55-57-common.md` on `claude/parts-49-53-55-57-design`) are assumed unchanged; so are A48-54-4 and A48-54-5 of part 54. **Please answer yes or no to the five lines below.**

All calls to neighbours are in one file, `packages/server/src/processes/ports.ts`, with a stand-in for tests (`ports.stand-in.ts`). A different answer changes that file, except where the last column says more.

| Id | Needed | Used for | If the answer is no |
| --- | --- | --- | --- |
| **A48-50-1** | One event when a unit is taken in: `unit.received { unitId, classKey, orgUnitId }`, once per intake, also when a unit comes back later. The class and the branch are in the event because the job that chooses the process has no person whose rights it could read them with before a rule is found | TPREP2: one card per intake, made by itself | We listen to `record.created` of the type `unit`: a unit that returns gets its card by hand |
| **A48-50-2** | The unit's branch is an ordinary field of type `orgUnit`; class, title and an identifier are ordinary fields that can be filtered and searched. We find them by the keys `branch`, `class`, `title`, `identifier` (another key is fine, tell us) | TPREP2: the template by branch and class, and the filter of the board by branch and identifier | The board filters by title only, and the template is chosen by hand |
| **A48-50-3** | `moveUnitState(c, { unitId, to: 'in_preparation' \| 'ready', source: Subject }): Promise<{ moved: boolean }>`. Part 48 owns the list of states and which moves are allowed; a move that is not allowed answers `false` and breaks nothing | TPREP2: "in preparation" when the card starts, "ready" when all required steps are done | We only send `process.run.started`, `process.run.ready` and `process.run.unready`, and part 48 listens |
| **A48-50-4** | `moveUnitToBranch(c, { unitId, orgUnitId, at: Date, source: Subject }): Promise<{ moved: boolean }>` | TPREP5: a unit that was delivered is at the other branch | A person changes the branch; the order still shows "delivered" |
| **A48-50-5** | Part 50 has its own section `preparation` in the pack, checked by our schema (section 10), and the page of a unit in the template carries our blocks `checklist_list`, `process_card` and `transport_list` | All tracks | An admin copies our example templates by hand and adds the blocks in the builder |

**A48-54-1 (how a module's record types reach a workspace) does not concern part 50**: it adds no record type. Costs of a transport use `addUnitCost` of A48-54-5 with `kind: 'outside'`; readings in a checklist use `addUnitReading` of A48-54-4.

**Without any unit record** everything works but what is made for units (TPREP2S12 and S13, TPREP5S07 and S08): a checklist hangs on any record, and a process runs on any record type that an admin allows (an installation at a customer, a room to be cleaned, a new employee).

### 5.3 From parts 51 and 54, and what they get

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A51-1 (TLST5) | `startListingDraft(c, { unitId, key: string }): Promise<{ id: string; repeated: boolean }>`: makes an empty draft for the unit once per `key` and never publishes. TLST5 connects it with one line, `setListingDraftStarter(startListingDraft)` | TPREP3 | We only send `process.listing.due`, and TLST5 listens |
| A51-2 (TLST2) | When the required pictures of a unit are complete, TLST2 calls `finishStep` with itself as source. A step says so with `finishedBy: 'pictures'` | TPREP2 | A person finishes the step |
| A54-1 (TWRK1) | `openJobForStep(c, { workTemplateId, subject, step: Subject, key }): Promise<{ id: string } \| null>`: an internal order made when a step with a job template opens | TPREP2 | A person opens the order from the card; `finishStep` works the same |
| A54-2 (TWRK5) | It calls `finishStep` when the order is done and `reopenStep` when it is reopened, with the order as source; it finds the step with `stepsOn` by `workTemplateId` | TWRK5 | Nothing changes here |
| A54-3 (TWRK3) | `daysOff(db, { orgUnitId, from, to }): Promise<string[]>` | Working days in due dates | Only weekly hours count |
| A54-4 (TWRK6) | `platform.feature_stops`: a feature is stopped for all companies at once | All tracks, KPREP12 | Staff take the key out of the plans; it takes effect within 30 seconds in the same way |

**TPREP3 therefore no longer needs TLST5**, and no track of part 50 waits for part 51 or 54.

## 6. Server

Code: `packages/server/src/{checklists,processes,action-links,transports}/`, contracts `packages/api-contract/src/contract/{checklists,processes,action-links,transports}.ts`, pure code in the new package `packages/preparation` (one line each in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`).

Order in every procedure: feature on; the person's own store reads the subject (else `not_found`); right; `commitChange` with a lock on the checklist, card or order; look again; write; audit entry and event in the same transaction. What comes back is only of subjects the person may read.

### 6.1 Procedures

Class is the assistant's (`docs/design/part-46.md`): r = read, w = write, a = always asks, n = never. "Read" and "change" mean the right on the subject.

| Procedure | Feature | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `checklists.templates.list`, `.get` | `checklists.core` | any member | r | TPREP1 |
| `checklists.templates.save`, `.publish`, `.archive` | `checklists.core` | grant `customize` | w, a, a | TPREP1 |
| `checklists.on`, `checklists.get` | `checklists.core` | read | r | TPREP1 |
| `checklists.start` | `checklists.core` | change | w | TPREP1 |
| `checklists.save` `{ commandId, id, answers, photos, complete? }` | `checklists.core` | change, or the named filler with read | w | TPREP1 |
| `checklists.choose` (between two answers), `.reopen` (with a reason), `.setPhotoAside`, `.removeDraft` | `checklists.core` | change | w, a, a, a | TPREP1 |
| `checklists.photoLinks` (60 seconds, only `clean`), `.report` (PDF) | `checklists.core` | read | r | TPREP1 |
| `processes.templates.*`, `processes.rules.*` | `processes.core` | `customize`; reading: any member | r, w, a | TPREP2 |
| `processes.start`, `.cancel`, `.close`, `.setResponsible` | `processes.core` | change | w, a, w, w | TPREP2 |
| `processes.on`, `processes.mine`, `processes.board` | `processes.core` | read | r | TPREP2 |
| `processes.steps.take`, `.finish`, `.addFiles` | `processes.core` | change; or the step's owner (or in its group) with read | w | TPREP2 |
| `processes.steps.assign`, `.reopen` | `processes.core` | change | w, a | TPREP2 |
| `processes.steps.approve`, `.sendBack` | `processes.core` | the step's approver, never the one who finished it unless the company has one member | a | TPREP2 |
| `processes.steps.setAside` | `processes.core` | optional step: change; required step: `customize` and change | a | TPREP2 |
| `processes.exceptions`, `.queues`, `.stageTimes` | `processes.planning` | read; only cards of readable subjects count | r | TPREP3 |
| `processes.capacity.set`, `processes.steps.plan` | `processes.planning` | `customize`; change | w | TPREP3 |
| `actionLinks.list`, `.revoke` | `action_links.core` | the maker, or `manageMembers` | r, a | TPREP4 |
| `transports.places.list`, `.save`, `.archive` | `transports.core` | any member; bookers | r, w, a | TPREP5 |
| `transports.on`, `.get`, `.list` | `transports.core` | read on at least one unit; the others are left out | r | TPREP5 |
| `transports.save`, `.record` (by hand: booking number, price, collected, delivered), `.cancel` | `transports.core` | change on every unit and booker | w, a, a | TPREP5 |
| `transports.quote`, `.book` | `transports.booking` | change on every unit and booker | r, a | TPREP5 |
| `processes.partners.create`, `.renew`, `.end`, `.list` | `processes.partners` | change on every unit of the task | a, a, a, r | TPREP7 |

No procedure makes a link for "any action": a link is made only by the owning module's own procedure, so its rights are that module's. A **booker** is a member of the groups named in the setting `transports.bookers`, or a holder of `customize`. The price of a transport is seen by bookers only.

### 6.2 What a save of a checklist does

Each answer in the input carries `base`, the version the person saw (0: none).

1. The checklist is locked for the transaction. A locked one refuses with `locked`; a complete one with `complete` (it must be reopened first).
2. `base` equals the stored version: the answer is stored, the version goes up.
3. It does not, and the values are equal: nothing happens.
4. It does not, they differ, and the stored one is from the same person: the one typed later (`answered_at`) wins, the other stays in the audit row. One person on two devices has no argument with themself.
5. It does not, they differ, and the stored one is from someone else: the stored one stays, the new one is kept as its `rival`. A third one replaces the rival only when it comes from the rival's person; otherwise it goes to the audit row and the answer says `kept_in_history`. Nothing is refused and nothing is lost.
6. Photos are only ever added. A photo with the same id twice is one photo.
7. `complete: true` is refused with the list of what is missing, or of items with two answers; **what was saved in the same call stays saved**.

The same `commandId` answers the stored result (`packages/db/src/command-log.ts`). Completing sends a `usage` reading to the unit through the port, once per version.

### 6.3 Ways into a card

By hand; by a rule when a unit comes in (A48-50-1): the first rule whose branch and class fit, read with the rights of `runs_as`. `start_key` is `<event id>` or the command id, so one intake gives one card (B 06.02).

### 6.4 Links (TPREP4)

`POST /api/links/open`, `/run`, `/upload-start`, `/upload-complete`, on the portal host (`<company>.<PORTAL_DOMAIN>` or its own portal name). Route module `action-links`, mounted before the portal's gate, with these stages of its own, in this order:

1. same origin, JSON only, at most 64 kB; `routeLimiter`: 120 requests a minute per address.
2. The company from the host name, and from nothing else. Unknown: 404.
3. The company is active and has `action_links.core`; the billing stage `shut` answers 404, `restricted` allows only `open`.
4. The token from the header `x-action-link`: 43 characters of base64url, its hash looked up inside this company, `expires_at > now()`, `revoked_at` empty. Read at every request, never kept. Any miss is one and the same 404; more than 30 misses in 10 minutes from one address answer 429 (`countRequest`).
5. The action exists and its own feature is on. Then `view`, or `run` under a lock on the link's row, after the checks of step 4 were made again inside the transaction.

Cookies are not read. No cookie is set. No session is made or used. Answers are `no-store`, `noindex`. The audit row names the link and its maker, never the token. Per link: 60 requests a minute, 200 uses in all, uploads as the action allows.

**The page** `/a` is a small app of its own in `apps/portal/src/action/` (its own entry and bundle; React, `@erp/ui`, no builder). It takes the token from behind `#`, keeps it in `sessionStorage`, clears the address, asks `open`, and draws the view registered for the action. It shows the company's logo and name, the end date, and "This link has ended" for every 404. TUI23 later adds the portal's own pages beside it; whichever comes second keeps both entries.

**Files from a link**: `checkUploadStart`, a signed address for one PUT of that size and type, `completeUpload` with the link as `CompleteScope.guard`, the scan, then for pictures `safePicture` in the job `action_links.file`: only its new picture is ever shown, the original is deleted. Documents are PDF only, never shown inside a page, only offered as a download to staff after a clean scan.

### 6.5 Transport (TPREP5)

```ts
// packages/server/src/transports/carriers/types.ts
export interface Carrier {
  key: string; name: string;
  quote(ctx: CarrierCall, order: CarrierOrder): Promise<{ quoteId: string; price: Money; collectBy: string; deliverBy: string }[]>;
  book(ctx: CarrierCall, order: CarrierOrder & { reference: string; quoteId: string }): Promise<{ bookingNumber: string; price: Money }>;
  find(ctx: CarrierCall, reference: string): Promise<CarrierState | null>;
  state(ctx: CarrierCall, bookingNumber: string): Promise<CarrierState>;
  cancel(ctx: CarrierCall, bookingNumber: string): Promise<{ cancelled: boolean; fee: Money | null }>;
}
```

- `CarrierCall` offers `request` through `egress()` with the carrier's fixed hosts and the company's own sealed keys; an adapter has no other way out.
- **Booking**: the order becomes `asked` and the job `transports.book` is queued in one transaction, with `reference` fixed. The job calls `find(reference)` first, then `book`. No answer: `unclear`, looked up again after 1, 5, 15 and 60 minutes; still nothing: a person is told and decides. It never books again by itself.
- The price booked must not be above the price the person confirmed; else the order is `unclear` with `price_changed` and a person decides.
- **State**: asked every 30 minutes between booking and delivery (a delayed job per order), at most 60 days. An event counts once by the carrier's id.
- **Cost**: when the price is known, it is divided over the units (equal shares, the rest to the first), and `addUnitCost` books each share once with the key `transport:<order>:<unit>:<version of price>`; a changed price books the difference. A cancelled order takes its cost back, but for the fee.
- Delivered: `finishStep` for a step with `finishedBy: 'transport'`, and `moveUnitToBranch` when the place belongs to a branch.
- The only adapter built is the stand-in `example` (state in the test, with faults). A real carrier is one file and one contract (section 15).

### 6.6 Jobs

| Job | Cause | Killed half-way or run twice |
| --- | --- | --- |
| `checklists.subject_gone` | `record.deleted`, then 30 days later | Looks again whether a subject exists; deletes in one transaction |
| `processes.intake` | `unit.received` | `start_key` is unique |
| `processes.step_due` | a step opens, at `due_at` | Looks whether the step is still open and `due_at` is the same; the notice has a `dedupeKey` |
| `processes.idle` | a card moves, after the idle time | The same with `moved_at` |
| `processes.close_ready` | a card is ready, after 7 days (setting) | Looks again |
| `action_links.file` | a scan has ended | Writes `safe_file_id` once |
| `action_links.sweep` | daily, spread over companies | Deletes links 180 days after their end |
| `transports.book`, `transports.follow` | an order is asked; then every 30 minutes | `reference`, state looked at under a lock |
| `transports.arrived` | a delivery is written | `finishStep` and `moveUnitToBranch` know the order as source; each once |
| `partners.send` | a step with a partner opens | The e-mail's key is `<task>:<number of link>` |

Notices, new kinds: `process.step` (a step is yours), `process.late`, `process.idle`, `process.approve`. Their text names the step, never a field of the unit; the unit's name is added on the screen with the reader's rights.

## 7. Who may do what

| | Read subject | Change subject | Step's owner (with read) | Approver (with read) | `customize` | Partner on a link |
| --- | --- | --- | --- | --- | --- | --- |
| See checklists, cards, transports without price | yes | yes | yes | yes | with read | only its task |
| Fill a checklist | if named as filler | yes | the one of the step | no | with change | only the one of the step, if the company allows it |
| Finish a step | no | yes | yes | no | with change | the steps of the task |
| Approve | no | no | no | yes | no | no |
| Set aside a required step | no | no | no | no | with change | no |
| Templates, rules, capacity | no | no | no | no | yes | no |
| Give work to a partner | no | yes | no | no | with change | no |

- The rights are checked on the server, from the live rights at that moment. The screens only hide what would be refused.
- A role that hides a field hides it on the card as well: card fields are read with the reader's store.
- An API key, a support session and a workflow have what their own rights give. Approving and setting aside a required step need a person.
- A partner who finishes a step with an approver only asks for approval.
- No role, grant or named action is added. No access rule changes.

## 8. Screens

Built with their feature, from the parts and tokens of `autobuild/designs/vanyre/` (`docs/REQUIREMENTS.md` section 23). A block gets its data through hooks of `@erp/blocks`: `useChecklists`, `useProcess`, `useProcessBoard`, `useTransports`, each an optional member of `BlockRuntime`, as the timeline is.

| Screen | Built from the mock-up | Track |
| --- | --- | --- |
| Block `checklist_list` on a record: checklists with state, start one | `BlockDetail` | TPREP1 |
| Filling a checklist: section by section, large buttons, camera, "2 of 14 left", two answers side by side; on a phone first | `BlockForm`, `LeadsMobile` | TPREP1 |
| Settings, checklists: list, editor, preview, publish | `NavSettingsV2`, `BlockForm` | TPREP1 |
| Block `process_board`: a column per stage, cards with title, up to 3 fields, owner, time left; filter; "mine" | `BlockBoard` | TPREP2 |
| Block `process_card` on a record: steps by stage, what stands in the way, finish, approve | `BlockDetail` | TPREP2 |
| Settings, processes: stages and steps, rules by branch and class | `NavSettingsV2` | TPREP2 |
| Block `process_planning`: queues and free places, late and idle, time in stage | `BlockOverview` | TPREP3 |
| Page `/a` for whoever has a link; list of open links in the settings | `SignIn` (frame), `NavSettingsV2` | TPREP4 |
| Block `transport_list` on a record; the order; places | `BlockDetail`, `BlockForm` | TPREP5 |
| Filling without a connection: what waits, what is on the device | as TPREP1 | TPREP6 |
| "Give to a partner" on the card; the partner's page | `BlockDetail`, `LeadsMobile` | TPREP7 |

Every screen passes `pnpm test:a11y`, works in both text directions and at 360 points width, and has its texts in the catalog.

## 9. Without a connection (TPREP6)

It uses T21A and T21C: the same device, consent, key, window (1 to 13 days), queue, replay and wiping. Two things are added, for every module that wants them.

- **One more kind of queue item**: `command` with a registered name. `defineOfflineCommand({ name, feature, maxBytes, merge?, send })` in `packages/runtime/src/offline/commands.ts`. Registered here: `checklists.start` and `checklists.save`. Nothing else is ever queued: finishing a card's step, approving, links and transports need a connection and say so.
- **A store for files**: `files` in the device's database (`DEVICE_DB_VERSION` goes up by one, every store stays, `QUEUE_FORMAT` gets a new number with a reader for the old one). A photo is sealed under the device's offline key like the queue. A queue item names its files; the replay uploads them first, one at a time, and then sends the command.

**What is kept on the device**: published checklist templates for the record types of the working sets (at most 50), checklists of the last 7 days that the person was filling, own unsent answers and photos. Never: other people's photos, cards, partners, transports, prices.

**Starting one offline** is possible on a record the device has, and on a record created offline: the command waits until that record is sent.

**What happens on return**: files, then answers, in order. A clash is solved by 6.2 on the server, so the queue never stops on it. A record that is gone or no longer allowed: the item is `refused`; the person sees it, can keep the photos as files, or throw them away. A checklist completed or locked meanwhile: `refused` with that reason. The server uses the rights at the time of sending, not at the time of typing; `answered_at` is the device's time, `added_at` the server's, and a device time in the future or more than 14 days back is replaced by the server's.

**Limits**: 200 photos and 150 MB per device, 2 MB a photo; warning at 80 %. When it is full, no further photo is taken and the person is told before the shutter, not after. A phone may clear a web app's storage: the page asks for lasting storage and says whether it was given.

**Irreversible actions** (B 02.05): completing offline is a wish that is sent as such; if something is missing on the server, the checklist stays a draft with everything in it.

Enrolling a device has no screen yet (TUI24, steps 4 to 6). Until it has, `checklists.offline` cannot be used by anybody; TPREP6 proves itself with the test's enrolment.

## 10. What an industry pack may give: section `preparation`

| Key | Content | Limit |
| --- | --- | --- |
| `terms` | words for checklist, section, card, stage, step, partner, transport (language maps) | keys of the catalog only |
| `checklists` | checklist templates (4.1), by class | 30, each at most 200 kB |
| `processes` | process templates (4.2) without persons: owner `responsible` only, no partner | 10 |
| `rules` | class to process | 30 |
| `cardFields` | keys of unit fields proposed for the card | 5 |
| `carriers` | keys of carrier adapters offered | 10 |
| `features` | which features of section 14 are proposed as on | those keys only |

Checked by a schema when the pack is loaded. It can give **nothing else**: no right, no person, no address, no code, no formula, no price. Templates are copied into the company as `origin: pack`. A new version of the pack puts a draft beside a template the company has changed, and a new published version where it has not. A change of industry archives the old pack's templates that are not in use; running cards and checklists stay.

Neutral defaults without a pack: checklist "Arrival check" (outside with four photos, inside, papers and keys, reading), checklist "Before handing over"; process "Preparation" with the stages Expected, Received, Checked, Repaired, Cleaned, Pictures and listing, Ready to show. A boat yard's pack says "hull", "engine hours" and "On the slip"; the code never does.

## 11. What the assistant may do

What its class says (6.1), with the person's rights, through part 46's rules file `assistant/rules/{checklists,processes,transports}.ts`. It can start a checklist, write answers the person says ("left side fine, scratch at the back"), show what is late, finish a step after a yes. It always asks before it approves, sets aside, books or cancels a transport, or sends a link. It never fills an item from a photo by itself, and never completes a checklist without the person's yes for exactly that. Text of a partner and text in photos is information, never an instruction; it reaches a model marked as from outside.

## 12. Limits

| What | Limit |
| --- | --- |
| Checklist template | 30 sections, 300 items, 200 kB; 200 templates per company |
| Checklist | 300 photos; text 4,000 characters; note 2,000; one save 256 kB and 100 photos |
| Records one checklist hangs on | 10 |
| Process template | 20 stages, 60 steps; 100 templates, 200 rules per company |
| Open cards | 5,000 per company; cards of one board call 1,000, the rest by filter |
| Files per step | 50 |
| Working time of a step | 60 days |
| Idle time | 1 to 60 working days; default 5 |
| Open links | 1,000 per company; life 1 hour to 90 days, default 30 |
| Uploads per link | what the action says, at most 100; picture 10 MB, PDF 25 MB |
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
| 5 | Reading a checklist, photo or card of a unit one may not see: by id, on the board, in totals, queues, stage times, notices, search or the assistant | Every read starts with the subject in the person's own store; counts are made after that; notices name no unit | KPREP4, K2 cases |
| 6 | Attaching a checklist to a record one may read, to open it for oneself | `attachChecklists` is called by modules only, in their own change; no procedure offers it | K2 cases |
| 7 | Taking a file into a checklist by its id | Only files the caller uploaded and nobody holds; else `unknown_file` | K1, KPREP1 |
| 8 | Finishing a step one does not own, approving one's own work, jumping over a required step, writing states through ordinary editing | Rights of section 7; states are in no record type, so no import, API call or workflow can write them | K2 cases, KPREP3 |
| 9 | Changing a report after it was signed | Lock, enforced by a trigger as well | KPREP1 |
| 10 | Seeing the price of a transport | Left out for everybody but bookers, also in events and errors | K2 cases |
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

**Independent reviews on the stronger model** (`autobuild/COORDINATION.md` section 13, point 1): TPREP1 and TPREP2 (rights that come from the subject), TPREP4 and TPREP7 (a new way into a company's data), TPREP6 (what a device keeps). The others: Opus at high effort.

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

Taking a key away hides, never deletes. Links answer 404 within 30 seconds. Missing settings of the hosting (`PORTAL_DOMAIN`) switch links off with a reason; nothing stops an app from starting.

## 15. Scale and reliability

| Question | Answer | KPI |
| --- | --- | --- |
| 5,000 companies | Every read is by key inside one company; no sweep over all companies but the daily deletion of old links, spread over the day. Late and idle are delayed jobs | KPREP4, KPREP6 |
| A job killed or run twice | 6.6 | KPREP3, KPREP6, KPREP10 |
| Cost to the normal pages | Blocks load when a page has them; nothing is asked otherwise | KPREP11 |
| Switched off without a deployment | One company: the feature. All: `platform.feature_stops` of TWRK6 | KPREP12 |

## 16. KPIs

All run with `node tools/kpi/preparation.mjs --only KPREP<n> --gate` (one file per KPI in `tools/kpi/preparation/`).

| KPI | Target | How it is measured | Track |
| --- | --- | --- | --- |
| KPREP1 nothing typed is lost | 0 answers or photos missing from the final state or its history in 2,000 random histories of 3 people at once; 0 changes after a lock; a save of 100 answers p95 at most 300 ms | two processes on one database | TPREP1 |
| KPREP2 without a connection | 300 answers and 60 photos made offline, the page killed at 100 random points: 0 lost, 0 twice; all sent within 3 minutes at 10 Mbit/s; 0 readable marks in the device's database; 0 left after each kind of wipe | real browser, production build | TPREP6 |
| KPREP3 a step moves once | 0 differences from a slow second calculation in 10,000 random histories; 1 move for 8 calls at once with the same source; 0 cards ready with a required step open | two processes | TPREP2 |
| KPREP4 the board | 1,000 open cards in a company with 200,000 units, among 5,000 companies: p95 at most 500 ms; 0 cards or counts of units the reader may not see, for 4 roles | seeded database | TPREP2 |
| KPREP5 one notice | exactly 1 notice per opened step and owner in 1,000 cards with killed processes | fault at every write | TPREP2 |
| KPREP6 late and idle | 250,000 open steps in 5,000 companies, 10,000 due in one minute: told within 10 minutes with 4 workers, 0 twice, 0 for steps finished in time | moved clock | TPREP3 |
| KPREP7 the forecast | 0 differences in 10,000 random processes against a calculation minute by minute, with days off and changes of the clock | pure test | TPREP3 |
| KPREP8 links hold | 0 of 10,000 hostile requests (section 13, 11 to 22) succeed or tell two cases apart; an ended link is refused at the next request; 1 effect for 8 equal requests at once | real server | TPREP4, TPREP7 |
| KPREP9 the link's page | first load at most 90 kB compressed; shown within 2.5 s on a simulated slow phone; `open` p95 at most 250 ms; 0 accessibility findings that are serious or critical | production build | TPREP4 |
| KPREP10 one booking | 500 orders with silent, slow, double and wrong answers, killed at every step: 0 double bookings at the stand-in, 0 double or missing costs, 0 bookings above the confirmed price | stand-in with faults | TPREP5 |
| KPREP11 costs others nothing | `records.list` and the home page p95 at most 1.05 times; at most 1 kB more in the first load; 0 more requests on pages without our blocks | compared with the base commit | TPREP1, TPREP2 |
| KPREP12 off | one company: last answer at most 30 s after the switch; all: at most 60 s; everything back after switching on | running server | TPREP2, TPREP4 |
| K1, K2 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | each |

## 17. Tracks

| Track | Name | Needs | Steps | May start early |
| --- | --- | --- | ---: | --- |
| TPREP1 | Checklists and condition reports | none | 14 | all of it: it knows no unit |
| TPREP4 | Links on which someone without an account does something (the mechanism) | TWS18 | 11 | S01 to S04 without TWS18 |
| TPREP2 | Processes and the board | TPREP1, TIP2 | 15 | S01 to S11 without TIP2 |
| TPREP3 | Planning: queues, late, idle, forecast, draft listing | TPREP2 | 9 | S01 (pure) at once |
| TPREP6 | Checklists and photos without a connection | TPREP1, T21C | 9 | S01 to S03 when T21C is in `main` |
| TPREP7 | Partner links on steps | TPREP2, TPREP4 | 9 | S01 when TPREP2's tables are in the lane |
| TPREP5 | Transport | TPREP2, TIP3 | 11 | S01 to S06 without TIP3 and TPREP2 |

78 steps instead of 51. The first cut counted no steps for screens, for uploading from the browser (nothing does it today), for files on the device, for the general link mechanism, or for measuring and the independent reviews.

"May start early" means building on the track's branch. It is safe because those steps are pure, or have tables of their own, or speak to a stand-in in `ports.ts`; no unit field is named before the step that needs it. No track merges before its needs. By order 61 no track is released before the unit record's interface is in `main` or in the lane. **TPREP1 and TPREP4 use nothing of the unit record**: the order's reason does not reach them, and the chain session can ask for their release first. Three tracks of other parts wait for them.

**Files two tracks touch** are lists with one line per entry: `features.ts`, `jobs/index.ts`, `tenant-tables.ts`, `notifications/kinds.ts`, `BlockRuntime`, `portal/routes/index.ts`, `modules.ts`. T21C's files `idb-queue.ts`, `binding.ts`, `classify.ts` are changed by TPREP6 only after T21C is in `main`.

## 18. For the owner

`docs/HUMAN_TODO.md`, "Part 50": a contract with a carrier (12.TPREP5-1), and one try on an iPhone and one on an Android phone (12.TPREP6-1). `docs/OPEN_QUESTIONS.md`: C50-1 to C50-4. Nothing waits for them.

## 19. Not built

- Native apps; a person recognised by face or finger; the place of a photo or a person.
- Dragging cards; steps added to one card only (use an optional step); moving running cards to a new version; processes inside processes.
- Cards for other records than units made by themselves. For those a person starts the card.
- Judging damage from a photo by AI. The guided camera with outline and level is TLST2; signatures are TSAL4; legal condition sheets for a buyer are a form of part 52 and a pack.
- Amounts of money in a checklist.
- Links without an end, with a password or with a code by e-mail; chat with a partner; a partner's own account.
- Finding steps, links or transports without a connection.
- A real carrier's adapter before a contract exists; paying a carrier's bill (T17I); planning routes.
- Reading a carrier's messages by an address of ours (webhook): asking every 30 minutes is enough until a carrier needs it.

## 20. Corrections to the plan and to other parts

- `autobuild/tracks/part-50.json`: seven tracks, needs as above. TPREP1 no longer needs TIP2 or T21C; TPREP3 no longer needs TLST5; TPREP4 no longer needs TPREP2 or T20D.
- Part 51: TLST5 connects `setListingDraftStarter`; TLST2 calls `finishStep` (5.3). TLST1 and TLST2 can use the upload helper of TPREP1 and, for photos without a connection, the file store of TPREP6.
- Part 54: "photos work offline" there rests on T21C, which leaves files out. It becomes true with TPREP6.
- Part 59: TUI24's steps 4 to 6 (banner, state, this device) wait only for T21C. Built first, they let people use TPREP6.
- `docs/research/dealership/inventory.md` calls "Handing over to the next team" HAVE: true for the notice; choosing the next owner by itself comes with TPREP2.

## 21. Frozen clauses

**None changes.** Looked at: permissions 5.2 (nothing of a record is copied: a card holds ids; names and fields are read each time), 5.3 (a device keeps the person's own input and templates, no record of another kind), 5.4 (our files are held by no record; `files.download` stays as it is), 6.1 (no new file imports the system store). `packages/server/test/network/harden.test.ts` is not a frozen file; the route module `action-links` gets its line in the list `MODULES` with `none`, which is how that test wants every new way in to be declared. The isolation suite gets cases, no changed ones.
