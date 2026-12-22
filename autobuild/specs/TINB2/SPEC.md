# Spec of track TINB2: Meta, WhatsApp and website chat channels

Part 36 of `docs/plan/BUILD_ORDER.md` (the unified inbox, split from TCH by the owner on 10
December 2026). The design is `docs/design/part-36.md`, section "Unified inbox (TINB), 10 December
2026" (D4, D5, D7, 4.3, 5, 6, 11); the port list, dependencies and conflicts are in
`autobuild/designs/tinb.md`. Step ids `TINB2S01` to `TINB2S14`. Migrations: tenant `3610` to
`3612`; numbers up to `3619` are this track's; no platform migration, no online step. Branch
`claude/final-build-tinb2`. Priority 2.

Needs: TINB merged (the inbox tables and routes, `stageInbound`, `queueOutbound`, `inbox.send`,
the channel contract and registry, the route `inbox-hooks.ts`, the procedures). Through TINB:
T02A, T03, T07A, T08A. May run beside TINB3 (different folders).

Words: *Graph* is Meta's HTTP API (`graph.facebook.com`). The *24-hour window* is Meta's rule that
a business may answer freely only within 24 hours of the customer's last message; after it,
WhatsApp allows only an approved *template*, Messenger a message with the `HUMAN_AGENT` tag
within 7 days. A *widget session* is one visitor's conversation on the tenant's website, held by a
signed token.

## Where the track starts

- TINB: `tenant.inbox_channels` (kinds `whatsapp`, `messenger`, `instagram`, `widget` already
  allowed by its check), `platform.inbox_routes` with `inbox_route_claim/_release/_find`,
  `stageInbound`, `queueOutbound`, `inbox.send` (per-part keys), `inbox/channels/contract.ts`
  (`ChannelAdapter`), `inbox/channels/registry.ts`, `routes/inbox-hooks.ts`
  (`POST /api/inbox/hooks/test`), `inbox/signals.ts` (delivery statuses), feature keys
  `inbox.core`, `inbox.email`, `inbox.test`.
- T08A: `defineConnector`, `callConnector` (sources `test`, `workflow`),
  `tenant.integration_connections`, `tenant.connector_calls` with the check
  `connector_calls_source_check`.
- The source's recorded Meta, WhatsApp, Messenger and Instagram payloads
  (`packages/channels/*/src/testing/fixtures.ts`) and fake Graph servers (`fake-graph.ts`).
- No Meta app account exists (`docs/ACCOUNTS.md`); everything runs on fixtures.

## Requirements

- **QINB.20 Tables.** `3610_inbox_widget_sessions.sql`, `3611_inbox_wa_templates.sql` as design
  4.3 (checks, `tenant_fn.protect`, Drizzle, row factories, `client-role.extras.json`), and
  `3612_connector_calls_source_inbox.sql`: the check on `tenant.connector_calls.source` replaced by
  one that also allows `inbox` (old rows stay valid); `ConnectorCallSource` gains `'inbox'`.
- **QINB.21 Feature keys and catalog.** `inbox.whatsapp`, `inbox.meta` (Messenger and Instagram),
  `inbox.widget`, off by default; catalog texts (namespace `inbox`) for the kinds, the errors, the
  widget greeting and the window refusal.
- **QINB.22 Meta shared code.** Ported from the source's `packages/channels/meta/src`:
  `signature.ts` (GET handshake with the verify token; `X-Hub-Signature-256` HMAC-SHA256 over the
  exact body with `META_APP_SECRET`, constant-time), `errors.ts` (Graph error codes to lasting or
  passing failures and to `connection_revoked`), `media.ts`, `graph.ts` (requests built for
  `callConnector`, never sent by itself). Its `meta.test.ts` cases pass.
- **QINB.23 Connectors.** `packages/server/src/connectors/types/whatsapp-cloud.ts`
  (`whatsapp_cloud`: fixed hosts `graph.facebook.com` and the media download host; settings
  `phoneNumberId`, `businessAccountId`; secret `accessToken`; operations `send_message`,
  `mark_read`, `media_info`, `media_download`, `templates_list`) and `meta-messaging.ts`
  (`meta_messaging`: settings `pageId`, `instagramAccountId`; secret `pageAccessToken`; operations
  `send_message`, `media_download`), registered in `types/index.ts`, features `inbox.whatsapp` and
  `inbox.meta`, catalog labels in namespace `connectors`, tests against `startTestServer` with the
  test egress as `docs/HOWTO.md` "Add a connector" says. The Graph API version and the media hosts
  are checked against Meta's documentation when reachable; otherwise the source's values stay and
  a line goes to `docs/HUMAN_TODO.md`.
