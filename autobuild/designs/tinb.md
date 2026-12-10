# Unified inbox: tracks TINB, TINB2, TINB3, TINB4 (10 December 2026)

Source: the owner's decision of 10 December 2026 (`docs/DECISIONS.md`, line "OWNER (10 December
2026, relayed by the owner's conversation)") and the owner's update of the same day: split the
work when it is over about 20 steps, the first track ready to start with merged needs only.
Design: `docs/design/part-36.md`, section "Unified inbox (TINB), 10 December 2026". Port source
(builder rule 15): `https://github.com/Abdes77/customer-support`, branch `claude/autobuild`,
commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (read-only clone used for this design:
`/home/user/abdes77/customer-support`).

## Tracks

All priority 2, state `prepared`, branches `claude/final-build-<id in lower case>`.

| Id | Name | Part | Needs | Steps | Spec |
| --- | --- | ---: | --- | ---: | --- |
| TINB | Unified inbox core: conversations and messages as records, routes to the tenant, email over IMAP and SMTP, test channel, send jobs | 36 | T00, T02A, T03, T07A, T08A (all merged) | 16 | `autobuild/specs/TINB/SPEC.md` |
| TINB2 | Meta, WhatsApp and website chat channels | 36 | TINB | 14 | `autobuild/specs/TINB2/SPEC.md` |
| TINB3 | AI reply and human takeover | 36 | TINB | 12 | `autobuild/specs/TINB3/SPEC.md` |
| TINB4 | Lead matching across channels and AI lead qualification | 36 | TINB3 | 11 | `autobuild/specs/TINB4/SPEC.md` |

Needs, exactly: TINB needs only merged tracks (`T00` checks; `T02A` jobs; `T03` `commandId`,
history, cascade; `T07A` notify; `T08A` egress and the secret box). It starts today. TINB2 and
TINB3 need TINB only and may run side by side (different folders). TINB4 needs TINB3 (the model
seam `inbox/ai/model.ts` and the ported lead-field extraction use it) and, through it, TINB.

Lead-centred (owner, 10 December 2026, later the same day; design section 13): the inbox lists
leads, not conversations. TINB holds the `lead` record type, `resolveLead` (identities joined by
channel-proven email and phone keys), the lead state (unread, channels, latest message) and the
procedures `inbox.leads.list`, `.timeline`, `.markRead` (QINB.90 to QINB.96, added to its running
steps without renumbering). TINB2 resolves each new channel's identities to the lead (QINB.35);
TINB3 answers with the lead's cross-channel context and pauses the AI for the whole lead on a
member's reply (QINB.53); TINB4 matches and merges leads and qualifies on the whole lead history
(QINB.60 to QINB.71). New dependency: `libphonenumber-js` (MIT) for E.164 keys (TINB).

Unmerged tracks that are not needs but touch the same ground: T13C (AI adapter on
`@anthropic-ai/sdk`, prepared): TINB3 uses `askModel` as it is on `main` and works with or
without T13C (design D12). T10D (CRM depth, prepared) edits `templates/crm/objects/roles.json`
too. T02B (records table split, running) changes the record store's storage, not its API.

Steps total: 53 (TINB 16, TINB2 14, TINB3 12, TINB4 11). Migration numbers: tenant and platform
`3600`–`3609` TINB, `3610`–`3619` TINB2, `3620`–`3629` TINB3, `3630`–`3639` TINB4. Requirement
ids `QINB.1`–`QINB.19` (TINB), `QINB.20`–`QINB.39` (TINB2), `QINB.40`–`QINB.59` (TINB3),
`QINB.60`–`QINB.79` (TINB4).

## Ported files (source path → target path)

Source paths are under `packages/` of the source repository; targets under this repository.
Every copied file gets a `THIRD_PARTY.md` row: source URL and branch, commit `5e75fe36…`, licence
"owner's own code", changes made. The source's word `contact` is renamed `customer` (or
`identity`) everywhere (check `no-crm-code`); its ids, database access, jobs (Inngest), settings
registry and logger are replaced by `newId()`, `getTenantDb`/`commitChange`/the record store,
`@erp/jobs`, the inbox's own settings and the platform's error reporting.

### TINB

