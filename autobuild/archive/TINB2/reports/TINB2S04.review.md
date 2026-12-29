# TINB2S04 review: WhatsApp adapter, connector transport, phone keys

Reviewed `git diff d25ceb53..9d8c257c` against the brief, and compared it with the source
(`packages/channels/whatsapp/src` at 5e75fe36).

No changes needed to code or tests. The only file I changed is `autobuild/FABLE_OWED.md`: I appended the row the brief's
"For the reviewer" asks for (commit 9d8c257c).

## What was checked

- **Parsing matches the source.** `fixtures.ts` is the source's file. The only changes are the
  import paths and the signature header constant. `adapter.test.ts` has 24 cases; the source has
  23. A whitespace-insensitive diff against the source shows every parse expectation kept as it
  was. The only differences are `contactExternalId` → `identityExternalId`, the error code
  `validation_failed` → `VALIDATION`, and the added assertions. Each parsed result is checked
  against the `ParsedWebhook` contract. `webhook.ts` and `events.ts` match the source's
  normalization, status, echo and account-event logic line for line. One difference: the port
  skips an unreadable entry instead of rejecting the whole body, which the file's header states.
- **No token reaches the adapter, a log or an error.** The send job gives a connector-backed
  channel a branded `ConnectorTransport` and never opens its secrets. `callConnector` opens the
  token for the gate only. The text of `SendFailure` and `WhatsAppCallError` comes from the
  catalog and the error code only. `send.test.ts` checks three things: the token arrives only in
  the `authorization` header, it is in no outbox, connector-call or audit row, and Meta's own
  text never reaches a failure.
- **The transport passes the part's key and the source `inbox`.** `connectorTransport` calls
  `callConnector` with `source: 'inbox'` and with the key from `sendPart`
  (`inbox.send:<id>:<part>`). The tests assert the key at the fake Graph and the `source` of the
  `tenant.connector_calls` row.
- **Exactly once.** These cases are proven in `send.test.ts`:
  - A crash after a part is stored, followed by a rerun: one send, one call row.
  - A passing refusal (130429): the job retries with the same key and delivers once.
  - A closed window: the message ends `failed` with `meta_131047`.
  - Meta accepts a send but returns no message id: `no_message_id`, a lasting failure, so it is
    not resent.

  Timeouts and connect failures are retried. That is the source's classification and the job's
  existing duplicate window, not new behaviour.
- **Non-connector channels send as before.** The new branch runs only when the channel row has
  a `connection_id`. Email and test channels still open their sealed secrets, and the existing
  `job.test.ts` (24 cases, unchanged) passes. `prepare.ts` only adds the `connection_id` column
  to the select. That wiring is outside Owns but necessary, and the builder's report lists it
  as a deviation.
- **Errors.** `connectorSendFailure` uses `classifyGraphError` and `graphFailureKind` from
  `inbox/meta/errors.ts`, with the `detail` fields (`code`, `error_subcode`, `usage`) that
  `graphErrorDetail` of the connector writes. When no answer came back, it uses the gate's or
  connector's code and its `transient` flag.
- **Security and tenancy.** The transport uses the job's tenant `db` and the channel row's own
  `connection_id`, and `callConnector` reads the connection through that tenant db. Features
  come from `tenant_runtime`, so a connector that is off is refused (`connector_off`, lasting).
  The phone key goes through the unchanged `resolveLead` / `normalizePhoneKey`. `leads.test.ts`
  proves that a test-channel lead with the phone is joined by the WhatsApp message and that its
  `channels` field holds both kinds.
- **Reuse, no duplicates (MUST check).** The step reuses the channel contract, the registry,
  `stageInbound`, `resolveLead`, the send job, `callConnector`, the `whatsapp_cloud` connector's
  `readBody` and `optionsAsText`. I found no second send loop, identity resolver or channel
  store. `e164` in `webhook.ts` only puts the wa_id into the `+digits` form, and `resolveLead`
  still normalizes it with libphonenumber, so it is not a second normalizer. The brief's required
  DECISIONS line is present.
- **Licences and provenance.** `THIRD_PARTY.md` has a row for each ported file (`adapter`,
  `webhook`, `send`, `credentials`, `events`, `fixtures`, `fake-graph`, `adapter.test`). All of
  them are the owner's own code. Nothing is copied from n8n, from a SPEC section 4 project, or
  under a disallowed licence. `connector-transport.ts`, `send.test.ts`, `leads.test.ts` and
  `metaChannel` are new code.
- **Frozen files.** The step changed no `packages/*/test/contract/**` or `docs/contracts/**`
  file, and nothing under `packages/server/src/connectors/**` or `e2e/**`.

## Minor observations (not fixed; no behaviour is wrong)

- The builder's report calls the source's `adapter.test.ts` "(21 cases)", but it has 23. The
  map that follows does list all 23, so the mapping is complete.
- `CHANNEL_CAPABILITIES.whatsapp.outboundMedia` advertises media, but the adapter refuses
  outbound media with `media_unavailable`. That is in line with the brief: uploads are out of
  scope and the contract file is not this step's.
- No test covers a WhatsApp send with the connector's feature off. The behaviour
  (`connector_off`, a lasting failure, nothing sent) comes from `callConnector`'s existing
  check and is recorded in DECISIONS. I added no case because verify is close to its 900 s
  limit.

## Commands run

- `pnpm test packages/server/test/inbox/whatsapp packages/server/test/inbox/send/job.test.ts`:
  4 files, 53 tests passed (24 in `adapter.test.ts`).
- `pnpm check:no-crm-code`: `no-crm-code ok: 957 files`.
- `pnpm verify`: `verify: ok in 815.0 s`, 898 test files passed and 18 skipped, exit 0.
