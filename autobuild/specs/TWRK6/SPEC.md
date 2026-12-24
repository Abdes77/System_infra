# Spec of track TWRK6: messages between staff, and the stop for all companies

Part 54 (`docs/design/part-54.md`, sections 2, 6.9, 8). Staff of one company write to each other, alone or in a group, with files, mentions and links to records that respect the reader's rights (build report 02.08). The track also builds the switch that stops a feature for every company at once, which every new part needs.

Step ids are `TWRK6S01` and so on; requirement ids `Q54.<n>`. Migrations 5460 to 5469. Feature keys `messages.staff`. Branch `claude/final-build-twrk6`.
Needs: nothing. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- There are no direct or group messages today. Reused: `parseMentions` (`packages/server/src/comments/mentions.ts`; `@[<user id>]`, at most 20), `defineNotificationKind` and `commitNotify` (`packages/server/src/notifications/`), the upload and virus check of `tenant.file_objects` (25 MB, links of 60 seconds), the change feed with a subject per user (`packages/runtime/src/data/feed.ts`: every 15 seconds while active, 60 when idle), `store.labels`.
- Comments on a record stay as they are (`records.comments`). The customer inbox is not used: its conversations need a channel and a lead, and its read marks are shared.
- Features of a company are read in `packages/server/src/middleware/runtime.ts` from `platform_api.tenant_runtime`, at most 30 seconds old. There is no switch for all companies.
- Staff pages: `packages/server-admin`, `packages/api-contract-admin`; staff permissions as in `packages/server-admin/src/staff-rules.ts`.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; membership checked in the same query that finds the conversation (else `not_found`); lock; write; audit row and event in the same change. This track never imports `@erp/records/system`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/messages.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.601 The stop for all.** Platform table `platform.feature_stops (feature_key primary key, reason, set_by, at)` and `platform_api.feature_stops()`, security definer like its neighbours. `runtime.ts` takes stopped keys out of the features of **every** company after everything else; jobs read features the same way. It can only take away. `staff.stops.list` and `.set({ featureKey, stopped, reason })` need the new staff permission `features.stop`, a reason and leave an audit row. `core` cannot be stopped.
- **Q54.602 Conversations.** `staff_threads`: kind `direct` or `group`, title (at most 120), `direct_key` = the two user ids sorted, unique per company; `last_at`. `messages.open({ people, title?, commandId })`: one other person and no title gives the one direct conversation; otherwise a group of at most 50 active members.
- **Q54.603 Members.** `staff_thread_members`: joined at, left at, read up to, muted. `messages.change` renames, adds (any member), leaves, mutes; removing another person: the founder, or the longest member if the founder left. Direct conversations never change members. A new member sees messages from joining on; one who left sees nothing.
- **Q54.604 Messages.** `messages.send({ threadId, text, files, commandId })`: a member; text at most 10,000 characters, plain; at most 10 files; 60 per person and minute. `messages.list` gives pages of 50 with membership in the same query. `messages.remove`: own message; text erased and files deleted, place and time stay.
- **Q54.605 Read marks and list.** `messages.threads` gives title or people, last time, number of unread (up to 99). `messages.read` only moves forward and only for oneself.
- **Q54.606 Mentions.** Only members of the conversation; anybody else's id stays plain text without a name. A mention gives a notice also when muted; other messages give a notice unless muted, with the author and conversation, never with text in e-mail.
- **Q54.607 Links to records.** `#[typeId/recordId]`, at most 20. `messages.list` returns for each the name from the **reader's** `store.labels` or `null`; the client shows "a record you cannot open". Sending checks nothing about the reader and tells the author nothing.
- **Q54.608 Files.** `messages.file({ messageId, fileId })`: member, message visible to them, file belongs to that message, status `clean`; a link of 60 seconds. A file is claimed by the message when it is sent; it must have been uploaded by the author.
- **Q54.609 Live.** `messages.sent` has the feed subject `messages:<userId>` for each member. An open conversation asks every 5 seconds while it is visible; elsewhere the feed.
- **Q54.610 Privacy.** No admin procedure, role, support session, preview as another person, search or assistant memory shows a conversation to a non-member. Audit rows hold ids only. The settings page says that the export of the whole company contains messages.

## Questions answered