| Source | Target | Changes |
| --- | --- | --- |
| `core/src/contracts/channel.ts` | `packages/server/src/inbox/channels/contract.ts` | renames; `ChannelAdapter` of design 11; ids are plain lower-case UUIDs |
| `channels/test/src/adapter.ts`, `transport.ts`, `webhook.ts` | `packages/server/src/inbox/channels/test/` same names | secrets from the channel's secret box; route lookup |
| `channels/test/src/adapter.test.ts` | `packages/server/test/inbox/channels/test-channel.test.ts` | vitest of this repo |
| `channels/email/src/addresses.ts`, `classify.ts`, `compose.ts`, `config.ts`, `normalize.ts`, `thread.ts`, `body/clean.ts`, `body/html.ts`, `mime/build.ts`, `mime/parse.ts` | `packages/server/src/inbox/email/` same names | catalog text; logical directions in HTML; Gmail and Graph parts left out |
| `channels/email/src/net/address.ts`, `net/resolve.ts` | `packages/egress/src/socket.ts` | onto the gate's `ranges.ts` and `check.ts`; only what the gate lacks |
| `channels/email/src/providers/imap.ts` | `packages/server/src/adapters/mail-socket.ts` and `packages/server/src/inbox/email/mailbox.ts` | connect to the checked address; ports as interfaces |
| `channels/email/src/adapter.ts` | `packages/server/src/inbox/email/adapter.ts` | IMAP/SMTP only |
| `channels/email/src/server/sync.ts`, `process.ts`, `pipeline-parts.ts` (IMAP parts) | `packages/server/src/inbox/email/poll.ts` | a schedule slice with a cursor row |
| `channels/email/src/core.test.ts`, `adapter.test.ts`, `server/server.db.test.ts` (IMAP cases) | `packages/server/test/inbox/email/{core,transport,poll}.test.ts` | |
| `channels/email/src/testing/fixtures.ts`, `mail-server.ts` | `packages/server/test/inbox/email/{fixtures,mail-server}.ts` | test code only |
| `pipeline/src/ingest/ingest.ts` | `packages/server/src/inbox/ingest.ts` (+ `stage.ts`) | staging row, system record store |
| `pipeline/src/ingest/webhook.ts` | `packages/server/src/routes/inbox-hooks.ts` | Hono route, platform route lookup |
| `pipeline/src/ingest/signals.ts` (delivery statuses) | `packages/server/src/inbox/signals.ts` | statuses only; the rest in TINB2, TINB3 |
| `pipeline/src/outbound.ts` | `packages/server/src/inbox/outbound.ts` | `queueOutbound` |
| `pipeline/src/send/job.ts`, `prepare.ts`, `split.ts`, `deliveries.ts`, `pipeline/src/failures.ts` | `packages/server/src/inbox/send/` same names | `@erp/jobs`, per-part keys |
| `pipeline/src/sweeper.ts` | `packages/server/src/inbox/sweep.ts` | schedule |
| `pipeline/src/ingest/ingest.db.test.ts`, `send/send.db.test.ts`, `send/deliveries.db.test.ts`, `stuck.db.test.ts`, `units.test.ts` (split cases) | `packages/server/test/inbox/{ingest,send/job,sweep,send/split}.test.ts` | |

### TINB2

