STATUS: DONE

# TOAUS03: Token store (tokens sealed into the connection's box, the integration_oauth row, the refresh lease)

## Done when

- `pnpm verify` exits 0. Ran it in full, in the background: `Test Files 891 passed | 17 skipped (908)`, `Tests 32512 passed | 30 skipped`, `verify: ok in 885.2 s`, `EXIT 0`.
- `pnpm test packages/server/test/connectors/oauth-store.test.ts` gives `Tests 14 passed (14)`. The cases:
  - Tokens stored beside an existing secret (`apiKey`) keep it. `secretNames` = `apiKey, oauthAccessToken, oauthRefreshToken`, and the status shows no token.
  - The box opens for `boxOwner(row)`. It does not open for another tenant, another row id, another host or other settings. A box the migrator copies into a twin connection does not open there, and `storeTokens` on that twin answers `SecretsUnavailableError` and writes nothing.
  - The version stays 1 after connect and refresh. An administrator's `updateConnection(expectedVersion 1)` right after a refresh answers version 2 and keeps the new tokens. A settings change that does not move the connection reseals the tokens and the admin secret for the new owner.
  - Interleaving test: the migrator holds the row lock and `updateConnection` waits on it. The wait is detected through `pg_locks` on the migrator's transaction id. The migrator then writes a newer access token. The update resolves and the newer token is kept, which shows the reseal happens under the lock.
  - A refresh without a refresh token keeps the old one. A new connect without one drops it (see Deviations).
  - A lease on a client-credentials connection with no OAuth row: 5 claims run at once and exactly 1 is granted. The row exists, has `connected_at` null and reads `connected: false`.
  - A second claim is null while the first holds. After the migrator sets `refresh_lease_until = now() - 1s` (no sleep), a new lease is granted. The stale holder then gets `OAuthLeaseLostError` from `storeTokens` and from `markRefreshFailed`, and `false` from `releaseRefreshLease`. It writes no audit or outbox row, leaves the box null, and the row still holds the new lease.
  - A claim for a removed connection is null and leaves no row. A claim for an unknown id is null.
  - Removing a connection deletes its OAuth row.
  - `turned` is true for the first failure, false for the second, and a successful refresh clears the failure.
  - A token of exactly 16,384 UTF-8 bytes is stored and opened. One byte more gives a TypeError with no value in it, and nothing changes.
  - `oauth_off` is answered for an `http` connection and nothing is written. A connection that is gone gives `ConnectionNotFoundError`.
  - No-leak case: every planted value (access, refresh, admin key, 16 KiB prefix, in every form `needles.ts` covers) is searched in all of the tenant's `audit_log`, `outbox` and `integration_oauth` rows, in the connection rows without the box, and in every answer and error the test saw. Nothing is found. Checks confirm these sinks are live: the actions and topics are present, the connect audit detail keys are exactly `expiresAt, flow, scopes`, and the event payload is exactly `connectionId`.
- `pnpm test packages/server/test/procedures/connections.test.ts packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/isolation/connectors.test.ts`: connections gives `Tests 53 passed (53)` and the other three plus oauth-store give `Test Files 4 passed (4)`, `Tests 58 passed (58)`. The new `connections.test.ts` cases, under `describe('OAuth tokens on a connection (TOAUS03)')`:
  - Remove deletes the OAuth row.
  - An update that does not move the connection (rename plus a new admin token at `expectedVersion 1` after a token write) keeps the tokens.
  - A moving update (`auth` changed to `header`): the admin secret still gets `secrets_required`, but the tokens are not asked for. Once the admin secret is cleared, the update drops the tokens and the OAuth row, and the audit detail carries `oauthCleared: true`. A connection with only tokens moves with no secret given.
  - Each of the four reserved names in `secrets` gets `unknown_secret` on create, on update with a value, and on update with `null`.
  - `list` shows no reserved name, also for a row the migrator wrote with an unknown connector.
- The three DECISIONS lines are at the end of `docs/DECISIONS.md`, followed by one more TOAUS03 line for the choices described under Deviations. I did not run `pnpm kpi:k1 --gate`.

## What was built

- `packages/server/src/connectors/oauth/store.ts` (new) contains `readOAuthStatus`, `storeTokens`, `openTokens` (not exported from `index.ts`), `claimRefreshLease`, `markRefreshFailed`, `releaseRefreshLease`, `OAuthLeaseLostError` and `REFRESH_LEASE_SECONDS`. The lock order is the connection row first, then the `integration_oauth` row.
- Changes in `packages/server/src/connectors/store.ts`:
  - New `lockConnection(tx, id, 'update' | 'key share')` and `isReservedSecret`.
  - `updateConnection` now opens and reseals the box inside its transaction, from the row it locks with `for update`.
  - On a move, `updateConnection` leaves reserved names out of `secrets_required`, drops the token names, and deletes the `integration_oauth` row after the connection row.
  - `removeConnection` deletes the OAuth row in the same transaction.
  - `listConnections` filters out the reserved names, also for unknown connectors.
- `packages/server/src/connectors/index.ts` exports the new public functions.

## Deviations

- I added `releaseRefreshLease(db, actor, connectionId, leaseId) → boolean`. The brief's lock-order paragraph names it but its Provides list does not. A refresher whose vendor call fails for a passing reason needs to give the lease back without marking the connection failed.
- `markRefreshFailed` only works for the lease holder; anyone else gets `OAuthLeaseLostError` and nothing is written. Otherwise a stale refresher, whose `invalid_grant` comes from a token another refresher already rotated, would mark a working connection as failed. I recorded this in DECISIONS.
- A `connect` answer without a refresh token drops the old refresh token, because that token belonged to an earlier sign-in. The brief only says that a `refresh` answer keeps it. Recorded in DECISIONS.
- `storeTokens` refuses a `flow` that is not the connector's own (TypeError). `claimRefreshLease` only leases a connection whose connector is `def.key`. `openTokens` also requires the stored host to be the connector's fixed host, matching how `callConnector` builds the owner.
- The `connection.update` audit detail gains `oauthCleared: true`, only when a move dropped tokens or the OAuth row. Existing audit-detail expectations for `http` connections are unchanged.
- I used these audit actions and event topics:
  - `connection.oauth.lease` with event `connection.oauth.leased`.
  - `connection.oauth.refresh_failed` with event of the same name.
  - `connection.oauth.release` with event `connection.oauth.released`.

  Payloads carry `{ connectionId }` only. `commitChange` needs at least one event.

## Skipped

- None. The step needs no account or key. No UI was built, so there are no lines for `autobuild/UI_DEFERRED.md`.

## Rule 14 / 15 search

- No search. The token store is platform-specific (secret box, tenant tables, commitChange), not a generic standard. Following rule 15, it reuses the existing secret box, `boxOwner` and the `claimSend` claim pattern instead of porting the source's token storage. The DECISIONS lines say so.