- **QINB.24 WhatsApp adapter.** Ported from `packages/channels/whatsapp/src` (`adapter.ts`,
  `credentials.ts`, `send.ts`, `webhook.ts`, `server/events.ts`, `server/fallback.ts`): webhook
  parsing to `NormalizedInbound`, `DeliveryStatusUpdate` and `ChannelSignal`
  (`human_agent_replied` for coexistence echoes, `connection_revoked`, `provider_event`); send of
  text and template messages through `callConnector` with source `inbox` and the part's
  idempotency key; text limit 4,096 characters. Its `adapter.test.ts` cases pass.
- **QINB.25 WhatsApp templates.** Ported from `server/templates.ts` and `server/jobs.ts`: job
  `inbox.whatsapp.templates.sync` (on demand and daily per WhatsApp channel) fills
  `tenant.inbox_wa_templates`; `inbox.messages.send` accepts `{ template: { name, language,
  params } }` for a WhatsApp conversation; a template that is not `APPROVED` is refused.
- **QINB.26 The 24-hour window.** `inbox/send/window.ts` ported from
  `pipeline/src/send/window.ts`: a free-text send to WhatsApp outside the window is refused at
  `inbox.messages.send` (`inbox_window_closed`, with the template hint); Messenger outside 24 hours
  and within 7 days sends with the `HUMAN_AGENT` tag only for a member's message, never for an AI
  one; Instagram outside the window is refused. The job checks the window again before each part.
- **QINB.27 Messenger and Instagram adapter.** Ported from
  `packages/channels/messenger-instagram/src` (`adapter.ts`, `credentials.ts`, `send.ts`,
  `webhook.ts`, `server/events.ts`, `server/guard.ts`): parsing (messages, postbacks, reactions,
  story replies, echoes with the app id test, delivery and read watermarks), send through
  `callConnector`; text limits 2,000 (Messenger) and 1,000 (Instagram). Its tests pass.
- **QINB.28 The Meta route.** `GET /api/inbox/hooks/meta` answers the handshake (`200` with the
  challenge only for the right verify token, else `403`); `POST /api/inbox/hooks/meta` limits the
  body to 1 MiB, proves the signature before anything else (`401`), then maps each entry to its
  tenant by route: kind `whatsapp` with `metadata.phone_number_id`, kind `messenger` with the
  entry's page id, kind `instagram` with the entry's Instagram account id; an entry with no route
  is dropped, the others are staged in their own tenants; `200` (Meta retries any other answer).
  Signals: `connection_revoked` sets the channel `error` and notifies (`inbox.channel.error`);
  watermarks move outbound states forward; `human_agent_replied` is staged for TINB3 (until TINB3
  merges, it only marks the conversation's thread `last_outbound_at`).
- **QINB.29 Media and attachments.** Job `inbox.media.fetch` (queue `bulk`): for each staged
  media of any channel (WhatsApp media id, Meta URL, IMAP attachment kept by TINB's poll as a
  reference), downloads through the connector (or the mailbox) at most 25 MiB, scans and stores it
  through the platform's file store (`packages/server/src/adapters/files.ts`,
  `tenant.file_objects`), and adds it to the message record's `attachments` field (added to
  `inbox_message.json` as field `...036215`, type `attachment`). A refused or oversize file leaves
  a catalog note in the body. TINB's poll keeps attachment references instead of the count from
  this track on.
- **QINB.30 Widget sessions and tokens.** Ported from `packages/channels/widget/src` (`token.ts`,
  `origins.ts`, `server/limits.ts`, `server/connection.ts`, `server/service.ts`, `adapter.ts`,
  `uploads.ts`, `core/src/contracts/widget.ts`): the channel's public key (`external_id`, route
  kind `widget`) and its signing secret (sealed in the channel's secret box, rotated by
  `inbox.widget.rotateKey`, which revokes every session); a token is `<payload>.<signature>`
  (HMAC-SHA256, domain-separated), naming tenant, channel, session and expiry (24 hours), and is
  valid only while its `tenant.inbox_widget_sessions` row is neither revoked nor expired and the
  request's `Origin` is the session's and in the channel's allowed origins.
