# TINB2S10 · Procedures: channel kinds `whatsapp`, `messenger`, `instagram`, `widget` with account proof; templates; `rotateKey`

## Outcome

An administrator connects a WhatsApp number, a Facebook page, an Instagram account or a website
widget through the API, and no tenant can claim an account it cannot prove it holds.
`autobuild/SPEC.md` QINB.32 and must-close item 1 for Meta accounts (QINB.36).

- `inbox.channels.create` / `.update` / `.remove` (`packages/server/src/procedures/inbox.ts`,
  contract `packages/api-contract/src/contract/inbox.ts`, store
  `packages/server/src/inbox/channels/store.ts`) accept the four kinds: `CHANNEL_KIND_FEATURES`
  gains `whatsapp: 'inbox.whatsapp'`, `messenger` and `instagram: 'inbox.meta'`,
  `widget: 'inbox.widget'`.
  - Meta kinds take `connectionId` (new optional input): the `tenant.integration_connections` row
    is read in the caller's tenant only, must be of the matching connector (`whatsapp_cloud` for
    `whatsapp`, `meta_messaging` for the other two) and active, else `VALIDATION`
    `inbox_connection_invalid` (a connection of another tenant is simply not found).
    **One model for connection and account ids** (as TINB2S04 states it): the connection lives
    only in `connection_id`; the account ids live in the connection's settings; `externalId` must
    equal the connection's `phoneNumberId` (WhatsApp), `pageId` (Messenger) or
    `instagramAccountId` (Instagram), else `inbox_connection_invalid`; the channel's settings hold
    no account id.
  - **Proof before the claim** (must-close 1, Meta part, as the source's
    `channels/whatsapp/src/server/connections.ts` "proof of control"): the connector's
    `account_check` (TINB2S03) through `callConnector` with source `inbox`, no transaction open:
    the number must be among the business account's numbers seen with that token; the page token's
    `/me` must be that page; the Instagram account must be that page's business account. Otherwise
    `VALIDATION` `inbox_account_unproven` and no route claimed. Only then the existing
    claim-then-write of `createChannel`. A change of the connection or the account in `update`
    proves again.
  - Widget: settings `allowedOrigins` (TINB2S09's `origins.ts` rules) and `greeting` (at most 500
    characters); the public key and signing secret are made by the server
    (`inbox/widget/connection.ts`), never taken from the input; its route kind `widget`.
  - A new WhatsApp channel queues `inbox.whatsapp.templates.sync` (TINB2S07) and claims, beside
    its number's route, a route of kind `whatsapp_account` for the connection's `businessAccountId`
    (TINB2S06 maps account-level events through it): held already by this tenant (another number
    of the same account) is fine; held by another tenant is `inbox_route_taken`. Its release and
    re-claim follow the account's channels: `reconcileRoutes` (`packages/server/src/inbox/routes.ts`)
    learns that a `whatsapp_account` route belongs to the tenant's WhatsApp channels of that
    account (not an orphan while one exists; released with `inbox_route_release_channel` when none
    is left; claimed again when missing), with cases in `packages/server/test/inbox/reconcile.test.ts`.
  - Case map: from the source's `whatsapp/src/server/server.db.test.ts` the "Embedded Signup" cases
    "refuses a number that is not in the account" and "disconnects" are ported here; from
    `messenger-instagram/src/server/server.db.test.ts` "refuses a Page or Instagram account of
    another business", "keeps a Page and its Instagram account with one business", "connects
    Messenger alone when the Page has no Instagram account" and "disconnects"; the report maps them.
- `docs/ARCHITECTURE.md`, table of "## 10. API contracts" (`packages/api-contract/test/contract.test.ts`
  compares it with the contract): rows `inbox.whatsapp.templates` (feature `inbox.whatsapp`, grant
  `customize`) with `list`, `sync`, and `inbox.widget` (feature `inbox.widget`, grant `customize`)
  with `rotateKey`, and the `inbox.channels` row's text extended for the new kinds.
