STATUS: DONE

# TINB2S10: Procedures: channel kinds whatsapp, messenger, instagram, widget with account proof; templates; rotateKey

## Done when

1. `pnpm verify` exits 0 within 900 s
   - Ran `pnpm verify` (alone, in the background): `verify: pnpm typecheck ok in 34.0 s`, `pnpm lint ok in 3.8 s`, `pnpm check ok in 48.2 s`, `Test Files 912 passed | 18 skipped (930)`, `Tests 32782 passed | 32 skipped`, `verify: pnpm test ok in 851.7 s`, `verify: ok in 851.9 s`, exit 0. That is close to the limit; the step adds about 4 s of new test time (below), plus a few connection and channel writes per isolation world.
2. `pnpm test packages/server/test/procedures/inbox-channels-2.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts packages/server/test/inbox/reconcile.test.ts` passes
   - Each file run on its own and again inside verify: inbox-channels-2 `16 passed`, inbox-admin `17 passed`, contract `14 passed`, reconcile `12 passed`.
3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
   - `Test Files 2 passed (2)`, `Tests 539 passed (539)`, 27.7 s.
4. `pnpm kpi:k1 --gate` passes with every new procedure covered (run in the background)
   - `K1: 0 leaks (1536 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 135 of 135; tenant jobs covered 34 of 34)`, exit 0, 2 min 10 s.

Duration of each test file from the verify run (`.tmp/verify/vitest.json`): new `packages/server/test/procedures/inbox-channels-2.test.ts` 3.8 s (16 tests); changed `inbox/reconcile.test.ts` 2.5 s, `isolation/procedures.test.ts` 28.5 s, `billing-stage/matrix.test.ts` 10.6 s, `procedures/inbox-admin.test.ts` 6.9 s.

## What was built

