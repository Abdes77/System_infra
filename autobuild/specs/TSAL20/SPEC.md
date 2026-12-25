# Spec of track TSAL20: enquiries from marketplaces in the inbox

Part 52 (`docs/design/part-52.md`, sections 4, 4.5, 6.10 "Marketplaces", 6.12, 7, 13 (attack 24), 16 (screen 26), 18). Somebody asks about a listing on an outside marketplace. The question comes into the same inbox as every other, with the listing and the unit, once, and the answer goes back to where it came from (build report 02.02, 08.05).

Step ids are `TSAL20S01` and so on; requirement ids `Q52.20<nn>`. Migrations 5285 to 5287. Feature key `inbox.marketplaces`. Branch `claude/final-build-tsal20`.
Needs: TSAL0 and TLST6 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- "Add an inbox channel" in `docs/HOWTO.md` and the files it names (`packages/server/src/inbox/channels/contract.ts`, `registry.ts`, `store.ts`; `packages/server/src/inbox/leads-resolve.ts`), the check `inbox_channels_kind_check`, the options of the channel fields in `templates/crm`.
- `stageInbound(db, { id, kind }, message, { requestId, alsoApply })` (`packages/server/src/inbox/stage.ts`): once per channel and `externalMessageId`; `alsoApply` writes in the same change.
- Letters come in only through a mailbox the company connected: `processEmail` in `packages/server/src/inbox/email/poll.ts` parses, then `classifyEmail` (`classify.ts`). **What it calls automatic, and what comes from a no-reply sender, is skipped and never becomes a conversation.** Letters of marketplaces are mostly of that kind.
- `senderProven(email, imapHost)` (`sender-proof.ts`) believes only the header of a known receiving server; `failedDmarc` marks a forged sender.
- Sending: `packages/server/src/inbox/send/job.ts` with the adapter of the channel; `resolveThread` in `poll.ts` finds a conversation by the Message-ID that an answer refers to, within one channel.
- TLST6 (part 51) is not designed yet. Its first cut in `autobuild/tracks/part-51.json` is publishing a listing behind adapters with a stand-in. The first step checks what it really gives.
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

