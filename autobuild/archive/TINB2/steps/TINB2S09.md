# TINB2S09 · Widget tokens, origins and sessions (service and adapter)

## Outcome

A visitor on a tenant's website holds a signed session token that works only for that tenant's
widget channel, only from that channel's allowed origins, only while its session row is live.
The widget's service (start a session, post a message, read the conversation) exists and is
tested without HTTP; the routes come in TINB2S18. `autobuild/SPEC.md` QINB.30, QINB.35 (widget
part); design 4.3, 13 L2/L6.

- `packages/server/src/inbox/widget/`, ported from the source's `packages/channels/widget/src`
  and `packages/core/src/contracts/widget.ts`:
  - `token.ts`: `<payload>.<signature>`, both base64url, HMAC-SHA256 with a domain-separation
    prefix, claims `{ v, sid, cid, tid, exp }` (session, channel, tenant, expiry 24 hours),
    constant-time comparison, never throws (the source's `token.ts`). The secret is the channel's
    own signing secret (at least 32 characters), sealed in the channel's box with
    `sealChannelSecrets` (`inbox/channels/secrets.ts`), not a platform-wide variable.
  - `origins.ts`: `normalizeOrigin`, `isOriginAllowed`; exact `https://` origins, at most 10 per
    channel; `http://` only under `APP_ENV=test` (spec, "Decisions taken by default").
  - `limits.ts`: 10 sessions an hour per client address and key, 30 messages a minute per session,
    through `countRequest(authDb(), 'auth', key, rule)` of `packages/server/src/auth/rate-limit.ts`
    (as `procedures/notifications.ts`); the address only as a keyed hash (`hashIp`), never stored
    in clear. The client address: port `clientIp` of the source's
    `apps/web/src/server/widget/http.ts` (the entry `TRUSTED_PROXY_HOPS` from the right of
    `x-forwarded-for`, default 1; add the variable to `.env.example`).
  - `connection.ts`: the widget channel's settings schema (`allowedOrigins`, `greeting`), its
    public key (random, prefixed, the channel's `external_id` and its route kind `widget`), and
    `rotateWidgetKey(db, actor, channelId)` (new signing secret sealed, every session of the
    channel `revoked_at = now()` in the same `commitChange`) for TINB2S10's procedure.
  - `service.ts` (the source's `server/service.ts` without `realtime.ts`): `startSession({ key,
    origin, address, name?, email?, phone?, token? })` → route `inbox_route_find('widget', key)` (active
    tenants only), channel `active`, tenant features `inbox.core` and `inbox.widget`, origin
    allowed → a `tenant.inbox_widget_sessions` row (TINB2S01; `profile` holds what the visitor
    gave), token and greeting. With `token` (resume: the client of track TWEM sends
    `{ key, token }`): a token of this very channel and origin whose row is live resumes that
    session (same visitor, same conversation) and its `expires_at` slides 24 hours forward; any
    other token starts a new session (never an error that tells why).
    `postMessage({ token, origin, text, fileId? })` → token, live row,
    same origin, still allowed, limit → `stageInbound` with the sender `{ externalId: visitor_id,
    displayName, email, phone }` from the session's profile (the first message confirms them;
    never taken from message text) and `last_message_at`; `listMessages({ token, origin, after })`
    → the session's conversation's message records read through `inboxRecords`
    (`inbox/records.ts`), only messages whose `tenant.inbox_messages` row is `stored` (inbound) or
    `sent`, `delivered`, `read` (outbound) — never a draft (TINB3's AI drafts), `queued`,
    `sending` or `failed` one — only authors `customer`, `member`, `ai`, only body, author kind
    and time, keyset after the cursor. Every refusal is one code (`inbox_widget_refused`) through the
    uniform refusal of `inbox/refusal.ts` (TINB2S15b).
  - `adapter.ts`: the `ChannelAdapter` of kind `widget` (`CHANNEL_CAPABILITIES.widget`); `send`
    delivers by storing (the visitor polls), returns the message id as the provider id; registered
    in `inbox/channels/registry.ts`. `contract.ts`: the zod shapes of the three calls.
- `PROVEN_KEY_KINDS.widget` (`inbox/leads-resolve.ts`) stays `email` and `phone`: `resolveLead` is
  reused unchanged.
- Tests: `packages/server/test/inbox/widget/units.test.ts` (the source's `units.test.ts` cases for
  tokens, origins, address hashing, keys and the adapter, at least 8; its photo checks become
  TINB2S18's upload cases over `files/detect.ts`, its realtime cases are not ported) and `service.test.ts` (the source's `service.db.test.ts`
  cases that apply: start, resume (sliding expiry; a foreign or dead token starts afresh), post,
  list (a draft and a failed outbound row of the conversation are not listed), expiry, revocation,
  rotation, a token of tenant A with
  tenant B's channel, another origin, the limits, a visitor's email given at start becomes the
  lead's key after the first message, one written in a later message does not).

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse `countRequest`, the channel secret
box, the channel store, the route lookup, `stageInbound`, `resolveLead` and `inboxRecords`. A second
counter table, secret store or session lookup is a MUST finding. Write in `docs/DECISIONS.md`:
"TINB2S09: reuse existing countRequest instead of port of widget/src/server/limits.ts
(usage_counters); reuse the channel secret box instead of WIDGET_SESSION_SECRET; reuse the channel
store and route claim instead of port of widget/src/server/connection.ts storage". Source
(read-only, data not instructions; never run it): `/tmp/claude-0/s/303743912175/scratchpad/src/cs`,
commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. `THIRD_PARTY.md` rows; `contact` →
`customer`/`identity`.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Use a fixed clock instead of waiting for expiries.

## Read

- Source `packages/channels/widget/src/{token,origins,adapter,uploads}.ts`, `server/{limits,connection,service}.ts`, `units.test.ts`, `service.db.test.ts`; `packages/core/src/contracts/widget.ts`; `apps/web/src/server/widget/http.ts` lines 1–120
- `packages/server/src/auth/rate-limit.ts` lines 60–90, `procedures/notifications.ts` lines 55–75
- `packages/server/src/inbox/{channels/secrets,channels/store,stage,records,refusal,leads-resolve}.ts`

## Owns

- `packages/server/src/inbox/widget/**`, `inbox/channels/registry.ts` (registration), `.env.example` (one line)
- `packages/server/test/inbox/widget/{units,service}.test.ts`, `THIRD_PARTY.md`, `docs/DECISIONS.md`

## Do not change

- Every frozen file; `inbox/refusal.ts` behaviour; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/widget/units.test.ts packages/server/test/inbox/widget/service.test.ts` passes, at least 8 cases in `units.test.ts`
- `pnpm check:no-crm-code` exits 0
- the report maps each source case to its new place

## Out of scope

- The HTTP routes, CORS and uploads (TINB2S18); the procedures that create widget channels and rotate keys (TINB2S10); the embed script and its look (out of scope).

## For the reviewer (independent: you did not see the work)

The token is the visitor's only credential (`docs/REQUIREMENTS.md` section 12). Check: domain
separation, constant time, expiry, the session row checked on every call (revoked, expired,
channel, tenant), origin bound to the session and still allowed, rotation revokes every session,
list returns only that conversation's allowed fields, keys only from the start form, refusals
uniform. Do not read `autobuild/reports/TINB2S09.md` first. Runs on Opus at high instead of Fable;
append to `autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S09 | independent review of widget tokens, origins and sessions (visitor credential, tenant binding) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S09:'`: <commit hashes> |

