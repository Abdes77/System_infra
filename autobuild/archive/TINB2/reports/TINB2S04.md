STATUS: DONE

# TINB2S04: WhatsApp adapter: webhook parsing, sends through the connector, phone keys

## Done when

1. `pnpm verify` exits 0 within 900 s.
   Ran it twice, each time with nothing else running. Second run (the final tree):
   `verify: pnpm test ok in 880.0 s`, `verify: ok in 880.2 s`, `EXIT 0`, `Test Files 898 passed | 18 skipped (916)`.
   The first run was `verify: ok in 902.5 s` with `EXIT 0`. Only one identifier was renamed between the two runs, so the difference is run-to-run timing on this 4-CPU machine. Earlier steps' reports give 849 to 862 s for the same command. The new files take little time inside verify: see "Durations" below.
2. `pnpm test packages/server/test/inbox/whatsapp packages/server/test/inbox/send/job.test.ts` passes, with at least 17 cases in `adapter.test.ts`.
   `Test Files 4 passed (4)`, `Tests 53 passed (53)`. `adapter.test.ts` has 24 cases, `send.test.ts` 4, `leads.test.ts` 1, and `job.test.ts` keeps its 24 cases, unchanged and passing.
3. `pnpm check:no-crm-code` exits 0: `no-crm-code ok: 957 files`.
4. The report lists each source test case and where it went: see "Case map" below.

### Durations (vitest's JSON from the verify run; the time a file's hooks take before its first test is not counted)
- `packages/server/test/inbox/whatsapp/adapter.test.ts`: 0.14 s (no database; about 3 s as a lone run, mostly imports)
- `packages/server/test/inbox/whatsapp/send.test.ts`: 1.44 s (about 6 s as a lone run, including the tenant set-up in `beforeAll`)
- `packages/server/test/inbox/whatsapp/leads.test.ts`: 0.53 s (about 5 s as a lone run, including the tenant set-up)
- `packages/server/test/inbox/send/job.test.ts` (existing): 13.3 s, unchanged

