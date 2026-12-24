# Design of part 9: connected to other systems (F6, the rest of F8, F15)

Part 9 of `docs/plan/BUILD_ORDER.md`: work groups F6 (public API and webhooks), the rest of F8
(the visual query builder, saved views, data sources, scheduled imports) and F15 (email from
the tenant's own domain) of `docs/plan/ROADMAP.md`. Decision records: 003 (API, keys,
webhooks), 020 (email), 022 (query builder), 010 (data sources and integrations), 012 (whose
rights), 014 (step-up), 016 (jobs), 018 and 025 (the gate), 019 (metering). Requirement ids
`Q9.<n>`. Migration block `0900` to `0999`.

| Track | Holds | Needs | Steps | Migrations | Spec |
| --- | --- | --- | ---: | --- | --- |
| T09D | API reference and versioning: the `publicApi` mark, the generated OpenAPI document, the 365-day check of the public procedures, the reference page | none | 6 | none | `autobuild/archive/T09D/SPEC.md` |
| T09C | Email from the tenant's domain (F15): sending domains, senders, the message log, suppression, the fallback sender, delivery events, staff view | none | 15 | platform `0910`; tenant `0911` | `autobuild/archive/T09C/SPEC.md` |
| T09A | API keys and the public API (F6): keys bound to a role, `/api/v1`, metering, the hourly use summary | T02A, T05, T06C, T08C, T09D | 13 | tenant `0900`; platform `0901` | `autobuild/archive/T09A/SPEC.md` |
| T09E | Outgoing webhooks (F6): endpoints bound to a role, signed deliveries through the gate, retries, delivery log | T02A, T05, T06C, T08A, T08C | 11 | tenant `0930` | `autobuild/archive/T09E/SPEC.md` |
| T09B | Saved views and the visual query builder (F8) | T04 | 9 | none | `autobuild/archive/T09B/SPEC.md` |
| T09F | Outside data: connector data sources and scheduled imports (F8) | T02A, T04, T06C, T08A, T08B | 14 | tenant `0950` to `0952` | `autobuild/archive/T09F/SPEC.md` |

Requirement ids per track: T09D `Q9.1` to `Q9.9`, T09A `Q9.10` to `Q9.29`, T09E `Q9.30` to
`Q9.44`, T09C `Q9.50` to `Q9.74`, T09B `Q9.80` to `Q9.89`, T09F `Q9.90` to `Q9.109`.
Repair numbers: T09A `0902` to `0909`, T09C `0912` to `0929`, T09E `0931` to `0949`, T09F `0953`
to `0969`. No online step in this part.

Words used below. An *API key* is a secret a tenant administrator creates so that another
program can call the platform; it acts as one *role* of the tenant. A *public procedure* is a
procedure of the API contract that API keys may call. A *webhook* is a call the platform makes
to a tenant's program when something happens; an *endpoint* is the address it calls; a
*delivery* is one such call with its retries. A *sending domain* is a domain the tenant owns
and from which the platform sends its email once the domain's DNS records are verified. The
*fallback sender* is the platform's own address used when the tenant has no verified domain. A
*suppressed* address is one the platform will not mail again for that tenant, because mail to
it bounced or its owner complained. A *view* is a saved query over one record type (type,
filter, sort, columns, grouping). A *data source* is a saved definition of rows that come from
an outside system through a connector. A *scheduled import* fetches rows from an outside system
on a schedule and writes them as records.

## 1. What this part delivers, and what stays out

Delivered. Tenants on plans that hold the feature get API keys, each acting as one role, and
call the record procedures at `https://<tenant host>/api/v1/<group>/<name>` with plain JSON,
documented by an OpenAPI document generated from the typed contract; every call is rate
limited, metered against a monthly allowance, and summarised once an hour per key in the
tenant's audit log. They register webhook endpoints that receive signed record events, built
under the endpoint's role at the moment of delivery, retried for 24 hours, logged, and paused
after repeated failure. Every email the platform sends on a tenant's behalf is logged, goes out
from the tenant's own verified domain or from the fixed fallback sender, respects the tenant's
suppression list, the trial rule (no mail to outsiders) and a daily limit, and is paused for that
tenant alone when its bounce or complaint rate is too high. Administrators build saved views
with a visual query builder and use them in list, board, chart and figure blocks; they define
data sources that read rows from an outside system through a connection, shown by a new table
block; and they schedule imports that write outside rows as records on a schedule. Staff see
sending domains and paused tenants, and the usage meters of keys, deliveries and data sources.

Out of this part, each with its owner: staff scripts and their 60-second tokens (F18, T19, which
registers a credential kind with T09A, section 10); a script data source (T19, through T09F's
kind registry); incoming webhooks that start workflows (T08E); bulk import and export
endpoints for millions of rows (decision 003 "When to revisit"); OAuth connectors; marketing
email and reading incoming email (v2); open and click tracking (not wanted: it adds tracking
pixels to business mail); a word-for-word archive of sent mail (decision 020); views as a source
of the public API; pre-computed totals for views (S9, TS9); a separate API host such as
`api.<domain>` (comes with the edge routing of S7).

## 2. Design decisions

Each entry: the fork, the choice, the reason, the rejected option.

### Tracks

**2.1 Six tracks, two of them start today.** The pieces of part 9 touch different files and
need different earlier tracks. Email from the tenant's domain (T09C) needs nothing that is not
merged: it changes the email adapter, adds its own tables and pages, and uses the
every-minute sweep of `packages/server/src/cron.ts` for its daily work, which part 2 keeps
("daily work in the `jobs` list of `cron.ts` keeps working", part-02 section 10). The API
reference (T09D) is a contract mark, a generator, a check and a page; it needs nothing either.
API keys (T09A) and webhooks (T09E) both act as a role, so both need T08C's
`buildServicePolicy` and `coverIssues`; they share no file beyond single-line registries, so
they run side by side. Views (T09B) are a configuration kind and need only T04. Data sources and
scheduled imports (T09F) both read rows from a connector, so they share one helper and stay one
track. Rejected: the two tracks of `autobuild/tracks.json` (T09A would wait for T08C before
a line of email is written, and run about 40 steps in a row); a track per work group (F6 would
still hold keys and webhooks, which wait on different tracks).

**2.2 What each track needs, and why.** T09A: T02A (the hourly summary is a T02A schedule),
T05 (`assertFreshSignIn`: decision 014 asks a fresh sign-in for managing API keys), T06C
(`chargeRate` with the `key` subject, `defineQuota`, `checkQuota`, part-06 10.1), T08C
(`buildServicePolicy`, `coverIssues`), T09D (the `publicApi` mark that decides what `/api/v1`
serves). T09E: T02A (jobs), T05 (fresh sign-in: an endpoint is a channel that sends data out,
like a key), T06C (the deliveries quota), T08A (the gate, `sealSecrets`), T08C (the role's
policy and the cover check). T09B: T04 (format 2, the kind table of `builder.draftApply`, the
builder). T09F: T02A (jobs), T04 (the configuration kind), T06C (the import machinery of
`records.import`, the data source quota), T08A (connections, `callConnector`), T08B
(`nextRunAt` and the schedule shape). T01A is needed by T05 and T06C and is not listed again.

### Public API (T09D, T09A)

**2.3 Plain JSON at `/api/v1`, from the same contract.** The apps keep `/api/rpc` (the oRPC
wire format, with its `{ json, meta }` envelope). Programs call `/api/v1/<group>/<name>` with
`POST` and a plain JSON body, served by oRPC's OpenAPI handler (`@orpc/openapi`, same release
as the pinned `@orpc/server` 1.17.3, MIT) over the same router and the same procedures. The
OpenAPI document is generated from the contract with `@orpc/openapi`'s generator and the Zod 4
converter of `@orpc/zod` (same release). Reason: decision 003 wants one surface and a
language-neutral, documented API; the oRPC envelope is awkward for other languages; the OpenAPI
handler is the library's own way to serve the same contract. These package names and entry
points are written from memory: T09DS02 checks the oRPC documentation if it can be reached and
otherwise keeps them and adds the line of section 8. Rejected: documenting the RPC wire format
(every client would hand-write the envelope); hand-written REST routes per record type (two
surfaces).

**2.4 Only marked procedures are public.** `ProcedureMeta` gains `publicApi?: true`. The first
public procedures are `records.list`, `records.get`, `records.totals`, `records.labels`,
`records.create`, `records.update`, `records.remove` and `records.search` (T09D), and
`publicApi.self`, `publicApi.schema` (T09A). A public procedure has scope `tenant`, no
`grant` and no `lockExempt` (check `public-api`). `/api/v1` serves a router built from the
public procedures only, so a non-public procedure cannot be reached there even if the stage had
a bug. Reason: an API key should reach business data, not the builder, members, billing or the
keys themselves. Rejected: every procedure public (a stolen key could publish configuration or
invite members).

**2.5 Routes are fixed in the document.** Each public procedure is served at
`POST /api/v1/<group>/<name>` (for `records.list`: `/api/v1/records/list`). T09DS02 confirms
that this is the generator's default for a procedure without `.route()`; if it is not, the step
sets `.route({ method: 'POST', path: '/<group>/<name>' })` on each public procedure in its
contract file. The document is committed at `packages/api-contract/openapi/v1.json` and served
at `GET /api/v1/openapi.json`; a check fails when the committed file differs from what the
generator writes. Reason: a published path is a promise (decision 003) and must not change with
a library default.

**2.6 Public procedures are kept for 365 days.** `pnpm contract:export` also writes
`contracts/<date>-<buildId>-public.json` (the public procedures only). `pnpm check:contract`
compares each `-public` export of the last 365 days with today's public procedures with the
existing rules, and also fails when a procedure lost `publicApi`. The other exports keep their
30 days. Reason: decision 003's versioning (additive inside `v1`, a breaking change only as
`/v2` with twelve months' notice); the existing check already knows what breaking means.
Rejected: a separate checker (two definitions of "breaking").

**2.7 Only an API key opens `/api/v1`; only a session opens `/api/rpc`.** A request to `/api/v1`
must carry `Authorization: Bearer <key>`; the session cookie is never read there. A key sent to
`/api/rpc` is ignored (no session, so `401`). Reason: no cookie means no forged cross-site
request on `/api/v1`; one credential per surface makes each easy to test. The browser apps
keep using `/api/rpc`. Rejected: both credentials on both surfaces (the forged-request
defence would have to know which one authenticated).

**2.8 The key names its tenant, and the host must agree.** A key is
`erpk1_<tenant id, 32 hex>_<key id, 32 hex>_<secret, 43 base64url characters of 32 random
bytes>`. The tenant comes from the host as for every request (subdomain or custom domain;
`app.<domain>` answers `404`); a key whose tenant part differs from the host's tenant is `401`
before any database read. The key row is read by `(tenant_id, id)` inside that tenant; stored is
`secret_hash`, the lower-case hex SHA-256 of the secret part, compared in constant time. Reason:
decision 003 ("the key's prefix encodes the tenant, not the cell", "the tenant is named three
times and all must agree"); a 256-bit random secret needs no slow hash. The prefix `erpk1_`
lets secret scanners recognise a leaked key. Rejected: a separate API host where the key alone
names the tenant (one more way to name a tenant; it comes with S7's edge); bcrypt or argon2 (a
slow hash per request protects nothing for a random secret).

**2.9 A key acts as its role, as a service.** The key's access is
`buildServicePolicy([role])` (T08C, part-08 2.27) over the published configuration: the role's
rules with every condition on `user.id` false, so "own records" match nothing. The record store
is built with that policy and the actor `{ userId: null, staffId: null, requestId:
'apikey:<key id>:<new id>' }`, so the audit row of every change names the key through its
request id. Records a key creates have no owner. A key whose role no longer exists answers
`403`. Grants are not held by a key (no public procedure needs one). Reason: decision 012 ("an
API key is bound to a role") and the same service rule part 8 uses for workflows. Rejected: a
key acting as the person who created it (the key would change rights when that person's roles
change, and stop when they leave).

**2.10 Creating a key needs the right to give that role.** `apiKeys.create` needs grant
`manageMembers` (the grant that assigns roles to people), a fresh sign-in
(`assertFreshSignIn(ctx.session, 900)`, T05) and an empty `coverIssues({ policy: ctx.policy,
grants: ctx.config.grants }, role)` (T08C): the creator holds everything the role gives.
Revoking needs `manageMembers` only. Widening a role that keys use later is a role edit like any
other: a key is a holder of the role, as a member is. Reason: decision 012's delegation rule;
decision 014's step-up. Rejected: a cover check at every publish for roles used by keys (a key
is not more powerful than a member holding the same role).

**2.11 The key is read on every request.** One primary-key read in the tenant per request; no
cache. A revoked key stops at once. Reason: revocation is the reaction to a leaked key;
measured cost is one indexed read (KC9 measures it). Rejected: a 30-second cache (a leaked key
would keep working half a minute in every process).

**2.12 Limits, metering and the hourly summary.** Each key request calls T06C's
`chargeRate(c, { tenantId, limits, subject: { kind: 'key', id } })` (limit `rate.key`) and
`checkQuota(..., 'api.calls_month', 1)` (metric `api_key_calls`, default 100,000 a month), adds
`api_key_calls` to the request's usage, and adds one call (and one error when the answer is
`500` or above) to `platform.api_key_hours` for the key and the hour, with up to five distinct
caller addresses. Requests of the apps stay unlimited by plan (`docs/REQUIREMENTS.md` section
9). The job `apiKeys.audit` writes, once an hour, one audit row per key and finished hour
(`api_key.usage`, detail `{ hour, calls, errors, addresses }`) and moves the key's
`audited_until`. Reason: decision 003 and 025 ("one line per key per hour"). Per-hour counts
live in the platform database because a tenant write needs `commitChange`, which would write an
audit row per call. Rejected: an audit row per call (decision 025 refuses it); counting in the
process (serverless functions end without a flush).