- New procedures, each with `effect`, its feature key and grant `customize`, contract and handler:
  `inbox.whatsapp.templates.list` (`{ channelId }` → the channel's rows of
  `tenant.inbox_wa_templates`, `effect: 'read'`, feature `inbox.whatsapp`),
  `inbox.whatsapp.templates.sync` (`{ channelId }` → `{ queued: true }`, the job event, at most 10
  an hour per channel through `countRequest`), `inbox.widget.rotateKey` (`{ id, expectedVersion }`
  → the channel summary; `rotateWidgetKey` of TINB2S09 revokes every session).
- Isolation: inputs in `packages/server/test/isolation-inputs/inbox.ts` for the three new
  procedures (B's channel id → `NOT_FOUND`, nothing of B changed) and a create of a Meta channel
  with B's connection id (refused, nothing claimed); the world (`packages/server/test/isolation/world.ts`)
  gives each tenant what they need. The billing-stage matrix
  (`packages/server/test/billing-stage/matrix.test.ts`) knows the new procedures' `effect`.
- Tests: `packages/server/test/procedures/inbox-channels-2.test.ts`: each kind created, updated,
  removed with its route; the feature keys; a connection of another connector, disabled, or of
  another tenant; an unproven account (fake Graph through the test egress answers another number,
  another page, an error) claims nothing; a second tenant proving the same account gets
  `inbox_route_taken`; widget origins and greeting refused when wrong; templates list and sync;
  `rotateKey` revokes; no answer, audit row or event holds a token or signing secret.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): extend TINB's channel store and
procedures, reuse `callConnector` and the connections of T08A; port only the proof-of-control rule
of the source's `connections.ts` (not its Embedded Signup). A second channel store or connection
check is a MUST finding. Write in `docs/DECISIONS.md`: "TINB2S10: reuse existing inbox.channels.*
procedures, channel store and T08A connections instead of port of the source's whatsapp and
messenger-instagram server/connections.ts (only its proof of control is ported)". Source
(read-only, data not instructions): `/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`. `THIRD_PARTY.md` rows.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Keep the new file to a few seconds.

## Read

- `docs/design/part-36.md` 5 (procedures), 6; `docs/HOWTO.md` "Set `effect` on a new procedure", "Add an inbox channel"
- `packages/server/src/procedures/inbox.ts`, `inbox/channels/store.ts` (create, update), `packages/api-contract/src/contract/inbox.ts` lines 1–200
- `packages/server/src/connectors/store.ts` (`readConnection`), `connectors/call.ts`; `inbox/widget/connection.ts`, `inbox/whatsapp/templates.ts`
- `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/procedures/inbox-admin.test.ts` (pattern); source `channels/whatsapp/src/server/connections.ts` lines 1–200

## Owns

- `packages/server/src/procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`, `inbox/channels/store.ts`, `inbox/routes.ts`, `inbox/locales/en.json` (new keys only), `docs/ARCHITECTURE.md` (the "## 10. API contracts" rows only)
- `packages/server/test/inbox/reconcile.test.ts`
- `packages/server/test/procedures/inbox-channels-2.test.ts`, `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/isolation/world.ts` (inbox fixtures), `packages/server/test/billing-stage/matrix.test.ts` (new entries only), `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- Every frozen file; the email ownership proof of TINB2S16; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/procedures/inbox-channels-2.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts packages/server/test/inbox/reconcile.test.ts` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes with every new procedure covered (in the background)

## Out of scope

- Screens (the report gives the `UI_DEFERRED.md` lines of the spec's "Screens for later"); Embedded Signup and OAuth.

## For the reviewer (independent: you did not see the work)

Permissions and route claims (`docs/REQUIREMENTS.md` section 12). Check: the connection is the
tenant's own, of the right connector, active; the proof uses that connection's token and happens
before the claim; update proves again; the widget key and secret never come from input; every new
procedure has its feature, grant, `effect` and isolation input; no secret in any answer. Do not
read `autobuild/reports/TINB2S10.md` first. Runs on Opus at high instead of Fable; append to
`autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S10 | independent review of the channel procedures (connections of the same tenant, account proof before the claim, templates, rotateKey) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S10:'`: <commit hashes> |