## What was built
- `packages/server/src/inbox/whatsapp/adapter.ts`: the `ChannelAdapter` of kind `whatsapp`, with `CHANNEL_CAPABILITIES.whatsapp` (text limit 4,096). It provides `parse`, `send`, `markRead`, `sendTyping` and `connectorSendFailure`. It has no `verify`.
- `webhook.ts`: `parseWhatsAppEntry(entry, now)` is what the Meta route (TINB2S06) calls for each entry. `parseWhatsAppWebhook(rawBody, now)` handles a whole body. It produces messages, statuses, `human_agent_replied` for coexistence echoes, and the account signals.
- `send.ts`: the text, button, list and template bodies.
- `credentials.ts`: the zod shape of the connection settings `phoneNumberId` and `businessAccountId`.
- `events.ts`: `revokesAccess`, and the mapping of template, account and quality changes to `provider_event`, plus `connection_revoked`.
- `packages/server/src/inbox/channels/connector-transport.ts`: `ConnectorTransport` with `call(operation, input, idempotencyKey)`, which calls `callConnector` with `source: 'inbox'` and returns its `ConnectorCallResult`, including `detail`. The transport carries a brand, so opened secrets are never mistaken for a transport.
- `inbox/send/job.ts`, step 6: when the channel row has a `connection_id`, the adapter gets this transport as `credentials`, bound to that connection, the actor and the tenant's features (read from `tenant_runtime`). The part's key `inbox.send:<id>:<part>` goes out as the `idempotency-key` header. Channels without a connection still open their sealed secrets exactly as before.
- Registered in `inbox/channels/registry.ts`.
- Catalog texts are under `whatsapp.*` in `inbox/locales/en.json`.
- `metaChannel(t, kind, { externalId })` added to `test/inbox/support.ts`. It creates the connection with `createConnection` (the right connector, the account ids in its settings, the token sealed), grants the connector's feature, inserts the channel row with `connection_id`, and claims the route. `releaseFixtureRoutes` now releases routes of any kind.
- Tests in `packages/server/test/inbox/whatsapp/`: `fixtures.ts` and `fake-graph.ts` (ported; the fake now serves the egress package's HTTPS test server, which the real gate reaches), `adapter.test.ts`, `send.test.ts` and `leads.test.ts`.

Rule 14 search: none. This step ports the owner's code under rule 15, and the Meta request and error code already exist on main (`inbox/meta/*`, the `whatsapp_cloud` connector), so no generic package was needed.
Reuse before port: the channel contract, registry, `stageInbound`, `resolveLead` (unchanged; `PROVEN_KEY_KINDS.whatsapp` already holds `phone`), the send job, `callConnector`, the `whatsapp_cloud` connector (including its `readBody`), `inbox/meta/errors.ts` and `signature.ts`, and `optionsAsText`. These are recorded in docs/DECISIONS.md, including the line the brief asks for.

## Case map: source `packages/channels/whatsapp/src/adapter.test.ts` (21 cases)
1. "verifies Meta's signature and refuses a forged one": kept in adapter.test.ts. It calls `verifyMetaWebhook` directly, which is what the Meta route uses, and asserts the adapter has no `verify`.
2. "answers the subscription handshake": kept in adapter.test.ts, also through `verifyMetaWebhook`.
3. "text": kept, with the source's expected result.
4. "image, video, document, sticker and audio …": kept.
5. "location": kept.
6. "button and list replies, and template quick-reply buttons": kept.
7. "reactions, added and removed": kept.
8. "contact cards become text, unknown types are kept as unsupported": kept. The text is the same, now from the catalog.
9. "identifies a customer by BSUID, and by phone …": kept, plus E.164 checks.
10. "skips system notices": kept.
11. "reads several messages and statuses of one delivery": kept.
12. "refuses what is not a WhatsApp webhook, ignores other objects": kept. The error code is now `VALIDATION` (this platform's `ValidationError`) instead of the source's `validation_failed`.
13. "maps sent, delivered, read and failed": kept.
14. "turns a reply from the WhatsApp Business app into a human-agent signal": kept. `contactExternalId` is now `identityExternalId`.
15. "passes template, account and quality updates on as provider events of the WABA": kept, and extended with `connection_revoked` for PARTNER_REMOVED, none for REINSTATE, and `revokesAccess` checks.
16. "sends text to a BSUID or a phone number, without link previews": kept. It now goes through the connector and the gate to the fake Graph, and also asserts the token header and the idempotency key.
17. "offers up to three short options as reply buttons": kept.
18. "uses a list for more options or longer titles, and text when nothing fits": kept.
19. "uploads media from storage and sends it by id": changed to "refuses media before anything is sent". Outbound media uploads are out of scope: the result is `media_unavailable` and no call is made.
20. "sends templates with named or positional parameters": kept.
21. "reports Meta's refusals as the pipeline expects": kept, with the same codes, retryable flags and waits. Two changes: the message is now catalog text instead of Meta's text, and `missing_credentials` now means "no connector transport". Added: Meta's text and the token never reach the failure, and the codes used when no answer came back.
22. "marks messages read and shows typing on the newest customer message": kept, plus a failed `mark_read` throwing `WhatsAppCallError`.
23. "downloads an inbound attachment by media id with the number's token": left out. Media downloads belong to TINB2S08b, and `fetchAttachment` is not ported.

Cases added in adapter.test.ts: `parseWhatsAppEntry` per entry; the adapter registered with the contract capabilities (limit 4,096).

## Case map: source `server/server.db.test.ts` (14 cases)
- "Embedded Signup", 4 cases → TINB2S10: "exchanges the code, checks the number, subscribes, registers and stores the connection", "refuses a number that is not in the account, and stores nothing", "keeps a number whose registration failed, marked with the error", and "disconnects: no more messages, and the token is gone". TINB2S10 covers the proof of control and the disconnect; the code exchange is not ported.
- "templates", 1 case → TINB2S07: "creates templates with named parameters from the fixed list, and syncs them".
- "account events", 1 case → TINB2S06: "revokes every number of an account the business removed the app from, and records quality". The mapping to signals is tested here.
- "window fallback", 4 cases → TINB2S07: "has nothing to offer until the business names a template", "fills the follow-up template from the conversation", "uses the staff template for a person's reply", and "refuses a template that is not approved, missing, or has parameters it cannot fill".
- "voice messages", 4 cases → not ported: "asks the customer to type by default, or without a transcriber", "transcribes when the business wants it, and falls back when that fails", "reads Deepgram's answer", and "matches the fixture's voice note".

## New DB-level proofs
- `send.test.ts` (4 cases):
  - A member's reply is queued with `queueOutbound` on a WhatsApp conversation (`metaChannel`) and sent by `runSend`, which goes through `callConnector`, the gate and the fake Graph. The checks: exactly one send, the body as expected, the token only in the `authorization` header, the key `inbox.send:<id>:0`, the part's `wamid.SENT-n` stored and the row `sent`, and one `tenant.connector_calls` row with source `inbox`, POST, graph.facebook.com and status 200. Outbox, call and audit rows contain no token.
  - A run cut off after the part was stored, run again (claim expired) and once more: one send in total, one call row.
  - A rate limit (130429) causes `SendRetryError`, the row goes back to `queued`, and the retry delivers once. Both attempts carry the same key.
  - A closed window (131047) ends `failed` with `meta_131047` and is not retried.
- `leads.test.ts`: a lead is made through the test channel with phone +16505551234. The WhatsApp fixture from that `wa_id` then joins the same lead. The lead's `channels` becomes `['whatsapp', 'test']` (the field's option order), and the WhatsApp conversation's lead is that lead.

Deviations:
- The sender's `externalId` is the BSUID when Meta gives one, otherwise the `wa_id`. This follows the source and its fixtures' expected results; the brief says "the wa_id". `phone` is always the E.164 `wa_id` when it is known, so the lead key is unaffected. Recorded in DECISIONS.
- `connection_revoked` comes from account events that revoke access, and names the WABA id, the only account such an event names. An auth failure on a send (for example `meta_190`) is a lasting failure with its catalog message; raising the signal is TINB2S06's. Recorded in DECISIONS.
- `packages/server/src/inbox/send/prepare.ts` is outside Owns. It now also reads `connection_id`, which the job needs; this is wiring only.
- `inbox/locales/en.json` gained a `whatsapp` block of catalog texts. The project rules require catalog text, and the brief does not list the file.
- The "For the reviewer" row of `autobuild/FABLE_OWED.md` is not written here. Rule 11 allows a builder to write only its own report under `autobuild/`, and the commit hashes do not exist until the orchestrator commits. The reviewer appends it as the brief describes.

Skipped: none. No new live check was needed: sends go through the existing `whatsapp_cloud` connector, whose live check belongs to TINB2S03.

UI_DEFERRED: none. This step has no screen.
