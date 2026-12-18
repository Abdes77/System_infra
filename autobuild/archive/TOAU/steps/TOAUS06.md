# TOAUS06 · Refresh before a call in `callConnector`, client credentials, one refresh at a time

## Outcome

A workflow or a test call of an OAuth connection never goes out with an expired token, a
server-to-server connector gets its token with no person, refresh tokens that the vendor rotates
are never lost to two refreshes at once, and a refused grant is not hammered
(`autobuild/SPEC.md` Q37.64).

New `packages/server/src/connectors/oauth/refresh.ts`, `refreshConnection(db, actor,
connectionId, { within, features })` → `{ ok: true, refreshed: boolean } | { ok: false, code,
transient }`, exported from `packages/server/src/connectors/index.ts` (TSCH2 relies on it), in
this order:

1. `readConnection` and `readOAuthStatus` (TOAUS03). Not an OAuth connector: `ok`, nothing done.
2. `oauthUsable(def, features)` false → `connector_off`, no vendor call.
3. A token is held and `expiresAt` is null or later than now + `within` seconds: `ok`, not
   refreshed, no lease taken — checked **before** the failure rule, so a failure stops only
   calls to the vendor's token URL, never a call with a still-valid token.
4. A failed connection (`refresh_failed_at` set): code flow → `{ ok: false, code:
   'oauth_refresh_failed', transient: false }` **without calling the vendor**, until a
   `storeTokens` of kind `connect` (a new sign-in) clears it; client credentials → the same answer
   unless 15 minutes have passed since `refresh_failed_at`, then one new try (only a success
   clears the failure; a refusal sets the time again). Record the 15 minutes in
   `docs/DECISIONS.md`.
5. A code-flow connection without `connected_at` or without `oauthAccessToken` in its box →
   `oauth_not_connected`, before any lease is claimed.
6. `claimRefreshLease` (it also makes the row of a client-credentials connection that has none).
   Taken by another caller: read again every 250 ms for at most 5 s until the lease is gone; a
   fresh token then is `ok`; still none: `{ ok: false, code: 'oauth_refresh_busy', transient: true }`.
7. The grant: `client_credentials` for such a connector; for the code flow `refresh_token` with
   the token from `openTokens`; no refresh token: a refused refresh (`oauth_no_refresh_token`).
8. `tokenRequest` sent with `egress().request` and no transaction open; the answer read by
   `readTokenAnswer` (TOAUS02: `token_type` optional but bearer, the default lifetime, 16 KiB).
9. Success: `storeTokens(…, { kind: 'refresh' or, for a first client-credentials token,
   'connect', leaseId })`. A refusal by the vendor (a `readTokenAnswer` code, a `4xx` other than
   `429`): `markRefreshFailed(…, code, leaseId)` and `oauth_refresh_failed`, the vendor's code kept
   only in the row. Every other exit after the claim that neither stores tokens nor marks the
   failure — a transient failure (`timeout`, `connect_failed`, `dns_failed`, `429`, `5xx`), a box
   that does not open, a thrown error (`finally`) — releases the lease (add
   `releaseRefreshLease(db, actor, connectionId, leaseId)` to `oauth/store.ts`), marks nothing,
   and answers `transient: true` for the transient codes.

`callConnector` (`packages/server/src/connectors/call.ts`; this step owns its changes):

- `prepare()` answers `connector_off` for a connector with `oauth` unless `oauthUsable(def,
  c.features)` (TOAUS02: `connectors.oauth` **and** its own feature) — the one feature rule.
- Between step 1 (`prepare`) and step 2 (the secrets), for a connector with `oauth`:
  `refreshConnection(db, actor, id, { within: 60, features: c.features })`; a failure is a refusal with no call record,
  like the other refusals before the gate (`oauth_not_connected`, `oauth_refresh_failed`,
  `oauth_refresh_busy`, transient as returned); after a refresh, `prepare` again so the call uses
  the new box.
- Of the platform's names (`OAUTH_SECRET_NAMES`) only `oauthAccessToken` is handed to the gate;
  the refresh token is added to the values `cleanOf` cleans from the answer and the record.
- Nothing else of `callConnector` changes; `call.test.ts` and `leak.test.ts` are protected for
  this step and must pass unchanged.

