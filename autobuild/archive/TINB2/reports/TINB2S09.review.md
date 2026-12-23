# TINB2S09 review: widget tokens, origins and sessions

Independent review on Opus at high. I read the brief and the diff a7b8630d..2a7e741f before reading the builder's report.

## Problems found

1. **SHOULD (fixed): visitor text that PostgreSQL's jsonb cannot hold caused a raw database error instead of the uniform refusal.**
   - What happened: a start-form `name`, or a message `text`, containing U+0000 or half of a surrogate pair passed the zod shapes. It then failed in the database (`PostgresError: unsupported Unicode escape sequence` or `invalid input syntax for type json`), in the session insert and in `stageInbound`'s payload. Both are calls anyone can make on the open internet, so this would be an unhandled 500 in TINB2S18's routes, not `inbox_widget_refused`. I reproduced both before fixing them.
   - Fix in `packages/server/src/inbox/widget/contract.ts`:
     - New `isStorableText`, the same rule as `isStorableText` in `permissions/src/server/org.ts`, which is not exported.
     - The message `text` must be storable.
     - The `name` must be storable and contain no C0 or C1 control character. Whitespace such as a newline is still collapsed to a space, as before.
   - Tests added:
     - `units.test.ts`, case "checks the start form and the message body": NUL and lone surrogates are refused in text and name, a BEL in a name is refused, and multi-line text with an emoji is accepted.
     - `service.test.ts`: two NUL/surrogate bodies added to the refused bodies of `postMessage`, and two such names added to the refused `startSession` calls. Each one now gets `inbox_widget_refused`.

## Notes (not changed)

- **`listMessages` can stall in one edge case.** The cursor never passes the earliest reply still `queued` or `sending`, or a visitor message still `staged` (DECISIONS line). If such a row stayed in that state for good and more than 100 visible messages came after it, every poll would return the same first 100. The send job and the ingest settle rows, so this needs a row that is stuck. Worth knowing for TINB2S18 and the sweep.
- **The adapter and the declared capabilities disagree on images.** `CHANNEL_CAPABILITIES.widget.outboundMedia` is `['image']`, but the adapter refuses every non-text send for good (`unsupported_message`), and `listMessages` returns only the body. Showing images belongs to TINB2S18; until then a member's image to a widget fails visibly rather than silently.

## What I checked and found right

- **Token:**
  - The domain-separation prefix is in place, and a test proves that an HMAC without it is no signature.
  - The comparison is `timingSafeEqual` after a length check.
  - The claims are strict `{v,sid,cid,tid,exp}`.
  - `exp` is checked, and verify never throws.
  - A secret under 32 characters proves nothing.
  - The secret is the channel's own, from its sealed box. The box is bound to the channel's settings, so a settings change made without the key cannot be used.
- **Session row on every call** (`authed` and `isLive`): checked for revoked, expired, the channel id and the origin. It is read from the tenant named by the token, and only after:
  - that tenant's channel secret has proved the token;
  - the tenant is active with `inbox.core` and `inbox.widget`;
  - the channel is a widget channel and `active`;
  - the channel's key still routes to that very tenant and channel.
  A token naming tenant A with B's channel finds no channel in A (tested).
- **Origins:**
  - Matching is exact (scheme, host, port), with at most 10 per channel.
  - `http:` is accepted only under `APP_ENV=test`.
  - The session is bound to the origin it started on, and that origin must still be on the list (tested, including a site removed from the list).
- **Resume:** works only with a token of this channel and origin whose row is live, and the expiry slides 24 hours. Any other token starts a new session, never an error.
- **Rotation:** gives a new sealed secret and sets `revoked_at` on every session in one `commitChange`. The audit row carries only the count.
- **Listing:**
  - Only the visitor's own thread is returned (threads are per channel and identity, and the visitor id is random per session).
  - States: `stored` inbound, and `sent`, `delivered`, `read` outbound. Drafts, failed, queued and sending rows are excluded.
  - Authors: `customer`, `member`, `ai`. Fields: `id`, `body`, `author`, `at` only.
  - The record store re-checks the conversation.
- **Lead keys:** `email` and `phone` come only from the session profile given at start, never from message text, and a resume ignores a new form (tested).
- **Uniform refusals:** one code everywhere, and one box plus one signature on every path (tested with `refusalHooks`).
- **Limits and reuse:** limits use `countRequest`, and the address is stored only as a keyed hash. `clientIp` is a faithful port. The existing secret box, channel store, route lookup, `stageInbound`, `resolveLead` and `inboxRecords` are reused, with no duplicate counter, secret store or session lookup.
- **Paperwork:**
  - The required DECISIONS reuse line is present.
  - The `THIRD_PARTY.md` rows are present (owner's own code). Nothing was copied from n8n or from the SPEC section 4 projects.
  - `.env.example` has `TRUSTED_PROXY_HOPS`.
  - No frozen contract file changed.
- **Appended** the brief's line to `autobuild/FABLE_OWED.md` (commit 2a7e741f).

## Commands run after the fix

- `pnpm verify`: exit 0, `verify: ok in 816.5 s` (wall clock 13 m 37 s, under 900 s).
- `pnpm test packages/server/test/inbox/widget/units.test.ts packages/server/test/inbox/widget/service.test.ts`: 42 passed in 6.3 s (`units.test.ts` has 19 cases).
- `pnpm check:no-crm-code`: ok.
