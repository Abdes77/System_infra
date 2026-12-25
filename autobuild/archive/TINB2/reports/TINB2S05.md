STATUS: DONE

# TINB2S05 · Messenger and Instagram adapter: parsing, echoes, watermarks, sends

## Done when

1. `pnpm verify` exits 0 within 900 s.
   Run twice in the background (`(time pnpm verify)`). The second run: `verify: pnpm check ok in 58.1 s`,
   `Test Files 901 passed | 18 skipped (919)`, `Tests 32618 passed | 32 skipped (32650)`,
   `verify: pnpm test ok in 829.1 s`, `verify: ok in 829.3 s`, `exit 0`.
   The first run also exited 0 but took `verify: ok in 908.5 s`. Nothing changed between the two runs, so the
   difference is run-to-run timing on this machine. TINB2S04's report shows the same spread (902.5 s, then 880.0 s).
   My three new files take about 2.1 s of the suite in total (see "Durations").
2. `pnpm test packages/server/test/inbox/messenger` passes, with at least 30 cases in `adapter.test.ts`.
   Output: `Test Files 3 passed (3)`, `Tests 50 passed (50)`. `adapter.test.ts` has 46 cases, `send.test.ts` 2 and
   `profile.test.ts` 2.
3. `pnpm test packages/server/test/inbox/ingest.test.ts` passes.
   Output: `Test Files 1 passed (1)`, `Tests 16 passed (16)`.
4. `pnpm check:no-crm-code` exits 0.
   Output: `no-crm-code ok: 963 files`. The case map is below.

## Durations of the new test files (from verify's vitest.json)

- `packages/server/test/inbox/messenger/adapter.test.ts`: 0.12 s (46 cases)
- `packages/server/test/inbox/messenger/send.test.ts`: 1.06 s (2 cases)
- `packages/server/test/inbox/messenger/profile.test.ts`: 0.97 s (2 cases)

## What was built

- `packages/server/src/inbox/messenger/`, ported from the source's `packages/channels/messenger-instagram/src`:
  - `adapter.ts`:
    - Two adapters, `messenger` and `instagram`, with the contract's `CHANNEL_CAPABILITIES` (text limits 2,000 and 1,000), plus `createMetaMessagingAdapter`.
    - `send` goes through the `ConnectorTransport` to `meta_messaging`'s `send_message`. A missing transport gives `missing_credentials`; media gives `media_unavailable`; templates and emails give `unsupported_message`.
    - `sentAt` is taken before the request.
    - `markRead` and `sendTyping` send sender actions; a failure throws `MetaMessagingCallError`, which carries the code only.
    - `profileName` calls `user_profile` and returns the name, else the username, else null. It never throws on a refusal.
  - `webhook.ts`:
    - Reads messages, quick replies, postbacks, reactions, story replies and mentions, shares and referrals, and the like sticker.
    - Echoes: our own app id, or our marker with no contradicting app id, is skipped. Another app's id is `human_agent_replied` `external`. An echo without an app id (Instagram), or with any id when `META_APP_ID` is unset, is `unverified`, except the Page inbox's own app ids, which stay `external`.
    - Delivery and read watermarks become `delivery_watermark` signals; deliveries and Instagram's seen with ids become statuses.
    - `standby` events are marked `metadata.standby`.
    - `parseMetaMessagingEntry` parses one entry at a time, for the Meta route (TINB2S06).
  - `send.ts`: `fitText` (also keeps Instagram text within 1,000 bytes), `textMessage`, `messagingTypeFor` (`RESPONSE` or `HUMAN_AGENT`, decided from `sentByHuman` and `standardWindowOpen`), `sendInput` and `senderActionInput`.
  - `credentials.ts`: the zod settings of the connection (`pageId`, `instagramAccountId`), `PAGE_INBOX_APP_IDS`, the send marker and `metaAppIdFromEnv`.
  - `events.ts`: `policy_enforcement` becomes a `provider_event` signal.
  - `guard.ts`: `metaChannelGuard`, a pure function returning `another_app_in_control` or `story_reply_ignored`. It is exported for TINB3 and contains no AI code.
