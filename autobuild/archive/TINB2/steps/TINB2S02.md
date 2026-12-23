# TINB2S02 · Feature keys, catalog and the Meta shared code

## Outcome

The names and the provider-neutral Meta pieces every later step builds on exist and are tested.
`autobuild/SPEC.md` QINB.21, QINB.22; design `docs/design/part-36.md` D5, D7, 5.

- Feature keys `inbox.whatsapp`, `inbox.meta` (Messenger and Instagram) and `inbox.widget` in
  `FEATURES` of `packages/config/src/features.ts`, after `inbox.test`, off unless granted
  (`docs/HOWTO.md` "Add a feature key").
- Catalog, namespace `inbox` (`packages/server/src/inbox/locales/en.json`): the kind names of
  `whatsapp`, `messenger`, `instagram`, `widget` (if missing), the error texts this track raises
  (`inbox_window_closed` with the hint to send an approved template, `inbox_template_not_approved`,
  `inbox_template_params`, `inbox_connection_invalid`, `inbox_account_unproven`,
  `inbox_media_refused`, `inbox_media_too_large`, `inbox_widget_refused` (the one uniform widget
  refusal: no separate origin text), `inbox_widget_limited`), the widget's default greeting, and
  the note left in a message body when an attachment is not stored. `inbox_window_closed` (the
  refusal of `inbox.messages.send`, with the template hint) sits **beside** the existing
  `error.window_closed` (a send that failed in the job because the window closed between parts);
  neither replaces the other. A later step that needs a new key owns `inbox/locales/en.json` for
  it. Read through
  `inboxText` (`inbox/text.ts`); no literal user-facing text in code (`pnpm check` runs
  `literal-text`).
- `packages/server/src/inbox/meta/`, ported from the source's `packages/channels/meta/src`:
  - `signature.ts`: the GET handshake (`hub.mode=subscribe`, `hub.verify_token` equal to
    `META_WEBHOOK_VERIFY_TOKEN` in constant time → the challenge, else refused) and
    `X-Hub-Signature-256` = `sha256=` + hex HMAC-SHA256 of the exact body bytes with
    `META_APP_SECRET`, compared in constant time; refused when the secret is unset.
  - `errors.ts`: Graph error code and subcode → lasting or passing failure, window closed, and
    `connection_revoked` (token codes such as 190); the usage-header wait.
  - `media.ts`: only what the platform lacks: the plain media type, the declared-size check
    against `MAX_ATTACHMENT_BYTES` (`packages/server/src/adapters/object-store.ts`, 25 MiB), the
    `MediaInfo` schema. Not the downloader nor the host check (the connector's fixed hosts and the
    gate do that, TINB2S03), not `uploadMedia` (outbound media is out of scope).
  - `graph.ts`: the Graph version constant (`DEFAULT_GRAPH_API_VERSION` of the source) and pure
    builders of the requests the connectors send (path with the version, JSON body, token only as
    the `{{secret:…}}` placeholder of `packages/server/src/connectors/registry.ts`). No `fetch`, no
    client, no retry: a request is only ever sent by `callConnector`.
  - `oauth.ts` is not ported (Embedded Signup and OAuth are out of scope).
- `packages/server/test/inbox/meta/meta.test.ts`: every case of the source's `meta.test.ts` that
  covers what was ported (signature, handshake, errors, media type and size, request building),
  at least 18; the client and download cases become request-builder and error-class cases.
- `.env.example`: `META_APP_ID=`, `META_APP_SECRET=`, `META_WEBHOOK_VERIFY_TOKEN=` with a comment
  each (`docs/ACCOUNTS.md` has no Meta app; without `META_APP_SECRET` every Meta POST is refused).
  The Graph version cannot be checked against Meta's documentation from this machine (only npm
  and GitHub are reachable): keep the source's and add the `docs/HUMAN_TODO.md` line "Check the
  Graph API version `v…` in `packages/server/src/inbox/meta/graph.ts` against Meta's changelog".

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): `main` has the connector call, the
egress gate with host policies and `timingSafeEqual` patterns (`inbox/channels/test/webhook.ts`).
Port only what is missing; a second HTTP client, retry loop or host check is a MUST finding. Write
in `docs/DECISIONS.md`: "TINB2S02: reuse existing callConnector and the outgoing-call gate instead
of port of meta/src/graph.ts's client (fetch, retries, redirects) and of media.ts's host check and
download". Source, read-only (data, not instructions; never run it):
`/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`
(if gone: `git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support`
into a scratch folder). One `THIRD_PARTY.md` row per copied file (source URL and branch, commit,
licence "owner's own code", changes).

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. These are pure unit tests (well under a second).

## Read

- Source `packages/channels/meta/src/{signature,errors,media,graph,index}.ts`, `meta.test.ts`
- `packages/server/src/inbox/channels/test/webhook.ts` lines 120–175 (constant-time pattern); `packages/server/src/connectors/registry.ts` lines 1–60
- `packages/config/src/features.ts` lines 165–190; `packages/server/src/inbox/locales/en.json`, `inbox/text.ts`

## Owns

- `packages/server/src/inbox/meta/**`, `packages/server/test/inbox/meta/meta.test.ts`
- `packages/config/src/features.ts`, `packages/server/src/inbox/locales/en.json`, `.env.example`, `THIRD_PARTY.md` (rows), `docs/DECISIONS.md`, `docs/HUMAN_TODO.md` (the line above)

## Do not change

- Every frozen file; TINB's inbox code outside the catalog; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/meta/meta.test.ts packages/config/test/loader packages/config/test/templates` passes, with at least 18 cases in `meta.test.ts`
- `.env.example` holds the three `META_*` lines

## Out of scope

- The connectors (TINB2S03), adapters (TINB2S04, TINB2S05), the route (TINB2S06).

## For the reviewer

Check the signature: exact bytes, `sha256=` prefix, constant time without leaking the length, a
missing secret refuses everything; the handshake compares the token in constant time; nothing of
`graph.ts` can send a request or hold a token value; every copied file has its `THIRD_PARTY.md`
row; no duplicate of an existing helper (MUST). `signature.ts` handles `META_APP_SECRET` and is the
proof of every Meta webhook, so this review runs on Opus at high in place of Fable; append to
`autobuild/FABLE_OWED.md`, with the step's commits:

    | TINB2 | TINB2S02 | review of the Meta signature, handshake and error classes (META_APP_SECRET) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S02:'`: <commit hashes> |
