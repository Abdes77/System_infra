STATUS: DONE

# TOAUS10: independent review of track TOAU

I reviewed the whole track's diff against `origin/main` from scratch. I had not seen any of the
earlier work, and I did not read `autobuild/reports/**` before forming these findings. The review
found one defect, rated low (F-29). I repaired it, a new attack case proves the repair, and the
finding is recorded as closed. One misleading comment in `oauth/revoke.ts` is corrected. Nothing
of medium severity or higher was found, so no finding is left open and no `docs/HUMAN_TODO.md`
item is needed.

## Done when

- `pnpm verify` exits 0. Run in full: `verify: pnpm test ok in 807.2 s`, `verify: ok in 807.4 s`, `exit=0`.
- `node tools/checks/findings.mjs --closed TOAUS10`: `findings ok: every finding of TOAUS10 is closed by its test` (exit 0).
- `node tools/checks/findings.mjs --schema`: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree` (exit 0).
- `node tools/checks/findings.mjs --report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says` (exit 0). `--report --write` was run first; it rewrote the `- Security:` line and added the F-29 cell.
- `pnpm test packages/server/test/isolation/oauth.test.ts packages/server/test/connectors`: `Test Files 12 passed (12)`, `Tests 234 passed (234)`, exit 0.
- `autobuild/FABLE_OWED.md` has the TOAUS10 row, appended in the table's format.
- No migration was added, so `db:migrate` / `check:migrations` do not apply.
- `pnpm kpi:k1 --gate` was not run (the brief says it need not be).

## 1. State

Code checked: `3741_oauth_states.sql`, `oauth/state.ts`, `oauth/start.ts`, `oauth/callback.ts`.

- **Random value and storage:** the state is `randomBytes(32)` in base64url (43 characters), and its shape is checked before it is hashed. The table stores only `sha256` hex, and a check constraint requires `^[0-9a-f]{64}$`.
- **Peek:** `oauth_state_peek` is a `stable` select with no delete or update. It joins `platform.tenants` on `status = 'active'` and `created_at > now() - 10 minutes`.
- **Take:** `oauth_state_take` is a single `delete … returning`, joined on the active tenant and the 10-minute age. Of two concurrent takes, the second blocks on the row lock and then finds nothing, so exactly one gets the row. An expired row, or one whose tenant is not active, is deleted and nothing is returned.
- **Per-tenant limit:** `oauth_state_put` locks the tenant row (`for no key update`), which serialises concurrent puts of one tenant. It refuses a tenant that is not active, purges that tenant's rows older than 10 minutes, and refuses at 20 live rows (`OAUTH_STATE_LIMIT` → `oauth_state_limit`). An existing hash is never overwritten (primary key).
- **Tenant source:** the callback reads nothing of a tenant before the peeked row names one. The finish requires `row.tenantId === host.tenant.id`, and after the take it checks again that tenant and connection are the same.
- Found: nothing to repair.

## 2. PKCE

Code checked: `oauth/pkce.ts`, `oauth/flow.ts`, `oauth/start.ts`.

- **S256 only:** `challengeOf` is the base64url SHA-256. `authorizeUrl` always sets `code_challenge_method=S256` and refuses a challenge that is not 43 base64url characters. `extraParams` cannot override any flow parameter (the registry reserves them), and `params.set` replaces any copy written into the authorize URL itself.
- **Where the verifier lives:** it is sealed with the starter's user id and host for `oauth_state:<hash>`, so a box copied to another row opens nowhere. It is opened only in the finish, and sent only in the form body of the token request; the real gate never records a body.
- **Where it never appears:**
  - The `start` answer is the vendor URL alone. The audit row holds the connector, and the event holds the connection id.
  - Every error is a `TypeError` with no value in it.
  - The callback reads only `host` from the box.
- Found: nothing to repair.

## 3. Redirects

Code checked: `routes/oauth-callback.ts`, `oauthForward` and `finishOAuthFlow`.

- **Where the callback sends the browser:** `https://<host>/api/connections/oauth/finish?state&code|error`. Each part is fixed:
  - `<host>` is the sealed start host only when `resolveWorkspace(host)` names the same tenant and that tenant is active. Otherwise it is the tenant's registered `<subdomain>.<tenantDomain()>`.
  - The path is fixed.
  - The query is rebuilt with `URLSearchParams`.
  - No request header or other parameter is read.