- **Q52.2001 `tenant.marketplace_enquiries` (5285, keep).** Keep, because the messages, the channels and the cursor of the inbox are `keep` and nothing is staged a second time. `id`, `marketplace text` (key, 40), `external_id text` (200), `how` (`api`, `letter`, `module`), `sender_domain text null`, `channel_id uuid`, `message_id uuid`, `conversation_id uuid null`, `listing_ref text null` (200, the marketplace's own number), `listing_id uuid null`, `unit_id uuid null`, `contact_name`, `email`, `phone`, `address` (text, null), `note text null` (2,000), `reply_ref text null`, `received_at`, `forgotten_at`, `created_at`. Unique `(tenant_id, marketplace, external_id)`; indexes `(tenant_id, conversation_id)`, `(tenant_id, marketplace, id)`.
- **Q52.2002 The channel kind (5286).** `inbox_channels_kind_check` takes `marketplace` **and `phone`** (TSAL19 writes the same list). `CHANNEL_KINDS` gets `marketplace`; the options are added in `templates/crm`. One channel per marketplace that is switched on, `external_id` is its key, made by `ensureMarketplaceChannel(tx, key)`, which `.save` calls; it does not count towards `MAX_CHANNELS_PER_TENANT`. Its `settings`: `{ letters: boolean, replyChannelId: uuid | null }`. 5287 stays free.

### Taking in

- **Q52.2003 `MarketplaceEnquiries`**, the port to TLST6 in `packages/server/src/enquiries/marketplaces/ports.ts` (new): `list(db)` → `[{ key, name, connected, canReply }]`, `pull(db, key, cursor)` → `{ enquiries, cursor }` (at most 100), `reply(db, key, { replyRef, text, key })` → sent, or a code with `retryable`, `listingOf(db, key, listingRef)` → `{ listingId, unitId }` or null. The stand-in has one invented marketplace and passes the same test as the real side.
- **Q52.2004 `takeEnquiry(db, { marketplace, externalId, how, listingRef?, listingId?, unitId?, name?, email?, phone?, address?, text, replyRef?, receivedAt })`** in `packages/server/src/enquiries/marketplaces/take.ts` (new): one change with `stageInbound` and the row. A second time: `{ repeated: true }`, nothing written. `externalMessageId` and `externalThreadId` are `<marketplace>:<external id>`: **each enquiry is its own conversation**, so each can be shared out. The person is known by e-mail, else phone, else the enquiry itself. Text is cut at the limit of the inbox; without a text the entry says "asks about <listing>". **Our own market (part 56)** calls it with `how: 'module'` and the key `market`. Its channel is not made by `.save` and `market` is not in `.list`: switching the market on calls `ensureMarketplaceChannel(tx, 'market')`. The later of this track and TSHO6 writes that call and its test. Without the channel, or with `inbox.marketplaces` off, the answer is `{ taken: false, reason: 'no_channel' | 'off' }` and nothing is written.
- **Q52.2005 Who the person is.** `marketplace` proves nothing (`UNPROVEN_KEY_CHANNELS`): an address typed at a marketplace may bring the enquiry to a known lead for members to see, and the assistant does not cross over.
- **Q52.2006 By API.** The job `enquiries.marketplaces.pull` runs for a marketplace that is on and `connected`, when TLST6's adapter says that something waits, and once a night for what was missed, registered with `defineNightly` (TSAL0), for the feature `inbox.marketplaces` alone. The cursor moves in the change of the last row.
- **Q52.2007 By letter.** The mailbox is one the company connected to its inbox. `defineLetterForm({ marketplace, domains, matches(email), read(email) })` in `packages/server/src/enquiries/marketplaces/forms/` (new; pure code with recorded letters as tests; no form is typed by a company). `processEmail` asks the forms **before** `classifyEmail`. All must be true: marketplace on with `letters`; the sender's domain is one of the form's; `senderProven`; not `failedDmarc`; the form reads number, listing and a way to answer or a text. Without a number of the marketplace the external id is the hash of the Message-ID.
- **Q52.2008 A letter no form reads, but from a domain of a marketplace that is on,** becomes an ordinary conversation of the e-mail channel, also when it looks automatic, with `automated: 'marketplace_letter'`, so the assistant does not answer it. The marketplace shows "form unknown" with the day. The same for a letter whose sender is not proven. Bounces and our own letters are skipped as before.
- **Q52.2009 Counting.** At most 200 enquiries by letter an hour and sender's domain, and 1,000 a day and marketplace; what is above becomes an ordinary conversation. Read from the table under the channel's lock.
- **Q52.2010 Listing, unit, origin.** `listingOf` finds listing and unit; unknown is no error: the row keeps `listing_ref`. Facts for TSAL18: source `marketplace:<key>`, language when given, branch and class of the unit, price as amount. When `tenant.record_origins` (TADI, planned) is in `main`, the lead gets the origin `marketplace:<key>`.

### Answering

- **Q52.2011** A person answers in the conversation as always. The send job asks: `canReply` and a `reply_ref` → `reply` of the port with the message's id as key; else an e-mail address and a `replyChannelId` → the e-mail adapter with that channel; else `no_way_to_answer`, which the box shows before writing. An attachment the marketplace cannot take: `attachment_refused`, nothing is sent.
- **Q52.2012 The customer answers by e-mail.** `resolveThread` also finds messages of `marketplace` channels whose `replyChannelId` is this mailbox. When the sender's address is the one of the enquiry, the letter is staged in the same conversation; otherwise it is an ordinary one.

### Procedures, forgetting, screen

- **Q52.2013 `enquiries.marketplaces.list`** → per marketplace: `on`, `letters`, `replyChannelId`, `connected`, `canReply`, last enquiry, last letter of unknown form, and at most 50 enquiries whose conversation no longer exists, with contact, note and unit, so that a person can answer them by hand. **`.save`** `{ marketplace, on, letters, replyChannelId, expectedVersion?, commandId }`: refused `unknown_marketplace`, `channel_invalid` (not an active e-mail channel of the company). Both need the grant `customize`. Off keeps channel, conversations and rows.
- **Q52.2014 Forgetting.** Eraser `marketplace_enquiries`: contact, note and address empty, `forgotten_at` set, the row stays (number and unit for the figures). The table is `keep`, so a restore brings nothing back and `redactLater` is not needed. The conversation is the inbox's.
- **Q52.2015 Screen 26 "Marketplaces"**: Settings with a switch per marketplace, letters, the mailbox for answers, last enquiry; states "not connected" and "form unknown". In the conversation: marketplace, listing, unit.

## Questions answered

- **Q52.2016 The same enquiry by API and by letter?** One, when both carry the marketplace's number. Without a number in the letter there may be two; the page of the lead shows both.
- **Q52.2017 The same person asks about two units?** Two conversations on one lead.
- **Q52.2018 The listing was taken down by now?** The enquiry comes in all the same and names the unit when it still exists.
- **Q52.2019 A restore to before the enquiry?** The row stays (`keep`), as the message and the cursor do, so number, listing, unit and the way to answer are still known and a repeat writes nothing. A listing or unit that is gone shows "no longer there". The conversation itself (record and `tenant.inbox_threads`) goes back with the restore, as in every channel: when the enquiry came after the point, it is gone, and `.list` names the enquiry under "came after the restore".
- **Q52.2020 The mailbox is not at a server `senderProven` knows?** Then no letter is believed and Q52.2008 holds; `.list` says it beside the switch for letters.
- **Q52.2021 The marketplace changes its letter?** Ordinary conversations and "form unknown" until a new form is written. Nothing is lost.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate` (the frame is TSAL0's).

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSAL14 (marketplaces) | each enquiry and letter 5 times, in any order, and one forged: one conversation, the forged one no enquiry | `--only KSAL14` |
| KSAL4 (marketplaces) | taking in, pulling and answering stopped after each write and started again: one enquiry, one answer | `--only KSAL4` |
| KSAL13 (marketplaces) | 0 marked values of an erased person, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `inbox.marketplaces` is on and a marketplace is switched on.

## Independent review

**Opus, high**, the review of the track **Fable, high** (letters from outside decide what a company reads): a forged letter in the right form; a form that reads another person's address; an answer that goes to an address the letter smuggled in; a letter lost between the forms and `classifyEmail`; an enquiry that reaches the assistant's context of another person.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/enquiries/marketplaces/` with `ports.ts`, `take.ts`, `pull.ts`, `reply.ts`, `forms/`; `packages/server/src/procedures/enquiries-marketplaces.ts`, `packages/api-contract/src/contract/enquiries-marketplaces.ts`, `packages/api-contract/src/schemas/marketplaces.ts`, `apps/client/src/views/settings/marketplaces.tsx` (all new); table `marketplace_enquiries`; migrations 5285 to 5287; key `inbox.marketplaces`.

## Out of scope

Publishing listings and connecting accounts (part 51), an address of the platform that takes in letters, forms typed by a company, sharing out (TSAL18), the inbox pages (TUI17).

## Decisions taken by default

- "An address of ours" is a mailbox the company connected: the platform takes in no letters today. The company gives this address to the marketplace.
- The port asks TLST6 for four things; part 51 is told so (need for the board: "TLST6 gives waiting enquiries, a way to answer, and the listing of a marketplace's number").
- Which marketplaces get a form is decided by which adapters TLST6 has; the stand-in's form is the first. A form needs recorded letters; names and addresses in them are invented.
- Switches live in the settings of the channel, so no table is needed for them.
- The customer's answer by e-mail lands in the same conversation, although it comes in through another channel.

## Early starts

S01 to S05 against the stand-in of the port before TLST6 is in `main`; S02 and S05 wait for TSAL0. The facts of Q52.2010 are connected by the later of this track and TSAL18, the lines in the conversation by the later of this track and TUI17.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL20S01 | Table, channel, taking in | 5285, 5286, feature key, port with stand-in, `takeEnquiry`, `ensureMarketplaceChannel` | five times in any order; two for one person; no text; key `market` with and without its channel, feature off; killed after each write; K4 | opus, high | fable, high | Q52.2001 to Q52.2005, Q52.2016, Q52.2017 |
| TSAL20S02 | Pull, listing, forgetting | job with its cursor, the night, `listingOf` and facts, eraser | killed in the middle of a page; port down; the night in a company with only `inbox.marketplaces` on; unknown and removed listing; erased person; restore to before the enquiry: the row with listing, unit and `reply_ref` stays, a repeat writes nothing | opus, high | fable, high | Q52.2006, Q52.2010, Q52.2014, Q52.2018, Q52.2019 |
| TSAL20S03 | Letters | forms, place in `processEmail`, counting | forged domain, unproven sender, changed form, no-reply sender, 201st letter; ordinary letters go the way of before | opus, high | fable, high | Q52.2007 to Q52.2009, Q52.2020, Q52.2021 |
| TSAL20S04 | Answers and settings | the send job's three ways, `resolveThread`, `.list`, `.save` | sent twice with one key; no way to answer; other sender in the same thread; mailbox of another company; restore to between two enquiries: the first is answered through the marketplace, the second is named by `.list` | opus, high | fable, high | Q52.2011 to Q52.2013, Q52.2019 |
| TSAL20S05 | Screen: marketplaces | screen 26 of design section 16 | component tests of every state; `e2e/sales-marketplaces.spec.ts` (new): switch on, an enquiry arrives, answer it | opus, high | opus, high | Q52.2015 |
| TSAL20S06 | Measuring | KSAL14, KSAL4, KSAL13 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL20S07 | Acceptance and documents | ARCHITECTURE, HOWTO "How to add a form of a letter", pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/enquiries/` | opus, high | opus, high | all |
| TSAL20S08 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. An enquiry of the stand-in marketplace stands once in the inbox with listing and unit, and is shared out by rule when TSAL18 is on (02.02, 08.05).
2. A letter in a known form does the same; a letter in an unknown form is an ordinary conversation, also from a no-reply sender.
3. A forged letter makes no enquiry.
4. The answer goes back through the marketplace, or by e-mail, and the customer's next letter lands in the same conversation.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5285 and 5286 run; no variable is needed; nothing changes until `inbox.marketplaces` is on.
