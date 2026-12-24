# Spec of track TWRK6: messages between staff

Part 54 (`docs/design/part-54.md`, sections 2, 4.5, 4.6, 6.9, 6.12, 16 (screens 22, 23)). Staff of one company write to each other, alone or in a group, with files, mentions and links to records that respect the reader's rights (build report 02.08).

Step ids are `TWRK6S01` and so on; requirement ids `Q54.<n>`. Migrations 5460 to 5469. Feature keys `messages.staff`. Branch `claude/final-build-twrk6`.
Needs: TUI01 in `main` (one line in the menu and one in the settings). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- There are no direct or group messages today. Reused: `parseMentions` (`packages/server/src/comments/mentions.ts`; `@[<user id>]`, at most 20), `defineNotificationKind` and `commitNotify` (`packages/server/src/notifications/`), the upload and virus check of `tenant.file_objects` (25 MB, links of 60 seconds), the change feed with a subject per user (`packages/runtime/src/data/feed.ts`: every 15 seconds while active, 60 when idle), `store.labels`.
- Comments on a record stay as they are (`records.comments`). The customer inbox is not used: its conversations need a channel and a lead, and its read marks are shared.
- Part 50 (TPREP1S07, S10) makes `packages/server/src/files/take.ts` (`takeFiles`, `releaseFiles`, `registerFileHolder`) and `packages/server/src/privacy/erasers.ts`. If they are not in `main` when S05 and S07 are built, these steps make them **in exactly the form of part 50's section 5.2**, and TPREP1 only adds its lines (A50-54-2).
- TBUY6 (part 49): `defineModuleStop`. If it is not in `main`, its line waits in the branch notes and staff take the feature out of the plans.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

**In this track** the rules on orders, `work_follow`, `work/ports.ts` and `work/system.ts` do not apply: it may be built before TWRK1 and owns none of these files. Its system writes are own tables, its neighbours stand in `packages/server/src/messages/ports.ts`.

## Requirements

- **Q54.601 The stop.** `defineModuleStop({ key: 'messages', title, features: ['messages.staff'], reading: 'goes_on' })` in `packages/server/src/messages/stops.ts`. No switch of our own. While it is on, writing answers `MODULE_STOPPED`; erasing, keeping time and restore go on.
- **Q54.602 Conversations.** `staff_threads`: kind `direct` or `group`, title (at most 120), `direct_key` = the two user ids sorted, unique per company; `last_at`. `messages.open({ people, title?, commandId })`: one other person and no title gives the one direct conversation; otherwise a group of at most 50 active members.
- **Q54.603 Members.** `staff_thread_members`: joined at, left at, read up to, muted. `messages.change` renames, adds (any member), leaves, mutes; removing another person: the founder, or the longest member if the founder left. Direct conversations never change members. A new member sees messages from joining on; one who left sees nothing. Someone added again sees messages from the new day on.
- **Q54.604 Messages.** `messages.send({ threadId, text, files, commandId })`: a member; text at most 10,000 characters, plain; at most 10 files; 60 per person and minute. `messages.list` gives pages of 50 with membership in the same query. `messages.remove`: own message; text erased and files released, place and time stay.
- **Q54.605 Read marks and list.** `messages.threads` gives title or people, last time, number of unread (up to 99). `messages.read` only moves forward and only for oneself.
- **Q54.606 Mentions.** Only members of the conversation; anybody else's id stays plain text without a name. A mention gives a notice also when muted; other messages give a notice unless muted, with the author and conversation, never with text in e-mail.
- **Q54.607 Links to records.** `#[typeId/recordId]`, at most 20. `messages.list` returns for each the name from the **reader's** `store.labels` or `null`; the client shows "a record you cannot open". Sending checks nothing about the reader and tells the author nothing.
- **Q54.608 Files.** `messages.file({ messageId, fileId })`: member, message visible to them, file belongs to that message, status `clean`; a link of 60 seconds. A file is taken with `takeFiles` in the change that sends; only the author's own, unattached upload can be taken. The tables are registered with `registerFileHolder`, so no sweep removes a file in use.
- **Q54.609 Live.** `messages.sent` goes out once per member as `feed: { subject: 'messages', userId }` (a subject may hold only small letters, digits, dot and underscore: `packages/db/src/write-path.ts`). An open conversation asks every 5 seconds while it is visible; elsewhere the feed.
- **Q54.610 Privacy.** No admin procedure, role, support session, preview as another person, search or assistant memory shows a conversation to a non-member. Audit rows hold ids only. The settings page says that the export of the whole company contains messages.
- **Q54.614 Keeping, erasing, restoring.** The three tables are `keep`: a restore neither takes away nor brings back a message (D21). `messages.sweep`, daily: older than `keepDays`; files released whose message is gone; files of a restored `file_objects` that no message holds. `registerMemberEraser`'s line of design 4.5: text and files of the person's messages erased, places stay. A message whose file row a restore took away says "This file is no longer there".
- **Q54.615 Screens.** Messages (screen 22); new conversation, members and settings (screen 23).