- **Where the finish sends the browser:** a relative `/settings/connections?oauth=ok|failed&code=<code>` on its own host.
- **Vendor text:** an `error` is reduced to `oauth_[a-z_]{1,40}` or `oauth_vendor_error`. Every code is checked against `^[a-z0-9_]{1,60}$`, so vendor text is never reflected.
- **Headers:** every `400`, `302`, `404` and `500` of both hops goes through `answer()` or `privately()`, so it carries `cache-control: no-store` and `referrer-policy: no-referrer`.
- **Logging:** neither route logs its URL. A thrown error is logged only through `scrubError`. `report.ts` sends no URL, and no request logger is mounted.
- Found: **F-29 (low, repaired).** The finish refused only a host without a tenant. Outside production, a preview tenant (`?__tenant=` or `x-tenant`, tenancy.md §4.2) makes the app host answer as a workspace, so the starter's session could finish a flow on the app host. That contradicts "nothing on the app host can complete a flow".
  - Repair: the finish route also answers `404` when `host.hostname === platformAppHost()` (`packages/server/src/routes/oauth-callback.ts`).
  - Test: `TOAU attack 21` in `packages/server/test/isolation/oauth.test.ts` failed before the repair (`expected 302 to be 404`) and passes after it.
  - Why only low: the callback never forwarded to the app host, and the flow stayed bound to the starter's session.

## 4. Session binding

Checked against RFC 6749 §10.12, the plan-review decision in autobuild/SPEC.md and TOAUS05's DECISIONS line. I checked the design and did not redesign it.

- **Before the take, `finisherOf` requires all of these:**
  - `authenticate`: a session of this host's tenant and a current member.
  - The user id sealed in the box equals the session's user (`oauth_wrong_user`).
  - A fresh `runtimeReader().get` read: the tenant is `active` and `stageRefusal({effect:'change'})` is null (`tenant_locked`).
  - The features `connectors.core`, `connectors.oauth` and the connector's own are on.
  - `accessFor` grants `config.edit.workflows` from the published configuration (`oauth_no_grant`).
- **Refusals before the take** return a failure code and leave the state in place; a thrown error also leaves it.
- **App host:** it has no tenant, so the finish answers 404; with F-29 repaired, this now holds under a preview tenant too. The callback only peeks.
- Found: nothing beyond F-29.

## 5. Token handling

Code checked: `oauth/store.ts`, `oauth/refresh.ts`, `oauth/revoke.ts`, `connectors/call.ts`, `connectors/store.ts`.

- **Where tokens live:** only in the connection's box, sealed for `boxOwner(row)`. `openTokens` also requires the stored host to be the connector's fixed host.
- **Lock order:** connection row, then OAuth row, everywhere.
- **The lease:** one upsert claims it, taking it only when the lease is empty or has run out, and only while the connection exists (`for key share`). Of two concurrent claims, one wins.
- **Stale writes cannot bring old tokens back:**
  - `storeTokens` with a lease writes only while the row still holds that lease. A reconnect, a move (the OAuth row is deleted), a removal or a takeover all make the old refresher fail with `OAuthLeaseLostError`, and nothing is written.
  - `markRefreshFailed` and `releaseRefreshLease` follow the same rule.
  - `updateConnection` now reseals from the box as it is under its row lock.
- **The gate:** `callConnector` hands it only `oauthAccessToken`. The refresh token is kept out of `deriveSecrets`, the connector's code and the gate's secrets, and is cleaned from what comes back (spot-check case 7 proves this).
- **No transaction during vendor calls:** the finish exchange, the refresh, the revoke (before `removeConnection`) and the call itself all run with no transaction open.
- **`heldSince`:** compares strictly against a `refreshed_at` and `updated_at` written by the same transaction's `now()`, so a caller's own store does not count as "stored by another caller".
- Found: the comment at the top of `oauth/revoke.ts` wrongly said the token travels as a placeholder secret; it is sent in the form body. I corrected the comment and changed no code.

## 6. Schedule

Code checked: `jobs/connections-oauth-refresh.ts`.