- **QINB.31 Widget routes.** `POST /api/inbox/widget/session` (`{ key }` and `Origin` → token and
  greeting), `POST /api/inbox/widget/messages` (token, text up to 2,000 characters, optional
  upload), `GET /api/inbox/widget/messages?after=` (token → the conversation's messages after a
  cursor, only `customer`, `member` and `ai` authors, only body, author kind and time). CORS only
  for the channel's origins. Limits through the shared counters (`countRequest`): 10 sessions per
  hour per IP and key, 30 messages per minute per session; `429` past them. Answers through
  polling (the source's `realtime.ts` is not ported; part 6's live updates are not merged).
- **QINB.32 Procedures.** Channel create and update for kinds `whatsapp`, `messenger`,
  `instagram` (each needs an `integration_connections` row of its connector, checked to be of the
  same tenant, connector and active) and `widget` (`allowedOrigins`, greeting); route claim on the
  account id; `inbox.whatsapp.templates.list`, `.sync`; `inbox.widget.rotateKey`; contract and
  handlers added to TINB's `inbox.ts` files, with `effect` and isolation inputs.
- **QINB.33 Isolation and permissions.** Attack cases added to
  `packages/server/test/isolation/inbox.test.ts`: Meta POST without or with a wrong signature
  stages nothing; the handshake with a wrong token; an entry naming tenant A's page lands only in
  A even when the same body also names tenant B's number (each in its own tenant); tenant B
  cannot create a channel on a connection of A; a widget token of tenant A with tenant B's key;
  a token from another origin; an expired and a revoked session; `GET` messages returns nothing
  of another conversation. Jobs in `isolation-jobs/inbox.ts`; `part-36.test.ts` extended.
- **QINB.35 Every channel resolves to the lead** (owner, 10 December 2026; design section 13
  L2, L6). Each adapter of this track stages its messages through TINB's `stageInbound`, and the
  ingest resolves the identity with `resolveLead` and the keys the channel proves: WhatsApp the
  sender's phone number (E.164); Messenger and Instagram none (a known identity keeps its lead, a
  new one gets a new lead with the profile name when the Graph returns it); the widget the email or
  phone the visitor gives in the session start (`POST /api/inbox/widget/session` accepts optional
  `name`, `email`, `phone`; given values are keys only after the visitor confirms them by the
  first message, never from later free text). A WhatsApp message from a number that is the phone
  key of an email lead joins that lead, so its timeline holds both platforms and its `channels`
  shows both. Tests: `packages/server/test/inbox/leads-channels.test.ts` (one person on WhatsApp,
  email and the widget ends with one lead and three channels). Steps TINB2S04, TINB2S05,
  TINB2S09.
- **QINB.34 No screen, no browser test; ported, recorded.** As TINB's QINB.18 and QINB.19.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 2 more tables, the Meta and widget routes, 2 more jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `3610`–`3612` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KINB4 Meta ingest | every recorded fixture of the source (WhatsApp, Messenger, Instagram) parsed to the source's expected result; 300 mixed webhooks over 3 tenants: 0 lost, 0 duplicates, 0 in a wrong tenant; answer p95 at most 150 ms | `pnpm test packages/server/test/inbox/meta/kpi.test.ts` |
| KINB5 window | 0 free-text sends outside the window in the window test set | `pnpm test packages/server/test/inbox/send/window.test.ts` |
| KINB6 widget | 0 accepted requests among the forged, expired, revoked and wrong-origin token cases | `pnpm test packages/server/test/inbox/widget/tokens.test.ts` |
| KINB13 cross-channel | the leads test set: every person on several channels with a proven shared key has one lead | `pnpm test packages/server/test/inbox/leads-channels.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

With `inbox.whatsapp`, `inbox.meta` or `inbox.widget` on: an administrator connects a WhatsApp
number, a Facebook page, an Instagram account or a website widget through the API, and their
messages join the same conversations as email. Pictures and files arrive as attachments. Members
answer from the same procedure; WhatsApp answers after 24 hours need a template. No new screen.

## Frozen clauses changed

None expected. `tenant.connector_calls`'s check is widened by a migration (part 8's design 10.1
foresaw it); if a frozen test reads the old list, the step records the change in
`docs/DECISIONS.md` with an independent review (the owner's standing consent).

## Out of scope

Embedded Signup and Meta OAuth (tokens are entered as connection secrets). WhatsApp voice notes'
transcription, calls, catalogue and payments messages. Instagram comments and Facebook posts. The
widget's embed script and look. Live updates by push (polling until part 6). Every screen.

## Decisions taken by default

- One Meta app for the platform (`META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` in
  the environment and `.env.example`); tenants connect their own numbers and pages to it. Without
  `META_APP_SECRET` every Meta POST is refused (`401`), as T09C does without its secret.
- A WhatsApp number, a page and an Instagram account are each a channel; one connection may serve
  a page and its Instagram account.
- The widget's allowed origins are exact `https://` origins, at most 10 per channel; `http://` only
  under `APP_ENV=test`.
