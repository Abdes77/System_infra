# Spec of track TSAL19: phone numbers per listing, and records of missed calls

Part 52 (`docs/design/part-52.md`, sections 4, 4.5, 4.6, 6.10 "Numbers and calls", 6.11, 6.12, 7, 8, 9, 12, 13 (attacks 11 and 23), 16 (screen 25), 18). A company rents phone numbers for a branch, a campaign or one unit. Calls are forwarded; who called when, and which call nobody took, stands in the inbox. Nothing is recorded (build report 02.03).

Step ids are `TSAL19S01` and so on; requirement ids `Q52.19<nn>`. Migrations 5282 to 5284. Feature key `inbox.calls`. Branch `claude/final-build-tsal19`.
Needs: TSAL0 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- "Add an inbox channel" in `docs/HOWTO.md`: `CHANNEL_KINDS` and `CHANNEL_CAPABILITIES` (`packages/server/src/inbox/channels/contract.ts`), `registerChannel` (`registry.ts`), `CHANNEL_KIND_FEATURES` and `CHANNEL_SECRET_NAMES` (`store.ts`), `PROVEN_KEY_KINDS` and `UNPROVEN_KEY_CHANNELS` (`packages/server/src/inbox/leads-resolve.ts`), the check `inbox_channels_kind_check` of `tenant.inbox_channels`, the options of the channel fields of `lead` and `inbox_conversation` in `templates/crm`.
- `stageInbound(db, { id, kind }, message, { requestId, alsoApply })` (`packages/server/src/inbox/stage.ts`): once per channel and `externalMessageId`; `alsoApply` writes in the same change; `metadata.automated` keeps the assistant from answering. The ingest makes identity, lead and conversation.
- Hooks today: `packages/server/src/routes/hooks.ts` with `packages/server/src/workflows/hooks.ts` (`POST /api/hooks/:hookId`; the host names the company; body at most 64 kB; one answer for every refusal), and the limiter for `/api/hooks/*` per host (`packages/server/src/middleware/route-limiter.ts`).
- `packages/server/src/adapters/vendor-http.ts` (limits of an outside request), `tools/checks/egress-allow.json`, `packages/config/src/fair-use.ts` (limits of a plan), `libphonenumber-js` in `packages/server`.
- The inbox writes records through `packages/server/src/inbox/records.ts`; this track writes none itself and has **no `system.ts`**.
- Not there: a phone channel, a supplier of numbers, an account at one (`docs/HUMAN_TODO.md`, line 52-2).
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

- **Q52.1901 `tenant.phone_numbers` (5282, keep).** `id`, `number text` (E.164), `country char(2)`, `label text null` (80), `use text null` (`branch`, `campaign`, `unit`), `subject_type uuid null`, `subject_id uuid null`, `org_unit_id uuid null`, `forward_to text null` (E.164), `provider text`, `provider_ref text null`, `monthly_minor bigint`, `currency char(3)`, `state` (`renting`, `active`, `resting`, `ending`, `ended`, `failed`), `rest_until timestamptz null`, `error_code text null`, `version int`, `rented_by`, `created_at`, `updated_at`, `ended_at`. `id` is the key we give the supplier. For `branch` only `org_unit_id` is set; for `unit` both subject columns; for `campaign` a label or a subject. Unique `(tenant_id, number)` where the state is not `ended` or `failed`; index `(tenant_id, subject_id)`.
- **Q52.1902 `tenant.phone_calls` (5283, keep).** Keep, because the message of a call is `keep` in the inbox and is not staged a second time. `id`, `number_id`, `provider text`, `external_ref text` (200), `from_number text null`, `direction` (`in`, `out`; `in` today), `state` (`answered`, `missed`), `started_at`, `seconds int` (0 or more), `use`, `subject_type`, `subject_id` (as they were at the call), `channel_id uuid null`, `message_id uuid null`, `conversation_id uuid null`, `forgotten_at`, `created_at`. Unique `(tenant_id, provider, external_ref)`; indexes `(tenant_id, number_id, id)` and `(tenant_id, conversation_id)`.
- **Q52.1903 The channel kind (5284).** `inbox_channels_kind_check` takes `phone` **and `marketplace`**: TSAL20 writes the same list, so the order of the two tracks does not matter. `CHANNEL_KINDS` gets `phone`; the options `phone` are added in `templates/crm`. One channel of this kind per company, made by the first number, `external_id` `phone`; it does not count towards `MAX_CHANNELS_PER_TENANT` and cannot be made or removed by hand. Capability: no sending; the send job answers `channel_no_reply`.