- It reads only `ctx.db` (the run's own tenant) and the tenant's runtime features.
- It is bounded: at most 20 connections, a 15 s budget, the abort signal, and `again` only after progress.
- Skipped: disabled connections, code-flow rows with `refresh_failed_at`, client-credentials rows refused less than 15 minutes ago, connections whose lease is held, and tokens stored less than 5 minutes ago.
- Notifications go to `tenantAdmins` only, and only when `refresh_failed_at` changes from null (the turn). The lease id is in the `dedupeKey`.
- A job failure keeps only the error's class name (`withholdJobMessage`).
- Found: nothing to repair. One observation, not a defect: the job does not require `connectors.core`, while start and finish do. It refreshes only connectors usable under `connectors.oauth` and the connector's own feature.

## 7. Registry member

Code checked: `connectors/registry.ts`.

- `checkOAuth` requires fixed hosts. Each of `tokenUrl`, `authorizeUrl` and `revokeUrl` must be `https` with no user info, port or fragment, on one of the connector's fixed hosts; the raw authority is checked before parsing.
- The client id and secret come from `OAUTH_*` environment variables.
- Each call's policy is that URL's host only, port 443, `maxRedirects: 0`, so a redirect cannot carry the Basic header elsewhere.
- A connector's operations, which carry the access token, are limited to its fixed hosts by `policyFor`.
- **Reserved names:** `OAUTH_SECRET_NAMES` cannot be declared by a connector (`defineConnector` throws). An administrator cannot give one (`unknown_secret` from `def.secrets`), and `connections.list` never shows one.
- Found: nothing to repair.

## 8. Secrets anywhere

- **Answers:** `start` returns the URL only; `status` returns metadata only; the finish and callback return codes only.
- **Audit:** flow, scopes and expiry; connector; `seconds`; `code` and `turned`; `revoke` outcome code.
- **Events and notifications:** the connection id only; notification subjects hold `{connectionId, code}`.
- **Errors:** `TypeError` messages hold no value. `EgressError` gives only its code; a vendor `error` becomes a code; route logs go through `scrubError`. The real gate does not record request bodies, and `report.ts` sends no URL.
- **Job failures:** the error's class only.
- Attack case 7 proves this end to end, and the spot-check showed it has teeth.
- Found: nothing to repair. Scopes in the audit row are vendor-given scope tokens, which status shows by design (Q37.65).

## 9. Duplicates

- I searched main (`origin/main`) for OAuth, PKCE, `code_challenge` and `refresh_token` code outside this track's files. The only hits are the sign-in library's schema and the track's own wiring; there is no second OAuth client, state store or token refresher.
- The track reuses main's code rather than repeating it: `tenantAdmins`, `notify`, the lease pattern of `claimSend`, the secret box, `egress()`, `commitChange`, `resolveWorkspace` and `platformAppHost`, `authenticate`, `accessFor`, `stageRefusal`, `scrubError`.
- The `no-referrer`/`no-store` header pair repeats the hand-off route's pattern in two lines; that is small glue, not a duplicate implementation.
- Found: no duplicates (no MUST).

## Spot-check

Script: `/tmp/claude-0/s/412516023742/scratchpad/spot/spot.sh`, outside the repository. For each case it backed up the guarded file, removed or weakened the guarding line, ran the attack file with `-t 'TOAU attack <n>:'`, and restored the file with `cp`. Afterwards `git status` showed no source change left behind. Output, one line per case:

```
TOAU attack 1 (state: the finish takes only a state of the host's tenant): guard removed -> case FAILS (rc=1), as it must; file restored
TOAU attack 7 (tokens: the refresh token is cleaned from what a call gives back): guard removed -> case FAILS (rc=1), as it must; file restored
TOAU attack 18 (redirect: a sealed host forwards only when it names the state's tenant): guard removed -> case FAILS (rc=1), as it must; file restored
```

Guards removed:
- Case 1: `row.tenantId !== tenant.id` in `finishOAuthFlow`.
- Case 7: the `kept` argument of `cleanOf(def, own, kept)` in `call.ts`.
- Case 18: `ref.tenantId === tenantId` in `sealedHost`.

Every case failed with its guard removed, so none is a finding. None of these cases sleeps or waits for a real timeout; ages are moved by the migrator.

## Repairs made by this step

- `packages/server/src/routes/oauth-callback.ts`: the finish answers 404 on the app host, even under a preview tenant (F-29).
- `packages/server/test/isolation/oauth.test.ts`: a new case, `TOAU attack 21` (F-29). No existing case was changed.
- `packages/server/src/connectors/oauth/revoke.ts`: the header comment now matches the code (comment only).
- `docs/security/findings.json` and `findings.lock.json`: F-29, low, `"step": "TOAUS10"`, `closedBy` set to the isolation test file.
- `docs/BUILD_REPORT.md`: changed only through `findings.mjs --report --write`.
- `autobuild/FABLE_OWED.md`: the TOAUS10 row.

Deviations: none. Rule 14 needed no search: this is a review step and implements nothing generic. No UI was involved, so nothing goes to `UI_DEFERRED.md`.

Skipped: none (no live check; there is no account).

For the chain session:
- `docs/THREAT_MODEL.md`, row "OAuth callback and finish (track TOAU)": its proof column could also name F-29. That file is outside this step's Owns; TOAUS12 or the chain may add it.
- `packages/server/src/adapters/egress.ts` (main, outside this track): the file fake (`FAKE_EGRESS_DIR`, local development and tests only) writes request bodies in clear. For OAuth calls that means codes, verifiers, refresh tokens and a `body` client secret, which are fake values in that mode. This is worth one line in the runbook so that nobody ever points the fake at a real vendor.