## Questions answered

- **Q54.611 Why not a record with comments?** An admin can give themself any right on a record type. Private messages would be open to every admin.
- **Q54.612 Who reads a direct conversation when one of the two leaves the company?** The other one. The one who left cannot sign in.
- **Q54.613 How long are messages kept?** Until removed; C54-2. A setting `keepDays` (none, 90, 365, 1,095) exists from the start.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK6 | 0 of 2,000 attempts by non-members, former members, admins, support and previews succeed; `send` p95 at most 200 ms with 200 people; shown in an open conversation within 6 s and elsewhere within 16 s in 95 % | `--only KWRK6` |
| KWRK9 | sending, erasing and the sweep killed and run twice: 0 lost or double messages or files | `--only KWRK9` |
| KWRK10 | 0 more requests on pages without messages; one more subject in the feed's request; at most 1 kB more first-load code | `--only KWRK10` |
| KWRK15 (messages) | 0 marked texts or files of an erased member, also after a restore to a point before | `--only KWRK15` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `messages.staff` is on.

## Independent review

**Fable, high** (permissions): membership in every query, files, feed subjects, support and preview, what a restore and an erasure leave.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/messages/**`, `packages/blocks/src/blocks/messages/**`, `packages/api-contract/src/contract/messages.ts`, migrations 5460 to 5469, `packages/server/test/messages/**` (all new).

## Out of scope

Shared mailboxes (the inbox and mentions of groups on records do that), messages to customers, calls, reactions, editing a sent message, search in messages, end-to-end encryption.

## Decisions taken by default

- A sent message can be removed, not changed.
- At most 50 people in a group.
- E-mail notices say who wrote, not what.

## Early starts

S01 to S08 need nothing of any other part. Order 61 holds the release until TIP2 and TIP8 are in `main` or in the lane; this track uses nothing of the unit record, so the chain session can ask for its release first.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK6S01 | Tables | 5460 to 5462, limits as checks | direct key unique; protection; restore kind `keep` | opus, high | opus, high | Q54.602 to Q54.604 |
| TWRK6S02 | Conversations and members | `.open`, `.change`, `.threads` | two people open the same at once; every right; 51st member; added again after leaving | opus, high | opus, high | Q54.602, Q54.603, Q54.605 |
| TWRK6S03 | Writing and reading | `.send`, `.list`, `.read`, `.remove` | non-member, former member, before joining; same command twice; 61st message | opus, high | fable, high | Q54.604, Q54.605, Q54.610 |
| TWRK6S04 | Mentions and links to records | `#[…]`, notices | outsider; hidden record; record deleted later; muted | opus, high | opus, high | Q54.606, Q54.607 |
| TWRK6S05 | Files | `takeFiles`, holder, `.file` | file of another message, uploaded by another person, already attached, not yet checked, removed message | opus, high | opus, high | Q54.608 |
| TWRK6S06 | Live | feed subjects, notices kind | subject of another person refused; a member who left gets none | opus, high | opus, high | Q54.609 |
| TWRK6S07 | Keeping, erasing, restoring | `messages.sweep`, member eraser | job killed; restore before and after an erasure; file row gone | opus, high | fable, high | Q54.613, Q54.614 |
| TWRK6S08 | The stop and settings | `stops.ts`, module `messages` | stopped: reading goes on, writing refused, erasing runs | sonnet, medium | opus, high | Q54.601, Q54.613 |
| TWRK6S09 | Screen: messages | screen 22 of design section 16 | component tests of every state; `e2e/messages.spec.ts` (new); two people in two windows | opus, high | opus, high | Q54.615 |
| TWRK6S10 | Screen: conversation, members, settings | screen 23 of design section 16 | component tests of every state; `e2e/messages-members.spec.ts` (new); remove a member and see them lose it | opus, high | opus, high | Q54.615 |
| TWRK6S11 | Measuring | KWRK6, KWRK9, KWRK10, KWRK15 in `tools/kpi/work.mjs` (new, by whichever of TWRK1 and TWRK6 is first); K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK6S12 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/messages/` | sonnet, medium | opus, high | all |
| TWRK6S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S03: a support sign-in is a session **as a member** with `supportStaffId` (`packages/server/src/auth/index.ts`). Every procedure `messages.*` refuses such a session with `support_session`, and the feed and notices carry no messages in it. Named test: "a support session cannot read, send or list messages (C54-6)".

## Acceptance of the track

1. Two people and a group write to each other with a file, a mention and a record; the mention opens the right place (02.08).
2. A member without the right on the record sees no name; a non-member with the file's id gets nothing (02.08).
3. An admin, a support session and a preview as another person cannot read a conversation.
4. A member is erased and the company restored to the day before: none of that person's text comes back.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5460 to 5462 run; no variable is needed; nothing changes for anybody until `messages.staff` is on.