### Numbers

- **Q52.1904 The adapter** `PhoneProvider` in `packages/server/src/calls/provider.ts` (new): `key`, `search({ country, area?, contains? })` (at most 20 with monthly price), `rent({ number, key, webhookUrl })`, `find({ key })`, `release({ providerRef, key })`, `setForward({ providerRef, to })`, `verifyWebhook({ raw, headers, url })` → `{ ok, events: [{ number, from, externalRef, answered, startedAt, seconds }] }`, where only ended calls are events. Two of them: the stand-in (`packages/server/src/calls/stand-in.ts`, new; numbers of a range that no network gives out, a page to send a test call) and the real one (`packages/server/src/adapters/phone.ts`, new; one line in the egress list). One test both pass. Each call at most 10 s; five errors in a row pause the supplier for 5 minutes for all.
- **Q52.1905 Which supplier.** `PHONE_PROVIDER`, `PHONE_PROVIDER_KEY`, `PHONE_PROVIDER_SECRET` belong to the platform's one account. Without them: production says "not connected" and offers the way by hand (a number the company owns, `provider` `own`, no forwarding and no calls); the stand-in runs only in tests and on a local stack.
- **Q52.1906 `calls.numbers.list`** → the company's numbers with their price, `connected`, the limit and how many are used; with `search` it answers numbers for rent instead (at most 30 searches an hour). **`calls.numbers.rent`** `{ number, monthly: { minor, currency }, use, …, forwardTo?, commandId }`: refused `not_connected`, `number_limit` (fair-use key `phone.numbers`, default 20; `renting`, `active`, `resting` and `ending` count, under one lock), `forward_refused`. First the row `renting`, then the job `calls.rent`: `find` by our key, else `rent`. Another price by now: `failed` with `price_changed`; gone: `number_gone`.
- **Q52.1907 `calls.numbers.set`** `{ id, expectedVersion, use, …, forwardTo, label }`. Taking a number from a unit, or giving it to something else: `resting`, `rest_until` in 90 days (setting `rest_days` of the module `calls`, 30 to 365). While it rests it still forwards and calls are written down **without** a subject; a new subject is refused with `number_resting`. A job at `rest_until` (`runAt`) makes it `active` and free. **`calls.numbers.end`** `{ id, expectedVersion, commandId }`: `ending`, then the job releases it; possible at any time, also while it rests.
- **Q52.1908 Forwarding** only to a landline or mobile number of a country in the setting `forward_countries` of the module `calls` (default: the number's own country), never to a premium, shared-cost or satellite number and never to a rented number of any company here (`forward_refused`).
- **Q52.1909 Who may.** Setting `renters` of the module `calls`: roles that may do what the design calls the action `rent`; the grant `customize` always may. For `branch` and `unit` they must also be able to see that branch or that record.

### Calls

- **Q52.1910 The webhook** `POST /api/hooks/calls/<provider>` on the company's own host (`packages/server/src/routes/calls-hooks.ts`, new): body at most 64 kB; the host gives the company; `verifyWebhook` over the raw bytes before anything is read. Unknown host, unknown provider, feature off, wrong signature or a time more than 5 minutes off: the one refusal of the hooks of today, after the same work. A proven call for a number this company does not have: `204` like any other, nothing written.
- **Q52.1911 One call, one row.** The unique key decides. The first event of a call writes row and message in one change (`stageInbound` with `alsoApply`). **An event for a call that is known does not run `alsoApply`: it updates the row in a change of its own, under the row's lock.** Events in any order: `answered` wins over `missed`, the longer time wins, anything else changes nothing. A call that turns from missed to answered gets a second entry, "Call, 3 min", with the external id `<provider>:<external_ref>:answered`, in the same change as the row; the first entry stays as it was said then. At most 300 entries an hour and number go to the inbox; what is above is only a row in `phone_calls`.
- **Q52.1912 The entry.** Channel `phone`, message of kind `other` with the text "Missed call" or "Call, 3 min" from the catalog in the company's language, `automated: 'call'`, `externalMessageId` `<provider>:<external_ref>` (the second entry: Q52.1911). The caller is the identity, so all calls of one number stand in one conversation. `phone` joins `UNPROVEN_KEY_CHANNELS`: a caller's number can be forged, so members see the call at the person's lead and the assistant does not cross over. A withheld number: one identity per rented number, and only missed calls make an entry.
- **Q52.1913 A missed call is an enquiry.** Event `call.missed` `{ callId, conversationId }` once the conversation stands (`conversation_id` is filled on `inbox.message.stored`). Facts for TSAL18: source `phone:<use>`, the branch (of the number, else of the unit), the class of the unit, `needsAnswer` true for a missed and false for an answered call. An answered call, also one that was missed first, ends the limit of its conversation through `endEnquiryLimit` of TSAL18 (port).
- **Q52.1914 `calls.list`** `{ numberId?, state?, conversationId?, after? }` → at most 100 by id. A call with a conversation needs the right to read it; one without needs Q52.1909. What may not be read is left out without a sign.
- **Q52.1915 Forgetting.** Eraser `calls`: by the person's numbers, `from_number` null and `forgotten_at` set; the row stays for the figures. No name is stored in these tables; name and conversation are the inbox's. The table is `keep`, so a restore brings no number back and `redactLater` is not needed.
- **Q52.1916 After a restore** both tables are ahead (`keep`), like the inbox's messages: numbers stay rented, calls stay written, and a call the supplier sends again changes nothing. Numbers whose unit, branch or campaign is gone are listed on the screen as "please check"; nothing is ended by itself. A call whose unit is gone keeps its row and shows "no longer there"; one whose conversation went back with the restore counts as a call without a conversation (Q52.1914).
- **Q52.1917 Screen 25 "Numbers and calls"**: Settings with the numbers, renting with the price before the press, giving, resting, ending; the calls of a number; a call as a row in the conversation with "call back" (`tel:`). States: not connected, renting, resting until, failed.

## Questions answered

- **Q52.1918 The job dies between renting and our row?** `find` by our key gives the number; nothing is rented twice.
- **Q52.1919 How does a person show that they called back?** They set the conversation to pending or closed; that ends TSAL18's limit.
- **Q52.1920 The company's address changes?** The host is part of the webhook's address: a job writes the new one to the supplier for every number (`rent` with the same key). Old calls come again by the supplier's own repeats.
- **Q52.1921 The company is closed or suspended?** Its host refuses. Numbers cost on: they stand on the staff's list of what is still rented, and staff end them.
- **Q52.1922 The feature goes off?** Forwarding goes on at the supplier; calls are refused and not kept; numbers can still be ended.
- **Q52.1923 May the text of a call be kept later?** Not here: no recording and no field for it.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate` (the frame is TSAL0's).

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSAL14 (calls) | each webhook 5 times, in any order, and one forged: one row, one entry for each state the call had, the forged one none | `--only KSAL14` |
| KSAL4 (numbers) | renting, giving and ending stopped after each write and started again: one number at the supplier, never two | `--only KSAL4` |
| KSAL13 (calls) | 0 marked numbers of an erased person, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `inbox.calls` is on. Then calls to a rented number stand in the inbox.

## Independent review

**Fable, high** (a door without a session, and money every month): a forged or repeated webhook; company A's signed call sent to B's host; renting past the limit by two at once; forwarding to an expensive number; a call list that shows a conversation one may not read; a stop between the supplier and our row.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/calls/` with `provider.ts`, `stand-in.ts`, `numbers.ts`, `receive.ts`, `settings.ts`, `ports.ts`; `packages/server/src/adapters/phone.ts`, `packages/server/src/routes/calls-hooks.ts`, `packages/server/src/procedures/calls.ts`, `packages/api-contract/src/contract/calls.ts`, `packages/api-contract/src/schemas/calls.ts`, `apps/client/src/views/settings/calls.tsx` (all new); tables `phone_numbers`, `phone_calls`; migrations 5282 to 5284; keys `inbox.calls` and `phone.numbers`; the variables of Q52.1905.

## Out of scope

Calling from the app, recording, voicemail, text messages, a menu for callers, billing the numbers to the company (line 52-2 decides), the inbox pages (TUI17).

## Decisions taken by default

- "The action `rent`" has no record type to stand on, because a number is no record: the setting `renters` names the roles.
- States `renting`, `ending` and `failed` are added to those of the design: money is spent outside our house, so each act has a row before it is tried.
- `find` is added to the adapter: design 8 asks for it before a second try.
- Looking for a number is part of `calls.numbers.list`, so design 6.12 keeps its five procedures.
- The design gives a call a column `from`; it is `from_number`, because `from` is a word of SQL.
- "Number and name emptied" (design 4.5): only the number is stored here.
- A resting number still rings; only the unit is taken off it. Silence would lose a customer.
- The real adapter is written for a supplier whose public documents describe all seven calls and a signed webhook; the step names it in `docs/DECISIONS.md` and in line 52-2. It is proven with recorded answers until an account exists.

## Early starts

S01 to S05 need nothing of TSAL0; the rest waits for it. Nothing of parts 48 to 57 is needed. The facts of Q52.1913 are connected by the later of this track and TSAL18, the row in the conversation by the later of this track and TUI17. Units (part 48) are a record type like any other until they are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL19S01 | Tables and the channel kind | 5282 to 5284, feature key, limit, settings `calls` (`rest_days`, `forward_countries`, `renters`), template `crm` | checks; the module's settings load; the restore kinds; a second channel `phone` refused; not counted as a channel; K4 | opus, high | opus, high | Q52.1901 to Q52.1903 |
| TSAL19S02 | Supplier | interface, stand-in, real adapter, variables | one test for both; time over, five errors, answer too large; no variable | opus, high | opus, high | Q52.1904, Q52.1905 |
| TSAL19S03 | Numbers | `.list`, `.rent`, `.set`, `.end`, jobs | two at once at the limit; killed after each write; other price; resting refuses; premium number refused; right on the branch | opus, high | fable, high | Q52.1906 to Q52.1909, Q52.1918, Q52.1920 to Q52.1922 |
| TSAL19S04 | The webhook | route, signature, one refusal | forged, old, too large, other company's host, unknown number; same time and body of the refusals | opus, high | fable, high | Q52.1910 |
| TSAL19S05 | A call in the inbox | `receive.ts`, entry, facts, `call.missed` | five times in any order; answered after missed: row changed, second entry, limit ended; missed after answered: nothing; two events at once; withheld; forged caller does not reach the assistant; 301st in an hour | opus, high | fable, high | Q52.1911 to Q52.1913, Q52.1919, Q52.1923 |
| TSAL19S06 | List, forgetting, restore | `calls.list`, eraser `calls`, "please check" | conversation not readable; erased person; restore to before the renting and to before a call: both still there, the unit gone, the same event again changes nothing | opus, high | fable, high | Q52.1914 to Q52.1916 |
| TSAL19S07 | Screen: numbers and calls | screen 25 of design section 16, `docs/HUMAN_TODO.md` line 52-2 with the variables | component tests of every state; `e2e/sales-calls.spec.ts` (new): rent from the stand-in, a test call arrives | opus, high | opus, high | Q52.1917 |
| TSAL19S08 | Measuring | KSAL14, KSAL4, KSAL13 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL19S09 | Acceptance and documents | ARCHITECTURE, HOWTO "How to add a supplier of numbers", pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/calls/` | opus, high | opus, high | all |
| TSAL19S10 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. A number is rented for a unit from the stand-in; a missed call to it is an entry in the caller's conversation that names the unit, and is shared out by rule when TSAL18 is on (02.03).
2. The unit gives the number up: for 90 days nobody else gets it, and calls name no unit.
3. The same webhook five times makes one entry; a forged one none.
4. The twenty-first number is refused; without a supplier the page says so and offers a number of one's own.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5282 to 5284 run; `PHONE_PROVIDER`, `PHONE_PROVIDER_KEY` and `PHONE_PROVIDER_SECRET` are optional; nothing changes until `inbox.calls` is on.
