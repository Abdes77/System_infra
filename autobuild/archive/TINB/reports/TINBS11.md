STATUS: DONE

# TINBS11 · Administrator procedures: inbox.settings.*, inbox.channels.*, inbox.test.receive

## What was built

- Contract `packages/api-contract/src/contract/inbox.ts` (registered in `contract/index.ts`):
  `inbox.settings.get` (read), `.bind` (change), `inbox.channels.list` (read), `.create`,
  `.update`, `.remove`, `.test` (change): each `feature: 'inbox.core'`, `scope: 'tenant'`,
  `grant: 'customize'`. `inbox.test.receive` (change) has `feature: 'inbox.test'`, grant
  `customize`. The documented `VALIDATION` codes are listed on each procedure.
- Handlers `packages/server/src/procedures/inbox.ts` (registered in `procedures/index.ts`), in the
  style of `connections.ts`. The handler refuses a kind whose own key (`inbox.email`,
  `inbox.test`) the tenant lacks with `feature_off`, and any other kind with `unknown_kind`.
  `.test` has an hourly limit of 10. It counts the recorded tests plus an in-process slot taken
  in the same synchronous turn as the check, keyed `tenantId:channelId`.
- Channel store `packages/server/src/inbox/channels/store.ts`. It holds the channel rows and the
  claim:
  - Inputs are checked by kind: email settings with `emailChannelSettingsSchema` (TINBS05), test
    settings must be empty. The secrets are checked too: `imapPassword` and `smtpPassword`, or
    `secret` of 16 characters or more.
  - Email hosts are checked with `checkSocketHost` (the gate's socket rules, no DNS) and with
    `resolveTenant` (`self_host`).
  - Secrets are sealed with `sealChannelSecrets` (TINBS06). An email channel's `externalId` is
    the mailbox address in lower case. A tenant has at most `MAX_CHANNELS_PER_TENANT` channels,
    checked again inside the change under an advisory lock.
  - `inbox_route_claim` runs **before** the row is written. When the write fails the route is
    released. `ROUTE_TAKEN` (or a unique violation) answers `inbox_route_taken`.
  - `update` re-seals the kept secrets for new settings: it opens the box with the old owner and
    seals it for the new one. A changed IMAP or SMTP host is checked again and needs that
    server's password again.
  - `remove` deletes the row, then releases the route, but only while the route still names
    that channel of that tenant.
  - `tryChannel` uses `checkChannelMail` for email. That is an IMAP login plus folder and an
    SMTP login, through `adapters/mail-socket.ts` (TINBS04). A test channel only opens its secret.
  - Answers, audit rows and events carry `secretNames` only.
- `inbox.test.receive` builds a `NormalizedInbound` for the test channel and stages it with
  `stageInbound`.
- Isolation work:
  - `packages/server/test/isolation-inputs/inbox.ts` has an entry for all 8 procedures. Every
    channel id is swapped to B's channel.
  - `TenantIds` gained `inboxChannelId` and `inboxChannelVersion`; the version is read again in
    `refresh`.
  - The world (`isolation/world.ts`) pins the CRM template in both tenants, binds each inbox and
    creates a test channel through `createChannel`, so its route is claimed and its secret
    sealed. The channel id is in `ownIds`.
- Docs:
  - `docs/ARCHITECTURE.md` §10 has three new rows: `inbox.settings`, `inbox.channels`,
    `inbox.test`. The contract test reads this table.
  - `docs/DECISIONS.md` has four TINBS11 lines.

## Done when

1. `pnpm verify` exits 0. I ran it in the background:
   `Test Files 678 passed | 15 skipped (693) … Tests 25645 passed | 24 skipped` then
   `verify: ok`, `EXIT 0`.
2. `pnpm test packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts`
   gave `Test Files 2 passed (2)`, `Tests 26 passed (26)`. `inbox-admin.test.ts` covers:
   - NOT_FOUND without the keys, and 403 without `customize`.
   - `inbox_not_bound` before bind; bind, then `get` answers `bound: true`.
   - Bind refused with `inbox_type_missing` (`inbox_message`, `lead`), `inbox_field_missing`
     (`inbox_conversation.status`) and `inbox_field_type` (`inbox_conversation.subject`), each
     with its key. This uses a template of its own.
   - Claim before write: a `beforeWrite` hook sees the route of the new channel id already
     claimed.
   - Release on a failed write: the hook throws, the answer is 500 and the route is gone.
   - Another tenant's account gives `inbox_route_taken` and the holder's route is unchanged; the
     same account twice in one tenant is refused the same way.
   - `remove` releases the route, and the other tenant can then claim it.
   - Host refusals: `ip_literal`, `host_blocked`, `self_host`, plus port and input codes. Nothing
     is claimed for any of them.
   - A real ImapKit IMAP and SMTP server: `.test` answers `{ ok: true }`. After a settings change
     without secrets the box is re-sealed and the test still passes. A changed host needs its
     password (`secret_required`). A wrong SMTP password answers `{ ok: false, code: 'auth_failed' }`.
   - No planted secret appears in any answer, row, audit detail or event.
   - `.test`: 10 calls pass, the 11th answers `rate_limited`, and exactly 10 test audit rows are
     written.
   - `feature_off` for email in a tenant without `inbox.email`.
   - `inbox_channel_limit` at 20, with nothing claimed.
   - `inbox.test.receive` stages a row (`state: 'staged'`). It is refused with `channel_inactive`
     on a paused channel and `not_test_channel` on an email channel.
3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`
   gave `Test Files 2 passed (2)`, `Tests 379 passed (379)`. That includes every inbox case: the
   swaps to B's `inboxChannelId` answer NOT_FOUND with B unchanged, and the valid calls answer 200.
4. `pnpm kpi:k1 --gate` (background) gave
   `K1: 0 leaks (1191 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 96 of 96; tenant jobs covered 18 of 18)`,
   `EXIT 0`.

## Deviations

- **The rate limit counts events, not audit rows.** It counts the `inbox.channels.test` events
  in `tenant.outbox`, which are written in the same transaction as each test's audit row. The
  brief asked for audit rows, but `tenant.audit_log` is insert-only for `erp_client`
  (tenancy.md §5.3), so the server cannot read it. This is the precedent of
  `emailDomains.check`. A test writes only its audit row and event and does not change the
  channel's `last_ok_at`, `last_error_code` or `status`; those belong to the poll.
- **A changed host needs its password again.** `update` re-seals kept secrets for new settings,
  as the brief says. But a changed IMAP or SMTP host also requires that server's password
  (`secret_required`), as `connections.update` does. Otherwise an administrator could point the
  mailbox at their own server and the stored password would be sent there.
- **Input shapes.**
  - `create` takes kinds `email` and `test` only; the others answer `unknown_kind` until TINB2.
  - `update.status` takes `active`, `paused` or `disabled`; `error` stays the poll's.
  - `remove` answers `{}`.
  - `.test` answers `{ ok, code }`, with `code` null on success.
- **`inbox.test.receive` asks for more than its feature key.** It also requires `inbox.core`
  and an `active` channel, as the test webhook does.
- **What "bound" means.** Managing channels needs a stored binding (`readBinding().stored`), stale
  or not, as `stageInbound` does. `settings.get` answers `bound` only for a binding that still
  fits.
- **The world pins the CRM template.** Tenant objects need `x_` keys, so the inbox types can
  only come from a template. The binding test therefore seeds a small template of its own.
- **Edits outside the Owns list.**
  - `packages/server/test/billing-stage/matrix.test.ts`: `inbox.settings.get` and
    `inbox.channels.list` were added to the list of `read` procedures. Its classification test
    expects every other procedure to be `change`.
  - `contract/index.ts` and `procedures/index.ts` got an import and an entry each, not one line.
  - In the contract, `inbox` sits before `billing`: `json.test.ts` expects `billing` to be the
    last key.
- **A test seam was added.** `channelStoreHooks.beforeWrite` follows the pattern of `ingestHooks`
  and `sendHooks`. Production leaves it null.

## Skipped

None. No live check: everything runs against the local ImapKit server and the database.

## UI deferred (lines for `autobuild/UI_DEFERRED.md`)

- `| TINB | TINBS11 | Inbox settings: show whether the inbox is bound, the issues by key, a "Bind" button | inbox.settings.get, inbox.settings.bind |`
- `| TINB | TINBS11 | Channels page: list channels (kind, status, last error, secret names); add, edit, pause, remove a mailbox (IMAP/SMTP host, port, user; passwords write-only) or a test channel (account, signing secret); "Test connection" with the result code | inbox.channels.list, .create, .update, .remove, .test |`
- `| TINB | TINBS11 | Test channel console: send a message as a customer on a test channel | inbox.test.receive |`

## Reuse search (rule 14)

None was needed. This is platform-specific code: permissions, the record store, the routes and
the secret box. It reuses `checkChannelMail`, `sealChannelSecrets`, `openChannelSecrets`,
`checkSocketHost`, `stageInbound`, `bindInbox` and the test mail server of TINBS04–10. Nothing
was copied, so `THIRD_PARTY.md` has no new row.
