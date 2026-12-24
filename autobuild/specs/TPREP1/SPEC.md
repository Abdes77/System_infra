# Spec of track TPREP1: checklists and condition reports

Part 50 (`docs/design/part-50.md`, sections 4, 4.1, 5.1, 6.1, 6.2, 8 and 13). An admin writes checklists; people fill them in by section on any record, with readings and photos, stop and go on later, and complete them; a completed one can be locked and printed (build report 06.01).

Step ids are `TPREP1S01` and so on; requirement ids `Q50.<n>`. Migrations 5000 to 5009. Feature key `checklists.core`, off. Branch `claude/final-build-tprep1`.
Needs: nothing. No step names a unit. Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- Comments (`packages/server/src/comments/store.ts`) are the pattern for a thing that hangs on any record: the record is read with the person's store first, then our rows.
- Files: `packages/server/src/files/complete.ts` (`checkUploadStart`, `completeUpload`), `tenant.file_objects`, job `files.scan`. The daily sweep (`packages/server/src/jobs/file-jobs.ts`) deletes files with an empty `record_id` **and** an empty `attached_at` after 24 hours; a save of a record takes only files whose `uploaded_by` is the person.
- No screen uploads a file today. `renderPdf` (`packages/server/src/adapters/pdf.ts`) prints a ready document. `claimCommand` and `completeCommand` (`packages/db/src/command-log.ts`) answer a repeated command.
- `packages/preparation` does not exist: the first step makes it, with its lines in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/checklists.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-ins keep the neighbour's promises. Neutral words in code; words of one trade only in a pack. Built-in text from the catalog, labels are language maps, logical directions, colours from tokens.
- A screen is built from the mock-up in `autobuild/designs/vanyre/` that design section 8 names, with loading, empty, error and no-right states, at 360 points and on a desk, in both text directions, and has a case in `pnpm test:a11y`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.101 The document of a checklist.** `packages/preparation/src/checklist.ts`: the schema of design 4.1 with its limits, `parseChecklistDoc`, `checkAnswer(item, answer)`, `incomplete(doc, answers, photos)`, `sameKeys(old, next)` (a key kept in a later version keeps its kind and, for a choice, the meaning of its options' keys: an option may be added or removed, never reused after removal). Pure; runs in the browser and on the server.
- **Q50.102 Tables.** Migrations 5000 to 5005 as design section 4, with the two triggers: a published version never changes; of a locked checklist nothing changes but `report_file_id` from null, and none of its answers and photos may be inserted, changed or deleted (the trigger looks at the parent's `locked_at`), except by the removal of Q50.111.
- **Q50.103 Templates.** `checklists.templates.*`: a draft is saved with `expectedVersion`; publishing checks `sameKeys` against every published version and writes a new immutable one with its SHA-256; archiving hides it from "start". 200 per company.
- **Q50.104 Starting.** `startChecklist(c, …)` and `checklists.start`: the caller may change the subject; the template is live and offered for the record type and class. The checklist pins the version.
- **Q50.105 Saving.** `checklists.save` exactly as design 6.2, points 1 to 7. Input: at most 100 answers and 100 photos, 256 kB. The named filler needs only read.
- **Q50.106 Two answers.** `checklists.choose({ id, itemKey, take: 'stored' | 'rival', expectedVersion })`; the other one stays in the audit row. While a rival exists, completing answers `two_answers` with the items.
- **Q50.107 Taking a file.** `takeFiles(c, { fileIds, by })` in `packages/server/src/files/take.ts`, for every module that keeps files outside a record: only files of this person (or of this link) that no record and no module holds and that are not infected; sets `uploaded_by` null and `attached_at` now with one conditional update. `releaseFiles` gives them to the sweep. A photo becomes visible only when its state is `clean`; an infected one is marked and its bytes are gone.
- **Q50.108 Looking at photos.** `checklists.photoLinks({ id, photoIds })`: subject readable, photo of this checklist, `clean`; 60-second addresses, at most 60 per call.
- **Q50.109 Complete, reopen, lock.** Completing needs `incomplete` empty. Reopening asks for a reason, only before the lock. `lockChecklist` needs it complete, attaches `by` as a subject and answers the version. Events `checklist.completed`, `.reopened`, `.locked`.
- **Q50.110 On several records.** `attachChecklists(c, { from, to })`, for modules only. Readable through any readable subject; changeable through any subject the person may change. At most 10.
- **Q50.111 The record goes.** Job `checklists.subject_gone` on `record.deleted`: 30 days later, when no subject exists any more, the checklist, its answers and photos are deleted in one transaction and the files released. A restored record keeps its checklists.
- **Q50.112 Uploading from the browser.** `packages/runtime/src/files/upload.ts`: `uploadFile(file, { onProgress, signal })` with start, one PUT, complete, two repeats; `smallerPicture(file)` by canvas to 2,048 points, JPEG quality 0.82, turned upright. `accept="image/jpeg,image/png,image/webp"`. If the browser cannot read the picture, the person is told; the original is not sent.
- **Q50.113 Report.** `checklists.report`: a PDF of the checklist with state, answers, notes, small photos and who and when, in the reader's language; once locked, stored once and served again.
- **Q50.114 Screens.** `checklist_list`, filling, template editor (design section 8). Filling saves by itself 2 seconds after the last change and when a section is left; it says "saved" only after the server's answer.
- **Q50.115 Setting.** Module `preparation` in `MODULE_SETTINGS`; entries `cardFields`, `idleDays`, `closeReadyDays` come with TPREP2.

## Questions answered

- **Q50.116 Who may read a checklist when it hangs on two records and the person may read one?** They may read all of it: whoever attached it decided that it belongs to both. The other record's title is not shown.
- **Q50.117 May a completed checklist be corrected?** Yes, by reopening with a reason, until it is locked. Each completion raises `version`.
- **Q50.118 What does the audit log hold?** Item key, old and new answer, as for a change of a record. Whoever may read the audit log sees them, as today with records.
- **Q50.119 A field of the subject is hidden from a role. Does the checklist hide it too?** No: a checklist holds its own answers, not fields. The editor says so when an item's `reading` is chosen: "Everybody who can open the record sees this answer."
- **Q50.120 A photo is needed but the camera is refused.** The person chooses a file, or answers "not applicable" with a note if the item is not required.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP1 | 0 answers or photos missing from state or history in 2,000 random histories of 3 people at once; 0 changes after a lock; a save of 100 answers p95 at most 300 ms | `node tools/kpi/preparation.mjs --only KPREP1 --gate` |
| KPREP11 | other pages: p95 at most 1.05 times, 0 more requests, at most 1 kB more in the first load | `node tools/kpi/preparation.mjs --only KPREP11 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `checklists.core` is on. Then an admin finds "Checklists" in the settings, and a record page can carry the block.

## Independent review

**Fable, high** (a new rule for who may read and change something; files outside a record): another company, a record one may not read, a file of someone else, a checklist changed after the lock, two people at once.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/preparation/src/checklist.ts`, `packages/server/src/checklists/`, `packages/server/src/files/take.ts`, `packages/runtime/src/files/upload.ts`, the block `checklist_list`, migrations 5000 to 5009, `tools/kpi/preparation.mjs`.

## Out of scope

Work without a connection (TPREP6), photos through a link (TPREP4 and its users), signatures (TSAL4), guided photos with an outline (TLST2), money in a checklist.

## Early starts

All steps: the track needs nothing. Order 61 holds back the tracks of parts 49 to 57 because of the unit record; this one never touches it, so the chain session can ask for its release first.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP1S01 | The document, pure | `packages/preparation`, `checklist.ts` | every item kind, limits, `incomplete`, keys that change their meaning | opus, high | opus, high | Q50.101 |
| TPREP1S02 | Tables | 5000 to 5005, manifests, row factories | K1 for six tables; the triggers refuse a changed version and a change after the lock | opus, high | opus, high | Q50.102 |
| TPREP1S03 | Templates | `checklists.templates.*` | two editors at once; publish twice; a reused key | opus, high | opus, high | Q50.103 |
| TPREP1S04 | Start and read | `startChecklist`, `checklistOf`, `checklistsOn`, `.start`, `.on`, `.get` | a record one may not read; archived template; the filler | opus, high | fable, high | Q50.104, Q50.110, Q50.116 |
| TPREP1S05 | Saving | `.save` | all seven points of 6.2; the same command twice; eight at once | opus, high | fable, high | Q50.105 |
| TPREP1S06 | Two answers, complete, reopen, lock | `.choose`, `.reopen`, `lockChecklist`, `attachChecklists` | complete while someone saves; lock while someone saves; missing items | opus, high | opus, high | Q50.106, Q50.109, Q50.110 |
| TPREP1S07 | Files | `takeFiles`, `releaseFiles`, `.photoLinks`, `.setPhotoAside`, `addChecklistPhotos` | a file of someone else, one held by a record, taken twice at once, infected; the sweep leaves it alone | opus, high | fable, high | Q50.107, Q50.108 |
| TPREP1S08 | Uploading from the browser | `upload.ts`, `smallerPicture` | broken off, repeated, turned picture, no position left in the bytes | opus, high | opus, high | Q50.112 |
| TPREP1S09 | The record goes; the report | job `checklists.subject_gone`, `.report` | killed half-way; restored in time; right-to-left report | opus, high | opus, high | Q50.111, Q50.113 |
| TPREP1S10 | Screen: filling | the page for filling, the block, hook `useChecklists` | browser test on a phone's size: stop, go on, two people, camera refused | opus, high | opus, high | Q50.114 |
| TPREP1S11 | Screen: templates | settings page and editor | make, preview, publish, new version while one is in use | opus, high | opus, high | Q50.114, Q50.115 |
| TPREP1S12 | Measuring | KPREP1, KPREP11 in `tools/kpi/preparation/`; the missing K1 and K2 cases; time of K1 | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP1S13 | Acceptance and documents | ARCHITECTURE, THREAT_MODEL (files outside a record), HOWTO "how a module keeps files"; the "ready" message with its Deploy line | the acceptance below as API tests, the main path as a browser test | sonnet, medium | opus, high | all |
| TPREP1S14 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. A person fills part of a checklist on a phone, closes it, and goes on later on another device; nothing is missing (06.01).
2. Readings, keys, notes, damage and photos by section are on the report, and the report of a purchase case can be hung on a second record as it is (06.01).
3. Two people fill one checklist at once; every answer is there, and where they disagree someone must choose.
4. A completed checklist that is locked cannot be changed by anyone, also not in the database by the app's role.
5. Someone without the right to the record sees no trace of the checklist.
6. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5000 to 5005 run; no variable is needed; nothing changes until `checklists.core` is on.