- `inbox/channels/contract.ts`: the optional method `profileName?(channel, identityExternalId)`.
- `inbox/channels/registry.ts`: both adapters are registered.
- `inbox/ingest.ts`: `withProfileName` runs before step 2, after the binding check, with no transaction open. It calls the adapter only when all of these hold:
  - the message has no name,
  - the channel has a `connection_id`,
  - its adapter has `profileName`,
  - no identity with that external id exists yet on the channel (checked with one read).

  It makes one call through `connectorTransport`, using the tenant's features. Any failure or refusal leaves the message as it was. There is no retry and no lock is held.
- The one model for connection and account ids: the connection is only in `connection_id`; the Page id and Instagram account id are in the connection's settings. The channel's `external_id` is the Page id (Messenger) or the Instagram account id (Instagram), as `metaChannel` makes it. Both kinds send through the Page: the connector reads `pageId` from the settings.
- The tests in `packages/server/test/inbox/messenger/` all run on `metaChannel` or the real gate:
  - `fixtures.ts` and `fake-graph.ts`, ported from the source's `testing/`. The fake is a local HTTPS test server reached through the real outgoing-call gate.
  - `adapter.test.ts`.
  - `send.test.ts`: a member's reply goes through `inbox.send`, the connector and the gate to the fake Graph. It checks there is exactly one call record with source `inbox`, the key goes out both as the idempotency key and as `metadata`, the token appears in no trail, and a run cut off after the part was stored sends nothing twice.
  - `profile.test.ts`: the new lead and the conversation get the Graph's name, and a second message makes no call. A failing call (500) and a refusal (an unknown person) still store the message, with no name and no retry.

## Reuse (rules 14 and 15)

- Ported from the owner's repository (commit 5e75fe36…, branch `claude/autobuild`). No npm search was made, because the owner's source covers the whole step. Each copied file has a THIRD_PARTY.md row.
- Reused rather than ported:
  - the channel store, `stageInbound`, `resolveLead` and the connector transport. Recorded in DECISIONS as the brief asked: "TINB2S05: reuse existing channel store, stageInbound, resolveLead and the connector transport instead of port of messenger-instagram/src/server/connections.ts and the source's per-channel ingest".
  - the WhatsApp adapter's `connectorSendFailure` (with `inbox/meta/errors.ts`'s subcodes);
  - the connector's own `RESPONSE`/`HUMAN_AGENT_TAG` constants;
  - the send job's `optionsAsText` (instead of the source's `appendOptions`);
  - WhatsApp's `GraphId` and `compact`;
  - `verifyMetaWebhook`/`metaSignature`;
  - the WhatsApp test fake's `graphTransport`.
- No second transport, no second `stageInbound` and no second `resolveLead`.

## Case map: the source's `adapter.test.ts` (38 cases) → `packages/server/test/inbox/messenger/adapter.test.ts`

All kept cases use the source's expected results. The source's `contactExternalId` is now `identityExternalId`.

**Webhook verification** (now "webhook verification (I1), by the Meta route"; both use `verifyMetaWebhook` because the adapters have no `verify`)
1. "refuses a body signed with another secret or changed after signing": kept.
2. "answers the subscription handshake only with the right token": kept.

**Inbound fixtures, every kind**
3. text: kept.
4. quick-reply taps and postbacks: kept.
5. `it.each` image/video/audio/file: kept (4 runs).
6. like sticker: kept.
7. shared links: kept.
8. inline reply and ad referral: kept.
9. story replies and mentions: kept.
10. ephemeral, unsupported, deleted and notices: kept.
11. reactions and removal: kept.
12. standby: kept, with a check that a normal message is not marked.
13. several entries: kept.
14. other object and not a webhook: kept. The refusal is asserted as `ValidationError` (`code: 'VALIDATION'`) instead of the source's message text.

**Echoes**
15. our own app: kept.
16. Page inbox → `external`: kept.
17. another app's id with our marker → `external`: kept, with the marker now `inbox.send:spoofed`.
18. Instagram without app id → `unverified`, and our marker → ours: kept, with the marker now the part's key.
19. without `META_APP_ID`: kept, with `metaAppIdFromEnv` asserts added.

**Statuses and account events**
20. deliveries by id and watermark: kept.
21. Messenger read watermark and Instagram seen: kept.
22. policy enforcement as a `provider_event`: kept.
23. events without a customer: kept.

