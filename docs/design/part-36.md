# Part 36: channels and lead bot

Part 36 ports the owner's customer-support code (repository `Abdes77/customer-support`, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`; builder rule 15) into the
platform. Until 10 December 2026 it was one track, TCH, planned last. The owner split it on that
day: the unified inbox is built now (tracks TINB, TINB2, TINB3, TINB4, priority 2), the rest of TCH
stays last. This file holds the design of the inbox; the rest of TCH is designed when its turn
comes.

## Unified inbox (TINB), 10 December 2026

Source: `docs/DECISIONS.md`, line "OWNER (10 December 2026, relayed by the owner's conversation)",
and the owner's update of the same day (split into tracks when the design is over about 20
steps; the first track ready to start with merged needs only).

### 1. What this delivers, and what stays out

One inbox per tenant. Every conversation with a customer, from any connected channel, is a record
of the record type the tenant binds as its conversation type, and every message is a record of
its message type, written and read through the record store. The channels are those the owner's
code already has: an email mailbox read over IMAP and answered over SMTP, WhatsApp (Cloud API),
Facebook Messenger and Instagram (Meta Graph API), the website chat widget (its server side) and
a test channel. Members read and answer conversations through API procedures. An AI reply can be
switched on per tenant and per channel, and a member takes a conversation over from it at any
time. An AI lead qualification reads the conversation and creates or updates a lead record of the
CRM template. Replies and sends run as jobs on the platform's queue (pg-boss, `@erp/jobs`).

Out now: SMS, Gmail and Microsoft 365 mailboxes (OAuth), integrations (HubSpot, Jobber and the
others), scheduling and calendar booking, the knowledge crawl, evaluations, the widget's embed
script and its look, voice notes, photo analysis, emergency escalation by phone, automatic
follow-ups, every screen (rule 16; section 9 lists them). No live call to Meta, WhatsApp, a mail
server or Anthropic is made by the build: fakes and recorded fixtures only.

### 2. Tracks

| Track | Name | Needs | Steps | Starts |
| --- | --- | --- | ---: | --- |
| TINB | Unified inbox core: conversations and messages as records, routes from outside to the tenant, email over IMAP and SMTP, test channel, send jobs | merged only (T00, T02A, T03, T07A, T08A) | 16 | today |
| TINB2 | Meta, WhatsApp and website chat channels | TINB | 14 | after TINB |
| TINB3 | AI reply and human takeover | TINB | 12 | after TINB, beside TINB2 |
| TINB4 | Lead matching across channels and AI lead qualification (section 13) | TINB3 | 11 | after TINB3 |

TINB2 and TINB3 touch different folders (`inbox/channels/meta`, `whatsapp`, `widget` against
`inbox/ai`, `inbox/handoff`) and may run at the same time. Shared files where more than one of
them adds lines: `packages/config/src/features.ts`, `packages/server/src/jobs/index.ts`
(`registerServerJobs`), `packages/server/src/inbox/locales/en.json`,
`packages/api-contract/src/contract/inbox.ts`, `packages/server/src/procedures/inbox.ts`,
`packages/server/test/isolation-jobs/inbox.ts`, `templates/crm/objects/roles.json` (TINB, TINB4;
also T10D), `THIRD_PARTY.md`, `tools/checks/egress-allow.json` (TINB; also T13C).

### 3. Design decisions

**D1. Conversations and messages are records; delivery state is operational.** The owner asked
for conversations and messages as records. The text of a message, the customer's name, address
and phone, the subject, the status and the assignee are record fields, so the record store's
permissions, hidden fields, history, search, workflows (T08E reacts to `records.created`) and
exports apply. What only the machinery needs (the provider's message id, the delivery state,
attempts, the IMAP cursor, a takeover lease) lives in tenant tables keyed by tenant, record type
and record id, holds no message text once a message is stored, and is returned by a procedure
only for ids the caller's record store has just returned (CLAUDE.md, "Record data only through
the record store"). Rejected: the source's own `conversations` and `messages` tables (the owner's
decision, and every platform feature would miss them).

**D2. The record types come from the CRM template, bound by key.** Record types exist only in
configuration, and today the only template is `templates/crm`. It gains `inbox_conversation` and
`inbox_message` (TINB) and `lead` (TINB4). The inbox code never names a CRM word: it knows the
keys `inbox_conversation` and `inbox_message` and the field keys of section 4.2, which are its own
contract. `inbox.settings.bind` (an administrator) looks the types and fields up by those keys in
the tenant's published configuration, checks each field's type, and stores their ids in
`tenant.inbox_settings.bindings`; from then on only ids are used, so a renamed label changes
nothing. A tenant without a binding has an inbox that refuses to add a channel
(`inbox_not_bound`). Rejected: a new configuration object kind (a frozen contract change for one
module); record types created by the inbox itself in the tenant's draft (writes into the
tenant's configuration behind the admin's back).

**D3. Messages are written by the system store only in the job, never in the webhook.** An
inbound request is checked, mapped to its tenant and staged in `tenant.inbox_messages` (state
`staged`, the normalized message in `payload`) with a job event in one `commitChange`; the route
answers at once. Job `inbox.ingest` then writes the records. The record store's `create` is its
own transaction, so the ids are made first (`newId()`), stored in the staging row with a
`command_id`, and passed to `create` (`id`, `commandId`): a retry after a crash writes nothing
twice. `payload` is cleared in the transaction that marks the row `stored`. The sweeper job
`inbox.sweep` finishes or cleans rows left half-way. Rejected: writing records in the webhook
(slow, and a provider retries on every slow answer).

