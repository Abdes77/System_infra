# Spec of track TPREP1: checklists and condition reports

Part 50 (`docs/design/part-50.md`, sections 4, 4.1, 5.1, 6.1, 6.2, 8, 10, 13 and 14). An admin writes checklists; people fill them in by section on any record, with readings and photos, stop and go on later, and complete them; a completed one can be locked and printed (build report 06.01).

Step ids are `TPREP1S01` and so on; requirement ids `Q50.<n>`. Migrations 5000 to 5009. Feature key `checklists.core`, off. Branch `claude/final-build-tprep1`.
Needs: TIP14 in `main` (the panel, S13 only; TIP14 itself needs nothing). No step names a unit; TIP1, TIP2 and TIP8 are not needed. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- Comments (`packages/server/src/comments/store.ts`) are the pattern for a thing that hangs on any record: the record is read with the person's store first, then our rows.
- Files: `packages/server/src/files/complete.ts` (`checkUploadStart`, `completeUpload`), `tenant.file_objects`, job `files.scan`. The daily sweep (`packages/server/src/jobs/file-jobs.ts`) deletes files with an empty `record_id` **and** an empty `attached_at` after 24 hours; a save of a record takes only files whose `uploaded_by` is the person; a write of the **system** (`packages/records/src/store/attachments.ts`) takes files without an uploader and without a record: Q50.107 closes that for ours. Every file that is not deleted counts in `storage.bytes`.
- No screen uploads a file today. `renderPdf` (`packages/server/src/adapters/pdf.ts`) prints a ready document. `claimCommand` and `completeCommand` (`packages/db/src/command-log.ts`) know a repeated command; they keep ids only, never an answer.
- TIP14: `registerRecordPanel({ on, key, feature, labelKey, order, Component })` of `@erp/blocks`, `Component` gets `{ typeId, recordId }`.
- `packages/preparation` does not exist: the first step makes it, with its lines in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/checklists.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- This track calls nothing of parts 48, 49, 51 or 54. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.101 The document of a checklist.** `packages/preparation/src/checklist.ts`: the schema of design 4.1 with its limits, `parseChecklistDoc`, `checkAnswer(item, answer)`, `incomplete(doc, answers, photos)`, `sameKeys(old, next)` (a key kept in a later version keeps its kind and, for a choice, the meaning of its options' keys: an option may be added or removed, never reused after removal). Pure; runs in the browser and on the server.
- **Q50.102 Tables.** Migrations 5000 to 5007 as design section 4, with the two triggers, which both let `current_user = 'erp_migrator'` through (a restore's swap and the deletion of a company; pattern `0250_records_storage_state.sql`): a published version never changes; of a locked checklist nothing changes but `report_file_id` from null, and none of its answers, history and photos may be inserted, changed or deleted (the trigger looks at the parent's `locked_at`), except by the removals of Q50.111 and Q50.121, which set a mark for the transaction in `packages/server/src/checklists/erase.ts`, the only file that names it.
- **Q50.103 Templates.** `checklists.templates.*`: a draft is saved with `expectedVersion`; publishing checks `sameKeys` against every published version and writes a new immutable one with its SHA-256; archiving hides it from "start". 200 per company. `ensureChecklistTemplate` (design 5.1 and 10): one row per `origin_key`, a new version only for a new SHA-256 and only while `changed_at` is empty; eight at once make one; for modules' code only, the key begins with the module's name, `pack.` or `neutral.`. `templates.list` shows own templates and those of every registered source that are not written yet; the source of this track is `packages/preparation/src/defaults.ts` (design 10: "Arrival check", "Before handing over"); TPREP2 registers the pack as a second one. `.takeOrigin` makes a draft of the industry's newer version.
- **Q50.104 Starting.** `startChecklist(c, …)` and `checklists.start`: the caller may change the subject; the template is offered for the record type and class. `TemplateRef` (design 5.1): a template by id (its live version), one published version, also an older one or one archived since, or an origin nobody used yet. `id` is made by the caller; the same id again answers `repeated`, with another subject or template `not_found`. The checklist pins the version. So TPREP6 needs no other procedure.
- **Q50.105 Saving.** `checklists.save` exactly as design 6.2, points 1 to 7, a repeated command included (it answers the present state with `repeated: true`). `not_applicable` with a note finishes an item of any kind unless `mayNotApply` is false (`checkAnswer`, `incomplete`). Input: at most 100 answers and 100 photos, 256 kB. The named filler needs only read, and so does whoever a registered question allows (`registerChecklistHolder`; TPREP2 answers for the owner of a step). `saveChecklistAnswers(c, …)` is the same for the action of a link, with the link in the place of the person; it and `addChecklistPhotos` run behind a link, so nothing they import is in `auth/`, `billing/` or `procedures/` (a bundle test like the portal's). Audit rows hold ids, item keys and versions; replaced, not chosen and third answers go to `checklist_answer_history` (design D32), shown as "Earlier answers".
- **Q50.106 Two answers.** `checklists.choose({ id, itemKey, take: 'stored' | 'rival', expectedVersion })`; the other one goes to the history. While a rival exists, completing answers `two_answers` with the items.
- **Q50.107 Taking a file.** `takeFiles(c, { fileIds, by })` in `packages/server/src/files/take.ts`, for every module that keeps files outside a record: only files in state `scanning` or `clean`, of this person, that no record and no module holds; or files that a registered holder gives up in the same update (`registerFileHolder`; TPREP4 registers the link's); sets `uploaded_by` null and `attached_at` now with one conditional update. A save of a record, the system's included, claims a file only while `attached_at` is empty (`attachments.ts`, contract records 6.8, half a sentence; design 21). `releaseFiles` gives them to the sweep. A photo becomes visible only when its state is `clean`; an infected one is marked and its bytes are gone.
- **Q50.122 Removing a draft.** `.removeDraft`: only while nobody but the caller has answered and no photo came through a link; else `not_only_yours`, and only the erasure of Q50.121 is left. A checklist for which a registered holder's `holds` answers `open` or `finished` (TPREP2: a step) is refused with `belongs_to_step`.
- **Q50.123 No photos here.** Without `files.attachments` or a file store, photo items ask for nothing, `incomplete` leaves them out, and screen and report say so.
- **Q50.108 Looking at photos.** `checklists.photoLinks({ id, photoIds })`: subject readable, photo of this checklist, `clean`; 60-second addresses, at most 60 per call. `.setPhotoAside` with a reason, until the checklist is locked; after that `locked`.
- **Q50.109 Complete, reopen, lock.** Completing needs `incomplete` empty. Reopening asks for a reason, only before the lock, and is refused with `belongs_to_step` while `holds` answers `finished` (design 5.1: it locks the checklist, then reads without a lock). `lockChecklist` needs it complete, attaches `by` as a subject and answers the version. Events `checklist.completed`, `.reopened`, `.locked`, `.erased`.
- **Q50.110 On several records.** `attachChecklists(c, { from, to })`, for modules only. Readable through any readable subject; changeable through any subject the person may change. At most 10.
- **Q50.111 The record goes.** Job `checklists.subject_gone` on `record.deleted`: 30 days later, when no subject exists any more, the checklist, its answers, history, photos and stored report are deleted in one transaction and the files released. A restored record keeps its checklists.
- **Q50.112 Uploading from the browser.** `packages/runtime/src/files/upload.ts`: `uploadFile(file, { onProgress, signal })` with start, one PUT, complete, two repeats; `smallerPicture(file)` by canvas to 2,048 points, JPEG quality 0.82, turned upright. `accept="image/jpeg,image/png,image/webp"`. If the browser cannot read the picture, the person is told; the original is not sent.
- **Q50.113 Report.** `checklists.report`: a PDF of the checklist with state, answers, "does not apply", notes, small photos (never one that was set aside, but a line that says so) and who and when, in the reader's language; once locked, stored once and served again.
- **Q50.114 Screens.** Design 8.2, screens 1 to 3: `ChecklistFill` and `ChecklistView` as parts of `@erp/blocks` that other modules use, opened over the page by the address parameter `checklist`; the block `checklist_list`, registered as a panel for `unit`, `customer`, `person`, `purchase` and `work_order` with order 30 (design 8.1); the route `/settings/checklists`. `can` from `checklists/can.ts`. Filling saves by itself 2 seconds after the last change and when a section is left; it says "saved" only after the server's answer.
- **Q50.115 Setting.** Module `preparation` in `MODULE_SETTINGS`; entries `cardFields`, `idleDays`, `closeReadyDays` come with TPREP2.
- **Q50.121 A person must be forgotten.** `eraseChecklists(c, { subject } | { id })`, `checklists.erase({ id, reason })`: design section 4. The whole checklist goes, locked or not, whatever else it hangs on, with its stored report (`report_file_id`); the bytes go with `releaseFiles` and the sweep; the core writes the event `checklist.erased` itself, also in the restore hook. For a locked one the screen says before the yes what refers to it. Its core takes `tx` and ids, so that the hook can use it. It never asks whether a feature is on.
- **Q50.124 The register of erasers, and restores.** Exactly design section 4. `packages/server/src/privacy/erasers.ts` with the line `checklists`; `preparation_erasures` with the ids and, per address given, a row `address` with the keyed hash (`eraseHash` in the same file; without `TENANT_SECRETS_KEYS` no row, and the audit entry says so). The hook `preparation.erasures` in `packages/server-admin/src/restore/preparation-erasures.ts`: a list of handlers for ids, `tx` and the restore point, only rows later than it, **no key** (the staff side must not have one); its line in `REPLAY_REQUIRED`; the member `at` in the detail of `tenant.restore.applied` (`swap.ts`). The handler of that event in `packages/server/src/jobs/after-restore.ts`, feature `core`: a list of matchers for `address`, then a list of jobs, the first `checklists.subject_gone`, worked off in pages of 500 rows, each page queueing the next in the same change, with the restore point in its payload. A test compares the list with that of `put-off.ts`: a job that waits and has no line is red. **Shared with part 54**: whichever of TPREP1, TWRK1 and TWRK6 is first makes `packages/server/src/privacy/erasers.ts` and `packages/server/src/files/take.ts` in the form of design section 4; the others only add their line. The removal of Q50.111 writes no row.
- **Q50.125 Work while a key is off.** `packages/server/src/jobs/put-off.ts`, exactly design section 14: the list of the jobs that wait, and `putOff`, which answers the runner's `{ again: { afterSeconds } }` for the same event, asks the job first whether there is still something to do, and ends after 30 days. Every job is defined with the feature `core` and asks for its key itself. Of this track `checklists.readings` waits (TPREP2 writes it), `checklists.subject_gone` and the erasers run all the same. The age of the pointers in `stats()` of `packages/db/src/queue.ts` counts from the moment they became due (design 14), unless `main` has it by then.

## Questions answered

- **Q50.116 Who may read a checklist when it hangs on two records and the person may read one?** They may read all of it: whoever attached it decided that it belongs to both. The other record's title is not shown.
- **Q50.117 May a completed checklist be corrected?** Yes, by reopening with a reason, until it is locked; one that finished a step only after the step was opened again. Each completion raises `version`.
- **Q50.118 What does the audit log hold?** Ids, item keys and versions, who and when; no answer (design D32). An answer can name a person, and the audit log is read by people who may not see the unit.
- **Q50.119 A field of the subject is hidden from a role. Does the checklist hide it too?** No: a checklist holds its own answers, not fields. The editor says so when an item's `reading` is chosen: "Everybody who can open the record sees this answer."
- **Q50.120 A photo is needed but the camera is refused.** The person chooses a file, or answers "not applicable" with a note, also on a required item, unless `mayNotApply` is false (Q50.105).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP1 | 0 answers or photos missing from state or history in 2,000 random histories of 3 people at once; 0 changes after a lock; a save of 100 answers p95 at most 300 ms | `node tools/kpi/preparation.mjs --only KPREP1 --gate` |
| KPREP11 | other pages: p95 at most 1.05 times, 0 more requests, at most 1 kB more in the first load | `node tools/kpi/preparation.mjs --only KPREP11 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `checklists.core` is on. Then an admin finds "Checklists" in the settings with two ready ones, and the pages of a customer, a person and, once parts 48, 49 and 54 bring theirs, a unit, a purchase and a work order have the tab "Checklists".

## Independent review

**Fable, high** (a new rule for who may read and change something; files outside a record): another company, a record one may not read, a file of someone else, a checklist changed after the lock, two people at once, a photo reached by a record's save, an erased checklist that comes back.

## Frozen clauses changed

`docs/contracts/records.md` 6.8, attachments: a save claims a file only while `attached_at` is empty (design section 21). S07 records it with its reason in `docs/DECISIONS.md`; its review is the independent one.

## Owns

`packages/preparation/src/checklist.ts`, `packages/server/src/checklists/`, `packages/server/src/files/take.ts`, `packages/server/src/privacy/erasers.ts`, `packages/server/src/jobs/{put-off,after-restore}.ts`, `packages/server-admin/src/restore/preparation-erasures.ts` and one line each in `replay.ts` and `swap.ts` there, `packages/server-admin/test/restore/guards.test.ts`, `stats()` in `packages/db/src/queue.ts` with its case in `packages/db/test/queue-tables.test.ts`, `packages/runtime/src/files/upload.ts`, the blocks' folder `checklists` with `ChecklistFill`, `ChecklistView` and `checklist_list`, `packages/preparation/src/defaults.ts`, migrations 5000 to 5009, `tools/kpi/preparation.mjs`.

## Out of scope

Work without a connection (TPREP6), photos through a link (TPREP4 and its users), the pack's section and words, readings on a unit (TPREP2), signatures (TSAL4), guided photos with an outline (TLST2), money in a checklist.

## Early starts

All steps before TIP8 is in `main`; S13 when TIP14 is. Order 61 holds back the tracks of parts 49 to 57 because of the unit record; this one never touches it, so the chain session can ask for its release first.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP1S01 | The document, pure | `packages/preparation`, `checklist.ts`, `defaults.ts` | every item kind, limits, `incomplete`, "does not apply", keys that change their meaning | opus, high | opus, high | Q50.101 |
| TPREP1S02 | Tables | 5000 to 5007, manifests, row factories | K1 for eight tables; the triggers refuse a changed version and a change after the lock; `restore_swap` and `purge_tenant` with a published version and a locked checklist | opus, high | opus, high | Q50.102 |
| TPREP1S03 | Templates | `checklists.templates.*`, `ensureChecklistTemplate` | two editors at once; publish twice; a reused key; eight that write one origin; a changed one keeps its own; a key of another module | opus, high | opus, high | Q50.103 |
| TPREP1S04 | Start and read | `startChecklist`, `TemplateRef`, `checklistOf`, `checklistsOn`, `.start`, `.on`, `.get`, `registerChecklistHolder`, `can.ts` | a record one may not read; archived template; the filler; the same id twice at once, and with another subject; an older version; an origin nobody used; `can` against every procedure | opus, high | fable, high | Q50.104, Q50.110, Q50.116 |
| TPREP1S05 | Saving | `.save`, `saveChecklistAnswers`, the history | all seven points of 6.2; the same command twice, with a change of someone else between; eight at once; no answer in an audit row; the bundle of `saveChecklistAnswers` | opus, high | fable, high | Q50.105 |
| TPREP1S06 | Two answers, complete, reopen, lock | `.choose`, `.reopen`, `.removeDraft`, `lockChecklist`, `attachChecklists` | complete while someone saves; lock while someone saves; missing items; attached inside a change that holds other locks; a draft with someone else's answer; reopen while a holder says `finished` | opus, high | opus, high | Q50.106, Q50.109, Q50.110, Q50.122 |
| TPREP1S07 | Files | `takeFiles`, `releaseFiles`, `attachments.ts`, `.photoLinks`, `.setPhotoAside`, `addChecklistPhotos` | a file of someone else, one held by a record, taken twice at once, infected; the sweep leaves it alone; a system write cannot take it; `uploading` and `failed` refused; no file store; a photo set aside after the lock | opus, high | fable, high | Q50.107, Q50.108, Q50.123 |
| TPREP1S08 | Uploading from the browser | `upload.ts`, `smallerPicture` | broken off, repeated, turned picture, no position left in the bytes | opus, high | opus, high | Q50.112 |
| TPREP1S09 | The record goes, a checklist is erased | job `checklists.subject_gone`, `eraseChecklists`, `.erase`, `checklists/erase.ts`, `putOff` | killed half-way; restored in time; a locked one that hangs on two records; no other file can pass the trigger, and `pnpm check` finds a planted one that names the mark; the stored report is gone; a test job that waits: the runner does not drop it, same event and no new outbox row; put off, restored to before the last wait, still done after switching on; nothing left to do: it ends; the last day: on at that run it is done, off it ends; a removal does not wait; a pointer for next week leaves readiness as it is | opus, high | fable, high | Q50.111, Q50.121, Q50.125 |
| TPREP1S10 | The person goes, and a restore | `privacy/erasers.ts`, the hook `preparation.erasures`, `REPLAY_REQUIRED` (and the case in `packages/server-admin/test/restore/guards.test.ts` that compares the whole map), `after-restore.ts` | erased, restored, still erased; removed for its age, restored, removed again after 30 days; a restore without the hook refused; something entered after the erasure and before the restore point stays; an address hashed under an older key, and one whose key is gone: reported, the restore goes through; the hook runs without `TENANT_SECRETS_KEYS`; `at` in the event; `checklist.erased` from the hook is delivered; 1,200 rows in three pages, killed after each; a job that waits without a line is found | opus, high | fable, high | Q50.124 |
| TPREP1S11 | The report | `.report` | right-to-left; 300 photos within the job's memory; the same file once locked; a photo set aside | opus, high | opus, high | Q50.113 |
| TPREP1S12 | Screen: filling in | `ChecklistFill`, hook `useChecklists`, the address parameter | `e2e/checklists-fill.spec.ts`: stop, go on, two people; component tests: camera refused, two answers, locked meanwhile, no connection | opus, high | opus, high | Q50.114 (screen 1) |
| TPREP1S13 | Screen: checklists of a record | `checklist_list`, `ChecklistView`, the panel | no trace without the right or the feature; start with one and with several templates; each state | opus, high | opus, high | Q50.114 (screen 2) |
| TPREP1S14 | Screen: settings | `/settings/checklists`, the editor, module `preparation` | `e2e/checklists-settings.spec.ts`: make, preview, publish; a new version while one is in use; two editors | opus, high | opus, high | Q50.114, Q50.115 (screen 3) |
| TPREP1S15 | Measuring | KPREP1, KPREP11 in `tools/kpi/preparation/`; the missing K1 and K2 cases; time of K1 | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP1S16 | Acceptance and documents | ARCHITECTURE, THREAT_MODEL (files outside a record), HOWTO "how a module keeps files" and "how a module uses a checklist"; the "ready" message with its Deploy line | the acceptance below as API tests | sonnet, medium | opus, high | all |
| TPREP1S17 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. A person fills part of a checklist on a phone, closes it, and goes on later on another device; nothing is missing (06.01).
2. Readings, keys, notes, damage and photos by section are on the report, and the report of a purchase case can be hung on a second record as it is (06.01).
3. Two people fill one checklist at once; every answer is there, and where they disagree someone must choose.
4. A completed checklist that is locked cannot be changed by anyone in the app; the database refuses it as well, against mistakes of our own code (code that runs as the app and sets the mark of `erase.ts` could still do it; `pnpm check` refuses that mark in any other file).
5. Someone without the right to the record sees no trace of the checklist.
6. A point that does not apply can be answered so with a note, and the checklist can be completed.
7. After `eraseChecklists` for a person's record no answer, earlier answer, photo or stored report of its checklists is left, locked or not, also not in the audit log and not after a restore.
8. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5000 to 5007 run; no variable is needed; photos need `files.attachments`, the bucket and item 9.T03-2 of `docs/HUMAN_TODO.md` (the bucket's host in the security header of `apps/client`), without them checklists work without photos; nothing changes until `checklists.core` is on.