Tests:

- new `packages/server/test/connectors/oauth-refresh.test.ts`: a token expiring in 30 s is
  refreshed before the call and the call carries the new one; one expiring in 2 minutes is not;
  the rotated old refresh token is dead at the fake vendor; two `callConnector` calls at once on
  one expiring connection make exactly one `/token` request and both succeed; a refused refresh
  sets `refresh_failed_at` once, the call answers `oauth_refresh_failed`, and the next call makes
  no `/token` request; a new connect clears it; a refused client-credentials connection is tried
  again only after `refresh_failed_at` is moved 16 minutes back as the migrator; a `503` from
  `/token` marks nothing and answers transient; a lost lease writes nothing; the gate never
  receives `oauthRefreshToken` (wrap the test egress to capture the `secrets` it is handed); a
  vendor that echoes the refresh token in an API answer has it cleaned; `connector_off` when
  either feature is off, with no `/token` request; a failed connection whose token is valid 10
  more minutes: the call succeeds with no `/token` request; a never-connected code-flow
  connection answers `oauth_not_connected` and leaves no lease; a thrown error after the claim
  leaves the lease released. No test waits for a real timeout or sleeps out a lease: move times as the
  migrator, or throw `EgressError('timeout')` from an egress set with `setEgressForTests`.
- `packages/server/test/connectors/oauth.test.ts`: `describe` blocks "refresh" (through
  `connections.test` after moving `expires_at` near) and "client credentials" (a fake
  client-credentials connector: the first test call fetches a token with no person, the second
  reuses it, `connections.oauth.status` shows it), so KO1 covers both.

Add at the end of `docs/DECISIONS.md`:
`TOAUS06: reuse existing callConnector refusal and cleaning paths (packages/server/src/connectors/call.ts prepare, cleanOf) for the refresh and the feature rule instead of port of the source's token refresh wrapper`,
and the 15-minute retry line.

## Read

- `autobuild/SPEC.md` Q37.64
- `packages/server/src/connectors/call.ts` (all)
- `packages/server/src/connectors/oauth/{flow,store}.ts`; `packages/server/test/connectors/oauth-fake.ts`; `packages/server/test/connectors/oauth.test.ts`
- `packages/server/test/connectors/call.test.ts` lines 1–120 (test shape)

## Owns

- `packages/server/src/connectors/oauth/refresh.ts` (new), `packages/server/src/connectors/call.ts`, `packages/server/src/connectors/oauth/store.ts` (`releaseRefreshLease`), `packages/server/src/connectors/index.ts` (export)
- `packages/server/test/connectors/oauth-refresh.test.ts` (new), `packages/server/test/connectors/oauth.test.ts` (added blocks)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`, among them `packages/server/test/connectors/call.test.ts` and `leak.test.ts`.

## Interfaces

- Provides `refreshConnection` and `releaseRefreshLease` to TOAUS07 (the schedule); TOAUS08 uses
  `openTokens` (TOAUS03) and `revokeRequest` (TOAUS02), not this file.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth-refresh.test.ts packages/server/test/connectors/oauth.test.ts` passes with every case above
- `pnpm test packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/procedures/connections.test.ts packages/server/test/isolation/connectors.test.ts` passes unchanged
- the two DECISIONS lines exist (the gate also runs `pnpm kpi:k1 --gate`; you need not)

## Out of scope

- The schedule and the notification (TOAUS07); revoke (TOAUS08); a retry after a `401` of the API.

## For the reviewer (independent: you did not see the work)

This is token handling inside the one call function. Check: the feature rule holds; no
transaction is open while the vendor is called; two refreshes of one connection cannot run at
once, and a refresh that lost its lease cannot overwrite a newer token; a refused code-flow grant
is never retried until a new connect, a client-credentials one at most every 15 minutes; a
transient failure marks nothing; the refresh token never reaches the gate or an answer; existing
connectors behave exactly as before. Flag as MUST any duplicate of code main already has (builder
rule 15). Do not read `autobuild/reports/TOAUS06.md` before you have formed your own findings.
Then append one row to `autobuild/FABLE_OWED.md`: `| TOAU | TOAUS06 | independent review of the refresh in callConnector and client credentials (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