**D4. Routes from outside to a tenant live in the platform schema.** A provider calls one URL
for every tenant and names only its own account id (a phone number id, a page id, a mailbox, a
widget key). `platform.inbox_routes (kind, external_id)` maps it to one tenant and one channel,
written only through definer functions (`platform_api.inbox_route_claim`, `_release`, `_find`).
An account id is held by at most one tenant (`ROUTE_TAKEN`), so a second tenant cannot steal
another's messages by naming the same page. No SQL joins it with tenant tables: the route is read,
then `getTenantDb(tenantId)` is opened. A mailbox address is claimed too, so two tenants never
poll the same mailbox.

**D5. Signatures before anything.** A webhook body is limited to 1 MiB and read as exact bytes.
Nothing is written before its signature is proven: the test channel by HMAC-SHA256 over
`<timestamp>.<body>` with the channel's own secret (5 minutes of tolerance, the source's
`channels/test/webhook.ts`); Meta and WhatsApp by `X-Hub-Signature-256` with the platform's Meta
app secret (TINB2). For the test channel the account id is read from the unproven body only to
find the route and the secret; an unknown account and a bad signature both answer `401` after
the same work, so the route tells nothing.

**D6. Mail servers through a checked socket.** The gate `@erp/egress` serves HTTPS only, and IMAP
and SMTP are not HTTPS. A tenant types its mail server's host, which is a forgery risk (the server
could be made to talk to the database or a metadata service). `@erp/egress` gains
`resolveSocketTarget(host, port, policy)`, which applies the gate's own rules (no IP literal, no
private name, the platform's own hosts refused, every resolved address public, the allowed
ports) and returns the one address to connect to. `packages/server/src/adapters/mail-socket.ts`
is the only file that imports `imapflow` and `nodemailer`; it connects to that address with TLS,
the certificate checked against the host name. Ports: IMAP 993 (TLS) only; SMTP 465 (TLS) or 587
(STARTTLS required). The check `egress-only` is made stricter: `imapflow` and `nodemailer` are
banned outside that file, which has an entry with its reason in
`tools/checks/egress-allow.json`. This is the source's `net/resolve.ts` rule on the platform's
gate.

**D7. Outbound calls to Meta go through the connector registry.** WhatsApp and Messenger sends
are HTTPS calls to `graph.facebook.com`. TINB2 adds the connectors `whatsapp_cloud` and
`meta_messaging` (`defineConnector`, fixed host, secrets sealed in
`tenant.integration_connections`), and the channel row points at its connection. Every send is a
`callConnector` with the source `inbox`, so the call log, the secret handling and the gate of
part 8 apply unchanged. Rejected: a second secret store and a second HTTP client.

**D8. The mailbox's own secrets use the connector secret box.** An email channel's password is
sealed with `sealSecrets` of `packages/server/src/connectors/secret-box.ts` into
`tenant.inbox_channels.secret_box`, bound to the channel id and host as owner (the same `boxOwner`
rule), and opened only inside the poll and send jobs. No procedure returns it.

**D9. Polling, not IMAP IDLE.** A job ends within 20 seconds (`docs/HOWTO.md`, "Add a job"), so a
long IDLE connection does not fit. Schedule `inbox.email.poll` runs every 60 seconds for every
tenant with `inbox.email`; per channel it fetches at most 50 new messages or 15 seconds of work,
keeps its cursor (`uidvalidity`, `last_uid`) in the row, and returns `again` when more are
waiting. A new UIDVALIDITY starts again from the messages of the last 7 days, and the dedupe on
`Message-ID` keeps them from being stored twice.

**D10. Email replies leave through the mailbox's SMTP, not the platform's email provider.** The
customer wrote to the business's mailbox; the answer must come from it and keep the thread
(`In-Reply-To`, `References`). T09C's `sendEmail` sends from the tenant's domain through Resend
and is for mail the platform sends; it is not used here. Its suppression list is read before an
SMTP send (an address that bounced or complained is not written to again), so the two do not
contradict each other.

**D11. Sends are jobs, one per outbound message, resumable per part.** Job `inbox.send` takes one
outbound message, splits its text to the channel's limit (the source's `send/split.ts`), and
sends the parts in order; each part's provider id is stored in `tenant.inbox_message_parts`
before the next is sent, and the job's idempotency key (`ctx.idempotencyKey` plus the part
number) is passed to the transport, so a retry never sends a part twice. A failure the provider
marks as lasting ends in `failed` with a code; a passing one is retried by the queue.

**D12. AI through the platform's model adapter.** `packages/server/src/adapters/model.ts` exists
on `main` (`askModel`: one turn, tools declared without `execute`, a scripted stand-in without a
key). T13C (prepared, not merged) moves it to `@anthropic-ai/sdk` and adds tasks and routes but
keeps every export. TINB3 adds one seam, `packages/server/src/inbox/ai/model.ts`
(`inboxModelTurn({ task, system, messages, tools })`), which calls `askModel` today and passes
`task` (`inbox.reply`, `inbox.leads`) once T13C's `AI_TASKS` exists; tests inject the source's
scripted model through the seam. The source's direct use of `@anthropic-ai/sdk` is not ported.
Every model turn counts `ai_requests` and `ai_tokens` and is refused past the tenant's daily
`limits.aiRequests` (the rule of `procedures/ai.ts`).

