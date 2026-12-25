# Spec of track TSAL18: sharing out enquiries by rule, and an alert after a time limit

Part 52 (`docs/design/part-52.md`, D25, sections 4, 6.10 "Sharing out enquiries", 6.11, 6.12, 7, 9, 12, 16 (screen 24)). A new enquiry gets a person by rule: a named one, the next in turn, or who has the fewest open. When nobody answers in time, somebody is told or the next person gets it. A page shows who has what (build report 02.02, 08.05).

Step ids are `TSAL18S01` and so on; requirement ids `Q52.18<nn>`. Migrations 5278 to 5281. Feature key `inbox.sharing`. Branch `claude/final-build-tsal18`.
Needs: TSAL0 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/server/src/inbox/ingest.ts` writes an incoming message to the records and sends `inbox.message.stored` `{ conversationId, messageId, direction, author }`. The conversation is a record of the bound type `inbox_conversation` with `assignee` and `status` (`open`, `pending`, `closed`).
- `inboxRecords(tenantId, { requestId })` (`packages/server/src/inbox/records.ts`) gives the system store for the three bound types only. It may import `@erp/records/system` already: this track uses it and has **no `system.ts`**.
- The store cannot join a caller's transaction. A record write with a stored `commandId` is safe to repeat (as `ingest.ts` does it).
- Answers: `inbox.message.sent` `{ messageId, conversationId, parts }` (`packages/server/src/inbox/send/job.ts`); the author is on the message record (`member`, `ai`, `system`; a draft of the assistant that a person approved has `author_user`). `INBOX_THREAD_HUMAN_REPLIED` in `signals.ts` tells of an answer given in the provider's own app. By hand: `inbox.conversations.*` (`packages/server/src/procedures/inbox.ts`).
- Working hours: `businessHoursState`, `hoursOn`, `zonedInstant` in `packages/server/src/inbox/ai/hours.ts`, with the values of `readAiSettings(db)` (`packages/server/src/inbox/ai/settings.ts`). They are the company's; there are none per branch or person.
- `jobEvent(name, payload, { runAt })` (`packages/jobs/src/enqueue.ts`), `defineSchedule`, `defineNotificationKind`, `notify`, `recipientAccess` (`packages/server/src/notifications/recipient.ts`), `handoffRecipients` (`packages/server/src/inbox/ai/reply/handoff.ts`), `tenant.org_units`, `org_unit_closure`, `user_org_units`.
- Not there: a branch of a channel or a conversation, a leader of a branch, who is away (part 54 designs absences).
- Made by TSAL0 (new; not in `main` today): `defineNightly({ key, feature, run })` in `packages/server/src/follow/`, with the job `sales.nightly` that runs each part for its own feature; `registerPersonEraser` in `packages/server/src/privacy/erasers.ts`; `tenant.redactions` with `redactLater`; `packages/server/src/jobs/after-restore.ts`, a list with one line per job; the empty frame `tools/kpi/sales.mjs`. This track adds its lines and makes none of them.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

### Data

- **Q52.1801 `tenant.enquiry_rules` (5278, restore).** `id`, `position int`, `name text` (1 to 80), `active boolean` (true), `filter jsonb` (at most 8 KB), `give_to text` (`person`, `turn`, `least_open`), `people uuid[]` (1 to 100, each once; exactly 1 for `person`), `paused uuid[]` (part of `people`), `priority text` (`normal`, `high`), `first_answer_minutes int null` (5 to 10,080), `after_limit text null` (`tell`, `next_person`, `both`; set exactly when there are minutes), `version int`, `created_at`, `created_by`, `updated_at`, `updated_by`. Unique `(tenant_id, position)` deferrable. At most 50 rows (`too_many_rules`).
- **Q52.1802 `tenant.enquiry_turns` (5279, restore).** Primary key `(tenant_id, rule_id)`, `last_user_id uuid null`, `given bigint`, `updated_at`; it goes with its rule.
- **Q52.1803 `tenant.enquiry_limits` (5280, restore).** Primary key `(tenant_id, conversation_id)`: `round int`, `rule_id uuid null`, `user_id uuid null`, `before_users uuid[]` (at most 3), `command_id uuid`, `priority`, `org_unit_id uuid null`, `minutes int null`, `due_at timestamptz null`, `state` (`assigning`, `waiting`, `nobody`, `overdue`, `answered`, `ended`), `ended_by text null` (`person`, `closed`, `by_hand`), `open boolean`, `began_at`, `ended_at`, `updated_at`. Indexes `(tenant_id, due_at)` where `state in ('waiting','nobody')`; `(tenant_id, user_id)` where `open`. A rule without minutes makes a row with `due_at` null, so the page knows it too.
- **Q52.1804 The branch of an enquiry (5281).** `tenant.inbox_channels.org_unit_id uuid null`, set in the channel's settings (`inbox.channels.update` takes `orgUnitId`). `INBOX_FIELD_KEYS` gets the optional field `branch` (`orgUnit`) on `inbox_conversation`, and the template `crm` has it. When it is bound, the ingest fills it from the channel at the start of a conversation. A role can then see its branch's conversations by an ordinary rule: that is the branch's list.

### Rules

- **Q52.1805 Facts.** `EnquiryFacts` is `{ channel, source, language, branchId, unitClass, amount: { minor, currency }, text, needsAnswer }`; each may be null. `defineEnquiryFacts({ key, read(tx, conversationId) })` in `packages/server/src/enquiries/facts.ts` (new) lets a channel add what it knows; two that give the same fact: the first by key wins. Built in: channel, source (the channel's kind), branch, subject and first text. TSAL19 and TSAL20 add theirs.
- **Q52.1806 The filter** is JSON with closed fields: `channels`, `sources`, `languages`, `branches`, `unitClasses` (lists of at most 50; one must fit), `amountFrom`, `amountTo` with `currency`, `words` (at most 20, 2 to 40 characters; one must stand in subject or first text, whole word, case and accents ignored). All fields given must fit; an empty filter fits everything. **A fact that is null never fits a field that asks for it.** `fitsRule(filter, facts)` is pure. A branch fits its lower units too.
- **Q52.1807 Which conversation.** The job `enquiries.assign` runs on `inbox.message.stored` with `direction: 'in'`: the conversation has no `assignee`, `needsAnswer` is not false, and it has no row, or its row has ended and the conversation was closed in between (then `round + 1`). The first active rule by position that fits wins. None fits: no row, the conversation stays as today.
- **Q52.1808 Who.** Passed over, with the reason: not an active member (`gone`), a role that never updates conversations (`no_right`), in `paused` (`paused`), away (`away`, port `isAway(db, userIds, at)` with a stand-in that answers nobody). `turn`: the next in the order of `people` after `last_user_id`. `least_open`: fewest rows with `open`, then the turn. `person`: the one.
- **Q52.1809 Two changes, never half.** (1) Under the lock of the rule's turn row: read again, choose, move the turn, write the row `assigning` with a new `command_id`. (2) The system store sets `assignee` with that command id and the version just read. (3) The row becomes `waiting` (or `open` without a limit) with `due_at`, event `enquiry.assigned` `{ conversationId, userId }` and the notice `enquiry.assigned`. A stop goes on at the row. When a person set an owner in between, the row ends `by_hand`.
- **Q52.1810 Nobody there.** State `nobody`, no `assignee`: the conversation stands in the branch's list; one notice `enquiry.nobody` per rule and day to the leader. It is tried again after 15 minutes. **While the company is closed** nobody is asked: `nobody` without a notice, and the next try is at the next opening. No hours set means always open.

### The limit

- **Q52.1811 Minutes** count in working hours. `addWorkingMinutes(values, timeZone, from, minutes)` in `packages/server/src/enquiries/hours.ts` (new), pure, over days, holidays and the change of the clock. No opening within 60 days: `due_at` null, and the page says "no working hours".
- **Q52.1812 What ends it.** The first answer of a person: a message with author `member`, a draft a person approved, or an answer in the provider's app (`answered`, `person`). A person sets `status` to `closed` or `pending` (`closed`): so a call returned by phone ends it too. A person changes or empties the `assignee` (`by_hand`). An answered call ends it too: `endEnquiryLimit(db, conversationId)` is what TSAL19 calls (`person`). An automatic answer or one of the assistant ends nothing. The job `enquiries.watch` listens to `inbox.message.sent`, `inbox.thread.human_replied` and `record.updated` of the bound conversation type; it reads, then acts.
- **Q52.1813 Time is up.** The job `enquiries.limit` is queued with `runAt` at `due_at`, reads the row under its lock and does nothing when it has ended, or when an answer of a person is queued. `tell`: state `overdue`, event `enquiry.overdue`, notice to the owner and the leader; the owner stays. `next_person`: choose again without `before_users`, new `due_at`. `both`: the next person, and the leader is told. After three people, or when nobody is left: the leader gets it, state `overdue`. Once a night `wakeEnquiries` queues what is due and has no job, registered with `defineNightly` (TSAL0); its line in `jobs/after-restore.ts` does the same right after a restore. It runs for the feature `inbox.sharing` alone, also in a company without `sales.core`.
- **Q52.1814 Leader.** Module settings `enquiries` with `leaders`: list of `{ orgUnitId, userId }` (at most 500). Looked for at the conversation's branch, then upwards. None: the people of `handoffRecipients` are told and nobody gets the enquiry.

### Procedures and screen

- **Q52.1815** `enquiries.rules.list` → rules with turn and version. `enquiries.rules.save` takes one of `{ rule, expectedVersion? }`, `{ order: id[] }` (all ids, else `version_conflict`), `{ remove: id, expectedVersion }`, always with `commandId`. Refused: `too_many_rules`, `unknown_person`, `filter_invalid` with the path. Both need the grant `customize`. A change acts on new enquiries; running limits keep their minutes.
- **Q52.1816** `enquiries.rules.try` `{ conversationId }` or `{ facts }` → `{ ruleId, userId, passedOver: [{ userId, reason }], dueAt }`; grant `customize`; moves no turn and writes nothing.
- **Q52.1817** `enquiries.board` `{ view: 'waiting' | 'all', branchId?, after? }` → at most 100 rows by conversation id, each read again with the person's own store; what they may not read is left out without a sign. `{ view: 'people' }` → open and overdue per person: everybody for the grant `customize` and for leaders in their branches, else only one's own line.
- **Q52.1818 Screen 24 "Sharing out"**: Settings with the rules in order, a form per rule, "try with an example"; the board of who has what with the time left. Rules are read only without the grant.

## Questions answered

- **Q52.1819 The person leaves the company with waiting enquiries?** The row keeps them; at `due_at` they are passed over. Rows without a limit show "nobody" on the board.
- **Q52.1820 A thousand enquiries at the same second?** The turn row is locked for one short change each; the record is written outside the lock.
- **Q52.1821 The rule is removed while its limits run?** The row keeps its minutes; `next_person` finds no rule and goes to the leader.
- **Q52.1822 The person the turn chose may not read the conversation?** `recipientAccess` is asked after the assignment. No access: the choice goes on with the next, reason `no_right`.
- **Q52.1823 The feature goes off?** No enquiry is shared, due limits do nothing. When it is on again, the next night acts on what is still due.
- **Q52.1824 The inbox is not bound or its binding is stale?** The jobs throw as the ingest does and come again; the screen says "connect the inbox first".
- **Q52.1825 Does the assistant's own handover still work?** Yes. It tells people and sets no owner; a rule may then have set one.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate` (the frame is TSAL0's).

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSAL9 | 1,000 enquiries at once, 10 people: one owner each, difference between people at most 1; 0 limits missed by more than 90 s | `--only KSAL9` |
| KSAL4 (sharing) | assigning, handing on and ending stopped after each write and started again: one owner, one limit, one notice | `--only KSAL4` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `inbox.sharing` is on and a rule is written. A channel can be given a branch before.

## Independent review

**Opus, high**, the review of the track **Fable, high** (who may see whose enquiries): a person who gets an enquiry they may not read; numbers of others on the board; two enquiries for one turn; a limit that ends by an automatic answer; an owner overwritten that a person just set; the hour the clock changes.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/enquiries/` with `rules.ts`, `facts.ts`, `filter.ts`, `choose.ts`, `assign.ts`, `limit.ts`, `hours.ts`, `settings.ts`, `ports.ts`; `packages/server/src/procedures/enquiries.ts`, `packages/api-contract/src/contract/enquiries.ts`, `packages/api-contract/src/schemas/enquiries.ts`, `apps/client/src/views/settings/enquiries.tsx`, `apps/client/src/views/enquiries.tsx` (all new); tables `enquiry_rules`, `enquiry_turns`, `enquiry_limits`; the column of 5281; migrations 5278 to 5281; key `inbox.sharing`.

## An account that does not pay

While the workspace is `restricted` or `shut` nobody can answer, so no enquiry is taken from anybody: the time to the first answer stands still, `enquiries.limit` tells and moves nothing, and our `onReopen` adds the pause to `due_at` of each running limit. Test beside the late job: read-only over the limit: same owner, no notice; open again: the rest of the time.

## Out of scope

Hours per branch or person; absences (part 54); sharing out anything but conversations; answering by itself (TINB3); the inbox pages (TUI17).

The defaults of the time limit get versions as the automation `enquiries.limit`: named with A44-52-1, connected by TSAL17 (Q52.1728), or here when that track, TSI1 and TAB6 are in `main` first.

## Decisions taken by default

- The branch of an enquiry is the branch of its channel; the design names a branch and `main` has none.
- The branch leader is a setting of this module; `main` has no leader of a branch. When a later part gives org units a leader, the port reads it there.
- Hours are the company's, so "outside working hours" cannot tell two people apart. At night enquiries wait for the opening instead of raising a notice each.
- Who is away: `paused` by hand in the rule, and part 54's absences once they are in `main`.
- `to` and `then` of the design are columns `give_to` and `after_limit`: the first two are words of SQL.
- `least_open` counts enquiries this module gave out, not those taken by hand.
- `needsAnswer` is added to the facts: an answered call is no enquiry.

## Early starts

S01 to S04 and S06 need nothing of TSAL0; the rest waits for it. Nothing of parts 48 to 57 is needed. The mark "answer until" in the conversation itself is connected by the later of this track and TUI17. The stop for all companies (`defineModuleStop`, TBUY6, designed) waits in the branch notes when it is not in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL18S01 | Tables, branch of a channel | 5278 to 5281, feature key, optional bound field, template `crm`, settings `enquiries` | checks; a workspace without the field stays bound; the ingest fills the branch; K4 | opus, high | opus, high | Q52.1801 to Q52.1804, Q52.1814 |
| TSAL18S02 | Filter and working minutes (pure) | `filter.ts` with the type `EnquiryFacts`, `hours.ts` | table of cases; null never fits; words with accents; holiday, night, change of the clock, no hours | sonnet, medium | opus, high | Q52.1806, Q52.1811 |
| TSAL18S03 | Facts, and who gets it | `facts.ts` with the facts read from the database, `choose.ts`, `assign.ts`, job `enquiries.assign`, notices | each fact from a real conversation, two givers of one fact; 200 at once on one rule; everybody away; closed company; owner set in between; no read right; killed after each write | opus, high | fable, high | Q52.1805, Q52.1807 to Q52.1810, Q52.1819, Q52.1820, Q52.1822, Q52.1824 |
| TSAL18S04 | The limit ends | job `enquiries.watch` | assistant and automatic answers end nothing; approved draft, app answer, `endEnquiryLimit`, closing, handing over do | opus, high | opus, high | Q52.1812, Q52.1825 |
| TSAL18S05 | Time is up | job `enquiries.limit`, `wakeEnquiries` with its lines in the night and after a restore | each `after_limit`; three people, then the leader; answer in the same second; rule removed; feature off and on; restore; the night in a company with only `inbox.sharing` on | opus, high | opus, high | Q52.1813, Q52.1821, Q52.1823 |
| TSAL18S06 | Procedures | rules, try, board | two admins at once; try writes nothing; board leaves out what is not readable; numbers of others | opus, high | fable, high | Q52.1815 to Q52.1817 |
| TSAL18S07 | Screen: sharing out | screen 24 of design section 16 | component tests of every state; `e2e/sales-sharing.spec.ts` (new): write a rule, a test message arrives, the board shows its owner | opus, high | opus, high | Q52.1818 |
| TSAL18S08 | Measuring | KSAL9, KSAL4 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL18S09 | Acceptance and documents | ARCHITECTURE, HOWTO "How to add a fact of an enquiry", pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/enquiries/` | opus, high | opus, high | all |
| TSAL18S10 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. An enquiry of a branch gets the next person of that branch's rule, who is told; the next one gets the next person (02.02).
2. Nobody answers within the working minutes: what the rule says happens, at most three people in a row, then the leader (08.05).
3. An automatic answer stops no limit; a person's answer does.
4. The board shows a person only conversations they may read.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5278 to 5281 run; no variable is needed; nothing changes until `inbox.sharing` is on.