- `packages/server/src/inbox/channels/store.ts`:
  - `CHANNEL_KIND_FEATURES` now covers every kind: `whatsapp: 'inbox.whatsapp'`, `messenger` and `instagram: 'inbox.meta'`, `widget: 'inbox.widget'`.
  - Meta kinds:
    - The channel takes `connectionId`, and `metaAccountOf` checks it with `readConnection`, which reads the caller's tenant only (tenant id checked too). The connection must be of the matching connector and active, and its `phoneNumberId`, `pageId` or `instagramAccountId` must equal `externalId`; otherwise `inbox_connection_invalid`.
    - The channel's settings must be empty and it takes no secrets.
    - `proveAccount` runs the connector's `account_check` through `callConnector` (source `inbox`, no transaction open). The WhatsApp number must be in the business account's list. For Messenger, the Page token's `/me` must be that Page. For Instagram, `/me` must be the connection's Page and must name that Instagram account. Otherwise `inbox_account_unproven`, with the call's code in `message`.
    - `pairIssues` keeps a Page and its Instagram account with one workspace.
    - Only after that comes claim-then-write. WhatsApp also claims `whatsapp_account` for its business account: held by the same tenant is fine, held by another tenant is `inbox_route_taken` and the number route is released. A new WhatsApp channel queues `job.inbox.whatsapp.templates.sync`.
    - `update` with a new connection proves the account again before writing. It claims the new account route first and settles the old one after the commit.
    - `remove` settles the account route.
  - Widget: settings go through `widgetSettingsSchema` (`allowedOrigins` follows TINB2S09's origins rules; `greeting` is at most 500 characters). The key comes from `generateWidgetKey()` and the signing secret from `newWidgetSigningSecret()`, sealed in the box. A given `externalId` or secret is refused. The route kind is `widget`.
  - `connectionId` is now part of the row and the summary. New functions: `tryMetaChannel` (`inbox.channels.test` proves again), `listChannelTemplates`, `queueTemplatesSync` (`countRequest`, 10 an hour per channel, `rate_limited`, with an audit row and the job event) and `readWhatsAppChannel`.
- `packages/server/src/inbox/routes.ts`:
  - `WHATSAPP_ACCOUNT_ROUTE` and `settleAccountRoutes`.
  - `reconcileRoutes` now knows that a `whatsapp_account` route belongs to the tenant's WhatsApp channels of that account. It is not an orphan while one exists. If it names a channel that left, it is moved to one that remains. It is released (via `inbox_route_release_channel`) with the last channel. It is claimed again when missing and the account has a receiving channel. `ROUTE_TAKEN` sets the account's channels to `error` with `inbox_route_taken`.
- `packages/server/src/inbox/widget/connection.ts`: `rotateWidgetKey` takes an optional `expectedVersion`, checked under the row lock (needed to wire in `rotateKey`).
- Contract `packages/api-contract/src/contract/inbox.ts`:
  - Create takes `connectionId`; `externalId` is optional (a widget has none).
  - Update takes `connectionId`; the channel output gains `connectionId`.
  - New procedures:
    - `inbox.whatsapp.templates.list`: `inbox.whatsapp`, `customize`, `read`.
    - `inbox.whatsapp.templates.sync`: `change`, answers `{ queued: true }`.
    - `inbox.widget.rotateKey`: `inbox.widget`, `customize`, `change`, answers the summary.
  - Handlers are in `packages/server/src/procedures/inbox.ts`. An id that is not a channel of that kind in the caller's tenant gets `NOT_FOUND`.
- `docs/ARCHITECTURE.md` §10: the `inbox.channels` row is extended, and the rows `inbox.whatsapp.templates` (`list`, `sync`) and `inbox.widget` (`rotateKey`) are added.
- Isolation:
  - `isolation-inputs/inbox.ts`:
    - The create input is now a WhatsApp create through A's spare connection; the swap puts in B's connection id, which is refused with nothing claimed.
    - Entries for `templates.list`, `templates.sync` and `rotateKey`, each with B's channel swapped in.
  - `isolation/world.ts`: each tenant gets a WhatsApp channel made by the store with its proof, a spare `whatsapp_cloud` connection and a widget channel. A fake Graph API serves `graph.facebook.com` only; every other host keeps the process's own gate. `refresh` reads the widget's version.
  - `TenantIds` gained the five ids.
  - The billing matrix lists `inbox.whatsapp.templates.list` as a read.

Case map (source → here):
- `whatsapp/.../server.db.test.ts` "refuses a number that is not in the account, and stores nothing" → "an unproven account claims nothing: another number, …".
- "disconnects" (both source files) → "whatsapp: … removed, both released" (including another tenant's `NOT_FOUND`) and "messenger and instagram: … removed".
- `messenger-instagram/...` "refuses a Page or Instagram account of another business" → "a second tenant proving the same account gets inbox_route_taken".
- "keeps a Page and its Instagram account with one business" → "a Page and its Instagram account stay with one workspace".
- "connects Messenger alone when the Page has no Instagram account" → the case with the same name.

Reuse (rules 14 and 15): the existing channel store and procedures were extended, along with `readConnection` and `callConnector` of T08A, the TINB2S03 connectors' `account_check`, `whatsappChannelsOfAccount` of `signals.ts`, and TINB2S09's `widgetSettingsSchema`, `generateWidgetKey` and `rotateWidgetKey`. Only the proof-of-control rule (and the Page/Instagram pairing rule) of the source's `connections.ts` was ported, rewritten. No npm search was needed: nothing generic was built. The DECISIONS line "TINB2S10: reuse existing inbox.channels.* procedures, …" is written, and there are two `THIRD_PARTY.md` rows.

## Deviations

- The existing assertion in `packages/server/test/procedures/inbox-admin.test.ts` expected a widget create to answer `unknown_kind`. The brief makes `widget` a managed kind, so a tenant without `inbox.widget` now gets `feature_off`. I corrected the assertion to that; no other change to that test.
- `packages/server/test/isolation-inputs/types.ts` (not listed under Owns) gained the five world ids, which the new inputs need.
- `packages/server/src/inbox/widget/connection.ts` (not listed under Owns) gained an optional `expectedVersion` on `rotateWidgetKey`, so the version check and the rotation happen under one lock.
- Alongside the brief's account rules, a `whatsapp_account` route that names a removed or moved channel is moved to another WhatsApp channel of the same account (by remove/update at once, and by reconcile after 900 s). The Meta hooks drop account events whose route names no WhatsApp channel, so without this move those events would be lost (DECISIONS).
- The isolation `inbox.channels.create` input changed from a test-channel create to a WhatsApp create with a connection swap, so the new attack case runs. The test-channel create stays covered by `inbox-admin.test.ts`.
- `autobuild/FABLE_OWED.md`: the brief's line is for the independent reviewer, and rule 11 lets a builder write only its report under `autobuild/`, so I did not add it.
- `inbox.channels.test` of a Meta channel proves its account again; of a widget, it opens the signing secret. Without this, both would have answered `secrets_unavailable`.

## Skipped

- None. No live check: the Meta proof runs against a fake Graph API behind the real outgoing-call gate. The existing `packages/server/test/live/inbox-meta.live.test.ts` and its HUMAN_TODO entry are unchanged.

## UI_DEFERRED lines (rule 16; for the trunk's `autobuild/UI_DEFERRED.md`)

| TINB2 | TINB2S10 | Connect WhatsApp: phone number id, business account id, access token (write-only), the webhook URL and verify token to copy into Meta; status and last error | `connections.create` (`whatsapp_cloud`), `inbox.channels.create` (kind `whatsapp`, `connectionId`), `.update`, `.test` |
| TINB2 | TINB2S10 | Connect Messenger or Instagram: page id or Instagram account id, page token (write-only); status | `connections.create` (`meta_messaging`), `inbox.channels.create` (kinds `messenger`, `instagram`, `connectionId`), `.update`, `.test` |
| TINB2 | TINB2S10 | WhatsApp templates: list with status and language, "Sync now"; pick a template when the window is closed, fill its parameters | `inbox.whatsapp.templates.list`, `.sync`, `inbox.messages.send` (`template`) |
| TINB2 | TINB2S10 | Widget channel: allowed origins, greeting, key rotation, the snippet to copy (the channel's `externalId` is its public key) | `inbox.channels.create` (kind `widget`), `.update`, `inbox.widget.rotateKey` |
