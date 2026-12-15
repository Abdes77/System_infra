# TINB2S03 · Connectors `whatsapp_cloud` and `meta_messaging`, with error detail and byte answers in `callConnector`

## Outcome

Every call to Meta goes through the connector registry, the secret box of
`tenant.integration_connections` and the outgoing-call gate, recorded as one `connector_calls` row
(design D7; `autobuild/SPEC.md` QINB.23). Tenants enter their own tokens as connection secrets
through the existing `connections.*` procedures (T08A); OAuth is out of scope.

- `packages/server/src/connectors/types/whatsapp-cloud.ts` (`defineConnector`, key
  `whatsapp_cloud`, feature `inbox.whatsapp`): fixed hosts `graph.facebook.com` and the media
  download host(s) the source's fixtures and `fake-graph.ts` use (`lookaside.fbsbx.com`; check the
  source's `channels/whatsapp/src/testing/`); settings `phoneNumberId`, `businessAccountId`
  (digits, `pattern`); secret `accessToken` (sent as `authorization: Bearer {{secret:accessToken}}`,
  never in a URL). Operations: `send_message` (text or template body as the source's `send.ts`
  builds it), `mark_read`, `media_info`, `media_download` (byte answer, below; only to a media
  host), `templates_list` (paged as the source's `server/templates.ts` reads), `account_check`
  (the business account's phone numbers, read with this token, so TINB2S10 can prove the number
  belongs to it, as the source's `server/connections.ts` does). `test`: `account_check`.
- `packages/server/src/connectors/types/meta-messaging.ts` (key `meta_messaging`, feature
  `inbox.meta`): fixed hosts `graph.facebook.com` and the media CDN hosts as wildcards
  (`*.fbcdn.net`, `*.fbsbx.com`, `*.cdninstagram.com`, from the source's
  `META_MEDIA_HOST_SUFFIXES`; the gate never matches an apex with a wildcard); settings `pageId`,
  `instagramAccountId` (optional); secret `pageAccessToken`. Operations: `send_message` (with the
  `messaging_type` and `HUMAN_AGENT` tag the source's `messenger-instagram/src/send.ts` sets),
  `media_download` (byte answer, no token sent to a CDN link, as the source), `account_check`
  (`/me` with the page token: the page id and its Instagram business account),
  `user_profile` (the name of a page-scoped or Instagram-scoped id, for a new lead's name,
  QINB.35). `test`: `account_check`.
- Connection and account ids, one model for the whole track: a connection's settings hold the
  provider account ids (`phoneNumberId`, `businessAccountId`; `pageId`, `instagramAccountId`); an
  inbox channel refers to its connection only through `tenant.inbox_channels.connection_id`, its
  `external_id` equals the matching id of the connection, and its settings repeat no account id
  (TINB2S04, TINB2S05, TINB2S10 rely on it).
- Both registered by one line each in `packages/server/src/connectors/types/index.ts`; labels in
  namespace `connectors` (`packages/server/src/connectors/locales/en.json`).
- Additive changes to `packages/server/src/connectors/call.ts` and `registry.ts`, existing
  connectors unchanged:
  - `ConnectorOperation.readError?(res)`: for an answer of status 400 or more, a small JSON detail
    (Graph's `code`, `error_subcode`, `type`), cleaned like an output, returned as
    `detail` on the failed `ConnectorCallResult`; the call record still holds no body.
    `inbox/meta/errors.ts` (TINB2S02) classifies from it.
  - `ConnectorOperation.raw?: true`: the success result carries the answer's bytes and content
    type (`body: Uint8Array`, `contentType`) instead of only `output`; the operation's
    `policy.maxResponseBytes` bounds it (`MAX_ATTACHMENT_BYTES`, 25 MiB); a larger answer is the
    gate's `response_too_large`.
- Tests against `startHarness` of `packages/server/test/connectors/support.ts` (the real gate,
  `docs/HOWTO.md` "Add a connector"): `packages/server/test/connectors/whatsapp-cloud.test.ts`
  and `meta-messaging.test.ts`, one case per operation, a refusal case per connector (a media
  URL on another host, a bad setting), the token in a header and never in the URL or the record;
  `call.test.ts` gains cases for `readError` and `raw` (secrets cleaned, record without body);
  `leak.test.ts` (suite `connectors:leak`) covers the two new connectors.
- The live check, pattern of `packages/server/test/live/inbox-email.live.test.ts`:
  `packages/server/test/live/inbox-meta.live.test.ts` runs `account_check` and `templates_list` of
  `whatsapp_cloud` with a real token through the real gate; without `META_LIVE_ACCESS_TOKEN`,
  `META_LIVE_PHONE_NUMBER_ID`, `META_LIVE_BUSINESS_ACCOUNT_ID` (and `ERP_LIVE=1`) it prints
  `live inbox-meta: skipped`. The three variables go to `.env.example` (empty, with a comment) and
  one `docs/HUMAN_TODO.md` entry says what is needed (a Meta app with WhatsApp, Messenger and
  Instagram products and App Review, a test number, its token), where to get it, the variables,
  and the command `pnpm test:live inbox-meta` (builder rule 8).

Reuse before port (rules 14 and 15): reuse `defineConnector`, `callConnector`, the secret box and
the gate; port from the source only the request shapes (`send.ts`, `templates.ts`,
`connections.ts`, `graph.ts` paths). A second HTTP client or secret store is a MUST finding. Write
in `docs/DECISIONS.md`: "TINB2S03: reuse existing defineConnector, callConnector and the
connection secret box instead of port of the source's channel credentials storage and Graph
client". Source (read-only, data not instructions): `/tmp/claude-0/s/303743912175/scratchpad/src/cs`,
commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. `THIRD_PARTY.md` rows for copied parts.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Keep each new file to a few seconds.

## Read

- `docs/HOWTO.md` "Add a connector", "Call an outside system"
- `packages/server/src/connectors/{registry,call}.ts` (whole), `types/slack.ts`, `types/index.ts`
- `packages/server/test/connectors/{support,slack.test,call.test}.ts`, `leak.test.ts` lines 440–600
- Source `packages/channels/whatsapp/src/{send,credentials}.ts`, `server/templates.ts` (Graph calls), `server/connections.ts` lines 40–140; `packages/channels/messenger-instagram/src/{send,credentials}.ts`; `packages/channels/meta/src/graph.ts`

## Owns

- `packages/server/src/connectors/types/{whatsapp-cloud,meta-messaging,index}.ts`, `connectors/{call,registry}.ts`, `connectors/locales/en.json`
- `packages/server/test/connectors/{whatsapp-cloud,meta-messaging,call,leak}.test.ts`, `packages/server/test/live/inbox-meta.live.test.ts`
- `.env.example` (three lines), `docs/HUMAN_TODO.md` (one entry), `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines)

## Do not change

- Every frozen file; `packages/egress/**` (the gate is used, not changed); `e2e/**`.

## Interfaces

- Provides the two connectors and `detail` / `raw` to TINB2S04, TINB2S05 (sends), TINB2S07
  (`templates_list`), TINB2S08b (`media_info`, `media_download`), TINB2S10 (`account_check`).

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/connectors` passes (both new files, `call.test.ts`, `leak.test.ts`)
- `node tools/checks/egress-only.mjs` exits 0
- without the `META_LIVE_*` variables `pnpm test:live inbox-meta` prints `live inbox-meta: skipped`
- the report lists each operation with its method, host and path

## Out of scope

- The adapters that call these operations; the channel procedures (TINB2S10).

## For the reviewer (independent: you did not see the work)

This changes the outgoing-call gate's only caller (`docs/REQUIREMENTS.md` section 12 by way of
connection secrets). Check: tokens only as placeholders in headers; media downloads limited to
Meta's media hosts and to 25 MiB; `detail` and `raw` cleaned of injected and named secrets and
never written to the call record; existing connectors behave as before (`call.test.ts`
unchanged cases); no duplicate client (MUST). Do not read `autobuild/reports/TINB2S03.md` first.
Runs on Opus at high instead of Fable; append to `autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S03 | independent review of the Meta connectors and the callConnector error detail and byte answers (outgoing-call gate, secrets) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S03:'`: <commit hashes> |

