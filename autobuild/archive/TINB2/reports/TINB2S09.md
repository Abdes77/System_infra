STATUS: DONE

# TINB2S09 · Widget tokens, origins and sessions (service and adapter)

## Done when

1. `pnpm verify` exits 0 within 900 s
   - Command: `time pnpm verify`. Output: `verify: pnpm lint ok in 6.4 s`, `verify: pnpm check ok in 70.3 s`, `Test Files  909 passed | 18 skipped (927)`, `Tests  32737 passed | 32 skipped (32769)`, `verify: pnpm test ok in 991.3 s`, `verify: ok in 991.5 s`, `real 16m31.780s`, exit 0.
   - **Time:** 991.5 s. That is over the brief's 900 s but under the gate's `verify_timeout_s` of 1000 (`autobuild/plan.json`; the owner raised the TINB2 limit from 900 s to 1,000 s, docs/DECISIONS.md "TINB2: verify_timeout_s 900 -> 1,000"). The suite was over 900 s before this step: TINB2S08a's report gives 926 s and TINB2S08b's gives 959 s. This step's two new files add about 3.1 s of test time, in a parallel lane (durations below). I raised no limit and loosened no test.
2. `pnpm test packages/server/test/inbox/widget/units.test.ts packages/server/test/inbox/widget/service.test.ts` passes, with at least 8 cases in `units.test.ts`
   - Output: `Test Files  2 passed (2)`, `Tests  42 passed (42)`. `units.test.ts` has 29 cases and `service.test.ts` has 13.
   - **New test file durations**, from the verify run's `.tmp/verify/vitest.json`:
     - `packages/server/test/inbox/widget/service.test.ts`: 3.11 s, 13 tests
     - `packages/server/test/inbox/widget/units.test.ts`: 0.01 s, 29 tests
   - Expiries use a fixed clock (`createWidgetService({ now })`, moved forward by hand); no test waits.
3. `pnpm check:no-crm-code` exits 0
   - Output: `no-crm-code ok: 974 files`.
4. The report maps each source case to its new place (below).

## Source case → new place

Source: `packages/channels/widget/src/units.test.ts` → `packages/server/test/inbox/widget/units.test.ts`
- "round-trips the claims of a genuine token" → `session tokens > round-trips the claims of a genuine token`. The claims are now `tid` instead of `bid`/`aid`, and `peekWidgetToken` is covered too.
- "refuses tampered, foreign, expired and malformed tokens" → same name. Truncated-signature, non-string and null tokens were added.
- "needs a long secret" → `needs a long secret, and a short one proves nothing`. The adapter has no secret now; the channel-secret reader `widgetSigningSecret` is checked instead.
- "hashes addresses with the secret, never storing them" → same name, plus a different secret giving a different hash.
- "normalizes %s" (allowed origins) → `allowed origins > normalizes %s`, with `allowHttp: false`. The `http://localhost` row moved to `takes http:// only where allowed (APP_ENV=test)`.
- "matches scheme, host and port exactly" → same name.
- "generates well-formed, distinct keys" → `public keys and settings > generates well-formed, distinct keys`.
- "has no webhooks" → `adapter > is registered for kind widget and has no webhook`. The adapter has no `verify` or `parse`, and is looked up through the registry.
- "pokes the visitor's topic and reports a stable id" → `delivers by storing and reports the message id as a stable provider id`. There is no poke (no realtime); the id is the message id, and `<id>:<part>` for later parts.
- "still succeeds when the poke fails, and refuses kinds it cannot show" → `refuses kinds it cannot show, for good`. There is no poke.
- Not ported:
  - "recognizes %s by its bytes", "refuses anything else, whatever its name", "names the stored file after its real type" (photo checks): these become TINB2S18's upload cases over `files/detect.ts`.
  - "normalizes %s" (phone numbers): phone numbers are normalized by `resolveLead` (`normalizePhoneKey`), which stays unchanged.
  - "broadcasts a content-free poke…", "reports a failed broadcast": the realtime part is not ported.
- New cases:
  - domain separation
  - strict claims
  - the client address (`TRUSTED_PROXY_HOPS`) and its reader
  - the settings schema (at most 10 exact origins, greeting) and the lenient reader with the catalog greeting
  - the start-form and message shapes

