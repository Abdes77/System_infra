STATUS: DONE

# TINBS06: mailbox and SMTP ports, the email adapter, fake IMAP and SMTP servers

## Done when

- `pnpm verify` exits 0.
  Ran it in full, in the background. The log ends with
  `Test Files  669 passed | 14 skipped (683)`, `Tests  25500 passed | 23 skipped (25523)` and exit code 0.
  Typecheck, lint (biome) and check all passed inside it.
- `pnpm test packages/server/test/inbox/email/transport.test.ts packages/server/test/inbox/email/core.test.ts packages/server/test/inbox/channels/secrets.test.ts` passes.
  Ran it together with `packages/server/test/inbox/contract.test.ts`: `Test Files  4 passed (4)`, `Tests  87 passed (87)`.
  transport.test.ts on its own: 12 passed.
- `pnpm check` passes. Output: `check ok: layout, pins, licences, imports, db-access, auth-imports, migrations, markers, no-eval, staff-jobs, logical-css, literal-text, no-crm-code, claude-md, ci-workflow, deploy-config, runbook, env-example, feature-keys, contract, pending, frozen, e2e-gate, findings, notify-only, egress-only, selftest`.
  `imapkit`, `smtp-server` and `@erp/egress/testing` are imported only under `packages/server/test/`. `imapflow` and `nodemailer` are still loaded only by `adapters/mail-socket.ts`.

## What was built

- `packages/server/src/inbox/email/mailbox.ts`:
  - `MailboxPort` has `folders`, `open` (read-only; returns UIDVALIDITY and UIDNEXT), `listAfter(afterUid, limit)` (returns uid, size and `tooLarge`), `fetch(uid)` (raw bytes, or null when over 10 MiB; returns null when the message is gone) and `close`.
  - `SmtpPort.send(envelope, raw)` returns `{ accepted, rejected, messageId }`. The Message-ID is read from the raw headers. A total refusal throws `MailSocketError`.
  - The factory is `mailTransport()`. `setMailTransportForTests` (guarded by `APP_ENV=test`) replaces it.
  - Helpers: `openChannelMailbox`, `openChannelSmtp`, and `checkChannelMail` (IMAP login, folders, the polled folder, then SMTP login; for TINBS11).
  - `EmailChannelSecrets` defines the `{ imapPassword, smtpPassword }` schema.
  - Everything runs over `openImap`, `openSmtp` and `checkSmtp` of `adapters/mail-socket.ts`.
- `packages/server/src/inbox/email/adapter.ts`:
  - `createEmailAdapter({ media?, clock? })` and `emailAdapter` implement kind `email` with `CHANNEL_CAPABILITIES.email`. There is no `verify` or `parse`.
  - `send` builds the RFC 5322 reply with In-Reply-To and References. The Message-ID comes from `outboundMessageId(channelId, idempotencyKey)`, so a retry keeps the same id. It sends through `SmtpPort`.
  - Failures are codes with catalog texts: `not_connected`, `invalid_recipient`, `unsupported`, `media_unavailable`, `auth_failed`, `smtp_<reply code>`, `smtp_<socket code>`, `mail_host_<gate code>`, `recipient_refused`, `send_error`. No error text, password or address is returned, thrown or logged.
  - `channelLoopToken` is exported.
- `packages/server/src/inbox/channels/secrets.ts`:
  - `channelBoxOwner` is `["inbox_channel", id, kind, externalId, <canonical settings JSON>]`.
  - `sealChannelSecrets` and `openChannelSecrets` wrap `sealSecrets` and `openSecrets`.
  - `channels/registry.ts` registers `emailAdapter`.
- Tests:
  - `test/inbox/email/mail-server.ts`: ImapKit IMAPS and ImapKit's SMTP listener with STARTTLS, on the TINBS04 certificate. They are reached through `setMailSocketForTests`, with 993 and 587 mapped to the local ports. The SMTP listener checks the password and can refuse recipients. Also `createFakeMailTransport` (in memory).
  - `transport.test.ts` covers:
    - login and the connect check;
    - `auth_failed` for a wrong IMAP and a wrong SMTP password, with no password or server text in the error;
    - UID listing after a cursor, with its limit, and fetch, with and without the cache;
    - a message over 10 MiB listed as too large and never downloaded;
    - the gate refusing a host;
    - send with threading headers, the loop header and the same Message-ID on retry;
    - a refused recipient: `smtp_550`, or `recipient_refused` when a copy went out; no server text or address in the result;
    - refusals before any connection;
    - the fake transport through the factory;
    - the seam guard;
    - nothing written to the console.
  - `test/inbox/channels/secrets.test.ts`: the box opens only for the same tenant, channel id, kind, external id and settings. A changed SMTP or IMAP host, port or user, a changed folder or an extra key all make it unopenable. A missing or altered box, and missing keys, are refused. Member order in the settings does not matter. The owner differs from a connector `boxOwner`.

Rule 14 search: protocol work uses the installed `imapflow` and `nodemailer` (through mail-socket), and `imapkit` and `smtp-server` in tests. No new package.
Rule 15: ported from `/home/user/abdes77/customer-support` at commit 5e75fe3 (`providers/imap.ts`, `adapter.ts`, `adapter.test.ts`, `testing/mail-server.ts`). Four rows were added to `THIRD_PARTY.md`.

## Deviations

- **Registry and an existing test.** The email adapter is registered at the end of `channels/registry.ts`. So I added a `beforeEach(resetChannelRegistryForTests)` to the registry cases of `packages/server/test/inbox/contract.test.ts`. Its case "throws for a kind nothing is registered for (email)" otherwise passed only because the case before it cleared the registry. The test is not weakened; only its order dependence is removed.
- **Listing and memory.** `mail-socket.ts` has no size-only listing: its `fetchAfter` downloads what it lists. So `listAfter` steps one message at a time and keeps at most 16 MiB for the next `fetch`. A message past that budget is downloaded again. Memory stays bounded at one 10 MiB message plus 16 MiB. The cost: a large backlog means one size listing per message, so TINBS08 should start from a recent cursor. `mail-socket.ts` is unchanged.
- **No copy into Sent.** The source copied sent mail into the Sent folder; that is left out. The TINBS05 channel settings have no Sent folder or `appendSent`.
- **Loop token.** A channel without `settings.loopToken` uses one derived from its id (`channelLoopToken`). TINBS08 must use the same function.
- **Catalog.** Five `error.email_*` texts were added to `packages/server/src/inbox/locales/en.json` for the adapter's failures.
- **Constants.** `fixtures.ts` gained `IMAP_HOST`, `SMTP_HOST`, `MAIL_PASSWORD`, `CHANNEL_ID`, `TENANT_ID` and `CONVERSATION_ID`.
- **Media.** The `media` reader is an injected dependency, as in the source. The registered adapter has none, so it refuses media messages with `media_unavailable` until the send step injects one.
- All of the above is recorded in `docs/DECISIONS.md` (one TINBS06 line).

UI deferred: none. This step builds no screen.

## Skipped

None. No live account is needed: every case runs against the local fake servers.