**D13. Takeover is a lease on the conversation, set by any member reply.** A member's message, a
human reply seen on the provider's own app (the source's `human_agent_replied` signal) or an
explicit `inbox.conversations.takeOver` sets `tenant.inbox_threads.ai_paused_until` (default 24
hours, `null` = until released). The reply job claims the conversation with a lease
(`reply_lease_until`) and checks the pause again in the transaction that queues its answer, so a
member who answers while the model thinks wins (the source's `reply/claim.ts` and
`takeover/locks.ts`).

**D14. Handoff alerts are notifications.** The source sends handoff alerts by SMTP, Twilio and
WhatsApp. Here they are notification kinds of T07A (`inbox.handoff`, `inbox.message.received`,
`inbox.channel.error`), delivered by the member's own choice of bell, email and push. The
source's transports are not ported.

**D15. Lead qualification writes through a mapping held in the template.** The source's assessor
(`leads/src/assess/*`) turns the conversation into an assessment (name, phone, email, address,
service asked, urgency, budget, score, qualified or not, the reasons). Which lead record type and
fields receive it is data: `templates/crm/inbox/lead-map.json`, applied by
`inbox.settings.bindLeads`, stored in `tenant.inbox_settings.lead_binding`. The inbox writes the
lead through the system record store, never overwrites a field a member changed since the last
assessment (the source's `merge.ts`, with the record's history of T03), and links the
conversation through its `lead` reference field. CRM words stay in `templates/crm`.

**D16. Names.** The subject is `inbox`: feature keys `inbox.*`, procedures `inbox.*`, jobs
`inbox.*`, tables `tenant.inbox_*`. T07A's notification inbox (`notifications.inbox`) is another
thing; catalog labels call this one "Conversations". The source's word `contact` is renamed
`customer` (or `identity` for a channel identity) in every ported file, because the check
`no-crm-code` forbids it outside `templates/crm`.

### 4. Data

