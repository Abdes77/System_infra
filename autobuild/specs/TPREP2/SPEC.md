# Spec of track TPREP2: processes and the board

Part 50 (`docs/design/part-50.md`, sections 4, 4.2, 5.1 to 5.3, 6.1, 6.3, 6.6, 7, 8, 10, 13 and 14) and part 48 (`docs/design/part-48.md`, sections 4.1, 4.2, 10.2 to 10.5). Each branch and class has its own process of stages and steps; one card per unit is made at intake and moves by itself as steps are finished (build report 06.02, 06.03, 06.04, 06.06).

Step ids are `TPREP2S01` and so on; requirement ids `Q50.<n>`. Migrations 5010 to 5019. Feature key `processes.core`, off. Branch `claude/final-build-tprep2`.
Needs: TPREP1, TIP2 and TIP8 in `main` (TIP1 comes with them). Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- TPREP1: `startChecklist`, `checklistOf`, `takeFiles`, the package `packages/preparation`, the settings module `preparation`.
- TIP2 (part 48, 10.2; what we do with it: design 5.2): events `unit.received { unitId, classKey, orgUnitId, how }` and `unit.state.changed { unitId, from, to }`; `moveUnitState`, `addUnitReading`, `lockUnits`, `unitsJobCtx`; fields `branch`, `class`, `title`, `identifier`, `holding`, `state`. Only S16 to S18 need them.
- TIP1 and TIP8 (part 48, 10.3 and 10.4): `defineWord`, `defineSection`, `packSection`, `packSections`, the layer of a module, `composeStack` for tests. Only S19 to S22 need them.
- A48-50-6, A48-50-7 and A48-50-9 (design 5.2) are asked for: S17 begins by reading what part 48 made of them and takes the column "Until then" for what is missing.
- `notify(tx, …)` with `dedupeKey` and `packages/server/src/notifications/kinds.ts`; `principalOf` (`packages/server/src/workflows/principal.ts`); `enqueueJob(tx, job, payload, { runAt })`; user groups; `hoursOn`, `zonedInstant` in `packages/scheduling/src`.
- The board block (`packages/blocks/src/blocks/board/`) shows the options of one `choice` field and moves by writing it.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/processes.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 49, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-in keeps the neighbour's promises. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.201 The document and the rule, pure.** `packages/preparation/src/process.ts`: the schema of design 4.2 with what it refuses, `plan(doc, steps)`, `next(doc, steps, action)` as a pure state machine for every action of 6.1. A second, slow and simple calculation lives in the tests as the judge.
- **Q50.202 Working time.** `addWorkingMinutes(from, minutes, hours, daysOff, timeZone)` in `packages/scheduling/src/hours.ts`: right over nights, days off and changes of the clock; no working hours at all counts every minute.
- **Q50.203 Tables.** Migrations 5010 to 5016 as design section 4. One open or ready run per subject and template is a partial unique index; `checklist_id` of a step is unique per tenant.
- **Q50.204 Templates and rules.** `processes.templates.*`, `processes.rules.*`. A rule names branch, class (both may be empty) and whose unit (`holdings`, at first own and consigned); the first that fits wins. Saving stores the person as `runs_as` and is refused with `fields_hidden` when that person may not see `branch`, `class` or `holding`. `.rules.use` makes a rule of a proposal of the industry. `ensureProcessTemplate` as Q50.103 for checklists. Owners must be members or groups that exist; publishing refuses a checklist template that is not live.
- **Q50.205 Starting a card.** `startProcess(c, { …TemplateRef, subject, startKey, responsibleId })` (a process of the industry that nobody used is written first) and `processes.start`: run and all steps in one transaction, with `checklists_from` (design 5.1); steps that are ready open at once. `processes.start` takes 1 to 200 subjects of one type and answers each: `started`, `already_running` (with the card), `not_found`, `forbidden`, `limit`; each subject is a change of its own with `start_key` `<command id>:<record>`, so a repeated call goes on where the first stopped.
- **Q50.206 Moving a card.** One function, `applyStep`, under a lock on the run, is the only writer of steps and runs, but for one column: `processes.unit_state` writes `unit_state_before` (Q50.213). Ends made by jobs go through it too. It opens what may open, writes `stage_key`, `moved_at` and the stage times, plans the jobs, sends notices and events. `finishStep` and `reopenStep` (design 5.1) and all `processes.steps.*` go through it.
- **Q50.207 Once per source.** Exactly the table of rows in design 5.1: every line of it is a test. All of it under the lock on the run; `finished_source` stands on the step.
- **Q50.228 Done, but something is missing.** The source's row waits (design D31). `applyStep` looks at waiting rows itself whenever a step opens, takes a checklist or gets a file; job `processes.work_done` does after `checklist.completed` and after a photo became `clean`, and takes the lock before it looks. After `checklist.erased` the same job starts a new one for a step that is still open; a finished step stays finished and shows "checklist erased".
- **Q50.208 What a step asks for.** A checklist: complete (`checklist_missing`). Photos: the least number, all not infected (`photos_missing`). An approver: `to_approve`. Opening a step with a checklist template starts that checklist on the subject; who owns the step now, a person or any member of the group, may fill it in (`registerChecklistHolder`), a former owner no longer. One started earlier is taken instead only as design 5.1 says: same template, same subject, not locked, in no step of any card, and started after `checklists_from`, or without any answer and photo. `holds` answers `open` or `finished` for a checklist of a step, so that it is not removed, and not reopened while the step is finished; on a card that has ended `finished` for a complete one and null for a draft.
- **Q50.209 Who.** Design section 7. An owner or approver who may not read the subject any more gets nothing and can do nothing; the step shows "nobody can do this" to those who may change it.
- **Q50.210 Notices.** `process.step` to the owner (a group: all its members, at most 200), `process.approve` to the approver; `dedupeKey` `<step>:<times opened>`. One per opened step (06.04). Sent by the job `processes.notices`, which looks at the live rights; `applyStep` only queues it, because it also runs behind a partner's link: nothing it imports is in `auth/`, `billing/` or `procedures/` (a bundle test like the portal's).
- **Q50.211 The board.** `processes.board({ templateId, filter, sort, mine, cursor })`: at most 1,000 open runs; their subjects are read through the person's own store in groups of 200 (`GET_MANY_IDS_MAX`), or, with a filter, by `list` with the filter and the ids; hidden fields are left out; counts per stage are made from what is left. More than 1,000: the answer says so and asks for a filter.
- **Q50.212 A unit comes in.** Job `processes.intake` on `unit.received`, never for `how: 'import'`: the first rule by class, branch and holding; a card of that template that is open or ready keeps running; the rights of `runs_as` (`principalOf`) must allow to read and change the unit; for one unit they do not: no card, the admins are told (`process.rule_stopped`, once a day), the rule goes on; the person has left, or lost the right to units or to one of the three fields: the rule stops with that reason and the admins are told; at the limit of open cards none is made (design 6.3); for `how: 'return'` older cards of the unit are ended first (design 5.2); `start_key` is the event's id.
- **Q50.213 The unit's state and readings.** Through `ports.ts` and only in jobs, exactly as design 5.2: `processes.unit_state` (locks the unit, reads its cards with `moves_unit`, sets `in_preparation`, `ready` or, when the last work was cancelled, the state from before (`unit_state_before`), by the table of design 5.2; every reason but `fields_missing` is a quiet line on the card), `processes.unit_left` (ends every card started before the event, with the event's time as `left_at`, whatever the state is now), `checklists.readings` (`addUnitReading` once per version of a completed checklist). The state before is taken once per card; how the job learns it and goes back only from `in_preparation`: A48-50-9. Whose rights the jobs use and what is said when that person has left: A48-50-6, with `processes.writeUnitState` and `checklists.writeReadings` for *Write it now*. A refusal of part 48 that the port does not know, answered or thrown, is "could not be marked as ready" and is not tried again: A48-50-7.
- **Q50.214 The industry.** Design section 10: `src/sections/preparation.ts` and `src/words/preparation.ts` in `@erp/industry-packs` with their lines in the two lists, `transport` among the purposes of `suppliers`, the lines of the three packs, the pack as a source of templates and rules. Read, never copied into companies that do not use it.
- **Q50.223 The module.** `templates/modules/preparation/` as design 8.1: fixed ids made once with `newId()`, the page `preparation` (tab *Board*; TPREP3 adds *Planning*, TPREP5 the page `preparation_transports`), `features` with the keys that exist now and nothing else, `tables: []` (nothing is out of sight without the layer, so cards do not forbid a rollback), the names in English and Swedish. Checked by `module-layers`; tested with `composeStack(['preparation'])` and with `unit`.
- **Q50.215 Screens.** Design 8.2, screens 4 to 6: `process_board`; `process_card`, also as a panel for `unit`, `customer` and `person` with order 32; `/settings/processes`. `can` from `processes/can.ts`. Shared parts are taken out of the board block without changing it: its tests stay as they are.
- **Q50.229 What a job does while its key is off.** Every job of this track is defined with the feature `core` and follows the table in design 14: `processes.unit_state`, `.unit_left`, `.work_done`, `.open_job`, `.close_ready` and `checklists.readings` wait (`putOff`); `processes.intake` and `.notices` end; `processes.subject_gone` runs. `applyStep` queues `processes.step_due` and `.idle` from the start; until TPREP3 their handler ends. The lines of design section 4 for these jobs stand in `after-restore.ts`.
- **Q50.231 The seams.** `packages/server/src/processes/ports.ts` with its stand-in, made in S04, the only file of this folder that knows parts 48, 51 and 54: `cameInOn(ctx, unitId)` (the field `received_on`, null when hidden), `setJobOpener` for A54-1 `openJobForStep(c, { workTemplateId, subject, step, key })`; S16 to S18 add part 48's functions. Job `processes.open_job` for a step with `workTemplateId`: the step's id is the key, the order's id is kept as `work_order_id`; without an opener nothing happens and a person opens the order.
- **Q50.232 Files of a step.** `processes.steps.fileLinks({ stepId, fileIds })`: subject readable, file of this step, `clean`, 60 seconds, at most 60. `.removeFile({ stepId, fileId, reason? })`: the step is not finished: change; finished or the card ended: `customize`, change and a reason. The file is released, the audit row holds ids.
- **Q50.233 Cards that go.** Job `processes.subject_gone`: at once it ends the cards of a deleted record, after 30 days it removes them with steps, notes, sources, stage times and files, when the record is still gone. `eraseRuns(c, { subject } | { id })` in `processes/erase.ts` does the same at once: line `processes` in `privacy/erasers.ts`, before `checklists`; kind `run` in `preparation_erasures`, its handler in the restore hook, its line in `after-restore.ts`. Partner tasks are locked before cards (TPREP7 adds its rows). Neither asks for a key.
- **Q50.230 Partners.** The schema of a step refuses `partner` until TPREP7 adds it.
- **Q50.216 Closing.** Only a ready card is closed, an open one is cancelled. A card is closed by hand or 7 days after it became ready (setting), at once when its subject is deleted (Q50.233) or, with `moves_unit`, when the unit leaves (Q50.213); an open card is cancelled in those two cases. A closed card is never opened again; a unit that returns gets a new one.