| Source | Target | Changes |
| --- | --- | --- |
| `channels/meta/src/signature.ts`, `errors.ts`, `media.ts`, `graph.ts` | `packages/server/src/inbox/meta/` same names | Graph calls through `callConnector`; `oauth.ts` not ported |
| `channels/meta/src/meta.test.ts` | `packages/server/test/inbox/meta/meta.test.ts` | |
| `channels/whatsapp/src/adapter.ts`, `credentials.ts`, `send.ts`, `webhook.ts` | `packages/server/src/inbox/whatsapp/` same names | connector `whatsapp_cloud` |
| `channels/whatsapp/src/server/connections.ts`, `events.ts`, `templates.ts`, `fallback.ts`, `jobs.ts` | `packages/server/src/inbox/whatsapp/` same names | tables `3611`; `voice.ts` not ported |
| `channels/whatsapp/src/adapter.test.ts`, `server/server.db.test.ts`, `testing/fake-graph.ts`, `testing/fixtures.ts` | `packages/server/test/inbox/whatsapp/` | |
| `channels/messenger-instagram/src/adapter.ts`, `credentials.ts`, `send.ts`, `webhook.ts`, `server/connections.ts`, `server/events.ts`, `server/guard.ts` | `packages/server/src/inbox/messenger/` same names | connector `meta_messaging` |
| `channels/messenger-instagram/src/adapter.test.ts`, `server/server.db.test.ts`, `testing/*` | `packages/server/test/inbox/messenger/` | |
| `channels/widget/src/adapter.ts`, `origins.ts`, `token.ts`, `uploads.ts`, `server/connection.ts`, `server/limits.ts`, `server/service.ts` | `packages/server/src/inbox/widget/` same names | polling instead of `realtime.ts`; files through the platform's file store |
| `core/src/contracts/widget.ts` | `packages/server/src/inbox/widget/contract.ts` | |
| `channels/widget/src/units.test.ts`, `service.db.test.ts` | `packages/server/test/inbox/widget/` | |
| `pipeline/src/send/window.ts` (+ `window.db.test.ts`) | `packages/server/src/inbox/send/window.ts` | 24-hour rule of WhatsApp and Meta |
| `pipeline/src/ingest/signals.ts` (echo, watermark, revoked) | `packages/server/src/inbox/signals.ts` | adds the Meta signals |

### TINB3

| Source | Target | Changes |
| --- | --- | --- |
| `core/src/contracts/engine.ts` | `packages/server/src/inbox/ai/contract.ts` | |
| `ai/src/engine/engine.ts`, `situation.ts`, `hints.ts`, `tools.ts` | `packages/server/src/inbox/ai/engine/` same names | model through `inbox/ai/model.ts`; tools read only the given conversation |
| `ai/src/guard/guard.ts`, `money.ts`, `parse.ts` | `packages/server/src/inbox/ai/guard/` same names | |
| `ai/src/prompt/build.ts`, `business-block.ts`, `conversation.ts`, `text.ts`, `turn-context.ts`, `fingerprint.ts`, `playbook-block.ts`, `placeholder-playbooks.ts`, `core/index.ts`, `core/reply-v1.ts` | `packages/server/src/inbox/ai/prompt/` same names | knowledge and booking parts left out |
| `ai/src/tools/definitions.ts` | `packages/server/src/inbox/ai/tools/definitions.ts` | scheduling and integration tools left out |
| `ai/src/hours.ts` | `packages/server/src/inbox/ai/hours.ts` | |
| `ai/src/model/types.ts`, `scripted.ts` | `packages/server/src/inbox/ai/model.ts`, `packages/server/test/inbox/ai/scripted.ts` | seam over `askModel`; `anthropic-client.ts`, `offline.ts`, `from-env.ts`, `pricing.ts`, `call.ts` not ported |
| `settings/src/registry/persona.ts`, `hours.ts`, `guardrails.ts`, `conversation.ts`, `handoff.ts` | `packages/server/src/inbox/ai/settings.ts` | one zod schema in `tenant.inbox_settings.ai` |
| `handoff/src/takeover/locks.ts`, `opt-out.ts`, `facts.ts`, `text.ts`, parts of `domain.ts` and `service.ts` | `packages/server/src/inbox/handoff/` | alerts become notification kinds; transports, emergency, follow-ups not ported |
| `pipeline/src/reply/claim.ts`, `generate.ts`, `commit.ts`, `job.ts`, `presence.ts` | `packages/server/src/inbox/ai/reply/` same names | job `inbox.reply`; `queueOutbound` |
| `ai/src/engine/engine.test.ts`, `guard/guard.test.ts`, `prompt/render.test.ts`, `prompt/playbook-block.test.ts`, `prompt/prompt-versions.test.ts`, `tools/definitions.test.ts`, `hours.test.ts`, `conversations.test.ts`, `testing/{fixtures,scripts,conversations}.ts`, `handoff/src/units.test.ts` (takeover and opt-out), `pipeline/src/reply/reply.db.test.ts`, `composition/handoff.db.test.ts` | `packages/server/test/inbox/ai/`, `test/inbox/handoff/` | |

### TINB4

