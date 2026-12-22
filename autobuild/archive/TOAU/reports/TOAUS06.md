STATUS: DONE

# TOAUS06 · Refresh before a call in `callConnector`, client credentials, one refresh at a time

## Done when

- `pnpm verify` exits 0. It took about 14 minutes, so it ran in the background. Its log ends with
  `Tests  32581 passed | 30 skipped (32611)` … `verify: ok in 828.3 s`, exit 0.
- `pnpm test packages/server/test/connectors/oauth-refresh.test.ts` gives `Tests 16 passed (16)`.
  Every case of the brief is a test there:
  - A token that runs out in 30 s is refreshed, and the call carries the new token. The rotated old
    refresh token is dead at the fake vendor.
  - A token that runs out in 2 minutes is not refreshed.
  - Two calls at once make one `/token` request, and both succeed with the new token. A 400 ms delay
    on `/token` makes the second call wait for the lease.
  - A refused refresh sets `refresh_failed_at` once. The next call makes no `/token` request, and a
    new connect clears the failure.
  - A refused client-credentials connection is tried again only after `refresh_failed_at` is moved
    16 minutes back as the migrator. Each refusal sets the time again, and only a success clears it.
  - A `503` and an `EgressError('timeout')` mark nothing, release the lease and answer transient.
  - A lost lease writes nothing: no tokens and no failure.
  - A thrown error after the claim leaves the lease released.
  - A box that does not open answers `secrets_unavailable` and releases the lease.
  - The gate never receives `oauthRefreshToken`. The wrapped egress records the `secrets` of every
    request in the file: `/token` gets only `oauthClientBasic`, the API call only `oauthAccessToken`.
  - A refresh token echoed in an API answer is cleaned out of it.
  - `connector_off` when either feature is off, with no `/token` request (a connector whose own
    feature is `connectors.http`).
  - A failed connection whose token is valid for 10 more minutes calls with no `/token` request.
  - A connection never connected answers `oauth_not_connected` and leaves no OAuth row and no lease.
  - A connector without OAuth is left alone.
- `pnpm test packages/server/test/connectors/oauth.test.ts` gives `Tests 26 passed (26)`. It has new
  `describe` blocks for KO1:
  - "KO1 refresh": `connections.test` after `expires_at` was moved 30 s ahead, plus a refused
    refresh that is not asked again.
  - "KO1 client credentials": the first test call fetches a token with no person, the second reuses
    it, and `connections.oauth.status` shows it.
  - The existing "nothing secret leaves" check runs after these blocks, so it covers them too.
- The protected tests pass unchanged. `pnpm test packages/server/test/connectors/call.test.ts
  packages/server/test/connectors/leak.test.ts packages/server/test/procedures/connections.test.ts
  packages/server/test/isolation/connectors.test.ts packages/server/test/connectors/` gives
  `Test Files 12 passed (12)`, `Tests 255 passed (255)`.
- Both DECISIONS lines are at the end of `docs/DECISIONS.md` (the reuse line and the 15-minute retry
  line), plus one line on the edge answers. I did not run `pnpm kpi:k1 --gate`; the brief says it
  is not needed.

## What was built

- `packages/server/src/connectors/oauth/refresh.ts` (new): `refreshConnection(db, actor,
  connectionId, { within, features })`, steps 1–9 in the order of the brief.
  - Right after the claim it reads the connection again. If another caller refreshed between the
    first read and the claim, it does not spend a refresh token that was already rotated.
  - The claim, the vendor call and the store or mark each run separately, so no transaction is open
    during the vendor call.
  - It exports `CLIENT_CREDENTIALS_RETRY_MS`, `REFRESH_WAIT_MS` and `REFRESH_POLL_MS`.
- `packages/server/src/connectors/oauth/store.ts`:
  - `releaseRefreshLease` already existed from TOAUS03, so I reused it.
  - New `refreshLeaseRunning(db, id)`: the reader a caller waiting for the lease polls.
  - `markRefreshFailed` now sets `refresh_failed_at` again on each client-credentials refusal. The
    code flow still keeps its first failure time.
- `packages/server/src/connectors/call.ts`:
  - `prepare` uses `oauthUsable`, the one feature rule.
  - Between steps 1 and 2 an OAuth connector calls `refreshConnection` with `within: 60`. A failure
    is a refusal with no call record. After a refresh, `prepare` runs again.
  - `secretsOf` hands only `oauthAccessToken` to the gate, out of `OAUTH_SECRET_NAMES`. The other
    names (the refresh token) go only to `cleanOf` as extra values to clean, and never to
    `deriveSecrets` or `cleanSecrets`.
- `packages/server/src/connectors/index.ts` exports `refreshConnection`, its types and constants,
  `refreshLeaseRunning` and `OAUTH_REFRESH_WITHIN_SECONDS`.

## Deviations

- `refreshed: true` is also returned when another caller's refresh gave the connection a new token
  while this one waited, so `callConnector` reads the new box. I recorded this in
  `docs/DECISIONS.md`.
- After the wait for the lease: if the holder marked a refusal, the answer is
  `oauth_refresh_failed`; otherwise it is `oauth_refresh_busy`.
- A refresher whose lease was lost answers `oauth_refresh_busy` (transient). The brief gives no code
  for this case.
- A `429` or `5xx` from `/token` answers `http_<status>` (transient). A gate failure answers its own
  code: transient for `timeout`, `connect_failed` and `dns_failed`.
- A code-flow connection with no platform client configured answers `oauth_not_configured` before
  any lease is claimed, like the finish of TOAUS05 does.
- A refresh answer without `scope` keeps the scopes granted before (RFC 6749 section 6).
- `releaseRefreshLease` was already in `oauth/store.ts`, so nothing was added for it.
- The lease release after a thrown error is done in `catch` and after the attempt, not in a
  `finally`. Biome refuses a `throw` inside `finally`. The behaviour is the same: every exit that
  neither stores nor marks gives the lease back.

## Rule 14 / 15

Nothing was searched or ported. The generic OAuth parts (requests and reading the answers) already
exist on main from TOAUS02. This step is platform glue: tenant rows, the lease, `callConnector`. The
reuse is recorded: `TOAUS06: reuse existing callConnector refusal and cleaning paths … instead of
port of the source's token refresh wrapper`. Nothing was copied, so there is no `THIRD_PARTY.md` row.

## UI deferred

None. The step has no screen.

Skipped: none. There is no live check: the fake vendor covers every case.