## Questions answered

- **Q50.217 Two cards for one unit?** One per template. A second start with the same template answers the running card. The unit is ready when no card that moves it is open.
- **Q50.218 A unit moves to another branch while its card runs.** The card stays with its process; whoever may change it can cancel it and start the other one. Nothing jumps by itself.
- **Q50.219 The owner of a step leaves the company.** The step shows "no owner"; the responsible person and the admins see it under late work and can assign it.
- **Q50.220 What if the approver is the one who did the work?** Refused, unless the company has one member.
- **Q50.221 Does a workflow start a process?** Not in this version. Workflows can react to our events' effects on records, for example the unit's state.
- **Q50.224 The unit is for sale while it is prepared.** It stays for sale (part 48: `stays`); the card runs beside it and says so.
- **Q50.225 A person marks the unit as ready while steps are open.** Part 48 allows it; it stays until the next change of a card. The card shows "Marked as ready by hand".
- **Q50.226 A customer's car that is in for repair.** No card unless a rule names `customer`; a work order is part 54's.
- **Q50.227 A unit was ordered and is not here yet.** A person can start its card; the state stays `expected` (part 48 answers `not_allowed`) until it is taken in, then the event finds the card and the state follows.
- **Q50.222 A filter over a unit's fields: whose rights?** The reader's; filtering by a hidden field is refused by the store as everywhere.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP3 | 0 differences from the slow calculation in 10,000 random histories; 1 move for 8 calls at once with one source; 0 cards ready with a required step open; the unit's state is what its cards say after 2,000 random orders and repeats of the jobs | `node tools/kpi/preparation.mjs --only KPREP3 --gate` |
| KPREP4 | 1,000 open cards, 200,000 units, 5,000 companies: p95 at most 500 ms; 0 cards or counts the reader may not see, for 4 roles | `node tools/kpi/preparation.mjs --only KPREP4 --gate` |
| KPREP5 | exactly 1 notice per opened step and owner in 1,000 cards with killed processes | `node tools/kpi/preparation.mjs --only KPREP5 --gate` |
| KPREP11 | as in TPREP1 | `node tools/kpi/preparation.mjs --only KPREP11 --gate` |
| KPREP12 | one company off within 30 s, all within 60 s; what is shown is back within 30 s after switching on, work that waited within an hour; off for 40 days: 0 cards, notices, e-mails and bookings for what came meanwhile, no job left waiting (moved clock) | `node tools/kpi/preparation.mjs --only KPREP12 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `processes.core` is on. Then an admin builds processes in the settings, with one ready to use, and records have the tab "Preparation". The page with the board is there when staff have installed the module.

## Independent review

**Fable, high** (rights of a step's owner without the right to change the record; a job that reads with a member's rights): someone without the right in every procedure, counts that betray hidden units, two finishing at once, a unit's jobs in every order, a rule whose owner lost rights.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/preparation/src/process.ts`, `addWorkingMinutes`, `packages/server/src/processes/`, one handler in `packages/server-admin/src/restore/preparation-erasures.ts`, `templates/modules/preparation/`, `packages/industry-packs/src/{sections,words}/preparation.ts`, the blocks `process_board` and `process_card`, migrations 5010 to 5019.