| Source | Target | Changes |
| --- | --- | --- |
| `core/src/contracts/lead.ts` | `packages/server/src/inbox/leads/contract.ts` | |
| `leads/src/assess/assess.ts`, `criteria.ts`, `merge.ts`, `service-area.ts`, `text.ts` | `packages/server/src/inbox/leads/assess/` same names | |
| `ai/src/lead-fields.ts` | `packages/server/src/inbox/leads/fields.ts` | model through the TINB3 seam |
| `settings/src/registry/qualification.ts`, `scoring.ts` | `packages/server/src/inbox/leads/settings.ts` | `tenant.inbox_settings.leads` |
| `leads/src/store/lead-store.ts`, `handlers.ts`, `jobs.ts`, `observer.ts` | `packages/server/src/inbox/leads/{write,job}.ts` | the record store through the lead map; job `inbox.leads.assess` |
| `leads/src/assess/leads.test.ts`, `rules.test.ts`, `store/store.db.test.ts`, `ai/src/lead-fields.test.ts`, `pipeline/src/composition/leads.db.test.ts` | `packages/server/test/inbox/leads/` | |

Not ported (out of scope now): `packages/integrations`, `scheduling`, `knowledge`, `evals`,
`widget-embed`, `apps/web`, `channels/email` Gmail and Microsoft providers (`providers/gmail.ts`,
`microsoft.ts`, `oauth.ts`, `http.ts`, `server/oidc.ts`, `push.ts`, `watch.ts`, `tokens.ts`,
`oauth-state.ts`), `channels/whatsapp/src/server/voice.ts`, `ai/src/photos`, `ai/src/dry-run`,
`leads/src/dry-run.ts`, `leads/src/report`, `handoff/src/emergency`, `follow-ups`, `alerts`,
`transports`, `pipeline/src/retention`, `load`, `trace.ts`, `limits` (the platform's limits apply),
`inngest`, `packages/jobs`, `packages/db`, `packages/settings` (beyond the schemas named above),
`packages/observability`.

## Dependencies and licences

Read from the npm registry on 10 December 2026 (`npm view <pkg> license`).

| Package | Licence | Use | Track |
| --- | --- | --- | --- |
| `imapflow` | MIT | IMAP client, runtime, only in `adapters/mail-socket.ts` | TINB |
| `nodemailer` | MIT-0 | SMTP client, runtime, only in `adapters/mail-socket.ts` | TINB |
| `postal-mime` | MIT-0 | MIME parsing, runtime | TINB |
| `htmlparser2` | MIT | HTML to text, runtime | TINB |
| `libphonenumber-js` | MIT | phone keys in E.164, runtime | TINB |
| `imapkit` | MIT | fake IMAP server, development only | TINB |
| `smtp-server` | MIT-0 | fake SMTP server, development only | TINB |
| `@anthropic-ai/sdk` | Apache-2.0 (the registry's field today; T13C's spec says MIT) | not added by these tracks: TINB3 uses the platform's `askModel`; T13C adds it | — |

Transitive dependencies checked: `imapflow` brings `pino`, `libmime`, `libqp`, `libbase64`,
`socks`, `iconv-lite`, `encoding-japanese` (all MIT) and `@zone-eu/mailsplit`
(`(MIT OR EUPL-1.1+)`, which `tools/checks/licences.mjs` accepts through the MIT side);
`htmlparser2` brings `domhandler`, `domutils`, `entities`, `domelementtype` (BSD-2-Clause). Every
version is pinned exactly, at least two weeks old when the step runs (`tools/checks/pins.mjs`):
`nodemailer` 10.6.6 and `@anthropic-ai/sdk` 1.19.0 were published on 9 December 2026, so the step
picks an older release. The source repository has no third-party file copied into it (no
copyright or SPDX line found in its `packages/**/*.ts`), so every ported file is the owner's own
code.

## Screens for later

For `autobuild/UI_DEFERRED.md` (each track's documents step adds its rows).

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB | TINBS11 | Inbox settings: bound or not, issues by key, "Bind" | `inbox.settings.get`, `inbox.settings.bind` |
| TINB | TINBS11 | Channels page: list, add, edit, pause, remove a mailbox or test channel (secrets write-only), "Test connection" | `inbox.channels.list`, `.create`, `.update`, `.remove`, `.test` |
| TINB | TINBS11 | Inbox page: leads (not conversations), newest message first, each with the icons of every platform it used, the latest message, the unread count; filters; paging | `inbox.leads.list` |
| TINB | TINBS11 | Lead view: all the lead's conversations on all platforms as one timeline; reply on the latest or a chosen platform; mark read; conversation status and assignee; retry a failed message | `inbox.leads.timeline`, `inbox.leads.markRead`, `inbox.messages.send`, `.retry`, `inbox.conversations.setStatus`, `.assign` |
| TINB | TINBS11 | Test channel console: write as a customer, see the answer | `inbox.test.receive`, `inbox.messages.list` |
| TINB2 | TINB2S10 | Connect WhatsApp: phone number id, business account id, access token (write-only), webhook URL and verify token to copy; status | `inbox.channels.create` (kind `whatsapp`), `connections.*` |
| TINB2 | TINB2S10 | Connect Messenger or Instagram: page id or Instagram account id, page token (write-only); status | `inbox.channels.create` (kinds `messenger`, `instagram`) |
| TINB2 | TINB2S10 | WhatsApp templates: list with status and language, "Sync now"; choose a template when the 24-hour window is closed | `inbox.whatsapp.templates.list`, `.sync`, `inbox.messages.send` (`template`) |
| TINB2 | TINB2S10 | Widget channel: allowed origins, greeting, key rotation, the snippet to copy | `inbox.channels.create` (kind `widget`), `.update`, `inbox.widget.rotateKey` |
| TINB2 | TINB2S09 | The chat widget itself on the customer's site (embed script, bubble, message list, input) | `POST/GET /api/inbox/widget/*` |
| TINB2 | TINB2S08 | Attachments in the conversation view (images inline, files to download) | `inbox.messages.list`, `files.*` |
| TINB3 | TINB3S08 | AI settings: on or off for the tenant, mode per channel (`off`, `draft`, `auto`), persona, hours, guardrails | `inbox.ai.settings.get`, `.set`, `inbox.channels.update` |
| TINB3 | TINB3S08 | In the lead view: AI state, "Take over" and "Give back", drafts to approve, edit or discard | `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft` |
| TINB4 | TINB4S08 | Lead settings: bind the assessment map, criteria, service area, scoring | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set` |
| TINB4 | TINB4S08 | In the lead view: the assessment (score, qualified, reasons, missing facts), "Assess now" | `inbox.leads.assessment.get`, `inbox.leads.assessNow` |
| TINB4 | TINB4S08 | Possible duplicates: two leads side by side with the shared key; merge or dismiss | `inbox.leads.suggestions.list`, `.accept`, `.dismiss`, `inbox.leads.merge` |

## What remains in TCH after the split

Track TCH ("Channels and lead bot", part 36, priority 9, needs every other track, built last)
keeps: SMS (inbox and alerts, Twilio); Gmail and Microsoft 365 mailboxes by OAuth (push, watch,
token refresh); integrations and CRM connectors (HubSpot, Jobber and the others of the source's
`packages/integrations`); calendar booking and scheduling; the knowledge crawl and its use in
replies; evaluations and dry runs; the widget embed script and its look (`packages/widget-embed`);
voice notes; photo analysis; emergency escalation and follow-ups; the source's outgoing webhooks
(part 9's T09E covers outgoing webhooks of the platform). Its note in `autobuild/tracks.json`
should name these and point at this file. Every screen of TINB to TINB4 waits with the other
screens for the owner's mockups.

## For the chain session (`autobuild/tracks.json`, not edited here)

- Add TINB (needs `T00`, `T02A`, `T03`, `T07A`, `T08A`; 16 steps), TINB2 (needs `TINB`; 14),
  TINB3 (needs `TINB`; 12), TINB4 (needs `TINB3`; 11); part 36, priority 2, state `prepared`.
- TCH: scope reduced as above; needs gain `TINB`, `TINB2`, `TINB3`, `TINB4`.
- Shared files: `templates/crm/objects/roles.json` (TINB, TINB4, T10D); `tools/checks/egress-allow.json`
  (TINB, T13C); `packages/config/src/features.ts`, `packages/server/src/jobs/index.ts`,
  `packages/server/src/routes/index.ts`, `system-importers.allow.json`,
  `docs/contracts/permissions.md` (record lines), `THIRD_PARTY.md`, `pnpm-workspace.yaml` and
  `pnpm-lock.yaml` (many tracks; a merge keeps both sides, then `pnpm install`).

## Conflicts and risks

- **TINB is already running** when the lead-centred requirement arrived. QINB.90 to QINB.96 are
  added to its existing steps (TINBS01 or the next open step for migration `3606`, TINBS02,
  TINBS07, TINBS09, TINBS11, TINBS13, TINBS16); its planner re-plans the briefs not yet run.
- **Wrong joins are worse than missed ones.** Two people sharing a phone or an office email
  would become one lead. Only channel-proven keys join automatically; a merged lead is never
  deleted (`merged_into`), and undoing a merge is later work.

- **Records as messages: volume.** Every message is a record of a `json` storage type in the
  shared records table. A busy tenant writes thousands a day; K3 is measured at 2,000,000
  records in one tenant, and the inbox adds to that count. T02B (records table split, running)
  and TS10 (generated tables for large types, waiting for its trigger) are the platform's answer;
  the message type is the first candidate for its own table. The ingest KPI (KINB1) and K3 are
  measured by TINB's acceptance.
- **Record store writes are separate transactions.** The staging row, the record and the state
  update cannot share one transaction (design D3). The ids-first order, `commandId` and the
  sweeper make it safe; a reviewer must check the order in every writer.
- **No unique key on records.** Dedupe relies on the operational table's unique index, not on
  the record store (T03's `unique` fields could add one later).
- **Frozen contract.** `docs/contracts/permissions.md` §6.1 gains an importer of
  `@erp/records/system`; perhaps `platform-api.test.ts` gains four functions. Record lines and an
  independent review are planned (TINBS02, TINBS01).
- **Mail servers outside the gate.** IMAP and SMTP are not HTTPS; `resolveSocketTarget` and the
  single allowed file are the gate's rules applied to sockets. `imapflow` and `nodemailer` open
  their own sockets, so the connection must use the checked address, not the host name (a second
  DNS answer could differ). A reviewer checks this (TINBS04).
- **T09C overlap.** T09C sends the tenant's mail from its domain through Resend; the inbox answers
  through the mailbox's SMTP (design D10). The suppression list is shared; the daily limit is
  not (the inbox has its own constant). Inbound email through Resend's inbound webhooks was
  considered and rejected: the owner asked for IMAP and SMTP, and it would need a domain's MX.
- **T07A naming.** `notifications.inbox` is the notification inbox; the unified inbox uses keys
  `inbox.*` and the label "Conversations".
- **T08A connector calls.** TINB2 widens `tenant.connector_calls.source` to add `inbox` (a check
  constraint dropped and added wider in `3612`; the old values stay valid). Part 8's design 10.1
  foresaw it.
- **T13C.** It changes `adapters/model.ts` and adds `AI_TASKS`. TINB3 does not edit the adapter;
  whichever of T13C and TINB3 merges second adds `inbox.reply` and `inbox.leads` to `AI_TASKS`.
  T13C's spec gives `@anthropic-ai/sdk` as MIT; the registry says Apache-2.0 today; both are
  allowed.
- **T10D.** Both add record types to `templates/crm` and lines to `roles.json`; TINB uses fixed
  ids in a part-36 block (`...036001` and up) so the two cannot pick the same id.
- **No-CRM check.** The source uses `contact` everywhere; a mechanical rename is part of every
  port step, and `pnpm check` fails until it is done.
- **Meta app.** No Meta app exists in `docs/ACCOUNTS.md`. TINB2 runs on recorded fixtures and a
  fake Graph; the live check waits in `docs/HUMAN_TODO.md`. Meta's App Review for messaging
  permissions takes weeks: the owner should start it early.
- **AI cost.** AI replies count against `limits.aiRequests` (default 200 a day); a busy inbox
  will reach it. Part 6's T06D (AI beyond the allowance, billed by a meter) is not a need; until
  it merges, the reply job stops at the limit and leaves the conversation to members (TINB3).
- **Personal data outside records.** `tenant.inbox_identities` holds the customer's channel id,
  name, phone and email for matching. T12I (erasure of one person, prepared) must erase these
  rows too; TINB's documents step writes that into `docs/RUNBOOK.md` and TINB's report names it
  for the chain session.
- **Tenant deletion.** `platform.inbox_routes` rows reference `platform.tenants`; T11F (deletion,
  prepared) must release them. Until then the reconcile job and the purge leave no route to a
  missing channel of a live tenant; a deleted tenant's rows block re-use of its account ids, which
  is a line for T11F.
