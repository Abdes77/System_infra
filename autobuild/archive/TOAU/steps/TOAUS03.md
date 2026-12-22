# TOAUS03 · Token store: tokens in the connection's box, the `integration_oauth` row, the lease

## Outcome

One module writes and reads a connection's OAuth state, so the routes (TOAUS05), the refresh
(TOAUS06, TOAUS07) and revoke (TOAUS08) never touch a box or the table themselves
(`autobuild/SPEC.md` Q37.61, Q37.64). The tokens live only in the connection's existing secret box
under `oauthAccessToken` and `oauthRefreshToken`, sealed for the row's `boxOwner` exactly as
`createConnection` and `updateConnection` seal; `tenant.integration_oauth` (TOAUS01) holds the
metadata. New file `packages/server/src/connectors/oauth/store.ts`:

- `readOAuthStatus(db, connectionId)` → `{ connectionId, flow, connected, expiresAt, scopes,
  connectedAt, refreshedAt, refreshFailedAt, refreshFailedCode } | null` (no token, no box).
  `connected` is true only when the row's `connected_at` is set **and** the connection's
  `secretNames` hold `oauthAccessToken`: a row made by a lease alone is never connected.
- `storeTokens(db, actor, { connectionId, flow, tokens, kind: 'connect' | 'refresh', leaseId? })`
  → `{ expiresAt }`, one `commitChange`. Locks, always in this order: the connection row `for
  update` (gone → `ConnectionNotFoundError`; its connector has no `oauth` →
  `ConnectionInputError` `oauth_off`), then the `integration_oauth` row `for update`. With
  `leaseId`, the row must hold that lease (else `OAuthLeaseLostError`, nothing written): this is
  what keeps a stale refresher from ever writing old tokens back. Open the box **as it is under
  the lock** for `boxOwner(row)`, keep every other secret, set `oauthAccessToken` and, when given,
  `oauthRefreshToken` (a refresh answer without one keeps the old one), seal again for the same
  owner; update `secret_box`, `secret_names` and `updated_at` — **not** `version`, so an
  administrator's `connections.update` from the settings page gets no spurious `CONFLICT` from an
  hourly refresh. Upsert the `integration_oauth` row (`connect`: `connected_at = now()`,
  `connected_by` = the actor's user, `refreshed_at` null; `refresh`: `refreshed_at = now()`),
  expiry and scopes, failure and lease cleared. Tokens up to 16 KiB (TOAUS02; the 4096-character
  cap is for an administrator's input only). Audit `connection.oauth.connect` or
  `connection.oauth.refresh` with `{ flow, scopes, expiresAt }`; event
  `connection.oauth.connected` or `connection.oauth.refreshed` with `{ connectionId }` only.
- `openTokens(row, def)` → `{ accessToken?, refreshToken? }` for the refresh and revoke code of
  this folder only (not exported from `connectors/index.ts`); a box that does not open answers
  `SecretsUnavailableError` as `callConnector` treats it.
- `claimRefreshLease(db, actor, connectionId, def, seconds = 30)` → `leaseId | null`, in its own
  `commitChange` (the claim pattern of `claimSend` in `packages/server/src/inbox/send/job.ts`), as
  one statement: `insert into tenant.integration_oauth (tenant_id, connection_id, flow,
  refresh_lease_id, refresh_lease_until) select …, <flow of the def>, <newId()>, now() + … where
  exists (select 1 from tenant.integration_connections where id = $1 for key share) on
  conflict (tenant_id, connection_id) do update set refresh_lease_id = excluded…,
  refresh_lease_until = excluded… where integration_oauth.refresh_lease_until is null or
  integration_oauth.refresh_lease_until < now() returning refresh_lease_id`; null when another
  holder has it, and null for a connection that is gone (no orphan row). So a client-credentials
  connection with no row yet gets its first lease too.
  The vendor is then called with no transaction open (design part 8 2.17); this claim is the
  "one refresh at a time, through a row lock" of Q37.64.
- `markRefreshFailed(db, actor, connectionId, code, leaseId)` → `{ turned }`: sets
  `refresh_failed_at` (only when it was null: `turned` true) and `refresh_failed_code`, clears
  the lease. TOAUS07 adds the administrators' notification here.

**One lock order everywhere**: the `integration_connections` row first, then the
`integration_oauth` row — in `storeTokens`, `claimRefreshLease` (its `for key share`),
`markRefreshFailed`/`releaseRefreshLease` (lock the connection row first when they touch both),
`updateConnection` and `removeConnection`.

And in `packages/server/src/connectors/store.ts`, so the existing procedures stay right with the
new names: `updateConnection` opens and reseals the box **inside** its transaction, from the box
as it is under its row lock (today it reads the box before the transaction; without a version
bump on token writes, a refresh in between would otherwise be overwritten by the old tokens); it
keeps the reserved token names across an update that does not move the connection, and on a move
(host, `auth`, `authHeader`) drops them and the `integration_oauth` row instead of answering
`secrets_required` for names an administrator cannot give; an input naming any of
`OAUTH_SECRET_NAMES` stays `unknown_secret`; `removeConnection` deletes the connection's
`integration_oauth` row in the same transaction; `listConnections` never lists a reserved name
(also for an unknown connector).

Add at the end of `docs/DECISIONS.md`:
`TOAUS03: reuse existing secret box and boxOwner (packages/server/src/connectors/secret-box.ts, store.ts) for the OAuth tokens instead of port of the source's token storage`,
`TOAUS03: reuse existing claim-in-commitChange pattern (claimSend, packages/server/src/inbox/send/job.ts) for the refresh lease, as an upsert so a connection with no OAuth row can be leased; the vendor is called with no transaction open`,
`TOAUS03: token writes do not bump the connection's version (no spurious CONFLICT for an administrator); stale tokens are kept out by the lease id check and by updateConnection resealing from the box under its row lock; expected volume per connection and day: one lease claim and one refresh audit row per token lifetime (about 48 rows a day for one-hour tokens)`.

## Read

- `autobuild/SPEC.md` Q37.61, Q37.64; `docs/design/part-08.md` 2.14 and 2.17 (the paragraphs on the box and on "no transaction open")
- `packages/server/src/connectors/store.ts` (all), `packages/server/src/connectors/secret-box.ts`
- `packages/server/src/inbox/send/job.ts` lines 1–40 and the claim function
- `packages/server/test/procedures/connections.test.ts` lines 1–120; `packages/server/test/connectors/needles.ts`
- `packages/server/src/connectors/oauth/flow.ts`, `packages/server/test/connectors/oauth-fake.ts` (TOAUS02)

## Owns

- `packages/server/src/connectors/oauth/store.ts` (new); `packages/server/src/connectors/store.ts` (the changes above); `packages/server/src/connectors/index.ts` (exports)
- `packages/server/test/connectors/oauth-store.test.ts` (new); cases added to `packages/server/test/procedures/connections.test.ts`
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`, among them `packages/server/src/connectors/call.ts` (TOAUS06).

## Interfaces

- Consumes `tenant.integration_oauth` (TOAUS01), `OAUTH_SECRET_NAMES` (TOAUS02).
- Provides `readOAuthStatus`, `storeTokens`, `openTokens`, `claimRefreshLease`,
  `markRefreshFailed`, `OAuthLeaseLostError` to TOAUS04–TOAUS08.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth-store.test.ts` passes: tokens stored beside an
  existing secret keep it; the box opens for `boxOwner` of the row and not for another tenant or
  row; the version is unchanged and an administrator's update right after a refresh succeeds and
  keeps the new tokens; a later refresh without a refresh token keeps the old one; a lease on a
  connection with no OAuth row is granted once (and that row is not `connected`); a second claim
  is null while the first holds, and succeeds after `refresh_lease_until` is moved into the past
  as the migrator (no sleep); a claim for a removed connection is null and leaves no row; `storeTokens` with a lost lease writes nothing; `turned` is true
  once; a 16 KiB token is stored; no token value (the forms of `needles.ts`) in any audit row,
  outbox row, error or answer
- `pnpm test packages/server/test/procedures/connections.test.ts packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/isolation/connectors.test.ts` passes, with new cases: remove deletes the OAuth row; an update keeps the tokens; a moving update drops them; `secrets.oauthAccessToken` answers `unknown_secret`; `list` shows no reserved name
- the three DECISIONS lines exist (the gate also runs `pnpm kpi:k1 --gate`; you need not)

## Out of scope

- The vendor calls (TOAUS05, TOAUS06, TOAUS08), procedures, the routes, the schedule.

## For the reviewer (independent: you did not see the work)

This is token handling. Check: the box is opened and sealed only for the row's own `boxOwner`
inside the transaction that holds the row locks, in one lock order everywhere; no path writes a
token anywhere but the box (not the table, an audit row, an event, an error or a log); the lease
cannot be held by two callers, also when no row existed; neither a stale refresher nor a
concurrent `connections.update` can write old tokens back; a lease-only row is never connected;
remove and move leave no token or OAuth row behind. Flag as MUST any duplicate of code main
already has (builder rule 15). Do not read `autobuild/reports/TOAUS03.md` before you have formed
your own findings. Then append one row to `autobuild/FABLE_OWED.md`: `| TOAU | TOAUS03 | independent review of the OAuth token store (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