## Out of scope

Late, idle, capacity and forecasts (TPREP3), partners (TPREP7), transport (TPREP5), dragging cards.

## Early starts

S01 at once: it is pure. S02 to S15 before TIP2 and TIP8, on the track's branch as soon as TPREP1 is in the lane. They run on a plain record type of the test company; a process works for any record type, so nothing is thrown away. S16 to S18 need TIP2 (as code in the lane), S19 to S22 TIP8. The track merges only with TPREP1, TIP2 and TIP8 in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP2S01 | The rule, pure | `process.ts`, `addWorkingMinutes` | 10,000 random histories against the slow judge; circles refused; both changes of the clock | opus, high | opus, high | Q50.201, Q50.202 |
| TPREP2S02 | Tables | 5010 to 5016, manifests | K1 for eight tables; the unique indexes under two writers | opus, high | opus, high | Q50.203 |
| TPREP2S03 | Templates and rules | `processes.templates.*`, `.rules.*`, `ensureProcessTemplate` | first rule wins; unknown owner; publish while a card starts; a rule by someone from whom a field is hidden | opus, high | opus, high | Q50.204 |
| TPREP2S04 | Starting and moving | `startProcess`, `processes.start`, `applyStep`, stage times, `ports.ts` with its stand-in | one start key eight times; 200 subjects killed at the 90th; side-by-side steps; optional steps do not hold; the bundle of `applyStep`; `checklists_from` for a unit here, away, returned the same day, and with the field hidden | opus, high | fable, high | Q50.205, Q50.206, Q50.231 |
| TPREP2S05 | Finish, reopen, once per source | `finishStep`, `reopenStep`, `stepsOn`, `readinessOf`, the waiting sources | each line of the table in design 5.1; the same source at once; a person between two calls of the source; two sources; killed between the writes; a used source on a finished step; a card that has ended; the lines on something missing with a planted question, which S06 repeats with the real one | opus, high | fable, high | Q50.207, Q50.228 |
| TPREP2S06 | Checklists, photos, approval | what a step asks for; `.approve`, `.sendBack`, `.addFiles`, job `processes.work_done`, which checklist a step takes | reported before the step opened with a checklist already complete; a photo already `clean`; completed while `finishStep` runs; own approval; an erased checklist; a complete checklist of last year, a half-filled one of last year, an empty one, one of a cancelled card, one started an hour before the card; two cards that want the same one; a finished step's checklist cannot be reopened, at once with the finish | opus, high | opus, high | Q50.208, Q50.220, Q50.228 |
| TPREP2S07 | Who may do what | `.take`, `.finish`, `.assign`, `.setAside`, `can.ts`, `.fileLinks`, `.removeFile` | every line of design section 7 as a K2 case; owner without read; group, new and former owner fill in the checklist; `can` against every procedure; a file of another step; removing after the finish | opus, high | fable, high | Q50.209, Q50.232 |
| TPREP2S08 | Notices | two kinds, job `processes.notices`, texts in the catalog | one per opening; a group of 200; owner without read gets none | opus, high | opus, high | Q50.210 |
| TPREP2S09 | Cards that end by themselves | jobs `processes.close_ready`, `processes.subject_gone` (its first part), `processes.open_job`; `processes.step_due` and `.idle`, which are queued and end | reopened just before; run twice; a record deleted and restored; deleted while a step is finished; `close_ready` waits while the key is off, and ends when a step was reopened meanwhile; `step_due` and `idle` end; of two moves the older job ends when it runs; `close_ready` queued anew after a restore 33 days after its time; queued anew after a restore; one order per step, also after it was opened again | opus, high | opus, high | Q50.216, Q50.229, Q50.231 |
| TPREP2S10 | Cards that go | `eraseRuns`, the second part of `processes.subject_gone`, the lines in the register, the hook and `after-restore.ts` | a person's card with files: erased, restored, still erased; restored within 30 days; removed for its age and restored; files released; a checklist erased, then restored: the open step that named it has a new one; after a restore each line of this track queues its job, and a card whose unit left before the point ends | opus, high | fable, high | Q50.233 |
| TPREP2S11 | The board's data | `processes.board`, `.mine`, `.on` | hidden units in list and counts; filter by a hidden field; 1,001 cards | opus, high | fable, high | Q50.211, Q50.222 |
| TPREP2S12 | Screen: the board | `process_board`, hook `useProcessBoard`, *Add units …* | `e2e/processes-board.spec.ts`: add two, one moves; component tests: too many, empty, no process, phone, keyboard | opus, high | opus, high | Q50.215 (screen 4) |
| TPREP2S13 | Screen: a card | `process_card`, the panel, hook `useProcess` | `e2e/processes-card.spec.ts`: finish with a checklist, approve; component tests: every refusal, someone else was faster, phone, a file looked at and removed, a checklist erased | opus, high | opus, high | Q50.215 (screen 5) |
| TPREP2S14 | Screen: settings, processes | `/settings/processes`, tab *Processes*, the step's side sheet | `e2e/processes-settings.spec.ts`: two steps side by side, a checklist, publish; a circle and an unknown owner explained; two editors; phone | opus, high | opus, high | Q50.215 (screen 6), Q50.230 |
| TPREP2S15 | Screen: settings, rules | tab *When a unit comes in* | order, a stopped rule, *Use my rights*, a field one may not see, empty; phone | opus, high | opus, high | Q50.204, Q50.215 (screen 6) |
| TPREP2S16 | Units: coming in | job `processes.intake`, notice `process.rule_stopped` | each `how`; the event twice; a unit that returns, both orders of the two events; a customer's unit; `runs_as` without rights; no rule; 5,000 cards; one unit `runs_as` may not read, while the rule goes on | opus, high | fable, high | Q50.212 |
| TPREP2S17 | Units: the state, and leaving | jobs `processes.unit_state`, `processes.unit_left` | every reason part 48 answers; two cards; ready, then closed before the job runs; only cancelled, from `received` and from `ready`; ready, a step reopened, then cancelled; moved to `received` by hand, then cancelled; the same after a first card was ready and closed; a refusal the port does not know; a second card after one was cancelled; closed by time after a person changed the state; jobs in random order; `unit_left` days late, the unit ordered again or back; left and back while the key was off, `unit_left`, `unit_state` and `intake` in every order, with an open card, with one closed before the unit left, and with no rule for the return: never `ready` or `in_preparation` without a card of this visit; a cancelled card whose job waits; after a restore a state set by hand after the card moved stays; *Write it now*; the locks against a change that holds the unit | opus, high | fable, high | Q50.213, Q50.216 |
| TPREP2S18 | Units: readings, and what the card says | job `checklists.readings`; the unit's line on the card | a version twice; reopened and completed again; lower; a missing field with the way to the unit; `state` hidden; whose completer has left | opus, high | opus, high | Q50.213 |
| TPREP2S19 | The industry: schema and words | `src/sections/preparation.ts`, `src/words/preparation.ts`, purpose `transport` | a pack with a person, a price, a partner or 301 kB refused; `neutral-words` green | opus, high | opus, high | Q50.214 |
| TPREP2S20 | The industry: the three packs | `preparation` in `vehicles`, `boats` and `services` | each pack passes `checkPack`; vehicles, boats and services from the same code | opus, high | opus, high | Q50.214 |
| TPREP2S21 | The industry: read, not copied | the packs as a source of templates and rules, *Use it* and "Proposed" on the settings | a new version writes nothing; a process nobody used is started; eight at once; a changed one keeps its own; after a change of industry | opus, high | opus, high | Q50.214 |
| TPREP2S22 | The module and its page | `templates/modules/preparation/` | installs on `crm` alone, with `unit` and beside every other module; no duplicate key; feature off: no menu entry | opus, high | opus, high | Q50.223 |
| TPREP2S23 | Measuring: the rule, the board, the notices | KPREP3, KPREP4, KPREP5 | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP2S24 | Measuring: other pages, off, rights | KPREP11, KPREP12; the stop `preparation`; the missing K1 and K2 cases; time of K1 | each KPI finds a fault planted for it; work that waited is done after switching on; off for 40 days: nothing made for what came meanwhile | opus, high | opus, high | all |
| TPREP2S25 | Acceptance and documents | ARCHITECTURE, HOWTO "how a module finishes a step"; the "ready" message with its Deploy line | the acceptance below as API tests with the three packs | sonnet, medium | opus, high | all |
| TPREP2S26 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. An intake makes one card in the first stage, also when the event comes twice, and none for an import; the board can be filtered by branch and identifier (06.02).
2. Two branches have different stages, owners, approvers and times; a required inspection keeps the unit from "ready to show", also when the unit was inspected at an earlier visit, an optional step does not (06.03).
3. Finishing a stage gives the next owner one notice that opens the card (06.04).
4. A finished job with a mapped step moves the card once, also after it was reopened and finished again (06.06).
5. A person who may not see a unit sees neither its card nor a count with it.
6. A cleaning company without units runs a process for new customers with the same code.
7. The unit is "in preparation" while a card is open and "ready" when the work is done, stays for sale when it was, and leaves the board when it is handed over.
8. A company with the pack `boats` finds its own arrival check without anybody having written it.
9. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5010 to 5016 run; `pnpm seed:templates` publishes the module `preparation` and new versions of the three packs, which no company gets until staff install or upgrade it; no variable is needed; nothing changes until `processes.core` is on.
