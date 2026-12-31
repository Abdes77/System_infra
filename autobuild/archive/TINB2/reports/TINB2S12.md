STATUS: DONE

# TINB2S12 · Independent isolation review of the whole track

Reviewer: a fresh agent on Opus at high that saw none of the work. It read the track's diff against
`main` (`git diff origin/main...HEAD`, merge base 3f8d8bec), the design (part-36 §6, D4, D5, D7),
the spec (QINB.28 to QINB.33, the must-close points) and the code paths below. It read no earlier
report before forming these findings. The Fable second look is owed (row added to
`autobuild/FABLE_OWED.md`).

## Done when

- `pnpm verify` exits 0 within 900 s:
  `pnpm verify` → `verify: pnpm test ok in 788.3 s` / `verify: ok in 788.5 s`, exit 0
  (`Test Files 914 passed | 18 skipped (932)`). An earlier run failed once in
  `packages/db/test/snapshot.test.ts` (pg_dump hit a `pgboss_t_*` schema another test dropped in
  the meantime; nothing of this step); that file alone then passed (`Tests 11 passed`), and the full
  run above passed.
- `node tools/checks/findings.mjs --closed TINB2S12` → `findings ok: every finding of TINB2S12 is closed by its test`;
  `--schema` → `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`;
  `--report` → `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says` (all exit 0;
  `--report --write` ran first).
- `env -u INBOX_KPI pnpm test packages/server/test/isolation/inbox.test.ts packages/server/test/inbox`
  → `Test Files 42 passed (42)`, `Tests 518 passed (518)` (70 s).
- `pnpm kpi:k1 --gate` (in the background) → `K1: 0 leaks (1553 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 135 of 135; tenant jobs covered 34 of 34)`, exit 0.
- `autobuild/FABLE_OWED.md` holds the `TINB2S12` row; the nine points and `For the chain session:` follow.

Duration of each new or changed test file (from the verify run): new
`packages/server/test/inbox/channels-release.test.ts` 306 ms (2 tests); changed
`packages/server/test/isolation/inbox.test.ts` 22.3 s for 31 tests (case 9 now 404 ms).

## Spot-check of TINB2S11's attack cases (guarding line reverted, case run, line restored)

Each mutation was applied to a copy, the case run with `-t`, and the file restored from the copy
(the working tree showed no diff afterwards).

| Case | Line reverted | Result |
|---|---|---|
| 1 | `routes/inbox-hooks.ts`: `if (!proven) return refuseAfterFloor(startedAt, requestId);` | fails (`expected 200 to be 401`) |
| 4 | `routes/inbox-hooks.ts` `MetaLookups.find`: the lookup key `` `${kind}\u0000${unit.account}` `` collapsed to `kind` (one tenant for every entry of a kind) | fails. Reverting only the per-change split (`const one = …`) or only the `own()` filter passes: the two are layers over each other, and each covers the other's revert |
| 7 | `inbox/channels/store.ts` `proveAccount`: `if (!listed) return unproven();` | **passed**: the route claim still refused A's number → finding F-36, case strengthened; it now fails (`expected ['inbox_route_taken'] to deeply equal ['inbox_account_unproven']`). With the route refusal swallowed it still passes because of the proof and the account route claim (three layers); both reverted, it fails |
| 9 | `inbox/widget/service.ts` `authed`: the `isOriginAllowed(...)` check; and `isLive`: `session.origin === origin` | **each alone passed**: every origin tried was neither allowed nor the session's → finding F-35, case strengthened; each revert alone now fails (`expected 200 to be 401`) |
| 13 | `inbox/email/poll.ts` `holdsToken`: the platform-sender and token-hash check (`let match = true`) | fails (`expected 'active' to be 'unverified'`). Reverting the poll's `unverified` branch, and with it `refuseUnverified`, still stages nothing: `finishRun` never writes the cursor of an `unverified` channel (line `if (row.status === 'unverified') continue;`), so each run starts at the end of the folder (a third layer) |
| 17 | `inbox/widget/service.ts` `conversationOf`: the session's own identity and channel replaced by the newest conversation of the visitor's lead | fails. The list's SQL `conversation_id = $2` and the record re-check `record.values[f.conversation] !== conversationId` each cover the other's revert (both reverted: fails) |

## The nine points

1. **Signature before anything** (`routes/inbox-hooks.ts`). Meta POST: the body is read as exact
   bytes under `bodyLimit` (1 MiB, `413`) and `verifyMetaSignature(META_APP_SECRET, bytes, header)`
   runs before any parse or lookup. The header has a fixed shape (`sha256=` + 64 hex), the
   comparison is `timingSafeEqual` over 32 bytes, and an empty secret refuses every POST. A refusal
   is the one `401` of `refusal.ts` after the floor. GET: `safeEqual` (hashed, constant time),
   an empty verify token refuses, and the challenge is limited to `[A-Za-z0-9_.-]{1,200}` and sent
   as plain text. The test hook reads its route and the channel's box before the proof by design
   (the secret is per channel), with one box and one HMAC on every path. No defect.