Migration numbers: tenant and platform `3600` to `3609` (TINB), `3610` to `3619` (TINB2), `3620`
to `3629` (TINB3), `3630` to `3639` (TINB4). No online step: no existing data changes. Every
tenant table starts its primary key with `tenant_id`, has no foreign key, is protected with
`select tenant_fn.protect('tenant.<name>')`, gets a Drizzle description in
`packages/db/src/schema/tenant.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a line
in `packages/db/test/client-role.extras.json` (no grant to the client role: only the server
reads these tables).

#### 4.1 Tables (TINB)

`3600_inbox_settings.sql`: `tenant.inbox_settings (tenant_id uuid, bindings jsonb not null default
'{}', version int not null default 1, updated_at timestamptz not null default now(), updated_by
uuid, primary key (tenant_id))`; check `jsonb_typeof(bindings) = 'object'`, at most 8,192 bytes.

`3601_inbox_channels.sql`: `tenant.inbox_channels (tenant_id, id uuid, kind text, name text,
status text default 'active', external_id text, connection_id uuid null, settings jsonb default
'{}', secret_box jsonb null, secret_names text[] default '{}', cursor jsonb default '{}',
last_ok_at timestamptz, last_error_code text, version int default 1, created_at, updated_at,
created_by uuid, updated_by uuid, primary key (tenant_id, id))`. Checks: `kind in ('email',
'whatsapp', 'messenger', 'instagram', 'widget', 'test')`; `status in ('active', 'paused', 'error',
'disabled')`; name 1 to 100 characters; `external_id` 1 to 320; settings an object of at most
8,192 bytes. Unique index `(tenant_id, kind, external_id)`.

`3602_inbox_identities.sql`: `tenant.inbox_identities (tenant_id, id, channel_id, external_id
text, display_name text, phone text, email text, opted_out_at timestamptz, blocked boolean
default false, first_seen_at, last_seen_at, primary key (tenant_id, id))`; unique `(tenant_id,
channel_id, external_id)`. A channel identity: a mailbox address, a WhatsApp id, a page-scoped id,
a widget visitor id.

`3603_inbox_threads.sql`: `tenant.inbox_threads (tenant_id, conversation_id uuid, type_id uuid,
channel_id uuid, identity_id uuid, external_thread_id text, state text default 'open',
message_seq int default 0, last_inbound_at, last_outbound_at, last_message_at, created_at,
updated_at, primary key (tenant_id, conversation_id))`. `conversation_id` is the conversation
record's id and `type_id` its record type. Checks: `state in ('open', 'closed')`. Unique
`(tenant_id, channel_id, external_thread_id) where external_thread_id is not null`; index
`(tenant_id, identity_id, state, last_message_at desc)`.

`3604_inbox_messages.sql`: `tenant.inbox_messages (tenant_id, message_id uuid, type_id uuid,
conversation_id uuid, channel_id uuid, direction text, state text, external_id text,
command_id uuid not null, payload jsonb, attempts int default 0, error_code text, received_at,
queued_at, sent_at, delivered_at, read_at, failed_at, created_at, updated_at, primary key
(tenant_id, message_id))`. `message_id` is the message record's id. Checks: `direction in ('in',
'out')`; `state in ('staged', 'stored', 'draft', 'queued', 'sending', 'sent', 'delivered', 'read',
'failed', 'skipped')`; `payload` at most 262,144 bytes and null in every state but `staged` and
`draft` (a check constraint). Unique `(tenant_id, channel_id, direction, external_id) where
external_id is not null` (the dedupe of D3); index `(tenant_id, state, updated_at)` for the
sweeper; index `(tenant_id, conversation_id, created_at)`.

`3605_inbox_message_parts.sql`: `tenant.inbox_message_parts (tenant_id, message_id, part int,
external_id text, state text, sent_at, error_code text, primary key (tenant_id, message_id,
part))`; `state in ('sent', 'failed')`.

Platform `3600_inbox_routes.sql`: `platform.inbox_routes (kind text, external_id text, tenant_id
uuid not null references platform.tenants (id), channel_id uuid not null, created_at timestamptz
default now(), primary key (kind, external_id))`, and the definer functions
`platform_api.inbox_route_claim(p_tenant_id, p_kind, p_external_id, p_channel_id)` (inserts, or
does nothing when the same tenant and channel hold it; `ROUTE_TAKEN` otherwise;
`TENANT_NOT_FOUND`), `platform_api.inbox_route_release(p_tenant_id, p_kind, p_external_id)`
(deletes only the tenant's own row), `platform_api.inbox_route_find(p_kind, p_external_id)`
returning `(tenant_id, channel_id)` and `platform_api.inbox_routes_of(p_tenant_id)` (for the
reconcile job). Each `set search_path = pg_catalog, platform`, `security definer`, granted as
T09C's `email_*` functions are. The platform API's TypeScript side lists them in
`packages/db/src/platform-api.ts`.

#### 4.2 Record types (TINB, in `templates/crm/objects/`)

`inbox_conversation.json` (storage `json`, label field `subject`): `subject` text (required),
`channel` choice (`email`, `whatsapp`, `messenger`, `instagram`, `widget`, `test`; indexed),
`customer_name` text, `customer_email` email, `customer_phone` phone, `status` choice (`open`,
`pending`, `closed`; required, indexed), `assignee` user (indexed), `last_message_at` dateTime
(indexed), `last_message_preview` text (at most 200 characters). TINB3 adds `ai_state` choice
(`off`, `on`, `paused`); TINB4 adds `lead` reference to `lead`.

`inbox_message.json` (storage `json`, label field `preview`): `conversation` reference to
`inbox_conversation` (required, indexed, `onDelete: cascade`), `direction` choice (`in`, `out`;
required), `author` choice (`customer`, `member`, `ai`, `system`; required), `author_user` user,
`body` longText, `preview` text, `sent_at` dateTime (required, indexed), `kind` choice (`text`,
`media`, `location`, `reaction`, `other`), `email_subject` text.

The field keys above are the inbox's binding contract (`INBOX_FIELD_KEYS` in
`packages/server/src/inbox/binding.ts`), each with the field type it must have. `roles.json` gives
each role on both types the rights it has on `note` (type `...000000000105`) today (`deal` for
TINB4's `lead`). Ids are fixed in a block of part 36 so no other track that adds CRM types picks
the same: record types `0190f200-0000-7000-8000-000000036001` (`inbox_conversation`), `...036002`
(`inbox_message`), `...036003` (`lead`, TINB4); their fields `0190f200-0000-7000-8000-0000000361NN`,
`...0362NN`, `...0363NN` (`NN` from `01`), option ids as the keys above.

#### 4.3 Later tables

TINB2: `3610_inbox_widget_sessions.sql` (`tenant.inbox_widget_sessions (tenant_id, id, channel_id,
identity_id, conversation_id, origin text, expires_at, revoked_at, created_at, last_seen_at)`),
`3611_inbox_wa_templates.sql` (`tenant.inbox_wa_templates (tenant_id, channel_id, name, language,
status, category, components jsonb, synced_at, primary key (tenant_id, channel_id, name,
language))`), `3612_connector_calls_source_inbox.sql` (widens the check on
`tenant.connector_calls.source` to add `inbox`, the additive widening part 8's design 10.1
foresaw).

TINB3: `3620_inbox_ai.sql` adds `ai jsonb not null default '{}'` (persona, hours, guardrails,
mode) to `tenant.inbox_settings`; `ai_mode text not null default 'off'` (`off`, `draft`, `auto`)
to `tenant.inbox_channels`; `ai_paused_until timestamptz`, `ai_paused_by uuid`,
`reply_lease_until timestamptz`, `handled_through_seq int not null default 0` to
`tenant.inbox_threads`. `3621_inbox_ai_turns.sql`: `tenant.inbox_ai_turns (tenant_id, id,
conversation_id, task text, outcome text, tokens int, model text, prompt_version text, guard_codes
text[], created_at)`; no text of the conversation.

TINB4: `3630_inbox_leads.sql` adds `lead_binding jsonb not null default '{}'` and `leads jsonb not
null default '{}'` (criteria, service area, scoring) to `tenant.inbox_settings`, and
`tenant.inbox_lead_links (tenant_id, conversation_id, lead_id, type_id, assessed_seq int,
assessment_hash text, written_values jsonb, updated_at, primary key (tenant_id,
conversation_id))`; `written_values` holds the field ids and values the inbox last wrote, so a
later assessment can tell a member's change (D15); it is record data and is read only after the
lead record was read through the store.

Existing tenants: nothing changes until a tenant gets the feature keys, publishes a CRM version
with the new record types (Upgrades) and binds them.

### 5. Server and API

Code lives under `packages/server/src/inbox/` (`binding.ts`, `channels/`, `email/`, `ingest.ts`,
`send/`, `sweep.ts`, `routes.ts`, `records.ts`, `text.ts`, `locales/en.json`; TINB2 adds
`meta/`, `whatsapp/`, `messenger/`, `widget/`; TINB3 `ai/`, `handoff/`; TINB4 `leads/`).
`records.ts` is the one file that builds the system record store for the inbox; it is added to
`system-importers.allow.json` and to the importer list of `docs/contracts/permissions.md` §6.1
(a frozen contract change, section 7).

Feature keys (all start off): `inbox.core` (the inbox, its procedures and jobs), `inbox.email`,
`inbox.test` (TINB); `inbox.whatsapp`, `inbox.meta`, `inbox.widget` (TINB2); `inbox.ai.reply`
(TINB3); `inbox.ai.leads` (TINB4).

Procedures (contract `packages/api-contract/src/contract/inbox.ts`, handlers
`packages/server/src/procedures/inbox.ts`), TINB:

| Procedure | Feature, grant | Input → output |
| --- | --- | --- |
| `inbox.settings.get` | `inbox.core`, `customize` | `{}` → `{ bound, bindings, issues }` |
| `inbox.settings.bind` | `inbox.core`, `customize` | `{}` → `{ bindings }`; `inbox_type_missing`, `inbox_field_missing`, `inbox_field_type` with the key |
| `inbox.channels.list` | `inbox.core`, `customize` | `{}` → channel summaries (no secret, `secretNames` only) |
| `inbox.channels.create` | per kind (`inbox.email`, `inbox.test`, …), `customize` | `{ kind, name, externalId, settings, secrets }` → summary; claims the route first |
| `inbox.channels.update` | as create | `{ id, expectedVersion, name?, status?, settings?, secrets? }` → summary |
| `inbox.channels.remove` | as create | `{ id, expectedVersion }` → `{}`; releases the route |
| `inbox.channels.test` | as create | `{ id }` → `{ ok, code }` (email: IMAP login and SMTP greeting; at most 10 per hour) |
| `inbox.conversations.list` | `inbox.core`, none | list query on the bound type through `ctx.store.list` → rows plus `{ channelKind, state }` for the returned ids only |
| `inbox.conversations.get` | `inbox.core`, none | `{ id }` → row plus thread state; `NOT_FOUND` when the store does not return it |
| `inbox.conversations.setStatus` | `inbox.core`, none | `{ id, expectedVersion, status }` → row (through `ctx.store.update`) |
| `inbox.conversations.assign` | `inbox.core`, none | `{ id, expectedVersion, userId \| null }` → row |
| `inbox.messages.list` | `inbox.core`, none | `{ conversationId, cursor? }` → message rows plus delivery state |
| `inbox.messages.send` | `inbox.core`, none | `{ conversationId, text, commandId }` → message row; `ctx.store.create` with the member's rights, then queued |
| `inbox.messages.retry` | `inbox.core`, none | `{ messageId }` → state; only a `failed` outbound message the caller can read |
| `inbox.test.receive` | `inbox.test`, `customize` | `{ channelId, from, text }` → `{ messageId }`: stages an inbound message on a test channel (how a tenant tries the inbox without a provider) |

A procedure without a grant still needs the record rights: reading, creating and updating go
through the caller's `ctx.store`, so a member who may not read a conversation gets `NOT_FOUND`
and one who may not create messages gets `FORBIDDEN`.

Later procedures: TINB2 `inbox.whatsapp.templates.list`, `.sync`, `inbox.widget.rotateKey`;
TINB3 `inbox.ai.settings.get`, `.set`, `inbox.conversations.takeOver`, `.release`,
`inbox.messages.approveDraft`, `.discardDraft`; TINB4 `inbox.settings.bindLeads`,
`inbox.leads.settings.get`, `.set`, `inbox.leads.assessment.get`, `inbox.leads.assessNow`.

Routes (`packages/server/src/routes/inbox-hooks.ts`, one line in `routes/index.ts`):
`POST /api/inbox/hooks/test` (TINB), `GET` and `POST /api/inbox/hooks/meta` (TINB2, WhatsApp,
Messenger and Instagram share Meta's app webhook), `POST /api/inbox/widget/session`,
`POST /api/inbox/widget/messages`, `GET /api/inbox/widget/messages` (TINB2). Open to the internet
on the app host; answers `413`, `401`, `204`, `200` for Meta's challenge.

Jobs (each with its isolation case): `inbox.ingest` (event, queue `interactive`), `inbox.send`
(event, `interactive`), `inbox.email.poll` (schedule 60 s, `automation`), `inbox.sweep`
(schedule 300 s, `automation`), `inbox.routes.reconcile` (schedule daily, `automation`); TINB2
`inbox.media.fetch`, `inbox.whatsapp.templates.sync`; TINB3 `inbox.reply`; TINB4
`inbox.leads.assess`. Events (outbox topics): `inbox.message.staged`, `inbox.message.queued`,
`inbox.message.stored` (the trigger of `inbox.reply` and `inbox.leads.assess`).

Notification kinds: `inbox.message.received` (the assignee, once per conversation per hour),
`inbox.channel.error` (the tenant's administrators) in TINB; `inbox.handoff` in TINB3.

Catalog: namespace `inbox` (`packages/server/src/inbox/locales/en.json`): channel kind names,
error codes, notification texts, the opt-out answers and the widget's greeting (TINB2, TINB3).
The model's prompts are instructions in English, not catalog text (part 13's rule).

### 6. Isolation, sign-in and permissions

What changes: new tenant tables, a platform table read by an open route, a system record store
used by jobs, credentials of mail servers, webhooks from the internet. Attack cases for K1
(`packages/server/test/isolation/inbox.test.ts` and `isolation-jobs/inbox.ts`):

1. A webhook naming tenant A's account id lands only in tenant A, whatever host it is sent to.
2. A webhook signed with tenant B's test-channel secret for tenant A's account id: `401`, nothing
   staged.
3. Tenant B cannot claim tenant A's route (`ROUTE_TAKEN`) nor release it.
4. `inbox.ingest`, `inbox.send`, `inbox.email.poll`, `inbox.sweep`, `inbox.routes.reconcile` run
   for tenant A touch no row and no record of B or C (the job isolation rule).
5. `inbox.messages.list` with a conversation id of tenant B: `NOT_FOUND`; with an id of a
   conversation of A that the member may not read: `NOT_FOUND`; delivery state never returned
   for an id the store did not return.
6. A mail server host that resolves to a private address, a platform host or an IP literal is
   refused before any connection.
7. No procedure returns a secret, and the audit rows of channel changes hold none.
8. A member without the update right on conversations cannot set status or assignee.
TINB2 adds: Meta signature missing or wrong, the challenge with a wrong verify token, a widget
token of tenant A used against tenant B's key, a widget token from another origin, an expired
or revoked widget session. TINB3 adds: the model's tools read only the conversation they were
given; a prompt in a customer message never reaches a tool outside it. TINB4 adds: the lead is
written only into the bound type of the same tenant; hidden fields are not given to the model.

Permission matrix: `packages/permissions/test/matrix/part-36.test.ts` (conversation and message
types under three roles of the CRM template, both storage settings), counted by K2.

The independent reviewer (Opus at high, an agent that did not see the work; the Fable pass is
owed, `autobuild/FABLE_OWED.md`) examines: the route lookup and the claim functions, the order
"verify, then write" in every route, the HMAC comparison (constant time, timestamp window), the
use of the system store (only in `inbox/records.ts`, only for the bound types), the socket check,
and the re-check of ids before operational state is returned.

### 7. Frozen contract clauses changed

`docs/contracts/permissions.md` §6.1: the list of files that may import `@erp/records/system`
gains `packages/server/src/inbox/records.ts` (jobs write records as the system, as
`usage-sweep.ts` does). If `packages/db/test/contract/platform-api.test.ts` lists the
platform functions exhaustively, the four `inbox_route_*` functions are added there. Each change
gets its record line in `docs/DECISIONS.md` (`docs/HOWTO.md`, "How to change a frozen
contract") and its independent review.

### 8. What people notice; stand-ins

Nothing until a tenant gets `inbox.core` and binds the types. Then: an administrator adds a
mailbox or a test channel through the API, conversations appear as records (list pages and
forms of the generic record screens work on them at once), members answer through
`inbox.messages.send`. No new screen (section 9).

Stand-ins: the fake IMAP and SMTP servers (`imapkit`, `smtp-server`, dev only) and the fake
mailbox and transport ports; the source's recorded Meta and WhatsApp fixtures with a fake Graph
(TINB2); the scripted model (TINB3, TINB4). `docs/HUMAN_TODO.md` lines (written by the step that
needs them): a Meta app with WhatsApp, Messenger and Instagram products and App Review, its
`META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_APP_ID` and the live check
`pnpm test:live packages/server/test/live/inbox-meta.live.test.ts` (TINB2); an IMAP and SMTP test
mailbox and `pnpm test:live packages/server/test/live/inbox-email.live.test.ts` (TINB); the AI
key exists already (`docs/ACCOUNTS.md` is checked first; Anthropic is the platform's model
account).

### 9. Screens for later

Every screen goes to `autobuild/UI_DEFERRED.md` (rule 16). The rows are in each track's spec,
section "Screens for later", and in `autobuild/designs/tinb.md`.

### 10. Tests and measurements

Suites: `packages/server/test/inbox/**` (unit and API level, ports of the source's tests),
`packages/server/test/isolation/inbox.test.ts`, `isolation-jobs/inbox.ts`,
`packages/permissions/test/matrix/part-36.test.ts`, `packages/egress/test/socket.test.ts`.
No browser test (the browser suite is at 96 % of its limit). KPIs: K1, K2, K4 at target; K3, K5,
K6, K7 not worse; the inbox KPIs of each spec (`pnpm test packages/server/test/inbox/kpi.test.ts`).

### 11. Interfaces other parts rely on

- `inboxRecords(tenantId)`: `{ store, bindings }` (system store and the bound ids), in
  `packages/server/src/inbox/records.ts`.
- `stageInbound(db, channel, message: NormalizedInbound)`: stages one inbound message and its
  `inbox.message.staged` event; every channel adapter calls it.
- `queueOutbound(db, actor, { conversationId, author, text, draft? })`: creates the outbound
  message record and queues `inbox.send`; TINB3's reply job and members' sends call it.
- `ChannelAdapter` (`packages/server/src/inbox/channels/contract.ts`): `{ kind, capabilities,
  verify?(req, ctx), parse?(req), send(channel, parts, idempotencyKey) }`; TINB2 registers
  `whatsapp`, `messenger`, `instagram`, `widget`.
- The event `inbox.message.stored { conversationId, messageId, direction, author }`.
- Assumed about T13C: `askModel` keeps its signature; `AI_TASKS` gains `inbox.reply` and
  `inbox.leads` when both are merged (whichever merges second adds the lines).

### 12. Corrections

- `autobuild/tracks.json`: TCH keeps its part number and its "last" place; its scope loses the
  inbox, the channels named above, the AI reply, handoff and lead qualification (what stays is in
  `autobuild/designs/tinb.md`). New tracks TINB, TINB2, TINB3, TINB4 at priority 2 with the needs
  and sizes of section 2.
- `docs/plan/ROADMAP.md` line 643 says part 36 is built last; the owner's decision of 10 December
  2026 moves the inbox forward. The chain session updates the line.

### 13. Lead-centred inbox (owner, 10 December 2026, later the same day)

Source: `docs/DECISIONS.md`, line "OWNER (10 December 2026, in the chain session): the inbox page
shows leads, not conversations". This section changes sections 3 to 11 where it says so; where it
is silent they hold.

**L1. The lead is the person; every conversation belongs to one lead.** The record type `lead`
moves from TINB4 to TINB: TINB adds `templates/crm/objects/lead.json` (type id
`0190f200-0000-7000-8000-000000036003`, fields `...0363NN`) with the fields the inbox needs, and
`inbox_conversation` gets the required reference `lead` (`...036111`, indexed, `onDelete: block`).
TINB4 adds the qualification fields to the same type. The binding (D2) includes the lead type and
its field keys:

| Key on `lead` | Type | Use |
| --- | --- | --- |
| `name` | text, required, label | the person's name as best known |
| `email` | email | the first email address seen |
| `phone` | phone | the first phone number seen (E.164) |
| `channels` | multiChoice (`email`, `whatsapp`, `messenger`, `instagram`, `widget`, `test`) | every platform the person used (the icons) |
| `last_message_at` | dateTime, indexed | the order of the inbox list |
| `last_message_preview` | text | the latest message, at most 200 characters |
| `last_channel` | choice (the kinds) | the platform of the latest message |
| `assignee` | user, indexed | who handles the person |

**L2. Identities resolve to a lead.** `tenant.inbox_identities` gains `lead_id uuid` (the lead
record's id) and `lead_type_id uuid`, and a new table `tenant.inbox_identity_keys (tenant_id,
kind text, value text, identity_id uuid, lead_id uuid, primary key (tenant_id, kind, value,
identity_id))` with `kind in ('email', 'phone')` holds the normalized keys (lower-case address;
E.164 by `libphonenumber-js`, MIT) of each identity, indexed on `(tenant_id, kind, value)`. When
the ingest meets a new identity it looks its keys up: one lead found → that lead; none → a new
lead record (through the system store, ids first as D3); several leads → the most recently active
one, and a merge suggestion is recorded for TINB4 (`tenant.inbox_merge_suggestions`, TINB4). Keys
come from what the channel itself proves: the email channel's sender address, WhatsApp's phone
number, a widget visitor's address once given; never from free text (TINB4 adds facts found in the
conversation, as suggestions or after the rules of L5). Resolution and lead creation run in
`inbox/leads-resolve.ts` (TINB), so every channel adapter of TINB2 uses it unchanged.

**L3. The lead's inbox state.** `tenant.inbox_lead_state (tenant_id, lead_id, type_id,
unread_count int, last_inbound_at, last_message_at, last_read_at, last_read_by uuid, updated_at,
primary key (tenant_id, lead_id))`, index `(tenant_id, last_message_at desc)`. The ingest raises
`unread_count` and updates the lead record's `channels`, `last_message_at`,
`last_message_preview`, `last_channel`; a member's send and `inbox.leads.markRead` set it to 0.
Unread is per lead, not per member (a shared inbox; per-member unread is later work).

**L4. Procedures (TINB).**

| Procedure | Feature, grant | Input → output |
| --- | --- | --- |
| `inbox.leads.list` | `inbox.core`, none | `{ filter?: { channel?, assignee?, unreadOnly? }, cursor?, limit? (≤ 50) }` → lead rows through `ctx.store.list` on the bound lead type, sorted by `last_message_at` desc, each with `channels`, `last_message_preview`, `last_channel` (record fields the caller may read) and `unreadCount`, `lastInboundAt` from `inbox_lead_state` for the returned ids only |
| `inbox.leads.timeline` | `inbox.core`, none | `{ leadId, cursor?, limit? (≤ 100) }` → `NOT_FOUND` unless `ctx.store.get(leadType, leadId)` answers; the lead's conversations through `ctx.store.list` (filter `lead = leadId`), their messages through `ctx.store.list` on the message type (filter `conversation in [...]`, at most 200 conversation ids, sorted by `sent_at` desc, keyset on `(sent_at, id)`), each item `{ message row, conversationId, channel, deliveryState }`; conversations the caller cannot read are left out without a sign |
| `inbox.leads.markRead` | `inbox.core`, none | `{ leadId }` → `{}`; needs read on the lead |
| `inbox.messages.send` | (changed) | `{ leadId, conversationId?, channel?, text, commandId }`: without `conversationId` the reply goes to the conversation of the lead's latest inbound message, or of `channel` if given; `inbox_no_channel` when the lead has none on that channel |

`inbox.conversations.list` and `.get` stay (the generic record screens and the API use them).
The messages list per conversation stays.

**L5. TINB4 matches and merges.** `inbox.leads.merge({ keepId, mergeId })` moves the merged
lead's identities, keys and conversations to the kept lead, fills its empty fields, sums the
state, and marks the merged lead with status `merged` and a reference `merged_into` (never
deleted, so links and history stay). Suggestions come from L2 (several leads found) and from facts
in the conversation (an email or phone the customer wrote that is the key of another lead). A
suggestion merges by itself only when the key was proven by a channel on both sides (L2); any
other suggestion waits for a member (`inbox.leads.suggestions.list`, `.accept`, `.dismiss`). The
qualification of TINB4 reads the whole lead history across conversations (L4's timeline, at most
the last 200 messages).

**L6. TINB2 and TINB3.** Every TINB2 channel calls `resolveLead` with the keys it proves (WhatsApp:
the phone; Messenger and Instagram: none, a new lead unless the identity is known; widget: the
email or phone the visitor gives in the widget's start form). TINB3's reply turn takes as
context the lead (name, channels) and the last 30 messages of the lead across all its
conversations, marked by channel, while it answers in the conversation of the inbound message
and only through its channel.

**L7. What changes elsewhere in this design.** Section 4.2: `lead.json` is TINB's. Section 4.3:
TINB4's `tenant.inbox_lead_links` is replaced by `tenant.inbox_lead_assessments (tenant_id,
lead_id, type_id, assessed_seq, assessment_hash, written_values jsonb, updated_at, primary key
(tenant_id, lead_id))` and `tenant.inbox_merge_suggestions (tenant_id, id, lead_id, other_lead_id,
reason text, key_kind text, state text, created_at, decided_by, decided_at)`. Section 5: the
procedures above. Section 6 adds: a timeline never returns a message of a conversation the caller
cannot read, nor of another lead; a merge needs the update right on both leads; resolution never
attaches an identity to a lead of another tenant. Section 9 (screens): the inbox page lists leads
with platform icons; opening one shows its cross-channel timeline (rows in each spec).
Tables of TINB: `3606_inbox_leads.sql` (the two columns on identities, `inbox_identity_keys`,
`inbox_lead_state`).

## Proposal: the inbox checks an email's signature itself (31 December 2026; not built, not planned)

Written for the tracks of this part. Nobody builds it before the go-live lists are done.

**Why.** Whether an email's sender is proven (`packages/server/src/inbox/email/sender-proof.ts`) is
taken from what the mailbox's provider says about the message. So it hangs on each provider's own
habits: Microsoft's are not believed at all, a mailbox at any other host proves nobody, and what is
believed has to be watched for changes. A signature that we check ourselves means the same in every
mailbox, however the message came into it.

**What is checked.** The DKIM signatures (RFC 6376, RFC 8463) over the raw bytes the poll already
reads: the body hash, the signed headers, and the signature against the public key in the DNS of the
signing domain. The sender is proven when one valid signature
- names the domain of the From, exactly or, where the domain's DMARC record allows it (its default),
  the same registrable domain (without a DMARC record only exactly);
- covers `From`, `To`, `Subject`, `Date` and `Message-ID`, and of `Reply-To`, `Cc`, `MIME-Version`,
  `Content-Type` and `Content-Transfer-Encoding` those the message has, each occurring only once;
- covers the whole body (a signature with `l=` counts as none);
- was made for this mailbox: its own address, or an alias known to us, stands in `To` or `Cc`;
- has not expired (`x=`), uses RSA of at least 1,024 bits or Ed25519, and no SHA-1; and its key
  is not marked as a test (`t=y`), and asks for no exact domain that `i=` does not keep (`t=s`).

The rules on From and Reply-To of today stay. SPF is left out: it speaks of the sending server, which
the inbox does not see.

**With what.** `mailauth` (MIT; 8.2.5 on 31 December 2026) checks DKIM, DMARC and more, and takes the
DNS resolver as an option; its ten dependencies come along and need the licence check. The other way
is code of our own with `node:crypto`: about 300 lines for the two canonical forms, the tag lists and
the key record, plus the public test messages of the RFCs. Recommended: `mailauth`, only its DKIM and
DMARC parts, behind one function of ours, unless its dependencies fail the check. `mailparser` stays
the reader of the message.

**DNS.** At most 5 signatures a message and 8 lookups, 2 s each and 5 s together. Names come only from
the signature's `d=` and `s=`, and `_dmarc.` under the From's domain and its registrable one, each
checked as a host name first. Answers are kept in memory for their own lifetime, at most an hour. A
lookup that fails leaves the message not proven and never holds up the poll; it is not asked again
later, because a key may have been changed since. A message that lies in the mailbox for weeks before
it is read can lose its proof that way.

**What stays unproven.** Mail of a domain that does not sign, or signs too few headers; mail that a
list or a forwarder changed; a blind copy; a message signed only by the mail service in its own name.
A signature proves the domain, not the person in it, and not the day: a signed message can be sent
again, so a tool that acts on one still needs the message to be new (the signed `Message-ID` seen
once, the signed `Date` within some days). A person at the same company who may write under a
colleague's address passes, as today.

**Size and proof.** One step for the check and one for the switch from the provider's word to ours,
behind a feature key that starts off, with both answers compared on real mail first. Tests: the RFCs'
messages, each rule above broken one at a time, and a resolver that is slow, wrong or silent.