- **Q54.611 Why not a record with comments?** An admin can give themself any right on a record type. Private messages would be open to every admin.
- **Q54.612 Who reads a direct conversation when one of the two leaves the company?** The other one. The one who left cannot sign in.
- **Q54.613 How long are messages kept?** Until removed; C54-2. A setting `keepDays` (none, 90, 365, 1,095) exists from the start; a daily job for companies with the feature erases older ones.
- **Q54.614 Does the stop change a price or a plan?** No. It hides the feature; the plan stays.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK6 | 0 of 2,000 attempts by non-members, former members, admins, support and previews succeed; `send` p95 at most 200 ms with 200 people; shown in an open conversation within 6 s and elsewhere within 16 s in 95 % | `node tools/kpi/work.mjs --only KWRK6 --gate` (this track creates the file) |
| KWRK11 (all) | last answer of a stopped feature at most 30 s later over 5,000 companies; 0 features added by a stop; back after lifting it | `--only KWRK11` |
| KWRK10 | 0 more requests on pages without messages; one more subject in the feed's request | `--only KWRK10` |
| KWRK9 | sending, erasing and keeping killed and run twice | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `messages.staff` is on. Staff of the owner get two procedures; the page comes with the mock-ups.

## Independent review

**Fable, high** (permissions, and code that decides which features a company has): membership in every query, files, feed subjects, support and preview, what a stop does when the platform database does not answer (the last known list is kept; a stop is never forgotten because of an error).

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/messages/**`, `packages/api-contract/src/contract/messages.ts`, migrations 5460 to 5469, `packages/server-admin/src/procedures/stops.ts`, `packages/api-contract-admin/src/contract/stops.ts`, the lines for stops in `runtime.ts`.

## Out of scope

Shared mailboxes (the inbox and mentions of groups on records do that), messages to customers, calls, reactions, editing a sent message, search in messages, end-to-end encryption, screens.

## Decisions taken by default

- A sent message can be removed, not changed.
- At most 50 people in a group.
- E-mail notices say who wrote, not what.

## Screens for later

*Messages*: list, conversation, new, members, files, record names; staff: *stopped features*. Procedures: `messages.*`, `staff.stops.*`.

## Early starts

Every step: the track needs nothing. It waits only for order 61 of the board to be lifted. It may go into the lane before any other track of the part.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK6S01 | The stop | 5463, `platform_api.feature_stops`, `runtime.ts`, jobs | only takes away; `core` refused; database silent; within 30 s | opus, high | fable, high | Q54.601 |
| TWRK6S02 | The stop for staff | permission, `staff.stops.*`, audit | without permission; reason missing; every role | opus, high | fable, high | Q54.601 |
| TWRK6S03 | Tables | 5460 to 5462, limits as checks | direct key unique; protection; restore kinds | opus, high | opus, high | Q54.602 to Q54.604 |
| TWRK6S04 | Conversations and members | `.open`, `.change`, `.threads` | two people open the same at once; every right; 51st member | opus, high | opus, high | Q54.602, Q54.603, Q54.605 |
| TWRK6S05 | Writing and reading | `.send`, `.list`, `.read`, `.remove` | non-member, former member, before joining; same command twice; 61st message | opus, high | fable, high | Q54.604, Q54.605, Q54.610 |
| TWRK6S06 | Mentions and links to records | `#[…]`, notices | outsider; hidden record; record deleted later; muted | opus, high | opus, high | Q54.606, Q54.607 |
| TWRK6S07 | Files | claiming, `.file` | file of another message, uploaded by another person, not yet checked, removed message | opus, high | opus, high | Q54.608 |
| TWRK6S08 | Live and keeping | feed subjects, `keepDays` job | subject of another person refused; job killed | opus, high | opus, high | Q54.609 |
| TWRK6S09 | Measuring | KWRK6, KWRK9, KWRK10, KWRK11 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK6S10 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK6S11 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/messages/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. Two people and a group write to each other with a file, a mention and a record; the mention opens the right place (02.08).
2. A member without the right on the record sees no name; a non-member with the file's id gets nothing (02.08).
3. An admin, a support session and a preview as another person cannot read a conversation.
4. Staff stop `messages.staff` for all and start it again; every message is still there.
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: tenant migrations 5460 to 5462 and platform migration 5463 run, the platform one before the app starts; no variable is needed; nothing changes until `messages.staff` is on or a stop is set.