Source: `packages/channels/widget/src/service.db.test.ts` → `packages/server/test/inbox/widget/service.test.ts`
- "starts a session and resumes it with the kept token" → `sessions > starts a session with the greeting and keeps only the hash of the address` and `resumes a live session of the same channel and site, sliding its expiry`.
- "does not resume a session on another site, after expiry or once revoked" → `starts afresh for a foreign, forged, dead or other-site token, never telling why`. It adds the foreign-channel and forged tokens.
- "limits new sessions per network address" → `messages > limits new sessions per address and key, and messages per session`: 10 per hour per address and key, with another address and another key unaffected.
- "refuses a token for another business, a forged one and one used from another site" → `tokens on every call > refuses a token of tenant A with tenant B's channel, and a session of another channel`, plus `refuses a token after expiry, after revocation and from another origin`.
- "stops working when the business removes the site from its list" → `refuses once the site is taken off the channel list`.
- "requires the pre-chat details…, then sends them with every message" → `stages a message with the visitor from the session, and refuses bad bodies`. The start form replaces the pre-chat call.
- "refuses empty, oversized and malformed messages" → same case as above (empty, 2,001 characters, no body, a bad `fileId`, a `fileId` not among the session's uploads).
- "limits messages per visitor per minute" → `limits new sessions per address and key, and messages per session` (30 a minute; the 31st is limited; another session is unaffected).
- "shows the visitor their own conversation only, never a reply that was not sent" → `history > lists only the session's conversation, only sent replies of visible authors, after the cursor`. It covers:
  - a draft, a failed and a `system` outbound message not listed
  - another visitor's conversation not listed
  - only `id`, `author`, `body`, `at`
  - the cursor waits for a queued reply
- "creates one connection, rotates its key and switches it off" → `rotation gives a new secret and revokes every session of the channel at once`. The audit row holds only the count. Creating and switching off the channel are TINB2S10's procedures.
- Not ported:
  - the `config` cases (serves the appearance, office closed): there is no config call.
  - "stores a photo…", "limits photos per visitor per hour": uploads are TINB2S18's.
  - "limits how often one session polls": the spec names no poll limit.
  - the typing and takeover parts of the history case: there is no typing indicator.
- New cases:
  - the start form's email becomes the lead's key at the first message, never one from the text
  - unknown key, a site not on the list, a paused channel and a tenant without `inbox.widget` are all refused identically
  - one box and one signature on every call (`refusalHooks.onWork`)

## What was built

- `packages/server/src/inbox/widget/`:
  - `token.ts`: HMAC-SHA256 with the domain prefix `erp-inbox-widget-session-v1\n`, claims `{ v, sid, cid, tid, exp }`, constant-time comparison; it never throws. It also holds `peekWidgetToken` and `hashIp`.
  - `origins.ts`: exact `https://` origins, `http://` only under `APP_ENV=test`, at most 10.
  - `limits.ts`: `countRequest(authDb(), 'auth', …)` for 10 sessions an hour per address hash and key, and 30 messages a minute per session. It also holds `clientIp` and `TRUSTED_PROXY_HOPS`.
  - `connection.ts`:
    - the settings schema (`allowedOrigins`, `greeting`)
    - the public key (`wpk_` and 24 characters), which is the channel's `external_id` and its route of kind `widget`
    - the signing secret, sealed with `sealChannelSecrets`
    - `rotateWidgetKey(db, actor, channelId)`: a new secret sealed, and every session `revoked_at = now()`, in one `commitChange`
  - `contract.ts`: the zod shapes of the three calls and their answers.
  - `service.ts`: `startSession`, `postMessage`, `listMessages`, as the brief describes. Every refusal is `{ ok: false, code: 'inbox_widget_refused' }`; a limit is `inbox_widget_limited` with `retryAfter`.
  - `adapter.ts`: kind `widget`, registered in `inbox/channels/registry.ts`.
- `PROVEN_KEY_KINDS.widget` and `resolveLead` are unchanged.
- `.env.example`: `TRUSTED_PROXY_HOPS=` (with its comment line).
- `THIRD_PARTY.md`: 9 rows. `docs/DECISIONS.md`: the required reuse line plus 7 decision lines.
- Rule 14/15 search: no generic search was needed. HMAC and timing-safe comparison come from `node:crypto`, and the shapes use the installed `zod`. The source files were ported from the owner's repository at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. Reused rather than ported: `countRequest`, the channel secret box, the channel store (`readChannel`), the route lookup (`inbox_route_find`), `openInboxBox` and `checkSignature` of `inbox/refusal.ts`, `stageInbound`, `resolveLead` (through the ingest) and `inboxRecords`. I added no second counter table, secret store or session lookup.

## Deviations

- `rotateWidgetKey` rotates the signing secret, not the public key (the source rotated the public key). The brief describes rotation as "new signing secret sealed, every session revoked". Keeping `external_id` means no route is claimed again and the website snippet keeps working (DECISIONS line).
- The service returns result objects rather than HTTP answers. `inbox/refusal.ts` is reused through `openInboxBox` and `checkSignature`: exactly one box and one HMAC per call. The routes of TINB2S18 turn `inbox_widget_refused` into `refuseAfterFloor`. `inbox/refusal.ts` itself is unchanged.
- Invalid input (a bad start form or message body) is also `inbox_widget_refused`, so an answer never says which part was wrong. The source used `invalid_request` here.
- The phone number in the start form is kept as the visitor typed it (digits, spaces, `+ ( ) . -`, 5 to 25 characters). `resolveLead` normalizes it to E.164 or leaves it as no key; the source's `normalizePhone` is not ported (reuse).
- `postMessage` with `fileId` accepts only a file in the session's `pending_files` whose file row is `scanning` or `clean`, and removes it from the list in the staging transaction. TINB2S18 fills `pending_files` and runs the completion checks (DECISIONS line).
- `listMessages` uses a cursor of (time made visible, id), not the source's per-conversation sequence, which this schema does not have. The cursor never passes a reply that is queued or being sent, or a visitor message that is still staged, so a message can come twice but is never skipped. A poll writes nothing, and `identity_id`/`conversation_id` on the session row are left to later steps (DECISIONS line).
- The verify time is 991.5 s, over the brief's 900 s and under the gate's 1,000 s. See item 1.

## Skipped

- None. No live check: the service has no external account.

## For autobuild/UI_DEFERRED.md

- TINB2 | TINB2S09 | The chat widget on the customer's site. A bubble with the greeting opens a panel where the visitor gives name, email and phone, then sees the message list (body, author kind, time; polled with `after`) and an input of up to 2,000 characters. A resumed session reloads its history. Limited and refused states are shown. | `POST /api/inbox/widget/session` (`startSession`), `POST /api/inbox/widget/messages` (`postMessage`), `GET /api/inbox/widget/messages?after=` (`listMessages`); the routes are TINB2S18's.