**2.13 What a key can learn about the schema.** `publicApi.schema` returns the record types and
fields the key's role may see, in the shape of `ResolvedConfig.recordTypes`
(configuration.md §5.8), built by a pure function from the effective configuration and the
service policy. `publicApi.self` returns the key's name, role and tenant. Reason: decision 003
("a per-tenant, generated API reference that lists that tenant's own record types"). Rejected:
making `config.resolved` public (it carries pages and navigation, which mean nothing to a
program).

**2.14 Credentials are a small registry.** The `/api/v1` stage asks
`apiCredentialKinds()` for the kind whose prefix the bearer value starts with; T09A registers
`erpk1_` (API keys). T19 registers its 60-second script token (decision 018) with
`defineApiCredentialKind` and needs no change to the stage. Reason: part 19 must be able to
build on this without reopening the request path.

**2.15 No "API call" workflow trigger.** Part 8 left "the API call trigger" to F6. Programs start
workflows through T08E's incoming-call trigger (a signed call per endpoint), which already
exists, and `workflows.start` stays a person's button action, not public. Reason:
`workflows.start` needs a person for workflows that run as the triggering user; a key has none.
Rejected: making `workflows.start` public (half of the workflows could not run from it).

### Webhooks (T09E)

**2.16 Deliveries come from the outbox, through jobs.** The job `webhooks.fanout` subscribes to
`record.*` (and to every topic a later track adds with `defineWebhookEvent`). For each active
endpoint of the tenant whose event list and record types match, it inserts one
`webhook_deliveries` row (unique per endpoint and event) and queues `webhooks.deliver`, in one
`ctx.commit`. A save gains no statement. Reason: decision 003 ("events come from the
transactional outbox, so none is lost and none is sent for a change that was rolled back"); one
job per delivery keeps a slow endpoint from delaying others.

**2.17 The payload is built at delivery, as the endpoint's role.** `webhooks.deliver` reads the
record through a store built from `buildServicePolicy([endpoint role])`: hidden fields are
absent, and a record the role cannot read gives no delivery (`skipped`, code `not_visible`).
The body is `{ id: <event id>, type, createdAt, data }`, where `data` for a record event is
`{ typeId, typeKey, id, version, record }` and `record` is the `RecordRow` exactly as
`records.get` returns it to that role; a `record.deleted` event carries `{ typeId, typeKey, id }`
only. Values are those at delivery time, not at the event. Reason: decision 003 ("payloads are
built under the subscription's role at the moment of delivery"); the job carries identifiers
only. Rejected: storing the payload with the delivery (a second home of record data, against
`CLAUDE.md`).

**2.18 Signatures follow the Standard Webhooks scheme.** Headers `webhook-id` (the event id),
`webhook-timestamp` (Unix seconds) and `webhook-signature: v1,<base64 of HMAC-SHA256 over
"<id>.<timestamp>.<body>">`; the secret is 32 random bytes shown once as `whsec_<base64>`. After
a rotation the previous secret also signs for 24 hours (two signatures separated by a space).
Reason: receivers have libraries for this scheme; rotation without downtime. The header names
are written from memory: T09ES02 checks the Standard Webhooks specification if it can be
reached and otherwise keeps them and adds the line of section 8. Rejected: our own header
format (every receiver would write its own verifier).

**2.19 Every delivery passes the gate.** `egress().request({ method: 'POST', url, headers, body },
{ hosts: [endpoint.host], timeoutMs: 10_000 })`. An endpoint URL must be `https`, port 443, and
pass `egress().check` when saved. Reason: decision 025 (every tenant-configured outbound call
through one gate); part-08 10.1.

**2.20 Retries are scheduled, not thrown.** A delivery that does not get a `2xx` answer is tried
again after 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours and 15 hours (seven attempts, about
24 hours), each a `webhooks.deliver` job queued with `runAt`; after the last it is `failed`. Only
database errors throw (and are retried by T02A). Ten finally failed deliveries in a row pause the
endpoint (`paused`, reason `failing`), and the tenant's administrators get an email; a `2xx`
resets the count. While an endpoint is paused its new deliveries are stored as `held`;
`webhooks.resume` queues the held deliveries of the last 24 hours and drops older ones as
`expired`. Reason: decision 003 ("retried with increasing delays for 24 hours… paused and the
admin notified"); T02A's own retries stop after an hour.

**2.21 An endpoint is bound to a role, given like a key.** `webhooks.create` needs
`manageMembers`, a fresh sign-in and an empty `coverIssues` for the role, as 2.10. Reason:
decision 012 ("outgoing webhooks: payloads are built as the subscription's role, which is
attached under the delegation rule").

**2.22 Event types are a registry.** `defineWebhookEvent({ topic, feature, labelKey,
payload(ctx) })` in `packages/server/src/webhooks/events.ts`; T09E defines `record.created`,
`record.updated`, `record.deleted` and the test event `webhook.test`. A later track adds an
event (for example `invoice.posted`, part 15) with one file and one line. Reason: part 15 and
later modules need their own events without reopening the fan-out.

### Email from the tenant's domain (T09C)

**2.23 Every send says whose mail it is.** `EmailMessage` becomes a union: platform mail
(`platform: true`: sign-in codes, the owner's billing reminders, staff mail, alerts) or tenant
mail (`tenant: { id, audience, kind, ref?, senderId? }`: invitations, notifications, workflow
emails, invoices). TypeScript then refuses any call of `sendEmail` that does not choose, so a
track that merges later picks one (rule 10 of `autobuild/CHAIN.md`). `tenantId` (part 11's
metering member) stays a separate optional member; the tenant path sets it to `tenant.id`.
Reason: the trial rule, the sender, the log and suppression apply only to tenant mail, and a
silent default would send tenant mail as platform mail or the reverse. Rejected: a separate
`sendTenantEmail` beside `sendEmail` (the callers of parts 2, 7 and 8 would keep calling the old
one); `tenantId` meaning "send as the tenant" (part 11 sets it on platform notices about a
tenant for metering).

**2.24 The log row is written after the send, and the provider deduplicates.** The tenant path
reads (existing row by idempotency key, suppression, sender, today's count) in one read, sends
with the idempotency key (`Idempotency-Key` header of the provider) and no transaction open,
then writes the `email_messages` row with its outcome in one `commitChange` (action
`email.send`, event `email.status`). A second call with the same key finds the row and does not
send again; a crash between the send and the row makes the retry send again with the same key,
which the provider answers with the same message. Messages that are not sent (held, suppressed,
limited, paused, invalid) get their row too. Reason: decision 020's trail per message, at one
transaction per email instead of two. That the provider deduplicates by this header is written
from memory: T09CS03 checks the provider's documentation and otherwise keeps it and adds the
line of section 8. Rejected: a `queued` row before the send (a second `commitChange` per
email: a second audit row and outbox row for every message).

**2.25 The sender.** Tenant mail goes from, in order: the sender named by `tenant.senderId` if its
domain is verified; the tenant's default sender on a verified domain; the fallback sender
`"<tenant name> via <PLATFORM_NAME>" <<subdomain>@<FALLBACK_EMAIL_DOMAIN>>`, or, while
`FALLBACK_EMAIL_DOMAIN` is unset, the address of `EMAIL_FROM` with that same name. The reply
address is the message's `replyTo`, else the sender's, else the tenant's reply address setting.
The tenant name in the fallback is cleaned (no quotes, angle brackets, line breaks; at most 60
characters). Reason: decision 020 ("sender names have a fixed form" on the fallback; the
tenant chooses names on its own domain). Rejected: a free sender name on the fallback (a
tenant could pose as someone else).

**2.26 Sending domains live in the platform database.** `platform.email_domains` holds each
domain once, with its tenant, so one domain belongs to one tenant at a time (like
`platform.tenant_domains`), through `platform_api` functions. Senders, settings, the log and
the suppressions are tenant tables. Reason: global uniqueness of a domain and the staff view
across tenants. Rejected: a tenant table (two tenants could claim one domain; staff would read
every tenant to list domains).

**2.27 The provider's own DNS records.** A domain is registered with the provider
(`EmailProvider.createDomain`, region `EMAIL_REGION`, default `eu-west-1`), which returns the
records the tenant must create (DKIM, the return path for SPF, an MX for bounces). The page
shows them; the platform checks DMARC itself (`_dmarc.<domain>` TXT) and advises, never asking
to weaken an existing policy. Reason: decision 020's own fallback ("if points 1, 2 or 4 fail,
the fallback is the provider's standard records"): the arrangement with aliases to
platform-owned names is unproven with Resend, and Resend publishes its own records. The proof of
decision 020 stays a live check for the owner (section 8). Rejected: building the alias
arrangement now (it cannot be proven without a real domain and account).

**2.28 Verification is checked, not assumed.** "Check now" asks the provider to verify and reads
the status. The every-minute sweep (`cron.ts`, job `email-daily`, per tenant) re-checks pending
domains every hour for 7 days (then `failed`) and verified domains once a day. A verified domain
that fails a re-check becomes `failed`, mail falls back to the fallback sender at once, and the
alert address of the email settings gets an email (without one, the warning shows on the Email
page only). Reason: decision 020 ("records are re-checked daily; if they break,
the tenant silently falls back and the admin is warned"). The test message of decision 020 is the
administrator's "Send test" button, not a step of the switch (the provider's verification already
proves the records). Rejected: a T02A schedule (it would make T09C wait for T02A; the sweep is
sanctioned by part 2 for daily work).

**2.29 The trial rule, the daily limit and the pause.** Tenant mail with `audience: 'external'`
is not sent, and is logged with its reason, when: the tenant's limit `email.external` is 0
(a trial, part-06 10.1: `held`); the address is suppressed (`suppressed`); the tenant sent
`email.perDay` external messages today (UTC; default 2,000: `limited`); the tenant's external
sending is paused (`paused`). Mail to members (`audience: 'member'`) is limited only by
suppression. A held message is not sent later: the platform keeps no text, and a message sent
weeks after it was written would surprise its reader; the administrator sees the held count on
the Email page. A trial tenant cannot add a sending domain (`trial_no_domain`). Reason:
decision 020; part 6's trial limit. Rejected: releasing held messages when the trial converts
(decision 020's wording; it would need the text stored).

**2.30 Delivery events.** The provider calls `POST /api/email/events` on the platform's address
(any host; stage `open`). The request is verified with `EMAIL_WEBHOOK_SECRET` in the provider's
signature scheme (for Resend, the Svix scheme: `svix-id`, `svix-timestamp`, `svix-signature`,
HMAC-SHA256 over `"<id>.<timestamp>.<body>"`, 5 minutes of tolerance; from memory, checked by
T09CS06). The provider's message id is looked up in `platform.email_sends` (written at send
time) to find the tenant and the message; the status moves forward only (`sent`, `delayed`,
`delivered`, `bounced`, `complained`). A bounce or a complaint adds the address's fingerprint to
the tenant's suppressions. Reason: decision 020; the provider id map works for any provider.
Rejected: trusting tags echoed by the provider (not every provider echoes them); polling the
provider.

**2.31 A tenant's reputation is kept apart by pausing that tenant.** After each bounce or
complaint the route counts the tenant's last 7 days of external messages with a final status;
with at least 100, a bounce share above 5 % or a complaint share above 0.1 % pauses the tenant's
external sending (`platform.email_tenant_state`) and emails its alert address, if one is set.
Staff resume it.
Reason: decision 020 ("a tenant whose bounce or complaint rate crosses the threshold is paused
automatically"); Resend has no per-tenant pause, and whether it keeps each domain's reputation
apart is open question E2. Rejected: pausing all mail (members still need their notifications).

**2.32 Suppression by fingerprint.** `email_suppressions.address_hash` is the hex SHA-256 of
`<tenant id>:<lower-cased, trimmed address>`. Reason: decision 020 ("kept per tenant as a
one-way fingerprint, so it still works after the address has been erased"); the tenant id in the
input stops matching fingerprints across tenants.

**2.33 What the log keeps.** `email_messages` keeps the recipient, the sender address used, the
kind, the reference, the status and its time, the provider id, the attachment count and size;
never a subject or a body. Rows older than 90 days are deleted by `email-daily`. Reason:
decision 020 and DATA_MODEL section 8 ("90 days").

### Views and the query builder (T09B)

**2.34 A view is a configuration object of kind `view`.** Format 2 of part 4 gains the kind, as
part 8 adds `workflow`: draft, preview, publish, rollback and templates for free. Body:
`{ name, typeId, filter?, sort?, columns?, groupBy?, thenBy?, measures?, roles? }`, the shapes of
`RecordsQuery` and `TotalsQuery` of `@erp/blocks` with an expression of version 1 as filter.
Editing needs `config.edit.pages`; the feature is `views.core`. Reason: decision 022 ("the result
is a saved-query object: the same structured description that the API's query endpoint accepts
and that views and KPI blocks already use"). Rejected: a table of views outside the
configuration (no draft, no templates).

**2.35 The browser expands a view; the server sees an ordinary query.** `ResolvedConfig` gains
`views?` (present when at least one view is kept). A block that names a view asks the runtime
for `useRecords({ viewId, filter?, limit? })` or `useTotals({ viewId, filter? })`; the runtime
turns it into the `records.list` or `records.totals` query of the view, with the block's own
filter joined by `and`. So a view runs with the permissions of the person viewing it, through the
same store, and the server gains no path. Reason: decision 022 ("a saved query runs with the
permissions of the person viewing it"). Rejected: `records.list({ viewId })` on the server (a
second way to state a query, and the block still needs the view's columns).

**2.36 A view that names a hidden field is not given.** In `resolveConfig`, a view is kept for a
user when `views.core` is on, its `roles` (if any) include a held role, its record type is kept,
and every field it names (filter, sort, columns, grouping, measures) is a live field of that type
that is not hidden from the user. Otherwise it is absent, and a block that names it shows "This
view is not available to you". Reason: the condition of a view must not tell a user what a field
they cannot see contains (decision 012's side-door rules; configuration.md §5.8 drops hidden
fields for the same reason). Rejected: giving the view with the hidden parts removed (a filter
with a part removed is a different filter).

**2.37 Blocks take a view by id.** `list`, `board`, `chart` and `figure` gain the optional setting
`viewId`; with it, the block's type, filter, sort and columns (list) or grouping and measures
(chart, figure) come from the view, and its own `filter` narrows it. Each of the four raises its
settings `version` by one with an identity `migrate`, so an older client shows its "update
required" placeholder rather than ignoring the view. The settings form offers views through a new
widget `x-widget: 'view'`. Reason: decision 022 ("saved views used as data sources by any block").

**2.38 The query builder is a form, not a canvas.** Record type; columns (ordered); filter rows
`field, operator, operand` joined by "all" or "any" (operators of records.md §4: `eq`, `ne`,
`lt`, `lte`, `gt`, `gte`, `contains`, `startsWith`, `in`, `empty`, `not empty`); operands: a
value, a page parameter, the current user, today; sort; grouping with up to two levels and
measures. It shows each field's `indexed` flag and a live preview through the builder's preview.
Reason: every filter it writes is a plain expression of version 1, which records.md already
validates; a form works with a keyboard and a screen reader. Rejected: nested condition groups
(one level of "all" or "any" covers the requests seen; an expression with nesting stays editable
as JSON in the advanced panel the builder already has for expressions).

### Data sources and scheduled imports (T09F)

**2.39 A data source is a configuration object of kind `data_source`.** Body:
`{ name, kind: 'connector', connectionKey, operation, input, params, rows, columns, cacheSeconds,
roles? }`. It names its connection by `key`, not by id, so a template can ship a data source and
each tenant creates a connection with that key. Editing needs `config.edit.workflows`, the grant
that manages connections (part-08 2.16). Feature `datasources.core`, plus the connector's own key
at run time. `ResolvedConfig` gains `dataSources?` with `{ id, key, name, params, columns }` only:
the connection, operation and input never reach the browser. Reason: decision 010 ("a data
source: a saved query, an HTTP connector, or a staff script that returns rows"). Rejected:
naming the connection by id (part 8 does for workflow steps; a template could not carry it).

**2.40 Rows come from the server.** `dataSources.rows({ dataSourceId, params })` reads the full
body from the published configuration (or the draft in a builder's preview), checks the feature,
the roles and the params, calls `callConnector` (T08A) with `source: 'datasource'` and the
response body asked for, and maps it to rows: for `rows.format: 'json'`, the array at
`rows.pointer` and each column by its JSON pointer; for `'csv'`, the header row and each column
by its header. At most 500 rows (`truncated` beyond), 5 MB of response. The answer is kept in a
per-process cache for `cacheSeconds` (0 to 3,600, default 60), keyed by tenant, data source,
configuration version and the canonical JSON of the params. Reason: outside rows are not record
data; the secrets never leave the gate. Rejected: rows through the browser (the browser would
need the connection).

**2.41 Params are substituted, not evaluated.** `input` is JSON whose string leaves may hold
`{{param:<name>}}`; each is replaced by the param's value as text. A param has `{ name, type:
'text' | 'number' | 'boolean' | 'date', required? }`. No formula runs. Reason: `CLAUDE.md`
("filters and conditions are JSON, never code"); enough for "orders of this customer number".

**2.42 One new block shows outside rows.** `datasource.table` shows a data source's rows with its
columns, typed formatting, a page size and a refresh button; its params are operands of the page
(a value, a page parameter, a variable). Records blocks stay record-only. Reason: outside rows
have no record type, no field rules and no actions; bending `list` to show them would mix two
kinds of data in one block.

**2.43 A scheduled import is tenant data that runs as its owner.** `tenant.import_schedules`
holds the connection, operation, input, row format, the mapping from outside columns to fields,
an optional match field, the record type and the schedule (the shape of part 8's schedule
trigger; `nextRunAt` of `@erp/workflow`). It runs as the person who created it (`owner_user_id`),
with that person's present roles, exactly as T06C's import job runs as the importer. When it
fires, it fetches the rows through `callConnector` and hands them to T06C's import as a new
`tenant.imports` row with its chunks, queued as `records.import`. Reason: reusing T06C's import
gives exactly-once rows, slicing, the importer's rights and the status page; a schedule bound to
one connection of one tenant is operational data like the connection itself. Rejected: a
configuration object (a template would ship a schedule bound to nobody's connection); running as
a service role (an import writes records; the owner's rights are the visible, simple rule).

**2.44 Matching by a field.** An import may name a match field: a field of the type that is
`indexed`. T09F adds `match_field_id` to `tenant.imports` and one branch to T06C's
`records.import`: for mode `upsert` with a match field, each row is looked up with
`store.list({ typeId, filter: eq(match field, value), limit: 2 })` of the importer's store: none
creates, one updates, two is the row error `ambiguous_match`. Reason: outside systems do not know
the platform's record ids; requiring `indexed` keeps the lookup fast under the large-type guard.
Rejected: unique fields (T03) as the only match (an extra need, and existing data often has
duplicates).

**2.45 One helper reads connector rows.** `connectorRows(db, actor, …)` in
`packages/server/src/datasources/rows.ts` is used by data sources and imports. It calls
`callConnector` with a new option `{ body: { maxBytes } }` (T09F adds it to T08A's
`connectors/call.ts`: the result then also carries `body` and `contentType`; nothing else of the
function changes). Reason: one parser, one set of limits.

**2.46 The call record's source.** `connector_calls.source` gains `datasource`, `import` and
`script` in one additive migration that replaces the check with the full list (`test`, `workflow`,
`datasource`, `import`, `script`); T19 then needs no migration for `script`. Reason: part-08
10.1 asks a later track to widen the check; widening once avoids two tracks overwriting each
other's list.

### Shared

**2.47 Who manages what.** API keys and webhook endpoints: `manageMembers` and a fresh sign-in
(they act as a role). Sending domains, senders and email settings: the grant `domains.request`
uses on `main` when the step starts (`customize` before T04, the same after: part 4 keeps
`customize` implying the builder grants). Views: `config.edit.pages`. Data sources and scheduled
imports: `config.edit.workflows` (they make the platform call outside, like connections).
Reason: one grant per kind of risk.

**2.48 Logs are plain tables with a daily cleanup.** `webhook_deliveries` (90 days),
`email_messages` (90 days) and `platform.api_key_hours` (100 days) are ordinary tables cleaned by
their own tracks' jobs. Part 11 offers dated tables (`lifecycle.dated_tables`); using them would
make these tracks wait for T11A. A later move is part 11's call.

## 3. Data

All tenant tables are in schema `tenant`, start their primary key with `tenant_id`, call
`select tenant_fn.protect('<table>')` and keep its default grants. Each gets a Drizzle
description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and its line in `packages/db/test/client-role.extras.json`
(`docs/HOWTO.md`, "Add a migration"). Platform tables reference `platform.tenants (id)`, grant
nothing to `erp_client`, and are reached only through `platform_api` functions (`security
definer`, `set search_path = pg_catalog, platform`, owned by `erp_migrator`, `execute` to
`erp_client` and `erp_admin`, errors as `raise exception '<CODE>'`), each with its line
`"EXECUTE on platform_api.<name>"` in the extras file and its typed wrapper in
`packages/db/src/contract.ts` and `platform-api.ts`. Ids from `newId()`; times `timestamptz`,
UTC. Existing tenants get empty tables; nothing is converted; every feature key starts off.
Tenant export and purge read the tenant table list from the catalog; the new platform tables get
a `delete from platform.<table> where tenant_id = $1::uuid` line in `deleteTenant`
(`packages/server-admin/src/procedures/delete.ts`, before `platform.tenants`).

### 3.1 T09A

**`packages/db/migrations/tenant/0900_api_keys.sql`**: `tenant.api_keys`.

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | `id` is the key id in the key text |
| `name` | `text not null` | check `char_length(name) between 1 and 100` |
| `role_id` | `uuid not null` | a role object of the configuration |
| `secret_hash` | `text not null` | check `secret_hash ~ '^[0-9a-f]{64}$'` |
| `last4` | `text not null` | the last four characters of the key, for display |
| `status` | `text not null default 'active'` | check in `('active','revoked')` |
| `expires_at` | `timestamptz` | null: no expiry |
| `audited_until` | `timestamptz not null default date_trunc('hour', now())` | hours before it are summarised |
| `version` | `int not null default 1` | check `>= 1` |
| `created_at` | `timestamptz not null default now()` | |
| `created_by` | `uuid not null` | |
| `revoked_at` | `timestamptz` | |
| `revoked_by` | `uuid` | |

Primary key `(tenant_id, id)`. Index `api_keys_active_idx on (tenant_id, status, created_at desc)`.

**`packages/db/migrations/platform/0901_api_key_hours.sql`**: `platform.api_key_hours
(tenant_id uuid not null references platform.tenants (id), key_id uuid not null, hour timestamptz
not null, calls int not null default 0, errors int not null default 0, addresses text[] not null
default '{}', primary key (tenant_id, key_id, hour))`. Functions:

- `api_key_usage_add(p_tenant_id uuid, p_key_id uuid, p_hour timestamptz, p_calls int, p_errors
  int, p_address text) returns void`: upsert adding `calls` and `errors`; appends `p_address`
  when it is not null, not already present and fewer than five are stored. `INVALID_HOUR` unless
  `p_hour = date_trunc('hour', p_hour)`.
- `api_key_usage_of(p_tenant_id uuid, p_from timestamptz, p_to timestamptz) returns table
  (key_id uuid, hour timestamptz, calls int, errors int, addresses text[])`: rows of that tenant
  with `p_from <= hour < p_to`, ordered by key, hour. `INVALID_RANGE` when the range is over 35
  days.
- `api_key_usage_prune(p_tenant_id uuid) returns int`: deletes that tenant's rows older than 100
  days, at most 5,000, returns the count.

### 3.2 T09E

**`packages/db/migrations/tenant/0930_webhooks.sql`**: two tables.

`tenant.webhook_endpoints`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `name` | `text not null` | check `char_length between 1 and 100` |
| `url` | `text not null` | check `url ~ '^https://' and char_length(url) <= 2000` |
| `host` | `text not null` | lower-case host of `url` |
| `events` | `text[] not null` | topics of the registry; check `cardinality(events) between 1 and 20` |
| `type_ids` | `uuid[]` | null: every record type |
| `role_id` | `uuid not null` | |
| `secret_box` | `jsonb not null` | `sealSecrets(tenant, id, { current, previous? })` (T08A) |
| `previous_until` | `timestamptz` | the previous secret signs until then |
| `status` | `text not null default 'active'` | check in `('active','paused','disabled')` |
| `paused_reason` | `text` | `failing`, `role_gone` |
| `consecutive_failures` | `int not null default 0` | |
| `version` | `int not null default 1` | |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |
| `created_by`, `updated_by` | `uuid` | |

Primary key `(tenant_id, id)`; index `webhook_endpoints_active_idx on (tenant_id) where status =
'active'`.

`tenant.webhook_deliveries`: `tenant_id`, `id uuid not null`, `endpoint_id uuid not null`,
`event_id uuid not null` (the outbox id of the event), `topic text not null`, `type_id uuid`,
`record_id uuid`, `status text not null default 'queued'` (check in
`('queued','held','delivered','failed','skipped','expired')`), `attempts smallint not null
default 0` (check `<= 7`), `next_at timestamptz`, `outbox_id uuid` (the queued job),
`last_status int`, `last_code text` (a gate code, `http_<status>`, `not_visible`, `quota`,
`role_gone`), `last_ms int`, `payload_bytes int`, `created_at timestamptz not null default
now()`, `finished_at timestamptz`. Primary key `(tenant_id, id)`; unique
`webhook_deliveries_once_idx on (tenant_id, endpoint_id, event_id)`; indexes
`webhook_deliveries_list_idx on (tenant_id, endpoint_id, created_at desc, id)`,
`webhook_deliveries_age_idx on (tenant_id, created_at)`.

### 3.3 T09C

**`packages/db/migrations/platform/0910_email_domains.sql`**: three tables and their functions.

- `platform.email_domains (domain text primary key check (domain ~
  '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' and length(domain)
  <= 253), tenant_id uuid not null references platform.tenants (id), status text not null default
  'pending' check (status in ('pending','verified','failed')), provider text not null,
  provider_id text, records jsonb not null default '[]', dmarc text check (dmarc in
  ('missing','none','quarantine','reject','invalid')), created_at timestamptz not null default
  now(), verified_at timestamptz, checked_at timestamptz, next_check_at timestamptz not null
  default now(), failed_since timestamptz)`; index `email_domains_tenant_idx (tenant_id)`.
- `platform.email_sends (provider_id text primary key, tenant_id uuid not null references
  platform.tenants (id), message_id uuid not null, sent_at timestamptz not null default now())`;
  index `email_sends_age_idx (sent_at)`.
- `platform.email_tenant_state (tenant_id uuid primary key references platform.tenants (id),
  paused_at timestamptz, paused_reason text check (paused_reason in
  ('bounce_rate','complaint_rate','staff')), resumed_at timestamptz, resumed_by uuid, updated_at
  timestamptz not null default now())`.

Functions:

| Function | Returns | Behaviour |
| --- | --- | --- |
| `email_domain_add(p_tenant_id uuid, p_domain text, p_provider text)` | the domain row | `INVALID_DOMAIN` (pattern), `DOMAIN_TAKEN` (another tenant holds it), `TOO_MANY_DOMAINS` (5 per tenant), `TENANT_NOT_FOUND`. The platform's own domains are refused before the call, in `packages/server/src/email/domains.ts`: the domain equals or lies under `APP_DOMAIN` (without port), `TENANT_DOMAIN`, `FALLBACK_EMAIL_DOMAIN` or `FILES_DOMAIN` when set (`reserved_domain`) |
| `email_domain_set(p_tenant_id uuid, p_domain text, p_patch jsonb)` | the domain row | Sets the members of `p_patch` among `status`, `provider_id`, `records`, `dmarc`, `verified_at`, `checked_at`, `next_check_at`, `failed_since` on the tenant's own row; another tenant's or an unknown domain: no row |
| `email_domain_remove(p_tenant_id uuid, p_domain text)` | `boolean` | Deletes the tenant's own row |
| `email_domains_of(p_tenant_id uuid)` | `setof` the domain row | The tenant's domains by name |
| `email_domains_due(p_tenant_id uuid)` | `setof` the domain row | The tenant's domains with `next_check_at <= now()` |
| `email_send_note(p_tenant_id uuid, p_message_id uuid, p_provider_id text)` | `void` | Inserts (a repeated provider id is ignored); then deletes at most 100 rows of any tenant with `sent_at < now() - interval '30 days'` |
| `email_send_find(p_provider_id text)` | row `tenant_id uuid, message_id uuid` | No row for an unknown id |
| `email_tenant_info(p_tenant_id uuid)` | row `name text, subdomain text, paused_at timestamptz, paused_reason text` | From `platform.tenants` and the state row; `TENANT_NOT_FOUND` |
| `email_tenant_pause(p_tenant_id uuid, p_reason text)` | `void` | Sets `paused_at` and the reason when not paused |

Staff
procedures read the three tables as `erp_admin` and resume a tenant with an `update` of the state
row in their own transaction with `platform.staff_audit`.

**`packages/db/migrations/tenant/0911_email.sql`**: four tables.

- `tenant.email_settings (tenant_id uuid primary key, reply_to text check (reply_to is null or
  char_length(reply_to) <= 254), alert_email text check (alert_email is null or
  char_length(alert_email) <= 254), last_daily_on date, version int not null default 1,
  updated_at timestamptz not null default now(), updated_by uuid)`; one row per tenant, created on
  the first write.
- `tenant.email_senders (tenant_id uuid not null, id uuid not null, local_part text not null check
  (local_part ~ '^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$'), domain text not null, display_name
  text not null check (char_length(display_name) between 1 and 80), reply_to text, is_default
  boolean not null default false, created_at timestamptz not null default now(), created_by uuid,
  primary key (tenant_id, id))`; unique `email_senders_address_idx on (tenant_id, local_part,
  domain)`; unique `email_senders_default_idx on (tenant_id) where is_default`.
- `tenant.email_messages`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `idempotency_key` | `text not null` | check `char_length <= 200`; the caller's, or the id |
| `kind` | `text not null` | check `kind ~ '^[a-z][a-z0-9_.]{0,39}$'` (`invitation`, `notification`, `notification.digest`, `workflow`, `webhook.alert`, `email.test`, part 15's `invoice`) |
| `audience` | `text not null` | check in `('member','external')` |
| `ref_kind`, `ref_id` | `text` | what the message is about; at most 40 and 100 characters |
| `recipient` | `text not null` | personal data: exported and erased with the person (part 12) |
| `recipient_hash` | `text not null` | 2.32 |
| `sender` | `text` | the from address used; null when not sent |
| `via` | `text` | check in `('own','fallback')` |
| `status` | `text not null` | check in `('sent','delayed','delivered','bounced','complained','failed','held','suppressed','limited','paused','invalid')` |
| `status_at` | `timestamptz not null default now()` | |
| `provider_id` | `text` | |
| `error_code` | `text` | |
| `attachments` | `smallint not null default 0` | |
| `bytes` | `int not null default 0` | |
| `created_at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, id)`; unique `email_messages_key_idx on (tenant_id, idempotency_key)`;
indexes `email_messages_list_idx on (tenant_id, created_at desc, id)`,
`email_messages_external_day_idx on (tenant_id, created_at) where audience = 'external' and
status in ('sent','delayed','delivered','bounced','complained')`,
`email_messages_recipient_idx on (tenant_id, recipient_hash)`.
- `tenant.email_suppressions (tenant_id uuid not null, address_hash text not null, reason text not
  null check (reason in ('bounce','complaint','manual')), message_id uuid, created_at timestamptz
  not null default now(), primary key (tenant_id, address_hash))`.

### 3.4 T09F

**`packages/db/migrations/tenant/0950_import_schedules.sql`**:

- `tenant.import_schedules`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `name` | `text not null` | check `char_length between 1 and 100` |
| `connection_id` | `uuid not null` | a row of `integration_connections` |
| `operation` | `text not null` | |
| `input` | `jsonb not null default '{}'` | check object, `octet_length <= 16384` |
| `rows` | `jsonb not null` | `{ format: 'json', pointer }` or `{ format: 'csv' }` |
| `mapping` | `jsonb not null` | `{ from: string, fieldId: uuid }[]`, 1 to 100 entries |
| `type_id` | `uuid not null` | |
| `match_field_id` | `uuid` | 2.44; null: every row creates |
| `schedule` | `jsonb not null` | part 8's schedule trigger without `kind` |
| `owner_user_id` | `uuid not null` | the person it runs as |
| `status` | `text not null default 'active'` | check in `('active','paused')` |
| `next_at` | `timestamptz` | |
| `outbox_id` | `uuid` | the queued firing |
| `last_fired_at` | `timestamptz` | |
| `last_import_id` | `uuid` | |
| `last_code` | `text` | why the last firing did not start an import |
| `version` | `int not null default 1` | |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, id)`.
- `alter table tenant.imports add column schedule_id uuid, add column match_field_id uuid;` (T06C's
  table; nullable, no default: allowed by the migration check). The index
  `imports_schedule_idx on (tenant_id, schedule_id, created_at desc) where schedule_id is not
  null` is created concurrently in its own file `0952_imports_schedule_idx.sql` (first line
  `-- erp:no-transaction`), because the table already exists.

**`packages/db/migrations/tenant/0951_connector_call_sources.sql`**: replaces the check on
`tenant.connector_calls.source` (its name as T08A's migration made it; the step reads it) with
`source in ('test','workflow','datasource','import','script')`, added `not valid` and then
validated.

### 3.5 Configuration (T09B, T09F)

No table. Format 2 gains the kinds `view` (T09B) and `data_source` (T09F) without a new format
version, as part 8 adds `workflow`; a document without them stays valid, and a build from before
refuses such a document as `invalid_shape`, failing closed. Fixtures in
`packages/config/fixtures/v2/`: `tenant-views.json` (T09B) and `tenant-data-sources.json` (T09F),
each a tenant document on the CRM fixture.

## 4. Server, API, client

Every new tenant procedure is added to `packages/api-contract/src/contract/<group>.ts` (one line in
`contract/index.ts`), has its handler in `packages/server/src/procedures/<group>.ts` (one line in
`procedures/index.ts`) and its isolation inputs in `packages/server/test/isolation-inputs/`. Scope
`tenant`; `effect` (`read` or `change`) set as T01A defines it. Changes go through
`commitChange`. Errors use the existing codes (`VALIDATION` with `{ path, code }`, `FORBIDDEN`,
`NOT_FOUND`, `CONFLICT`) and T06C's `RATE_LIMITED`, `QUOTA_EXCEEDED`. Built-in text comes from
the catalog namespace of each track.

Feature keys (all off; `packages/config/src/features.ts`):

| Key | Track | Covers |
| --- | --- | --- |
| `api.keys` | T09D | the reference page; with T09A, keys, `/api/v1` and `apiKeys.*` |
| `webhooks.core` | T09E | endpoints, deliveries, the page |
| `email.domains` | T09C | sending domains, senders, settings, the log and suppressions pages and procedures (the fallback sender, the log rows and suppression apply to all tenant mail without a key) |
| `views.core` | T09B | the kind `view`, the query builder, views in blocks |
| `datasources.core` | T09F | the kind `data_source`, `dataSources.rows`, the block `datasource.table` |
| `imports.scheduled` | T09F | `importSchedules.*`, the page |

Limit keys (plan limits, raised per tenant with `overrides.setLimit`); quota defaults in
`packages/config/src/fair-use.ts` (T06C's file) except T09C's, which keeps its own defaults in
`packages/server/src/email/limits.ts` because it does not need T06C:

| Key | Track | Default | Meaning |
| --- | --- | --- | --- |
| `api.keys_max` | T09A | 10 | active keys |
| `api.calls_month` | T09A | 100,000 | quota, metric `api_key_calls` |
| `webhooks.endpoints` | T09E | 10 | active or paused endpoints |
| `webhooks.deliveries_month` | T09E | 50,000 | quota, metric `webhook_deliveries` |
| `email.perDay` | T09C | 2,000 | external messages a UTC day |
| `email.domains_max` | T09C | 5 | sending domains (the platform function's ceiling is also 5) |
| `datasources.calls_month` | T09F | 20,000 | quota, metric `datasource_calls` (cache hits are not counted) |
| `imports.schedules` | T09F | 10 | schedules |

### 4.1 T09D: the public contract

- `packages/api-contract/src/meta.ts`: `ProcedureMeta.publicApi?: true` with its comment.
- `packages/api-contract/src/contract/records.ts`: `publicApi: true` on the eight procedures of
  2.4.
- `packages/api-contract/src/public.ts`: `PUBLIC_API_VERSION = 'v1'`; `publicPaths(contract):
  string[]` (dotted paths whose meta has `publicApi`, sorted); `publicContract(contract)` (the
  contract router reduced to those procedures). Exported from the package index.
- `tools/api/openapi.mjs` (`pnpm api:openapi`; `--stdout` prints instead of writing): loads the
  contract through `tools/contract/current.mjs`, generates the OpenAPI 3.1 document of
  `publicContract` with `info { title: 'Workspace API', version: '1' }`, `servers [{ url:
  'https://{workspace}/api/v1', variables: { workspace: { default: 'example.vanyreapp.com' } } }]`,
  a bearer security scheme applied to every operation, the error codes of `errors.ts` as
  responses, and `x-feature` per operation. Writes `packages/api-contract/openapi/v1.json` (keys
  sorted, two-space indentation). Dependencies `@orpc/openapi` and `@orpc/zod` in the catalog at
  the pinned oRPC version, devDependencies of `tools` through the root `package.json`.
- Check `tools/checks/public-api.mjs` (entry in `tools/checks/index.json`; fixtures under
  `tools/checks/fixtures/public-api/` for `pnpm check:selftest`): fails when a public procedure has
  another scope than `tenant`, a `grant` or `lockExempt`; when the committed document differs from
  `pnpm api:openapi --stdout`; when a path of the document is not `POST /<group>/<name>`.
- `tools/contract/export.mjs` writes the third file `-public.json` (the JSON of
  `publicContract`). `tools/checks/contract.mjs`: a file ending in `-public.json` is compared with
  today's public contract over 365 days; a procedure missing from today's public contract is
  "gone" (2.6). Selftest fixtures for both rules.
- Route `packages/server/src/routes/openapi.ts`, stage `open`, `GET /api/v1/openapi.json`: the
  committed document, `content-type: application/json`, `cache-control: public, max-age=300`
  (it holds no tenant data). One line in `routes/index.ts`.
- Page `apps/client/src/views/settings/api-reference.tsx`, lazy route `/settings/api/reference`,
  shown with `api.keys` and grant `manageMembers`: fetches `/api/v1/openapi.json` and shows each
  operation (path, summary, input and output as nested field tables, errors), how to send the key,
  the rate-limit headers (part 6), the versioning rule, and a copyable `curl` example per
  operation. Catalog namespace `api`. A link "API" in the settings menu.
- `docs/API.md`: the versioning policy (additive inside `v1`; a breaking change only as `/v2` with
  twelve months' notice; deprecated operations marked `deprecated: true` in the document), the
  authentication rule, rate limits and quota, error shape.

### 4.2 T09A: keys and `/api/v1`

Files under `packages/server/src/api-keys/`:

```ts
// format.ts
export const API_KEY_PREFIX = 'erpk1_';
export function mintApiKey(tenantId: string, keyId: string): { key: string; secretHash: string; last4: string };
export function parseApiKey(text: string): { tenantId: string; keyId: string; secret: string } | null; // exact pattern, lower-case UUIDs rebuilt with dashes
export function secretMatches(secret: string, secretHash: string): boolean; // SHA-256 hex, timingSafeEqual
// credentials.ts — the registry of 2.14
export interface ApiPrincipal { kind: string; id: string; name: string; roleId: string;
  rate: { kind: 'key'; id: string }; meter: 'api_key_calls' | string; requestIdPrefix: string }
export interface ApiCredentialKind { prefix: string;
  verify(text: string, tenantId: string): Promise<ApiPrincipal | null> } // null: 401
export function defineApiCredentialKind(kind: ApiCredentialKind): void;
export function apiCredentialKinds(): readonly ApiCredentialKind[];
// access.ts
export function withKeyAccess(ctx: RequestContext, principal: ApiPrincipal): Promise<RequestContext | 'role_gone'>;
// store.ts (getTenantDb, commitChange)
export function readApiKey(db: TenantDb, keyId: string): Promise<ApiKeyRow | null>;
// schema.ts
export function serviceRecordTypes(effective: EffectiveConfig, policy: AccessPolicy): ResolvedRecordType[]; // §5.8 shape
// stage.ts
export function publicApiStage(deps: { router; runtime: RuntimeReader }): MiddlewareHandler<AppEnv>;
```

`RequestContext` (`packages/server/src/middleware/context.ts`) gains `apiKey: ApiPrincipal |
null` (null everywhere else). `withKeyAccess`: `loadConfigInput(tenant, { preview: false })`,
`effectiveConfig`, `toSchemaView`, `rolesOf(effective, [roleId])` (none: `'role_gone'`),
`buildServicePolicy(roles)`, `createRecordStore({ db, schema, policy, actor })`; `config` stays
null (no public procedure reads it), `configVersion` as loaded.

**The stage** (`app.all('/api/v1/*', publicApiStage(...))` in `app.ts`, after the host and usage
stages and before the final `404`; `GET /api/v1/openapi.json` is the route of T09D, mounted
earlier):

1. No tenant on the host: `404`.
2. `authorization` is `Bearer <text>`; the credential kind by prefix; parse; the key's tenant part
   is the host's tenant; else `401`.
3. Tenant runtime (the reader of `rpcStage`): not active `404`; `api.keys` not in features `404`;
   locked `402 TENANT_LOCKED`.
4. The procedure: path after `/api/v1/` must name a public procedure (`publicPaths`); else `404`;
   its `feature` must be on; else `404`.
5. `verify`: for `erpk1_`, `readApiKey`; `status = 'active'`, `expires_at` null or in the future,
   `secretMatches`; else `401`. One body for every `401`.
6. `chargeRate` (key subject), then `checkQuota('api.calls_month')`; usage `api_key_calls`.
7. `withKeyAccess`; `'role_gone'` is `403`.
8. `OpenAPIHandler` (`@orpc/openapi/fetch`) over the router of `publicContract`'s procedures,
   prefix `/api/v1`, context with `user: null`, `session: null`, `actor.requestId =
   'apikey:<key id>:<newId()>'`, `apiKey`.
9. The answer gets `cache-control: private, no-store` and `x-request-id`; refusals of the stage use
   the oRPC error JSON without the `{ json, meta }` envelope (`errorBody(code, data)` in
   `middleware/errors.ts`, beside `errorResponse`).
10. After the answer: `platformApi().api_key_usage_add(tenant, key, hour, 1, status >= 500 ? 1 :
    0, address)` where `address` is the first address of `x-forwarded-for` (the hosting
    provider's header), else null. Awaited before the answer leaves, as the usage stage does.

**Procedures** (`packages/api-contract/src/contract/api-keys.ts`, group `apiKeys`; feature
`api.keys`; grant `manageMembers`):

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `apiKeys.list` | read | none | `{ items: { id, name, role: { id, name }, last4, status, expiresAt, createdAt, createdBy: { id, name } \| null, lastUsedAt: string \| null, calls30d: number }[], limit: number }` |
| `apiKeys.create` | change | `{ id, name, roleId, expiresInDays?: 1..730 }` | `{ id, key }` (the key only here) |
| `apiKeys.rename` | change | `{ id, name, expectedVersion }` | `{ version }` |
| `apiKeys.revoke` | change | `{ id }` | `{ ok: true }` |
| `apiKeys.usage` | read | `{ id, days: 1..30 }` | `{ hours: { hour, calls, errors, addresses }[] }` |

`create` and `rename`: fresh sign-in (T05's refusal when stale). `create` refuses at `{ path }`:
`role_not_found`, `run_as_exceeds` (`coverIssues` codes in `message`), `too_many_keys`
(`api.keys_max`), `key_taken` (the id exists). `lastUsedAt` and `calls30d` come from
`api_key_usage_of` over 30 days. Audit actions `api_key.create`, `api_key.rename`,
`api_key.revoke`, `api_key.usage`; events of the same names with `{ keyId }`.

`packages/api-contract/src/contract/public-api.ts`, group `publicApi` (feature `api.keys`,
`publicApi: true`): `publicApi.self` (read, none → `{ key: { id, name, expiresAt }, role: { id,
name }, tenant: { id, name } }`), `publicApi.schema` (read, none → `{ recordTypes }` of 2.13).
Both answer `NOT_FOUND` when `ctx.apiKey` is null.

**Job** `apiKeys.audit` (`packages/server/src/jobs/api-keys-audit.ts`; queue `bulk`, feature
`api.keys`; `defineSchedule({ name: 'apiKeys.audit', everySeconds: 3600 })`): for each key with
`audited_until < date_trunc('hour', now())`, reads `api_key_usage_of(tenant, audited_until,
current hour)`; for each hour with calls, one `ctx.commit` writing the audit row and moving
`audited_until` past it; then `api_key_usage_prune`. At most 200 commits per run, else `again`.

**Client.** `apps/client/src/views/settings/api-keys.tsx`, route `/settings/api` (with `api.keys`
and `manageMembers`): the list; "Create key" (name, role, expiry) with the fresh sign-in prompt
of T05; the key shown once with a copy button and the warning that it is not shown again; revoke
with confirmation; a usage drawer (calls per day, addresses of the last hours); a link to the
reference. Catalog namespace `api` (T09D's). T09A points T09D's settings menu item "API" at
`/settings/api`; the reference stays at `/settings/api/reference`.

**Staff.** `apps/admin/src/views/tenants/usage.tsx` shows the metrics `api_key_calls`,
`webhook_deliveries` and `datasource_calls` (one line each if the view names metrics one by one).

### 4.3 T09E: webhooks (`packages/server/src/webhooks/`)

```ts
// events.ts
export interface WebhookEventDef { topic: string; feature: FeatureKey; labelKey: string;
  payload(ctx: { store: RecordStore; event: { id: string; topic: string; payload: Json } }): Promise<Json | null> } // null: skipped, not_visible
export function defineWebhookEvent(def: WebhookEventDef): void; // also registers onEvent(topic, webhooksFanout)
export function webhookEvents(): readonly WebhookEventDef[];
// sign.ts
export function newWebhookSecret(): string;                       // 'whsec_' + base64 of 32 random bytes
export function signWebhook(secrets: string[], id: string, timestamp: number, body: string): string; // 'v1,<b64> v1,<b64>'
export function verifyWebhookSignature(secret: string, headers: Record<string, string>, body: string, nowSeconds: number): boolean; // for tests and the docs example
// deliver.ts
export const WEBHOOK_RETRY_SECONDS = [60, 300, 1800, 7200, 21600, 54000] as const;
export const WEBHOOK_PAUSE_AFTER = 10;
```

Jobs (one file each under `packages/server/src/jobs/`, in `registerServerJobs()`):

| Job | Queue, feature | Started by | Does |
| --- | --- | --- | --- |
| `webhooks.fanout` | `automation`, `webhooks.core` | `onEvent` of every registered topic | 2.16; endpoints with `status = 'active'` (held rows for `paused`) |
| `webhooks.deliver` | `automation`, `webhooks.core` | fan-out, itself (retries), `redeliver`, `resume` | 2.17 to 2.20; quota `webhooks.deliveries_month` before the call (`QUOTA_EXCEEDED`: `failed`, `quota`); `usage_add('webhook_deliveries')` after a call |
| `webhooks.cleanup` | `bulk`, `webhooks.core` | `defineSchedule`, 86,400 s | deliveries older than 90 days, 1,000 per slice, `again` until done |

**Procedures** (`packages/api-contract/src/contract/webhooks.ts`, group `webhooks`; feature
`webhooks.core`; grant `manageMembers`):

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `webhooks.events` | read | none | `{ events: { topic, label }[] }` (those whose feature is on) |
| `webhooks.list` | read | none | `{ items: { id, name, url, events, typeIds, role: { id, name }, status, pausedReason, consecutiveFailures, version, deliveries7d: { delivered, failed } }[], limit }` |
| `webhooks.create` | change | `{ id, name, url, events, typeIds?, roleId }` | `{ id, secret }` (the secret only here) |
| `webhooks.update` | change | `{ id, expectedVersion, name?, url?, events?, typeIds?, status?: 'active' \| 'disabled' }` | `{ version }` |
| `webhooks.rotateSecret` | change | `{ id }` | `{ secret }` |
| `webhooks.remove` | change | `{ id }` | `{ ok: true }` |
| `webhooks.test` | change | `{ id }` | `{ ok, status?, code?, ms }` (a `webhook.test` event, sent at once through the gate, no retry; at most 10 an hour per endpoint) |
| `webhooks.deliveries` | read | `{ endpointId, status?, cursor?, limit?: 1..50 }` | `{ items: { id, topic, recordId, status, attempts, lastStatus, lastCode, lastMs, createdAt, finishedAt, nextAt }[], nextCursor }` |
| `webhooks.redeliver` | change | `{ deliveryId }` | `{ ok: true }` (a `failed`, `expired` or `delivered` delivery queued again with attempts 0) |
| `webhooks.resume` | change | `{ id }` | `{ queued, expired }` |

`create`, `update` (when `url` or `status` changes) and `rotateSecret`: fresh sign-in. `create`
checks: `url` passes `egress().check(url, { hosts: [host] })` (the gate's code in `message`,
`invalid_url`), events known (`unknown_event`), types exist (`unknown_type`), role exists
(`role_not_found`), `coverIssues` empty (`run_as_exceeds`), `webhooks.endpoints` not reached
(`too_many_endpoints`). Audit actions `webhook.create`, `webhook.update`, `webhook.rotate`,
`webhook.remove`, `webhook.pause`, `webhook.resume`; events of the same names with
`{ endpointId }`. The pause email goes to `tenantAdmins(tenantId)` (T01A) as tenant mail with
audience `member` and kind `webhook.alert` when T09C's `EmailMessage` is on `main`, else as today's
message.

**Client.** `apps/client/src/views/settings/webhooks.tsx`, route `/settings/webhooks` (feature and
grant): endpoints with status; create (name, URL, events, record types, role) with fresh sign-in;
the secret shown once with the verification recipe; test; rotate; disable and resume; a
deliveries drawer with redeliver. Catalog namespace `webhooks`.

### 4.4 T09C: email (`packages/server/src/email/` and the adapter)

```ts
// packages/server/src/adapters/email.ts
export interface EmailContent { to: string; subject: string; html: string; text: string }
export interface EmailAttachment { filename: string; contentType: string; content: Uint8Array }
export interface TenantMail { id: string; audience: 'member' | 'external'; kind: string;
  ref?: { kind: string; id: string }; senderId?: string }
export type EmailMessage = EmailContent & { replyTo?: string; attachments?: EmailAttachment[];
  idempotencyKey?: string; tenantId?: string } & ({ platform: true; tenant?: never } | { tenant: TenantMail; platform?: never });
export type EmailResult =
  | { status: 'sent'; messageId: string | null; providerId: string | null }   // messageId null for platform mail
  | { status: 'held' | 'suppressed' | 'limited' | 'paused' | 'invalid'; messageId: string };
export class EmailSendError extends Error { readonly transient: boolean; readonly code: string }
export function sendEmail(message: EmailMessage): Promise<EmailResult>;
export function readFakeInbox(to: string): Promise<StoredEmail[]>;   // StoredEmail gains from, replyTo, attachments (names), tenantId
// packages/server/src/adapters/email-provider.ts
export interface ProviderDomainRecord { type: string; name: string; value: string; priority?: number; status: string }
export interface EmailProvider { name: 'resend' | 'fake';
  send(m: { from: string; to: string; replyTo?: string; subject: string; html: string; text: string;
    attachments?: EmailAttachment[]; headers: Record<string, string>; idempotencyKey: string; tags: Record<string, string> }): Promise<{ providerId: string }>;
  createDomain(domain: string, opts: { region: string }): Promise<{ providerId: string; records: ProviderDomainRecord[] }>;
  verifyDomain(providerId: string): Promise<void>;
  getDomain(providerId: string): Promise<{ status: 'pending' | 'verified' | 'failed'; records: ProviderDomainRecord[] }>;
  removeDomain(providerId: string): Promise<void>;
  listDomains(): Promise<{ providerId: string; domain: string }[]>; // for pnpm email:orphans
  verifyEvent(headers: Record<string, string>, body: string, nowSeconds: number): boolean;
  parseEvent(body: string): { providerId: string; status: 'sent' | 'delayed' | 'delivered' | 'bounced' | 'complained' } | null }
export function emailProvider(): EmailProvider; // Resend when RESEND_API_KEY is set, else the fake
```

The fake provider writes to the fake inbox as today, answers domains from
`EMAIL_FAKE_VERIFIED` (comma list of domains it counts as verified, like `HOSTING_MOCK_VERIFIED`),
and signs and verifies events with `EMAIL_WEBHOOK_SECRET` or the public test secret
`whsec_ZXJwX2xvY2FsX2VtYWlsX3dlYmhvb2s=`; `postFakeEmailEvent(status, providerId)` in
`packages/server/src/testing.ts` drives the route in tests. Resend: `POST /emails` (with
`Idempotency-Key`, `reply_to`, `attachments` as base64 `content` with `filename`, `headers`,
`tags`), `POST /domains` (`name`, `region`), `POST /domains/{id}/verify`, `GET /domains/{id}`,
`DELETE /domains/{id}`, `GET /domains`; events in the Svix scheme. All written from memory and
checked by T09CS03 and T09CS06. `packages/server/src/adapters/email-provider.ts` goes into
`tools/checks/egress-allow.json` with the reason "the platform's email vendor at a fixed host"
when that file is on `main`.

**The tenant path** (`packages/server/src/email/tenant-mail.ts`, called by `sendEmail` when
`tenant` is set): 2.24, 2.25, 2.29; headers `x-erp-message: <message id>`; tags `erp_tenant`,
`erp_message`; after a send, `email_send_note`; sets `tenantId` for part 11's meter. Platform mail
goes as today, from `EMAIL_FROM`. `.env.example`: `FALLBACK_EMAIL_DOMAIN`, `PLATFORM_NAME`,
`EMAIL_REGION`, `EMAIL_WEBHOOK_SECRET`, `EMAIL_FAKE_VERIFIED`.

Callers changed by T09C (each one line or one object member): the sign-in code
(`auth/instance.ts`: `platform: true`); the invitation (`auth/instance.ts` today, or T02A's
`auth.invitation.email` when on `main`: `tenant: { id, audience: 'member', kind: 'invitation' }`);
T07A's notification and digest emails, T08E's email step, T06B's billing emails and part 11's
notices, each where it is on `main` when the step runs (notifications and digests `member`, the
email step `external`, billing and staff notices `platform`). A track that merges later meets the
type and chooses.

**Domains, senders, settings** (`packages/server/src/email/domains.ts`, `dmarc.ts`): add (platform
row, then `createDomain`; on a provider error the row is removed), check (`verifyDomain`,
`getDomain`, DMARC through `node:dns/promises` `resolveTxt`, injectable for tests), remove
(platform row, the domain's senders through `commitChange`, then `removeDomain` best effort). The
cron job `email-daily` (`packages/server/src/email/daily.ts`, one line in the `jobs` list of
`cron.ts`) per tenant: `email_domains_due` and the checks of 2.28; when `last_daily_on` is before
today: messages older than 90 days, 1,000 per call, through `commitChange`, then `last_daily_on`.

**Delivery events** (`packages/server/src/routes/email-events.ts`, stage `open`, `POST
/api/email/events`): verify (`401` with nothing changed when it fails); parse (unknown type: `204`);
`email_send_find` (unknown id: `204`); in the tenant, one `commitChange` (action `email.status`,
system actor `email-events`): the status moves forward only; on `bounced` or `complained` the
suppression row (`on conflict do nothing`) and the rate check of 2.31 (`email_tenant_pause` and an
alert email when crossed). Event `email.status` `{ messageId, status, kind, ref }`.

**Procedures** (`packages/api-contract/src/contract/email.ts`; feature `email.domains`; grant as
2.47):

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `emailDomains.list` | read | none | `{ items: { domain, status, records, dmarc, verifiedAt, checkedAt, failedSince }[], limit }` |
| `emailDomains.add` | change | `{ domain }` | the item; codes `invalid_domain`, `reserved_domain`, `domain_taken`, `too_many_domains`, `trial_no_domain`, `provider_error` |
| `emailDomains.check` | change | `{ domain }` | the item (at most 20 checks an hour per domain: `rate_limited`) |
| `emailDomains.remove` | change | `{ domain }` | `{ ok: true }` |
| `emailSenders.list` | read | none | `{ items: { id, address, displayName, replyTo, isDefault, domainStatus }[] }` |
| `emailSenders.create` | change | `{ id, localPart, domain, displayName, replyTo?, isDefault? }` | `{ id }`; `domain_not_verified`, `address_taken` |
| `emailSenders.update` | change | `{ id, displayName?, replyTo?, isDefault? }` | `{ ok: true }` |
| `emailSenders.remove` | change | `{ id }` | `{ ok: true }` |
| `emailSettings.get` | read | none | `{ replyTo, alertEmail, paused: { at, reason } \| null, today: { external, limit }, held30d }` |
| `emailSettings.set` | change | `{ replyTo?: string \| null, alertEmail?: string \| null, expectedVersion }` | `{ version }` |
| `emailSettings.sendTest` | change | `{ senderId? }` | `EmailResult` (to the caller's own address, kind `email.test`, audience `member`; 10 an hour) |
| `emailLog.list` | read | `{ status?, kind?, recipient?: exact address, cursor?, limit?: 1..100 }` | `{ items: { id, createdAt, kind, audience, recipient, sender, via, status, statusAt, errorCode, ref }[], nextCursor }` |
| `emailSuppressions.check` | read | `{ address }` | `{ suppressed: boolean, reason, at }` |
| `emailSuppressions.remove` | change | `{ address }` | `{ ok: boolean }` |

Audit actions `email_domain.add`, `email_domain.verify`, `email_domain.fail`, `email_domain.remove`,
`email_sender.create`, `email_sender.update`, `email_sender.remove`, `email_settings.set`,
`email_suppression.remove`, `email.send`, `email.status`, `email.prune`; events with identifiers.

**Staff** (staff packages only): `emailOps.domains` (`tenants.read`; `{ status?, cursor? }` →
domains with tenant id and name), `emailOps.paused` (`tenants.read`), `emailOps.pause`,
`emailOps.resume` (`tenants.write`; `{ tenantId, reason }`; staff audit) in
`packages/api-contract-admin/src/contract.ts` and `packages/server-admin/src/procedures/email.ts`;
page `apps/admin/src/routes/email.tsx` ("Email": domains, paused tenants, resume). Tool
`tools/email/orphans.mjs` (`pnpm email:orphans`, `--remove`): provider domains that no row of
`platform.email_domains` holds.

**Client.** `apps/client/src/views/settings/email.tsx`, route `/settings/email`: tabs Domains (the
records with copy buttons and the provider's status per record, DMARC advice, "Check now"),
Senders, Settings (reply address, alert address, paused banner, today's count against the
limit, held messages), Log (filters), Suppressions (check and remove an address). Catalog
namespace `email`; the fallback name text `email:fallback.senderName` = `"{{tenant}} via
{{platform}}"` in `packages/server/src/emails/locales/en.json`.

### 4.5 T09B: views

- `packages/config` (part 4's files; one member each): `OBJECT_KINDS` gains `view`; `ViewBody` in
  `src/contract.ts`; the body schema in `src/format/schema.ts` (strict); references in
  `src/format/refs.ts` (`typeId`, every field id, `roles`); issues in `src/format/stack.ts`:
  `missing_ref`, `invalid_condition` (filter refused by `parseExpr`), `invalid_view` with
  `message` `measure_needs_number` (sum or avg on a field that is not number or money),
  `group_without_measure`, `field_of_other_type`. `ResolvedConfig.views?: ResolvedView[]`,
  `ResolvedView = { id, key, name, typeId, filter?, sort?, columns?, groupBy?, thenBy?, measures?
  }`, computed in `resolveConfig` by 2.36 and ordered by key, then id.
- `packages/server/src/procedures/builder.ts`: the kind row `view` → `config.edit.pages`; the
  feature rule `views.core` for an operation on a view (`feature_off`).
- `packages/blocks/src/contract.ts`: `RecordsQuery` and `TotalsQuery` may carry `viewId` in place
  of `typeId` (`ViewRef = { viewId: string }`); `packages/blocks/src/hooks.ts`: `useView(viewId):
  ResolvedView | null`; `useRecords` and `useTotals` accept a query with `viewId`.
- `packages/runtime/src/data/views.ts`: `expandView(config, query)` returns the full query or
  `{ error: 'view_unavailable' }`; the provider uses it before every `records.list` and
  `records.totals` call.
- Blocks `list`, `board`, `chart`, `figure`: optional `viewId` (`x-widget: 'view'`), version + 1,
  identity `migrate`; with a view, the type picker and the fields of the view; "This view is not
  available to you" from catalog key `records:view.unavailable`.
- `packages/builder/src/views-editor/` (the editor of kind `view`): `ViewEditor.tsx` (type,
  columns, filter rows, sort, grouping and measures, roles, the live preview through the builder's
  preview); `filter-rows.ts` (`rowsToExpr`, `exprToRows`: an expression the rows cannot show opens
  in the JSON panel); the settings widget `view` in the builder's settings form. A "Views" entry
  in the builder's data area. Catalog namespace `views`.

### 4.6 T09F: data sources and scheduled imports

- `packages/config`: `OBJECT_KINDS` gains `data_source`; `DataSourceBody` (2.39: `params` at most
  10, `columns` 1 to 50 with `{ key, name, type: 'text' | 'number' | 'boolean' | 'date' |
  'datetime', from }`, `rows`, `cacheSeconds` 0 to 3,600); issues `invalid_data_source`
  (`message`: `param_unknown` for a placeholder with no param, `pointer_invalid`,
  `duplicate_column`); references `roles`. `ResolvedConfig.dataSources?: { id, key, name, params,
  columns: { key, name, type }[] }[]`, kept when `datasources.core` is on and `roles` (if any)
  include a held role.
- `builder.ts`: kind row `data_source` → `config.edit.workflows`; feature rule
  `datasources.core`.
- `packages/server/src/connectors/call.ts` (T08A's): option `body?: { maxBytes: number }` (at most
  5,242,880); the success result then carries `body: Uint8Array` and `contentType: string`. The
  `source` type gains `'datasource' | 'import' | 'script'`. `store.ts`: `readConnectionByKey(db,
  key)`.
- `packages/server/src/datasources/`:

```ts
// kinds.ts — the "data source" extension point (T19 adds 'script')
export interface DataSourceKind { kind: string; feature: FeatureKey;
  rows(ctx: { db: TenantDb; actor: Actor; features: readonly string[]; body: JsonObject; params: Record<string, Json> }):
    Promise<{ rows: Json[][]; truncated: boolean } | { error: string; status?: number }> }
export function defineDataSourceKind(kind: DataSourceKind): void;
// rows.ts
export function connectorRows(db: TenantDb, actor: Actor, c: { connectionId: string; operation: string; input: JsonObject;
  rows: { format: 'json'; pointer: string } | { format: 'csv' }; columns: { key: string; type: string; from: string }[];
  maxRows: number; source: 'datasource' | 'import'; features: readonly string[] }):
  Promise<{ ok: true; rows: Json[][]; truncated: boolean } | { ok: false; code: string; status?: number; transient: boolean }>;
export function substituteParams(input: Json, params: Record<string, Json>): Json;
```

  Codes of `connectorRows`: those of `callConnector`, plus `upstream_status` (any status 300 or
  above), `upstream_invalid` (not JSON, not CSV, the pointer is not an array, a row is not an
  object), `too_large`. A cell that does not convert to its column type is `null`.
- Procedure `dataSources.rows` (`packages/api-contract/src/contract/data-sources.ts`; feature
  `datasources.core`; member; quota `datasources.calls_month` with its `QUOTA_SITES` line): input
  `{ dataSourceId, params: Record<string, string | number | boolean | null> }`, output `{ columns:
  { key, name, type }[], rows: (string | number | boolean | null)[][], truncated, fetchedAt,
  cached }`. `NOT_FOUND` for an unknown id, a source not kept for the caller (roles, feature), or a
  connector whose key is off; `VALIDATION` `param_missing`, `invalid_param`, and the codes of
  `connectorRows` at path `dataSource`. Reads the body from the effective configuration of the
  version the request resolved (the draft under the builder's preview).
- Block `datasource.table` (`packages/blocks/src/blocks/datasource-table/`, feature
  `datasources.core`): settings `{ dataSourceId, params: Record<string, Operand>, columns?:
  string[], pageSize: 10 | 25 | 50, title?: LocalizedText }`; hook `useDataSourceRows(dataSourceId,
  params)` in `@erp/blocks` (the runtime calls `dataSources.rows`; no polling; a refresh button);
  formats cells with the field formatters of `packages/blocks/src/fields/format.ts`; no print.
- `packages/builder/src/datasource-editor/`: connection by key (from `connections.list`),
  operation, input JSON with params, rows and columns, "Try it" (`dataSources.rows` under the
  preview). Catalog namespace `datasources`.
- Scheduled imports (`packages/server/src/import-schedules/`): `store.ts`, `arm.ts`
  (`armSchedule(tx, row)`: `cancelJob` of the old `outbox_id`, `nextRunAt` from now,
  `enqueueJob('importSchedules.fire', { scheduleId, at }, { runAt })`), `fire.ts`.
  Job `importSchedules.fire` (queue `bulk`, feature `imports.scheduled`): when the row still has
  that `next_at` and is active: `connectorRows` as the owner's actor (`maxRows` = the tenant's
  `import.rows`, 5 MB); on success, T06C's start of an import (the function behind
  `records.importStart`, moved to `packages/server/src/imports/start.ts` if it is not already
  callable) with `created_by = owner_user_id`, `schedule_id`, `match_field_id`, the header made
  from the mapping, mode `upsert` with a match field else `create`; `last_import_id`,
  `last_code`; then arms the next firing in the same `ctx.commit`. An owner who is no member: the
  schedule is `paused`, `last_code = 'owner_gone'`.
- `records.import` (T06C's job file): the match-field branch of 2.44.
- Procedures (`packages/api-contract/src/contract/import-schedules.ts`, group `importSchedules`;
  feature `imports.scheduled`; grant `config.edit.workflows`): `list` (read; items with last
  import status from `tenant.imports`), `create` (`{ id, name, connectionId, operation, input,
  rows, mapping, typeId, matchFieldId?, schedule }`; checks: connection exists and its connector's
  key on, type and fields exist and the owner may create in the type (`store` of the caller),
  match field `indexed` (`match_not_indexed`), schedule valid (`invalid_schedule`), limit
  `imports.schedules`), `update` (with `expectedVersion`; re-arms), `pause`, `resume`, `remove`
  (cancels the job), `runNow` (fires once now; at most 6 an hour), `preview` (the first 20 rows of
  `connectorRows` mapped to fields, nothing written). Audit actions `import_schedule.<verb>`.
- `apps/client/src/views/settings/imports.tsx`, route `/settings/imports`: schedules, last runs
  (linking to the import status of T06C's dialog), the editor with the preview. Catalog
  namespace `imports`.

## 5. Isolation, sign-in and permissions

What changes:

- **Sign-in (T09A):** a new way to authenticate, the API key, on a new surface, `/api/v1`, with
  a credential registry. The session rule (tenancy.md §6) does not change for `/api/rpc`.
- **Permissions (T09A, T09E, T09B, T09F):** keys and endpoints act as a role through
  `buildServicePolicy`; creating them is a delegation (`coverIssues`); views and data sources are
  filtered in `resolveConfig`; data source rows are given by roles; a scheduled import writes as
  its owner.
- **Isolation (all):** new tenant tables (T09A 1, T09E 2, T09C 4, T09F 1), new platform tables
  with tenant ids (T09A 1, T09C 3), a route that finds a tenant from a
  provider id (T09C), new jobs (T09A 1, T09E 3, T09F 1), new procedures.

K1 cases (`packages/server/test/isolation/`), each must fail to leak:

T09A (KC1, `packages/server/test/api-keys/attacks.test.ts`):

1. A key of A on B's host: `401`; on `app.<domain>`: `404`; no read of B.
2. A key with A's tenant part and the id of a key of B: `401` (the row is looked up in A only).
3. Revoked, expired, wrong secret, a malformed key, a key with a changed last character, an empty
   bearer: `401` with one identical body.
4. A member's session cookie on `/api/v1` without a key: `401`. A key on `/api/rpc`: `401`.
5. `/api/v1/builder/publish`, `/api/v1/members/list`, `/api/v1/apiKeys/create`,
   `/api/v1/connections/list`: `404`.
6. `api.keys` switched off: every `/api/v1` path `404`, the key included. Tenant locked: `402`.
7. A key whose role was removed: `403`; a key's request never sees a field hidden from its role
   (KC3 for keys) nor a record its rules exclude.
8. B reads A's keys or their usage through `apiKeys.*`: `NOT_FOUND`. `tenant job apiKeys.audit`
   with ids of B: nothing of B; `api_key_usage_of(A)` returns no row of B.
9. The planted full key appears nowhere but the `create` answer: not in a table (only the hash),
   a log line, `audit_log.detail`, an outbox payload, an error report (KC2).
10. Rate: in `enforce` mode, key over `rate.key` → `429` naming nothing of another tenant.

T09E (`packages/server/test/webhooks/isolation.test.ts`):

1. B lists, updates, tests, rotates, removes A's endpoint or reads its deliveries: `NOT_FOUND`.
2. A record event of B creates no delivery for A's endpoint (same type key, same ids).
3. `tenant job webhooks.fanout`, `webhooks.deliver`, `webhooks.cleanup` with ids of the other
   tenant: nothing of it.
4. An endpoint whose URL resolves to `127.0.0.1`, `169.254.169.254`, or a public and a private
   address: no connection (the gate's test server is never reached).
5. The planted secret appears only in the `create` and `rotateSecret` answers (KC2).
6. A payload holds no field hidden from the endpoint's role, and no delivery for a record the
   role cannot read (KC3).

T09C (`packages/server/test/email/isolation.test.ts`):

1. B lists A's domains, senders, settings, log or suppressions through every procedure: nothing.
2. B adds a domain A holds: `domain_taken`, A's row unchanged.
3. A provider event for A's message changes no row of B; an event with a bad signature `401`, no
   row changed; an unknown provider id: `204`, no row changed.
4. A message of A never goes from a sender on a domain of B; B cannot register a sender on A's
   verified domain (`domain_not_verified`).
5. A suppression in A does not suppress the same address in B.
6. The cron job `email-daily` for A touches only A's rows and A's platform rows.

T09B: no new table or procedure. Cases in `packages/config/test/views-resolve.test.ts`: a view
whose filter, sort, columns, grouping or measure names a field hidden from the user is absent
from that user's result; a view with roles the user does not hold is absent; with `views.core`
off no view is given. This file is added to `tools/kpi/k2.mjs` (decision 012: a hidden field must
not be named in metadata).

T09F:

1. B calls `dataSources.rows` with A's data source id: `NOT_FOUND`; B's call never uses A's
   connection (by key, inside B only).
2. The resolved configuration never holds a connection key, an operation or an input of a data
   source; the planted connection secret is in no answer of `dataSources.rows`.
3. B reads or changes A's import schedules: `NOT_FOUND`. `tenant job importSchedules.fire` with
   ids of the other tenant: nothing of it.
4. A scheduled import writes only what its owner may write: a hidden or read-only field in the
   mapping is refused at `create`; an owner whose role lost `create` on the type gets row errors;
   an owner removed from the tenant pauses the schedule.
5. The per-process cache of rows is keyed by tenant: A's cached rows never answer B.

K2 (permission matrix, `tools/kpi/k2.mjs`): T09A adds `packages/server/test/api-keys/matrix.test.ts`
(for every role of the frozen matrix's fixture and every case of the matrix, a request with a key
bound to that role through `/api/v1/records/*` decides as `buildServicePolicy([role])` does);
T09E adds `packages/server/test/webhooks/payload-matrix.test.ts` (for every role and record of the
fixture, the payload holds exactly the fields `records.get` gives that role); T09B adds its
resolve file above. Procedure cases: a member without `manageMembers` creating a key or an endpoint:
`FORBIDDEN`; with a stale sign-in: T05's refusal; with a role they do not cover: `run_as_exceeds`.

What the independent reviewer examines:

- T09A: key parsing and the constant-time compare; that the cookie is never read on `/api/v1`;
  that the host and the key name the same tenant before any read; that the public router holds
  only marked procedures; `withKeyAccess` against permissions.md and `buildServicePolicy`; the
  credential registry (a later kind cannot weaken the checks of the stage); the usage writes; the
  frozen clause of section 6.
- T09E: the role store of the payload; the fan-out against the other tenant; the gate call; the
  secret box use and the signature; that no payload is stored.
- T09C: the events route (signature, the provider-id lookup, forward-only status); the sender
  choice (never another tenant's domain); the trial rule and the pause; the type union (no path
  sends tenant mail as platform mail).
- T09B: the keep rule of 2.36 in `resolveConfig`.
- T09F: `dataSources.rows` (roles, feature, draft only under the builder's preview); the import
  firing as the owner; the match branch in T06C's job.

`docs/THREAT_MODEL.md` gains lines for: a leaked API key (hash only, revocation at once, hourly
summary with addresses, rate and quota), forged or replayed webhook deliveries (signature,
timestamp, id), webhook endpoints as a way to reach internal addresses (the gate), tenant mail as
spam (trial rule, daily limit, pause, suppression), forged delivery events (signature), a view as
a way to learn a hidden field (2.36), outside data shown to the wrong people (data source roles).

## 6. Frozen contract clauses changed

Standing consent applies. Each changed file gets a `- CONTRACT` line in `docs/DECISIONS.md` (the
form of `docs/design/part-00.md`), `pnpm contract:record` updates the manifest, the step is
independently reviewed, and `node tools/checks/frozen.mjs --reviewed` passes at acceptance. New
sentences are appended; clause numbers do not move. No frozen test file is edited in this part.
T09D, T09C and T09E change no frozen file. If a step finds a frozen test failing, it stops and
reports.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T09A | `docs/contracts/tenancy.md` | new §6.4 (after §6.3) | "Under `/api/v1` the session cookie is not read. A request there carries `Authorization: Bearer` with a credential of a registered kind; an API key names its tenant, which must equal the tenant of the hostname, else `401`. It acts as its role through `buildServicePolicy` (permissions.md §2.10). Only procedures marked `publicApi` are served there." | 2.7 to 2.9 |
| T09B | `docs/contracts/configuration.md` | §1.2 | `OBJECT_KINDS` also holds `view`. | 2.34 |
| | | new §2.x (the next free number of §2) | `view` body of 4.5. | 2.34 |
| | | §4.2, §4.3 | the issue codes and references of a view. | 4.5 |
| | | new §5.11 (or the next free number of §5) | `views`, present when a view is kept by the rule of 2.36. | 2.35, 2.36 |
| T09F | `docs/contracts/configuration.md` | §1.2 | `OBJECT_KINDS` also holds `data_source`. | 2.39 |
| | | new §2.x | `data_source` body of 4.6. | 2.39 |
| | | §4.2, §4.3 | issue codes and references of a data source. | 4.6 |
| | | new §5.x | `dataSources`, present when one is kept; never the connection, operation or input. | 2.39 |

`resolve-cases.json` is unchanged: no case holds a view or a data source, and the members are
absent when nothing is kept. `format.test.ts` keeps refusing an unknown kind.

## 7. What people using the app notice, and how it is kept small

Nothing until a feature key is switched on, with one exception: when T09C is released, email that
the platform sends for a workspace (invitations, notifications, workflow emails) comes from
"<Workspace name> via <platform name>" instead of the platform's plain address, and replies go to
the workspace's reply address once one is set. Mail to an address that bounced is no longer sent
for that workspace. A trial workspace's mail to people outside its team is held, as decision 020
always intended. With the keys switched on (tenant number one first, then plans):

- Administrators get Settings, API (keys, the reference), Settings, Webhooks, Settings, Email
  (domains to verify, senders, the log), Settings, Imports, and in the builder Views (the query
  builder) and Data sources; a "Table of outside data" block; a view picker in list, board, chart
  and figure blocks.
- Creating a key or an endpoint asks for a fresh sign-in when the last one is older than 15
  minutes.
- Once a domain is verified, the workspace's mail comes from its own address.
- Staff see the Email page (domains, paused workspaces) and the new usage meters.

Release: additive migrations only, no online step. The four blocks raise their settings version,
so a page that uses a view needs a client of the new build; the release raises `MIN_CLIENT_BUILD`
only when T09B ships (one refresh prompt). K4 is run by T09A, T09C, T09E and T09F.

## 8. Stand-ins and `docs/HUMAN_TODO.md` lines

| Stand-in | Used when | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| oRPC OpenAPI packages from memory | T09DS02 if the documentation is unreachable | Section 11: "Check `@orpc/openapi` and `@orpc/zod` (version, licence, the default route of a procedure without `.route()`) against the oRPC documentation." |
| Fake email provider (fake inbox, `EMAIL_FAKE_VERIFIED`, the test webhook secret) | no `RESEND_API_KEY` | Section 5: "Set `EMAIL_WEBHOOK_SECRET` (client project) from the webhook you create in Resend for `https://app.<domain>/api/email/events` (events sent, delivered, delayed, bounced, complained). Set `FALLBACK_EMAIL_DOMAIN` once the fallback domain is bought and verified in Resend, `PLATFORM_NAME`, and `EMAIL_REGION=eu-west-1`." |
| Resend API and event shapes from memory | T09CS03, T09CS06 if unreachable | Section 11: "Check `packages/server/src/adapters/email-provider.ts` against Resend's documentation: the idempotency header, attachments, domains (create, verify, get, list, delete, region), and the webhook signature." |
| No real domain | always | Section 9: "Live check: `pnpm test:live email-domain` with `LIVE_EMAIL_DOMAIN` (a domain you control): adds it, prints the records to create, and after you created them verifies it and sends one message to `LIVE_EMAIL_TO`, then removes it. This is the proof decision 020 asks before tenants rely on their own domains." |
| Resend's reputation isolation unknown (E2) | always | Section 12: "Ask Resend whether a tenant domain's sending reputation is kept apart from the others on one account (E2). If not, plan the switch of `EmailProvider` to Amazon SES. Check the account's request rate limit and raise it before many tenants send." |
| Resend's domain count | always | Section 12: "Resend's Scale plan holds 1,000 domains, then $20 a month per 100 more: watch the count on the staff Email page; after deleting tenants run `pnpm email:orphans --remove`." |
| Standard Webhooks header names from memory | T09ES02 if unreachable | Section 11: "Check the webhook signature headers in `packages/server/src/webhooks/sign.ts` against the Standard Webhooks specification." |
| No outside system for webhooks, data sources and imports | always | none: tests use `startTestServer` of `@erp/egress/testing` and the browser suites the fake egress. Section 9: "Live check: `pnpm test:live webhook` with `LIVE_WEBHOOK_URL` (a request bin you control) sends one signed test delivery through the gate." |
| The caller address of a key request | `x-forwarded-for` set by the hosting provider | none |

## 9. Tests and measurements

Suites named here are new.

- T09D: `packages/api-contract/test/public.test.ts` (`publicPaths`, `publicContract`);
  `tools/checks/test/public-api.test.mjs` and the selftest fixtures; the contract check fixtures
  for `-public`; `packages/server/test/routes/openapi.test.ts`; `e2e/api-reference.spec.ts`,
  `e2e/a11y/api-reference.spec.ts`.
- T09A: `packages/server/test/api-keys/{format,stage,access,schema,usage,audit,attacks,matrix,leak,latency}.test.ts`;
  `packages/server/test/procedures/{api-keys,public-api}.test.ts`; `packages/db/test/api-keys-tables.test.ts`;
  `e2e/api-keys.spec.ts` (create a key, copy it, call `/api/v1/records/list` from the test with
  it, see the call in usage, revoke, the call fails), `e2e/a11y/api-keys.spec.ts`.
- T09E: `packages/server/test/webhooks/{sign,events,fanout,deliver,retry,pause,cleanup,isolation,payload-matrix,leak,once}.test.ts`;
  `packages/server/test/procedures/webhooks.test.ts`; `e2e/webhooks.spec.ts` (create an endpoint
  pointing at the fake egress, change a record, see the delivery delivered, redeliver),
  `e2e/a11y/webhooks.spec.ts`.
- T09C: `packages/server/test/email/{union,tenant-mail,sender,trial,limit,pause,suppression,domains,dmarc,events,daily,isolation,provider-resend}.test.ts`
  (the Resend driver against `startTestServer`-like local HTTP stubs through an injected fetch,
  never the network); `packages/server/test/procedures/email.test.ts`;
  `packages/server-admin/test/email-ops.test.ts`; `packages/db/test/email-tables.test.ts`;
  `e2e/email-settings.spec.ts` (add a domain the fake counts as verified, add a sender, send a
  test, see it in the log and in the fake inbox from the sender), `e2e/a11y/email-settings.spec.ts`,
  `e2e/admin/email.spec.ts`.
- T09B: `packages/config/test/{view-kind,views-resolve}.test.ts`; `packages/runtime/test/views.test.ts`;
  `packages/blocks/test/view-settings.test.ts`; `packages/builder/test/views-editor/*.test.tsx`
  (`rowsToExpr` and `exprToRows` round trip on generated rows); `e2e/views.spec.ts` (build a view
  in the builder, publish, use it in a list, a second user with a hidden field does not get it),
  `e2e/a11y/views.spec.ts`.
- T09F: `packages/config/test/data-source-kind.test.ts`; `packages/server/test/datasources/{rows,substitute,procedure,cache,isolation,leak}.test.ts`;
  `packages/server/test/import-schedules/{arm,fire,match,owner,once,isolation}.test.ts`;
  `packages/server/test/procedures/{data-sources,import-schedules}.test.ts`;
  `e2e/data-sources.spec.ts` (a data source over the fake egress shown in a page),
  `e2e/import-schedules.spec.ts` (`runNow`, rows appear, a second run updates by the match field),
  `e2e/a11y/{data-sources,import-schedules}.spec.ts`.

KPIs touched: K1 (T09A, T09C, T09E, T09F), K2 (T09A, T09E, T09B), K3 (not worse: no statement in
the save path; T09E proves it with a statement count in `fanout.test.ts`), K4 (T09A, T09C, T09E,
T09F), K5 (not worse), K6 (every page is a lazy route; the query builder sits in the builder
bundle), K7 (T09B and T09F add fixtures; not worse).

Measures of this part:

| Id | What | Target | Command |
| --- | --- | --- | --- |
| KC1 | API key attack cases refused | 100 % | `pnpm test packages/server/test/api-keys/attacks.test.ts` |
| KC2 | Planted key or webhook secret found outside its one answer | 0 | `pnpm test packages/server/test/api-keys/leak.test.ts packages/server/test/webhooks/leak.test.ts` |
| KC3 | Webhook payloads or key answers holding a field hidden from the role | 0 over the matrix fixture | `pnpm test packages/server/test/webhooks/payload-matrix.test.ts packages/server/test/api-keys/matrix.test.ts` |
| KC4 | Deliveries per endpoint and event, with crashes injected between call and record | exactly 1 row; at most one extra call per crash | `pnpm test packages/server/test/webhooks/once.test.ts` |
| KC5 | Tenant mail without a log row, from another tenant's domain, or to an outsider in a trial | 0 | `pnpm test packages/server/test/email/tenant-mail.test.ts packages/server/test/email/trial.test.ts packages/server/test/email/sender.test.ts` |
| KC6 | A public procedure broken or dropped within 365 days | 0 (the check refuses it) | `pnpm check:contract` and `pnpm check:selftest` |
| KC7 | A view naming a field hidden from a user given to that user | 0 | `pnpm test packages/config/test/views-resolve.test.ts` |
| KC8 | Rows written twice by a scheduled import with crashes injected | 0 | `pnpm test packages/server/test/import-schedules/once.test.ts` |
| KC9 | Extra time of a key request over the same session request (`records.list`, 500 calls) | p95 at most 15 ms | `pnpm test packages/server/test/api-keys/latency.test.ts` |
| KA, KB | Browser and accessibility suites | 100 % pass; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |

## 10. Interfaces other parts rely on, and assumptions

### 10.1 For part 15 (invoicing: e-invoices sent from the tenant's domain). Stable from T09C.

- Send an invoice: `sendEmail({ to, subject, html, text, attachments: [{ filename:
  'INV-2027-0001.pdf', contentType: 'application/pdf', content }], tenant: { id: tenantId,
  audience: 'external', kind: 'invoice', ref: { kind: 'invoice', id: <document id> }, senderId? },
  replyTo?, idempotencyKey: <job's ctx.idempotencyKey> })` from a job, with no transaction open.
  At most 10 attachments and 10,485,760 bytes in all, else `{ status: 'invalid' }`. The subject,
  HTML and text come from part 10's `renderEmailTemplate` as the sending person or role.
- The result: `{ status: 'sent', messageId, providerId }`, or a refusal with its `messageId`
  (`held` in a trial, `suppressed`, `limited`, `paused`, `invalid`). `EmailSendError` with
  `transient: true` means "throw, the job retries with the same idempotency key"; `false` means a
  permanent refusal of the provider.
- Delivery status: subscribe `onEvent('email.status', job)`; payload `{ messageId, status, kind,
  ref }`; statuses `sent`, `delayed`, `delivered`, `bounced`, `complained` and the refusals. Read
  one message with `emailMessage(db, messageId): Promise<{ status, statusAt, sender, via,
  recipient } | null>` (`packages/server/src/email/tenant-mail.ts`).
- The sender: a sender id from `emailSenders.list` (for example `invoices@acme.com`), or the
  tenant default. The fallback applies until a domain is verified.
- The trial rule and the daily limit apply to invoices like any external mail; part 15 shows
  `held` and `limited` to the person who posted.

### 10.2 For part 19 (staff scripts use the public API and connectors). Stable from T09A, T09F.

- A script calls the public API exactly as a program does: `POST https://<tenant host>/api/v1/
  <group>/<name>` with `Authorization: Bearer <credential>`, plain JSON in and out.
- T19 registers its 60-second token with `defineApiCredentialKind({ prefix: 'erps1_', verify(text,
  tenantId) })` (`packages/server/src/api-keys/credentials.ts`), returning `ApiPrincipal = { kind:
  'script', id: <script id>, name, roleId: <the script's declared role>, rate: { kind: 'key', id:
  <script id> }, meter: 'script_api_calls', requestIdPrefix: 'script' }` or null. The stage then
  applies every other check (host, feature `api.keys`, public procedures only, rate, the service
  policy of `roleId`); `apiKeys.*` lists only `erpk1_` keys. The credential prefix must not start
  with `erpk`.
- A public procedure added for scripts is marked `publicApi: true` in its contract file and the
  document regenerated (`pnpm api:openapi`); the `public-api` check enforces it.
- Connectors from scripts: `callConnector(db, actor, { …, source: 'script' })`; the
  `connector_calls.source` check already allows `script` (T09F's `0951`). Rows for a script data
  source: `defineDataSourceKind({ kind: 'script', feature, rows(ctx) })` in
  `packages/server/src/datasources/kinds.ts`; T19 widens `DataSourceBody.kind` with the new value
  and a body schema per kind.
- Webhook events of scripts' modules: `defineWebhookEvent` (T09E).

### 10.3 Stable for other parts

- `publicApi` mark, `publicPaths`, `publicContract`, `pnpm api:openapi`, the `-public` exports
  (T09D).
- `ApiPrincipal`, `RequestContext.apiKey`, the request id prefix `apikey:` (T09A). F12 (part 12)
  may add a staff principal the same way.
- `defineWebhookEvent`, `signWebhook`, `verifyWebhookSignature` (T09E).
- `EmailMessage` union, `TenantMail`, `EmailResult`, `EmailSendError`, `EmailProvider`,
  `emailProvider()`, event `email.status`, `emailMessage()` (T09C). Part 12's erasure of a person
  blanks `email_messages.recipient` of rows whose `recipient_hash` matches and keeps the rest.
- `ResolvedConfig.views`, `ResolvedView`, `expandView`, `useView`, the settings widget `view`
  (T09B). TS9 may serve a view's totals from its rollups through the same `records.totals` query.
- `ResolvedConfig.dataSources`, `defineDataSourceKind`, `connectorRows`, `substituteParams`,
  `useDataSourceRows`, the block `datasource.table`; `tenant.imports.schedule_id` and
  `match_field_id` (T09F).
- Metrics `api_key_calls`, `webhook_deliveries`, `datasource_calls` in `platform.usage_daily`.

### 10.4 Assumed of parts not built yet

- T02A (part-02 section 10): `defineJob`, `onEvent` with a prefix, `defineSchedule`,
  `enqueueJob` with `runAt`, `cancelJob`, `JobContext.commit`, `again`, `idempotencyKey`, queues
  `automation` and `bulk`, `runJobsUntilIdle`, the K1 rule for jobs; the `jobs` list of `cron.ts`
  keeps working (T09C).
- T04 (part-04 section 10): format 2; the kind table and feature rule of `builder.draftApply`;
  `GRANT_KEYS` with `config.edit.pages` and `config.edit.workflows`; `previewDoc` and the
  builder's preview; `ctx.grants`; the builder's settings form with `x-widget`.
- T05 (part-05 section 10): `assertFreshSignIn(session, seconds)` and its refusal.
- T06C (part-06 10.1, 4.2): `chargeRate` with subject `key`, `defineQuota`, `checkQuota`,
  `QUOTA_SITES`, `fair-use.ts`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, the `rate.key` limit;
  `tenant.imports`, `import_chunks`, `import_done`, the job `records.import` and the function
  behind `records.importStart`; limit `import.rows`. T06B's trial limit `email.external` = 0 (T09C
  reads the key; it needs no code of T06B).
- T08A (part-08 10.1): `@erp/egress`, `egress()`, `sealSecrets`, `openSecrets`, `callConnector`,
  `readConnection`, `tenant.integration_connections` with `key`, `tenant.connector_calls.source`.
- T08B (part-08 10.2): `nextRunAt` and the schedule trigger's fields.
- T08C (part-08 10.3): `buildServicePolicy(roles)`, `coverIssues(holder, role)` in
  `@erp/permissions`.
- T01A: `effect` on procedures, `tenantAdmins(tenantId)`.
- Part 11: `EmailMessage.tenantId` as its meter's member (T09C keeps it if it is there, adds it if
  it is not).

If an assumption does not hold when a step starts, the step stops and reports; it does not
rebuild the other track's interface. Where a name on `main` differs, the code on `main` is right
and the planner maps the name.

### 10.5 Shared files

All additions are single lines or one new case; none rewrites.

| File | Tracks of this part (and others) | What |
| --- | --- | --- |
| `packages/api-contract/src/meta.ts` | T09D (T01A, T06C) | `publicApi` |
| `packages/api-contract/src/contract/records.ts` | T09D (T02B, T03, T10B) | `publicApi: true` on eight procedures |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T09A, T09C, T09E, T09F | groups |
| `packages/server/src/app.ts` | T09A (T06C) | the `/api/v1` stage |
| `packages/server/src/middleware/context.ts`, `errors.ts` | T09A | `apiKey`, `errorBody` |
| `packages/server/src/routes/index.ts` | T09D, T09C (T08E) | routes |
| `packages/server/src/cron.ts` | T09C (T02A, T06A, T06B) | `email-daily` in `jobs` |
| `packages/server/src/adapters/email.ts` | T09C (part 11) | the union; `tenantId` |
| `packages/server/src/auth/instance.ts`, T02A's invitation job, T07A's notification jobs, T08E's email step, T06B's billing mail | T09C | one member at each call |
| `packages/server/src/connectors/call.ts`, `store.ts` | T09F (T08A's files) | `body` option, `readConnectionByKey` |
| T06C's `records.import` job and `records.importStart` | T09F | match branch; callable start |
| `packages/config/src/features.ts` | all six | keys |
| `packages/config/src/fair-use.ts` | T09A, T09E, T09F (T06C, T06D) | defaults |
| `packages/api-contract/src/quota.ts` | T09F (T06C, T03) | `QUOTA_SITES` line |
| `packages/config/src/contract.ts`, `format/*`, `resolve*` | T09B, T09F (T08C, T07D, T03) | kinds, bodies, issues, result members |
| `packages/server/src/procedures/builder.ts` | T09B, T09F (T08C) | kind rows, feature rules |
| `packages/blocks/src/contract.ts`, `hooks.ts` | T09B, T09F (T10B) | `viewId`, `useView`, `useDataSourceRows` |
| `packages/runtime/src/data/*` | T09B, T09F | view expansion; data source calls |
| `packages/blocks/src/standard.ts` | T09F (T10A, T10B, T10C) | the new block |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T09A, T09C, T09E, T09F | tables, functions |
| `packages/db/src/contract.ts`, `platform-api.ts` | T09A, T09C (T06B, T06C, T06D) | functions |
| `packages/server-admin/src/procedures/delete.ts` | T09A, T09C (T11) | delete lines |
| `packages/server/src/jobs/index.ts` | T09A, T09E, T09F | jobs |
| `tools/kpi/k2.mjs` | T09A, T09E, T09B (T04, T08C) | files |
| `tools/checks/index.json`, `tools/checks/egress-allow.json` | T09D, T09C | checks; the provider file |
| `tools/contract/export.mjs`, `tools/checks/contract.mjs` | T09D | `-public` |
| `apps/client/src/router.tsx`, the settings menu | T09D, T09A, T09E, T09C, T09F | routes, one line each |
| `apps/admin/src/router.tsx`, `views/tenants/usage.tsx` | T09C, T09A | page link, metrics |
| `packages/i18n/locales/*`, `packages/server/src/emails/locales/en.json` | own namespaces | `api`, `webhooks`, `email`, `views`, `datasources`, `imports` |
| `docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `HUMAN_TODO.md`, `THREAT_MODEL.md`, `DECISIONS.md`, `BUILD_REPORT.md`, `.env.example`, `THIRD_PARTY.md` | all | added lines only |

## 11. Corrections

To `autobuild/tracks.json`:

- Replace T09A ("Public API, webhooks, email from the tenant's domain", needs T02A, T06C, T08A, 10
  steps) and T09B ("Query builder and scheduled imports", needs T08A, T08B, 5 steps) by six tracks:
  - **T09D** "API reference and versioning" (part 9, groups "F6: reference", needs `[]`, 6 steps);
  - **T09C** "Email from the tenant's domain" (F15, needs `[]`, 15 steps);
  - **T09A** "API keys and the public API" (F6, needs `["T02A", "T05", "T06C", "T08C", "T09D"]`,
    13 steps);
  - **T09E** "Outgoing webhooks" (F6, needs `["T02A", "T05", "T06C", "T08A", "T08C"]`, 11 steps);
  - **T09B** "Saved views and the query builder" (F8, needs `["T04"]`, 9 steps);
  - **T09F** "Data sources and scheduled imports" (F8, needs `["T02A", "T04", "T06C", "T08A",
    "T08B"]`, 14 steps).
  Total 68 steps. T09C and T09D start today. Branches `claude/final-build-t09a` … `-t09f`.
- T15 needs **T09C** (email from the tenant's domain) in place of T09A; it needs no other track of
  part 9.
- T19 needs **T09A** (the public API and the credential registry) and **T09F** (connector rows,
  the data source kind registry) in place of "T09A, T09B"; T19 builds on no other track of part 9.
- TF14 translates every namespace: add `T09B`, `T09C`, `T09D`, `T09E` to its needs (T09A and T09F
  come through T19).

To `docs/plan/BUILD_ORDER.md`: part 9 needs S2, S4 and also F5's pieces T08A, T08B, T08C (the
gate, the schedule format, the service policy), F9 (configuration kinds) and F11 (fresh sign-in);
its size is about 68 steps, not 15. "What people notice" for part 9 gains: tenant mail comes from
"<name> via <platform>" from the release on, before any domain is verified; a trial's mail to
outsiders is held and not sent later.

To `docs/plan/ROADMAP.md`: F8's "registry of integrations" is T08A's connector registry and staff
page; no further registry is built. F6's "API call trigger" (part 8's out-of-scope list) is T08E's
incoming-call trigger; `workflows.start` stays private (2.15). F15's DNS design uses the provider's
own records until the live proof of decision 020 is run (2.27).

To `docs/plan/DATA_MODEL.md` (for whoever next edits it): `email_domain` is
`platform.email_domains` (one tenant per domain); `email_message` is `tenant.email_messages`
(written after the send); `view` and `data_source` are configuration kinds; `api_key` is
`tenant.api_keys` with per-hour use in `platform.api_key_hours`.

Not settled, and what was chosen:

- The default numbers of the limit keys (10 keys, 100,000 calls, 10 endpoints, 50,000 deliveries,
  2,000 external emails a day, 20,000 data source calls, 10 schedules) are the designer's; staff
  change them as data.
- The bounce and complaint thresholds (5 %, 0.1 %, at least 100 messages in 7 days) follow common
  mailbox-provider guidance from memory; staff can resume a paused tenant.
- Held trial mail is dropped, not released later (2.29), a deliberate departure from decision 020's
  wording.