- Media over 25 MiB or of a type the file store refuses is not stored.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB2 | TINB2S10 | Connect WhatsApp: phone number id, business account id, access token (write-only), the webhook URL and verify token to copy into Meta; status and last error | `inbox.channels.create` (kind `whatsapp`), `.update`, `connections.create` |
| TINB2 | TINB2S10 | Connect Messenger or Instagram: page id or Instagram account id, page token (write-only); status | `inbox.channels.create` (kinds `messenger`, `instagram`), `connections.create` |
| TINB2 | TINB2S10 | WhatsApp templates: list with status and language, "Sync now"; pick a template when the window is closed, fill its parameters | `inbox.whatsapp.templates.list`, `.sync`, `inbox.messages.send` (`template`) |
| TINB2 | TINB2S10 | Widget channel: allowed origins, greeting, key rotation, the snippet to copy | `inbox.channels.create` (kind `widget`), `.update`, `inbox.widget.rotateKey` |
| TINB2 | TINB2S09 | The chat widget on the customer's site: bubble, message list, input, upload | `POST /api/inbox/widget/session`, `POST` and `GET /api/inbox/widget/messages` |
| TINB2 | TINB2S08 | Attachments in the conversation view: images inline, other files to download | `inbox.messages.list`, `files.*` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINB2S01 | Tables | build | Tenant `3610`, `3611`, `3612`; Drizzle; row factories; `client-role.extras.json`; `ConnectorCallSource` widened; `packages/db/test/inbox-tables-2.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | QINB.20 |
| TINB2S02 | Keys, catalog, Meta shared code | build | Feature keys; catalog; `packages/server/src/inbox/meta/{signature,errors,media,graph}.ts` ported; `packages/server/test/inbox/meta/meta.test.ts`; `THIRD_PARTY.md` rows; `.env.example` lines. Proven by the test, `pnpm check` | opus, medium | opus, medium | QINB.21, QINB.22 |
| TINB2S03 | Connectors | build | `connectors/types/{whatsapp-cloud,meta-messaging}.ts`, `types/index.ts` lines, connector catalog texts; `packages/server/test/connectors/{whatsapp-cloud,meta-messaging}.test.ts`. Proven by the tests | opus, high | opus, high, independent (outgoing-call gate; Fable owed) | QINB.23 |
| TINB2S04 | WhatsApp adapter | build | `inbox/whatsapp/{adapter,credentials,send,webhook,events,fallback}.ts` ported; registry line; `packages/server/test/inbox/whatsapp/{adapter.test.ts,fake-graph.ts,fixtures.ts}`. Proven by the test | opus, high | opus, medium | QINB.24 |
| TINB2S05 | Messenger and Instagram adapter | build | `inbox/messenger/{adapter,credentials,send,webhook,events,guard}.ts` ported; registry lines; `packages/server/test/inbox/messenger/*`. Proven by the test | opus, high | opus, medium | QINB.27 |
| TINB2S06 | The Meta route and signals | build | `GET`/`POST /api/inbox/hooks/meta` in `routes/inbox-hooks.ts`; per-entry route mapping; signals in `inbox/signals.ts`; `packages/server/test/inbox/meta/hooks.test.ts` and `kpi.test.ts` (KINB4). Proven by the tests | opus, high | opus, high, independent (webhook-to-tenant mapping, signatures; Fable owed) | QINB.28 |
| TINB2S07 | Window and templates | build | `inbox/send/window.ts` ported; `inbox/whatsapp/templates.ts`, job `inbox.whatsapp.templates.sync`; window checks in `inbox.messages.send` and `inbox.send`; `packages/server/test/inbox/send/window.test.ts` (KINB5), `whatsapp/templates.test.ts`; isolation-jobs entry. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, medium | QINB.25, QINB.26 |
| TINB2S08 | Media and attachments | build | Job `inbox.media.fetch`; the `attachments` field in `inbox_message.json`; TINB's poll keeps attachment references; `packages/server/test/inbox/media.test.ts`; isolation-jobs entry. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, medium | QINB.29 |
| TINB2S09 | Widget sessions, tokens and routes | build | `inbox/widget/{token,origins,limits,connection,service,adapter,uploads,contract}.ts` ported; the three widget routes with CORS; `packages/server/test/inbox/widget/{units,service,tokens}.test.ts` (KINB6). Proven by the tests | opus, high | opus, high, independent (widget tokens, origins; Fable owed) | QINB.30, QINB.31 |
| TINB2S10 | Procedures | build | Channel kinds `whatsapp`, `messenger`, `instagram`, `widget` in create/update/remove; `inbox.whatsapp.templates.list`, `.sync`, `inbox.widget.rotateKey`; isolation inputs; `effect`; `packages/server/test/procedures/inbox-channels-2.test.ts`. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (permissions; Fable owed) | QINB.32 |
| TINB2S11 | Hardening | harden | The attack cases of QINB.33; `part-36.test.ts` extended; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | QINB.33 |
| TINB2S12 | Independent isolation review | review | An agent on `opus` at `high` that saw none of the work reviews the diff against `main`: signature before any write, the handshake, per-entry tenant mapping, connections checked to be the tenant's own, the widget token (domain separation, constant time, session row, origin, rotation), CORS, limits, media hosts in the connector policy; findings into `autobuild/FINDINGS.md`; lines in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TINB2S12` | opus, high | — | QINB.33 |
| TINB2S13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; the KINB4–KINB6 tests; `git diff --stat origin/main -- e2e` empty | opus, medium | opus, medium | all |
| TINB2S14 | Documents | docs | Added lines: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Connect a Meta channel"), `docs/RUNBOOK.md` (revoked token, Meta retries), `docs/HUMAN_TODO.md` (Meta app, App Review, `META_*` variables, `pnpm test:live packages/server/test/live/inbox-meta.live.test.ts`), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md` complete. Proven by `pnpm verify` | sonnet, medium | opus, medium | QINB.34 |

Order: TINB2S01, TINB2S02, TINB2S03. TINB2S04 and TINB2S05 after TINB2S03 (may run at the same
time). TINB2S06 after both. TINB2S07 after TINB2S04. TINB2S08 after TINB2S06. TINB2S09 after
TINB2S01 (independent of the Meta steps). TINB2S10 after TINB2S07 and TINB2S09. TINB2S11 to
TINB2S14 last, in that order. Independent reviews run on `opus` at `high` by an agent that did not
see the work and add a line to `autobuild/FABLE_OWED.md`; no step runs on `fable`.

## Must-close points handed over by TINB (11 December 2026, chain session)

TINB (inbox core, PR 44) left these open; TINB2 closes them before any inbox channel is switched on for a tenant, each with a test, and the security ones under the independent Opus-high review:
1. **Mailbox claimed without proof of ownership** (security): a tenant can register a mailbox/address it does not own; require proof (verification message or provider-side proof) before a route is active.
2. **Webhook timing reveals accounts** (security): answers for known and unknown routes must not differ measurably (constant-time lookup or uniform response path).
3. **Route lookup answers for suspended tenants** (security): suspended/closed tenants' routes are refused like unknown ones.
4. Route-release race between overlapping reconcile runs (needs a platform migration).
5. Poll clears the "route taken" error.
6. No `command_id` index on the outbound lookup.
7. The KINB1 test lets the state `again` through for main's `records.index.fill` only (60-second rule): replace with a test that waits for that job to end `done`, so no exception remains.
8. KINB1 stored p95 rose to 4,305 ms after merging main (target 5 s; 2,305 ms before): find the cause.
