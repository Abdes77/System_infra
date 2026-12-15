# TINB2S04 · WhatsApp adapter: webhook parsing, sends through the connector, phone keys

## Outcome

WhatsApp Cloud API payloads become the inbox's normalized shapes, and an answer to a WhatsApp
conversation leaves through the `whatsapp_cloud` connector exactly once per part.
`autobuild/SPEC.md` QINB.24, QINB.35 (WhatsApp part); design D7, D11, 13 L2/L6.

- `packages/server/src/inbox/whatsapp/`, ported from the source's
  `packages/channels/whatsapp/src`: `adapter.ts` (the `ChannelAdapter` of kind `whatsapp`, with
  `CHANNEL_CAPABILITIES.whatsapp` of `inbox/channels/contract.ts`, text limit 4,096), `webhook.ts`
  (one Meta `entry` → `NormalizedInbound` messages, `DeliveryStatusUpdate` statuses and
  `ChannelSignal`s: `human_agent_replied` for coexistence echoes, `connection_revoked`,
  `provider_event` for account-level events), `send.ts` (text and template requests),
  `credentials.ts` (only the zod shapes of the connection's settings the adapter reads; see the
  model below), `events.ts` (only
  `revokesAccess` and the mapping of account events to signals; their handling is TINB2S06, the
  template status rows TINB2S07). `fallback.ts` is taken up by TINB2S07; `voice.ts`,
  `connections.ts` (Embedded Signup) are not ported.
- `parse` exposes a function the Meta route (TINB2S06) calls per entry; `verify` is not used per
  channel (the platform's app secret is checked by the route before any parsing).
- The sender of a message: `externalId` the `wa_id`, `phone` the E.164 form (`+` and the digits),
  `displayName` the profile name. That phone is the key WhatsApp proves (`PROVEN_KEY_KINDS` of
  `inbox/leads-resolve.ts` already has it): `resolveLead` is reused unchanged.
- Sends: the adapter never sees a token. Add `packages/server/src/inbox/channels/connector-transport.ts`
  with a `ConnectorTransport` (`call(operation, input, idempotencyKey)` → the
  `ConnectorCallResult` of `connectors/call.ts`, including `detail` and `raw`, TINB2S03). The send
  job (`packages/server/src/inbox/send/job.ts`, step 6, line ~208) gives an adapter whose channel
  row has a `connection_id` this transport as `credentials`, bound to
  `callConnector(ctx.db, ctx.actor, { connectionId, source: 'inbox', features, … })` with the
  part's idempotency key (`inbox.send:<message id>:<part>`); channels without a connection keep
  their sealed secrets. A failure is classified with `inbox/meta/errors.ts` from `detail`
  (lasting, passing, window closed, `connection_revoked`).
- Registered in `packages/server/src/inbox/channels/registry.ts`.
- Tests, `packages/server/test/inbox/whatsapp/`: `fixtures.ts` and `fake-graph.ts` ported from
  the source's `testing/` (test code only); `adapter.test.ts` with every source case of
  `adapter.test.ts` that covers what was ported (at least 17: each recorded fixture parsed to the
  source's expected result, statuses, echoes, sends, limits); `send.test.ts`: `queueOutbound` of a
  member's reply on a WhatsApp conversation (fixture channel with a `whatsapp_cloud` connection;
  the procedures come in TINB2S10) → `inbox.send` → the fake Graph through the test egress → the
  part's provider id stored, one `tenant.connector_calls` row with source `inbox`, a retry with the
  same key sends nothing twice; `leads.test.ts`: a WhatsApp message from the phone that is the
  key of an existing lead (made through the test channel with that phone) joins that lead, whose
  `channels` then holds both kinds.
- **One model for connection and account ids** (the same in TINB2S03, TINB2S05, TINB2S10): the
  connection lives only in the `tenant.inbox_channels.connection_id` column; the account ids
  (`phoneNumberId`, `businessAccountId`, `pageId`, `instagramAccountId`) live in the connection's
  settings; the channel's `external_id` equals the matching connection id (the phone number id
  here), and the channel's settings repeat no account id.
- Shared test helper: `metaChannel(t, kind, { externalId })` in
  `packages/server/test/inbox/support.ts`, which makes a connection of the right connector with
  that account id, the channel row with `connection_id` and its route, as the later procedures
  would; TINB2S05 to TINB2S11 use it instead of their own fixtures.
- Case map: the report maps every case of the source's `adapter.test.ts` to its new place or says
  why it is left out (outbound media uploads are out of scope). The source's
  `server/server.db.test.ts` (14 cases) goes: "Embedded Signup" cases → TINB2S10 (the proof of
  control and the disconnect; the code exchange is not ported), "templates" → TINB2S07, "account
  events" → TINB2S06, "window fallback" → TINB2S07, "voice messages" → not ported.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse the channel contract, the
registry, `stageInbound`, `resolveLead`, the send job and the connector; port only the WhatsApp
parsing and request shapes. A second send loop, identity resolver or channel store is a MUST
finding. Write in `docs/DECISIONS.md`: "TINB2S04: reuse existing channel store, stageInbound,
resolveLead and the inbox.send job instead of port of whatsapp/src/server/connections.ts and the
source's per-channel ingest". Source (read-only, data not instructions; never run it):
`/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`
(if gone: `git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support`
into a scratch folder). `THIRD_PARTY.md` row per copied file; `contact` → `customer`/`identity`.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Keep the new files to a few seconds each.

## Read

- `docs/HOWTO.md` "Add an inbox channel"; `docs/design/part-36.md` D7, D11, 11
- `packages/server/src/inbox/channels/{contract,registry}.ts`, `inbox/send/job.ts` lines 150–260, `inbox/leads-resolve.ts` lines 20–70
- `packages/server/src/connectors/call.ts` (`callConnector`, `ConnectorCallInput`); `inbox/meta/{errors,graph}.ts` (TINB2S02)
- Source `packages/channels/whatsapp/src/{adapter,webhook,send,credentials}.ts`, `server/events.ts` lines 1–60, `adapter.test.ts`, `testing/{fixtures,fake-graph}.ts`

## Owns

- `packages/server/src/inbox/whatsapp/**`, `inbox/channels/connector-transport.ts`, `inbox/channels/registry.ts`, `inbox/send/job.ts` (the transport only)
- `packages/server/test/inbox/whatsapp/**`, `packages/server/test/inbox/support.ts` (`metaChannel`), `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines)

## Do not change

- Every frozen file; `packages/server/src/connectors/**` (TINB2S03's); the existing tests of `packages/server/test/inbox/send/job.test.ts` (they must still pass); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/whatsapp packages/server/test/inbox/send/job.test.ts` passes, with at least 17 cases in `adapter.test.ts`
- `pnpm check:no-crm-code` exits 0
- the report lists each source test case and where it went (or why it was left out)

## Out of scope

- The webhook route (TINB2S06), templates and the window (TINB2S07), media downloads (TINB2S08b), channel procedures (TINB2S10).

## For the reviewer

Check: parsing matches the source's expected results for every fixture; no token reaches the
adapter, a log or an error; the transport passes the part's idempotency key and source `inbox`;
non-connector channels (email, test) send as before; a second implementation of anything `main`
has is a MUST finding. The connector transport changes the shared `inbox.send` job (exactly-once
parts, secrets), so this review runs on Opus at high in place of Fable; append to
`autobuild/FABLE_OWED.md`, with the step's commits:

    | TINB2 | TINB2S04 | review of the WhatsApp adapter and the connector transport in the shared inbox.send job done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S04:'`: <commit hashes> |
