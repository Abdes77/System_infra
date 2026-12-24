# Spec of track TPREP6: checklists and photos without a connection

Part 50 (`docs/design/part-50.md`, sections 9, 12 and 13). A checklist is filled in and photographed without a connection and sent later, nothing lost and nothing twice (build report 02.05, 06.01). What is added to the device is general: any module can use it.

Step ids are `TPREP6S01` and so on; requirement ids `Q50.<n>`. Migrations: none (5050 to 5059 stay spare). Feature key `checklists.offline`, off; it needs `checklists.core` and `offline.use`. Branch `claude/final-build-tprep6`.
Needs: TPREP1 in `main` (T21C is there already). Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- T21C: `packages/runtime/src/offline-app/{binding,idb-queue,grant,workset}.ts` and its wiping; database `erp-device` with the stores profiles, entries, offline, queue, worksets, rows; the queue knows create, change and remove, at most 1,000 items, 5 MiB, 13 days.
- T21A: replay, connection, `classify.ts` (what an answer means for an item).
- `docs/design/part-21.md` 10.2: a later part adds a kind to the queue, a sender in `binding.ts`, a branch in `classify.ts`; a new store raises `DEVICE_DB_VERSION` and keeps every store; a new form of the queue needs a reader for the older ones.
- Enrolling a device has no screen before TUI24. Tests use the enrolment of T21C's tests.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/checklists.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- Neighbours (parts 48, 49, 51, 54) are called only through `packages/server/src/processes/ports.ts`; its stand-in keeps the neighbour's promises. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- **What a device keeps is guarded.** Everything new is sealed under the offline key of T21C, stands on every list of what is wiped, and is reviewed on the stronger model.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.601 Commands in the queue.** `packages/runtime/src/offline/commands.ts`: `defineOfflineCommand({ name, feature, maxBytes, needs?, merge?, send })`. An item carries name, input, `commandId`, `dependsOn` (the id of a record or a command that must be sent first) and the ids of its files. An unknown name (older app) is kept and shown, never dropped.
- **Q50.602 The new form of the queue.** `QUEUE_FORMAT` up by one with a reader for the old; items written before the update are sent after it. An older app that meets the new form leaves it alone and says "update the app".
- **Q50.603 The store of files.** `files` in `erp-device`: bytes sealed one by one, with checklist, item, `takenAt`, length; 200 files, 150 MB, 2 MB each. Written before the screen says "kept". `navigator.storage.persist()` is asked once.
- **Q50.604 What the device gets.** Published templates for the record types of the working sets (at most 50; one of the industry's that nobody used is written into the company first, so each has a version), checklists of the last 7 days with this person as filler, refreshed with the working sets; removed when the rights or the feature end.
- **Q50.605 Filling.** `checklists.start` (with the `id` made on the device and the `versionId` it was filled in with) and `checklists.save` as commands, as TPREP1 made them. `merge`: saves of one checklist that were not sent become one, with the first `base` and the last answer; a save that is under way is not merged into.
- **Q50.606 Sending.** Files first, one at a time, each remembered as uploaded (its file id) so that a break costs one photo at most; then the command. An uploaded file waits up to 24 hours for its command (the sweep); if it is gone, it is uploaded again.
- **Q50.607 What a refusal means.** Design section 9: no connection or 5xx, wait; signed out, wait for sign-in; `not_found`, `locked`, `complete`, `forbidden`, feature off, shown to the person with "copy the answers", "keep the photos", "throw away" and, for `complete`, "open again and send"; too many requests, wait as told. A clash is never a refusal.
- **Q50.608 Times.** `answered_at` from the device; in the future or more than 14 days back it is replaced by the server's.
- **Q50.609 Wiping.** Sign-out, end of the window, lost right, removed device, other person: the store of files is emptied with the queue, by the same code. Before a wanted sign-out the person is told what was not sent.
- **Q50.610 Screens.** Design 8.2, screen 14, on the screen that fills in: "kept on this device", how many wait, what was refused, how full it is (warning at 80 %), and what cannot be done now, with the reason.

## Questions answered

- **Q50.611 Is completing allowed offline?** As a wish that is sent; the server decides (6.2, point 7). The screen says "will be completed when sent".
- **Q50.612 The phone's memory is full.** The photo is refused before the shutter; what is there stays. If the browser throws the storage away, the page says at the next start that something may have been lost, from a count kept in the profile on the server at the last contact.
- **Q50.613 Two tabs.** One sends (the lock of T21A); both write.
- **Q50.614 The same checklist on two devices of one person.** The later answer wins (6.2, point 4).
- **Q50.615 Can the original photo be kept?** No: 2,048 points are enough for a condition, and a tenth of the space.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP2 | 300 answers and 60 photos made offline, the page killed at 100 random points: 0 lost, 0 twice; all sent within 3 minutes at 10 Mbit/s; 0 readable marks in the database; 0 left after each kind of wipe | `node tools/kpi/preparation.mjs --only KPREP2 --gate` |
| KPREP11 | as in TPREP1 | `node tools/kpi/preparation.mjs --only KPREP11 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `checklists.offline` is on and a person has agreed to work offline on that device (that screen comes with TUI24).

## Independent review

**Fable, high** (what a device keeps): bytes readable outside the seal, something that survives a wipe, a photo of one person sent by another, an item sent to another company after a change of workspace, an update with a full queue.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/runtime/src/offline/commands.ts`, `packages/runtime/src/offline-app/files-store.ts`, the two commands.

## Out of scope

Any other action offline, cards and transports offline, sending while the app is closed.

## Early starts

The whole track before TIP8 is in `main`. S01 to S03 at once: they use a test command and no checklist. S04 needs TPREP1S08, S05 needs TPREP1S05 and S06 needs TPREP1S11. TUI24 is not needed to merge, only for people to use it.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP6S01 | Commands in the queue | `commands.ts`, sender, `classify.ts` | order, dependence, unknown name, two tabs | opus, high | opus, high | Q50.601 |
| TPREP6S02 | New form of the queue | `QUEUE_FORMAT`, reader | a queue of the old app is sent whole; the old app meets the new form | opus, high | opus, high | Q50.602 |
| TPREP6S03 | The store of files | `files-store.ts`, `DEVICE_DB_VERSION`, wiping | sealed; every wipe empties it; every old store is still there after the update; full | opus, high | fable, high | Q50.603, Q50.609 |
| TPREP6S04 | Files, then the command | upload in the replay | broken at each byte range; file gone after 24 hours; signed out | opus, high | opus, high | Q50.606, Q50.607 |
| TPREP6S05 | Checklists on the device | templates (the company's and its industry's) and checklists with the working sets, both commands, `merge` | start on a record that was not sent; a start sent twice; a newer version of the template meanwhile; clash with someone else; locked meanwhile | opus, high | opus, high | Q50.604, Q50.605, Q50.608 |
| TPREP6S06 | Screen: without a connection | states on the screen that fills in | `e2e/checklists-offline.spec.ts`: offline, photos, kill, online; component tests: refused item with its answers copied and sent after opening again, 80 %, full, right-to-left | opus, high | opus, high | Q50.610 to Q50.612 (screen 14) |
| TPREP6S07 | Measuring | KPREP2, KPREP11 in `tools/kpi/preparation/`; the missing K1 and K2 cases; time of K1 | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP6S08 | Acceptance and documents | THREAT_MODEL (a lost phone), HOWTO "how a module works offline", ARCHITECTURE; the "ready" message with its Deploy line | the acceptance below as API tests | sonnet, medium | opus, high | all |
| TPREP6S09 | Independent review of the track | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. A checklist with 60 photos is filled in without a connection, the app is closed and opened, and everything arrives once when the connection is back (02.05, 06.01).
2. Someone else changed the same item meanwhile: both answers are there and someone must choose.
3. After each kind of wipe no byte of an answer or photo can be read.
4. An app update with a full queue loses nothing.
5. Finishing a card's step offline is refused with a clear sentence, not queued.
6. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: no migration; no variable is needed; devices update their local database at the next start; nothing changes until `checklists.offline` is on.