**Sending**
24. "sends the bot's text as a RESPONSE from the Page, with our marker": kept, now through the connector. It also asserts the token is only in the header and the idempotency key goes with the call.
25. "dates a send from before its request": the text part is kept, using a transport that advances the clock. The media part is left out (outbound media is TINB2S08b).
26. Instagram through the linked Page: kept.
27. quick replies as buttons or text: kept.
28. HUMAN_AGENT after the standard window: kept.
29. person inside the standard window → RESPONSE: kept.
30. never tags the bot: kept.
31. "works the standard window out from the human-agent window when not told": kept. Asserts added for a window without an end.
32. window refusal → `meta_10_2018278`, `windowClosed`: kept. The message is catalog text.
33. rate limits and lasting errors: kept. Asserts added for `connection_revoked` and for Meta's text and the token never appearing.
34. "uploads media …, then the caption": became "refuses media before anything is sent" (uploads are TINB2S08b).
35. "refuses templates, emails and connections without a token": kept as "… without a transport". Opened secrets are refused and nothing is sent.
36. typing and mark seen sender actions: kept. A failing call now throws `MetaMessagingCallError`.
37. "downloads attachments from Meta's CDN …": left out, because `fetchAttachment` and media downloads are TINB2S08b.

**Text limits**
38. Instagram's 1,000 bytes: kept. An assert was added for a 1,500-character Instagram text.

**Added cases:** the registry and capabilities; `parseMetaMessagingEntry`; `profileName`; three guard cases. That makes 46 cases in total.

## Case map: the source's `server/server.db.test.ts` (13 cases)

**"Facebook Login for Business" (9)**
- → TINB2S10: "refuses a Page or Instagram account of another business, before calling Meta", "keeps a Page and its Instagram account with one business, whichever was connected", "connects Messenger alone when the Page has no Instagram account", "disconnects: no token left, and the app leaves the Page once nothing uses it".
- Not ported, because OAuth (login and token exchange) is out of scope:
  - "tells the browser what it needs, or that it is not configured"
  - "connects the Page and its Instagram account with the Page token encrypted"
  - "makes a short-lived user token long-lived before reading the Pages"
  - "asks which Page when the login shared several, and stores nothing until told"
  - "keeps the Page subscribed while its other connection is blocked by Meta": this is the login flow's `subscribed_apps` handling. TINB2S10 may take it with "disconnects".

**"policy enforcement events" (4)** → TINB2S06. The cases: "marks only the named connection blocked, and an unblock clears it", "ignores an event from before the connection was made, and unknown accounts", "never lets an unblock switch on a connection that was stopped for another reason", "keeps a warning on the Instagram connection it names". Here only the mapping to the signal is built and tested (case 22).

## Deviations

- Wiring outside "Owns" (each change is small, keeps existing behaviour, and avoids a duplicate):
  - `inbox/whatsapp/adapter.ts`: `connectorSendFailure` takes an optional catalog prefix (default `whatsapp.failure`). Without it, Messenger would need a second failure judge.
  - `inbox/send/job.ts`: `tenantFeatures` is now exported, so the ingest's profile call checks features the same way sends do.
  - `inbox/locales/en.json`: new `messenger.failure.*` catalog texts.
  - `test/inbox/whatsapp/fake-graph.ts`: `graphTransport` takes an optional connector (default `whatsapp_cloud`), so the Messenger tests reuse it.
- The window without an end: until TINB2S07, the send job passes `window: { open: true, closesAt: null }`. The source's fallback would then tag every member reply `HUMAN_AGENT`. Now a window without an end is decided by `window.open`, so such a reply is `RESPONSE`. `HUMAN_AGENT` goes only on a person's message when the standard window is known to be closed. Recorded in DECISIONS and unit tested.
- Our marker in `metadata` is the part's idempotency key (`inbox.send:` prefix), not the source's `hsrb:`.
- The capabilities are the contract's, as the brief says: Instagram's limit is 1,000 characters, not the source's 900. Outbound media is refused until TINB2S08b.
- No `verify` method on the adapters: the Meta route (TINB2S06) checks the app secret, as for WhatsApp.
- `ingest.ts`'s `readChannel` also reads `external_id`, `connection_id` and `settings`, which the profile call needs.

## Skipped

- No live check. No Meta app or Page account exists (docs/ACCOUNTS.md), and the brief names no HUMAN_TODO line. Every check runs against the local fake Graph through the real outgoing-call gate.

## UI deferred

- None. This step has no screen.