2. **Per-entry tenant mapping.** Each WhatsApp change is split off (`{ ...entry, changes: [change] }`)
   and mapped by its own `phone_number_id`. Page and Instagram entries are mapped by `entry.id`.
   `inbox_route_find` → channel row (kind, account, `active`/`error`) → tenant runtime `active`
   with the kind's features. The parser's items are filtered to the unit's account again.
   `3610_inbox_routes_safety.sql`: `inbox_route_find` refuses `status <> 'active'` and billing
   stage `shut` (through `platform_api.billing_stage`, platform schema only). Account events go
   only through `whatsapp_account` → a `whatsapp` channel of that tenant, and
   `applyAccountSignals` touches only that tenant's channels whose connection names that business
   account. No defect.
3. **Uniform refusals** (`inbox/refusal.ts`). One box (the channel's or the dummy box), one HMAC
   (`checkSignature`), the same `401` body, and the floor on the test hook, the Meta POST and all
   three widget routes. The widget refuses with no CORS header. `429` comes only after the origin
   was found allowed. Case 14 holds. No defect.
4. **Ownership before claim.** Mailbox: `createChannel` writes `unverified` and claims nothing. A
   token is sent to the claimed address only (platform mail, catalog text, the token only in the
   subject, its SHA-256 stored). `planProof` applies suppression and three daily limits (channel,
   address across tenants, tenant). `proveMailbox` claims only after the token is found and still
   valid, then activates in a change that requires the same token and IMAP settings, and releases
   its claim when the change does not happen. An IMAP move sends a verified mailbox back to
   `unverified`. Meta: `metaAccountOf` (a connection of the same tenant, active, of the kind's
   connector, naming the account), then `proveAccount` with the connection's own token, then the
   pair rule, then the claim. `inbox_route_release_channel` deletes only
   `tenant_id = p_tenant_id and channel_id = p_channel_id`. **Defect F-34 (low, repaired):** the
   failure path of `createChannel` (after the number's claim, when the business account's claim or
   the row's write fails) still released with the channel-blind `inbox_route_release`. A route
   released meanwhile by a reconcile run and claimed for another channel of the tenant was then
   released under that channel. `releaseRoute` now takes the new channel's id and calls
   `inbox_route_release_channel`.
5. **Connections are the tenant's own.** Create and update read the connection in the caller's
   tenant (`readConnection(db, …)`, also `connection.tenantId === db.tenantId`) and check
   `status === 'active'` and the connector. `callConnector` re-reads the connection in the job's or
   caller's tenant. `whatsapp-cloud.ts` and `meta-messaging.ts` send tokens only as the gate's
   placeholders. Media URLs refuse `{`, `}`, user, password and port, and are limited to the fixed
   hosts. `call.ts`: `detail` is the operation's small JSON, cleaned with `cleanJson` and at most
   2,048 characters (`graphErrorDetail` keeps code, subcode, type and usage only). `raw` returns
   the cleaned body. Neither is written to the call record. No defect.
6. **The widget token.** Domain-separated HMAC (`erp-inbox-widget-session-v1\n`),
   `timingSafeEqual`, strict claims, 24 h expiry, and at least 32 characters of the channel's own
   secret. Every call re-reads the session row (channel, not revoked, not expired, same origin) and
   requires the key's route to still name the token's tenant and channel. Rotation reseals the
   secret and revokes every session in one change. Resume works only for a live session of the
   same channel and origin. Limits are counted before the write (10 sessions/h per IP hash and
   key, 30 messages/min per session; an upload start counts). The list shows only `stored`
   inbound and `sent`/`delivered`/`read` outbound messages of the session's own conversation,
   through `inboxRecords` with the record re-checked, and only the authors customer, member and
   ai. F-08 (`app.ts`): only `POST /api/inbox/widget/session` and `POST /api/inbox/widget/messages`,
   as exact method and path (`F-08-origin.test.ts` tries 19 near misses). Uploads: the start writes
   an `uploading` row and the session's `pending_files` (at most 3) in one change. Sending needs
   the id in `pending_files`, and `completeUpload` (shared with `files.uploadComplete`) runs under a
   guard that re-checks the live session. **Test gap F-35 (low, repaired):** case 9 did not detect
   either origin check (see the table).
7. **Media.** The declared size is refused over 25 MiB before download, the download is bounded by
   the gate (`response_too_large`), and the bytes are checked again. Hosts: `lookaside.fbsbx.com`
   (WhatsApp), `*.fbcdn.net`, `*.fbsbx.com`, `*.cdninstagram.com` (Meta), and the gate re-checks
   every hop. `storeSystemAttachment` decides the type from the bytes, then writes the row as
   `scanning` and queues `files.scan` in one change. `claimFiles`: a system write (no user, no
   staff) claims only `uploaded_by is null` files, a user only their own, and a staff write without
   a user nothing. The media job re-reads the message in its own tenant (inbound, `stored`) and
   claims only claimable files of that tenant. No defect (see the observation under the chain
   session).
8. **Secrets and record data.** Hook logs carry codes only (`scrubError`). Audit rows of channels
   name only secret names and settings keys. The session audit row names only profile field
   names. `inbox_account_unproven` carries only the call's code. The verification token is never
   stored (its hash is) and never answered. Templates live in `tenant.inbox_wa_templates`
   (operational, not record data). A template send's text goes into the message record. The widget
   list reads through `inboxRecords`. Case 16 covers answers, audit, outbox and logs. No defect.
9. **Jobs and the send path.** `connectorTransport` binds `callConnector` to the channel's
   `connection_id`, source `inbox`, the part key `inbox.send:<message id>:<part>` and the tenant's
   features. A revoked token (`revokesConnection`) runs `markConnectionRevoked`, which notifies
   only on the change. `inbox.whatsapp.templates.sync` is defined with feature `inbox.whatsapp`
   (fan-out over those tenants), and every query is keyed by `ctx.db`'s tenant. `inbox.media.fetch`
   runs on queue `bulk` with feature `inbox.core`. `inbox.channels.verify`: grant `customize`,
   feature `inbox.core`, `effect: 'change'`, and the handler requires the row's kind feature
   (`managedChannel`). The reconcile releases with `inbox_route_release_channel` and claims a
   business account again only after `whatsappAccountProven`. No defect.

Duplicates of `main` (rule 15): none inside the track's diff against its merge base. One overlap
with code `main` gained after the branch point is listed for the chain session.

## Repairs (each with a test that fails without it)

- F-34: `packages/server/src/inbox/channels/store.ts` (`releaseRoute(tenantId, kind, externalId, channelId)`
  → `inbox_route_release_channel`; both call sites in `createChannel` pass the new channel's id).
  Test `packages/server/test/inbox/channels-release.test.ts`. With the old channel-blind release
  restored it fails (`expected null to deeply equal { tenantId, channelId: other }`).
- F-35: `packages/server/test/isolation/inbox.test.ts`, TINB2 attack 9. Cases were added, none
  loosened: the token sent from a second origin the channel allows, and from the session's own
  origin after the channel stops allowing it. The session row is unchanged and the channel's
  origins are restored in `finally`.
- F-36: same file, TINB2 attack 7. For B's own business account the code must be exactly
  `inbox_account_unproven`. The existing "unproven or route taken" assertion stays for both
  connections.
- Findings F-34, F-35 and F-36 (all low, `"step": "TINB2S12"`, `closedBy` the test file holding the
  id) are in `docs/security/findings.json` and `findings.lock.json`; `docs/BUILD_REPORT.md` was
  rewritten by `findings.mjs --report --write`. No medium or higher defect was found, so no open
  finding or `docs/HUMAN_TODO.md` item.

Rule 14 search: not applicable (no generic component was built; the repairs are platform-specific).

Deviations:
- The plan table names `autobuild/FINDINGS.md` for the findings. The brief names
  `docs/security/findings.json`, which was followed.
- Finding ids start at F-34, not F-29: `main` already holds F-29 to F-33, and no in-flight branch
  goes past F-28 (line in `docs/DECISIONS.md`).
- The `TINB2S12` row of `autobuild/FABLE_OWED.md` cannot name its commit hash yet (the orchestrator
  commits after this report). It names the `git log` command and says so.

Skipped: none (no live check in this step).

## For the chain session:

- **Rule 15 at the merge of `main`:** `main` gained `packages/server/src/middleware/client-ip.ts`
  (TOBX; a port of the same owner function `clientIp` of `apps/web/src/server/widget/http.ts`, with
  `CLIENT_IP_HEADER` and a hop bound of 5) and `middleware/route-limiter.ts` after this branch
  split off. `inbox/widget/limits.ts` has its own `clientIp`/`trustedProxyHops` (bound 10). When
  `main` is merged, the widget should use `main`'s `clientIp` and drop its own copy. Consider
  `route-limiter.ts` for the widget's counters too.
- **Finding ids:** `main` holds F-29 to F-33. This branch adds F-34 to F-36. Keep both sides of
  `docs/security/findings.json` and the lock, then run `findings.mjs --report --write` (CHAIN rule 8).
- **Observation, low, same tenant (not repaired):** the test channel's webhook schema (TINB's
  `inbox/channels/test/webhook.ts`) accepts attachments with a `storage` source. The media job
  treats a `storage` item as already stored and claims it if it is an unclaimed system file of
  the tenant. An administrator who holds the tenant's test-channel secret could therefore attach
  an in-flight system file of their own tenant (an email or widget attachment not yet claimed) to
  a test message. Nothing crosses a tenant. If it should be closed: refuse `storage` sources in
  the test webhook's schema, or have the media job accept `storage` items only on `email` and
  `widget` channels.
- `packages/db/test/snapshot.test.ts` failed once in the full run: `pg_dump` locks a `pgboss_t_*`
  schema that another test drops in the meantime. This is a flake outside this track, and the
  file passed alone and in the next full run.
