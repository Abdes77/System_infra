# TOAUS06 review

## Problems found

1. **The call could send a stale or expired token (SHOULD, correctness; fixed).** `callConnector`
   reads the row in `prepare`, then `refreshConnection` reads the OAuth status again. If another
   caller stored a new token between those two reads, the status looked fresh, the answer was
   `refreshed: false`, and the call sent the box it had read in `prepare`. That box held the old
   access token, which may already have run out. For a client-credentials connection it held no
   token at all. This goes against the step's outcome ("never goes out with an expired token").
   A test showed it happening: the call went out with the old bearer.
   - Fix: `RefreshOptions` gets an optional `heldSince?: Date`
     (`packages/server/src/connectors/oauth/refresh.ts`). When the token is fresh but
     `connectedAt` or `refreshedAt` is later than `heldSince`, the answer is `refreshed: true`.
     `callConnector` passes `prepared.connection.updatedAt`, so it prepares again and sends the new
     box (`packages/server/src/connectors/call.ts`). `storeTokens` sets `updated_at` and
     `refreshed_at`/`connected_at` from the same transaction time, so the comparison is exact. The
     option is optional, so TOAUS07 can call `refreshConnection` as before.
   - Test: `packages/server/test/connectors/oauth-refresh.test.ts`, "a token another caller stored
     between the call's read and its refresh check is the one sent". It spies on `db.read` and runs
     a real refresh right after the call's first read. It failed before the fix and passes now.
   - Recorded in `docs/DECISIONS.md` as the line "TOAUS06 (review): ...".

2. **Wrong code when the connection is deleted during the wait (low; not changed).** If the
   connection is deleted while a caller waits for the lease, that caller gets `oauth_refresh_busy`
   (transient) instead of `connection_missing`. The next call answers `connection_missing` from
   `prepare`. This is harmless, so I left it.

## Checked with no change needed

- **Feature rule.** `prepare` and `refreshConnection` both use `oauthUsable`. Tests cover each
  feature off and check that no `/token` request is made.
- **No transaction is open during the vendor call.** All reads use `db.read`. The lease claim,
  storing the tokens, marking a failure and releasing the lease each use their own `commitChange`.
  The `egress().request` call sits between them.
- **One refresh at a time.** The lease is an upsert with a running-lease guard. `storeTokens` and
  `markRefreshFailed` write only while the row still holds the caller's lease id, so a caller that
  lost its lease writes nothing (tested). The token timeout (10 s) is shorter than the lease (30 s).
- **Refused grants.**
  - Code flow: `failedNow` returns failed until `storeTokens` of kind `connect` clears it.
  - Client credentials: one try after 15 minutes. `markRefreshFailed` now sets the time again on
    each refusal for client credentials only.
  - A still-valid token is checked first, before the failure rule.
- **Transient failures and errors after the claim.**
  - `timeout`, `connect_failed`, `dns_failed`, `429` and `5xx` release the lease and mark nothing.
  - A box that does not open, and a thrown error, release the lease (the `finally`-style path in
    the outer catch). Both are tested.
- **The refresh token stays on the server.** `secretsOf` hands only `oauthAccessToken` (plus the
  connector's own secrets) to the gate. The refresh token is removed before `deriveSecrets`, and
  `cleanOf` cleans it from answers and records. Tests capture what the gate is handed for the
  whole file and check an echoing vendor.
- **Existing connectors behave as before.** For connectors without OAuth, `oauthUsable` is the same
  check as before and the refresh branch does not run. `call.test.ts` and `leak.test.ts` are
  unchanged and pass in `pnpm verify`.
- **Duplicate code (builder rule 15).** No other token refresh or `grant_type` handling exists in
  `packages/server/src` outside `connectors/oauth`. The DECISIONS reuse line is present.
- **Tests and DECISIONS.** Every case in the brief has a test in `oauth-refresh.test.ts`, and the
  KO1 blocks "refresh" and "client credentials" are in `oauth.test.ts`. The tests assert real
  effects (vendor requests, box contents, row columns) and none of them sleeps out a lease. Both
  DECISIONS lines the brief asks for are present.
- **Licences and frozen files.** No file was copied from elsewhere, so `THIRD_PARTY.md` needs no
  row. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed.
- Added the row the brief asks for to `autobuild/FABLE_OWED.md`.

## Commands run

- `pnpm test packages/server/test/connectors/oauth-refresh.test.ts packages/server/test/connectors/oauth.test.ts`:
  43 passed.
- `pnpm verify`: exit 0 (32582 tests passed). This includes `call.test.ts`, `leak.test.ts`,
  `connections.test.ts` and `isolation/connectors.test.ts`.
