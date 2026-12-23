# TOAUS03 review

Independent review of the OAuth token store. I formed these findings before reading the builder's report.

## Problems found

1. **The tenant boundary of the new functions had no test (minor: a missing test, the code was right).**
   No test showed that another tenant cannot read, lease, mark or write this tenant's OAuth state.
   This matters most for `claimRefreshLease`, which is an upsert: a missing tenant filter there would leave an orphan row.
   - Change: added the case `another tenant › neither reads, leases, marks nor writes the OAuth state of this tenant's connection` to `packages/server/test/connectors/oauth-store.test.ts`.
   - What it checks, using the other tenant's db:
     - `readOAuthStatus` answers null.
     - `claimRefreshLease` answers null, and no `integration_oauth` row is left in either tenant.
     - `markRefreshFailed` with the real lease id gives `OAuthLeaseLostError`.
     - `storeTokens` gives `ConnectionNotFoundError`.
     - Afterwards this tenant's tokens, lease and failure state are unchanged.
   - Result: it passes. No product code changed.

No other problems found. No product code was changed.

## What I checked (no change needed)

**The box.**
- `storeTokens` opens and seals only for `boxOwner(row)` of the row it holds `for update`, inside its single `commitChange`.
- `updateConnection` now opens and reseals inside its transaction, from the row it locked in `validate`. A token write in between is kept; the test that interleaves through `pg_locks` shows this.
- `openTokens` requires the stored host to be the connector's fixed host, as `callConnector` builds the owner.
- A box that does not open gives `SecretsUnavailableError` and writes nothing. It never silently drops the other secrets.

**Lock order.**
- Every path locks the connection row first, then the `integration_oauth` row.
- `storeTokens` and `updateConnection` lock it `for update`; `claimRefreshLease`, `markRefreshFailed` and `releaseRefreshLease` lock it `for key share`; `removeConnection` locks it through its delete.
- `for key share` conflicts with `for update` and with delete, so a claim is ordered against a token write, a move and a remove.
- I found no lock cycle.

**Where tokens can appear.**
- No token goes to the table, audit detail (`flow`, `scopes`, `expiresAt`), event payload (`connectionId` only), error message or return value.
- TypeErrors carry no values. The no-leak test searches every form in `needles.ts`.

**The lease.**
- `claimRefreshLease` is one `insert … where exists (… for key share) on conflict do update … where lease free or expired`, under read committed.
- Two claims on a connection with no row: the second one waits on the unique index, then takes the conflict path and is refused.
- A removed connection gets no row.
- `storeTokens` with a `leaseId` checks it under the lock.
- `markRefreshFailed` and `releaseRefreshLease` work only for the lease holder.
- The vendor timeout (`OAUTH_TIMEOUT_MS` = 10 s) is shorter than the 30 s lease.

**Status.**
- `connected` requires both `connected_at` and `oauthAccessToken` in `secret_names`, so a row made only by a lease reads as not connected.

**Remove and move.**
- `removeConnection` deletes the OAuth row in the same transaction.
- A moving update drops every reserved name and the OAuth row, and does not ask for them in `secrets_required`.
- An update that does not move keeps the tokens and the row.
- The reserved names answer `unknown_secret` on create and update, also with `null`.
- `list` hides the reserved names, also for an unknown connector.

**Version.**
- Token writes change `secret_box`, `secret_names` and `updated_at`, not `version`.
- An administrator's update at the old version succeeds and keeps the new tokens.

**Duplicates (builder rule 15).**
- The step reuses the existing secret box, `boxOwner` and the `claimSend` pattern.
- `lockConnection` is a locking variant of `readConnection` in the same module, not a second copy of it.
- No duplicate implementation.

**The brief's deviations** (`releaseRefreshLease`; `markRefreshFailed` for the lease holder only; a `connect` without a refresh token drops the old one):
- All three are reasonable and recorded in `docs/DECISIONS.md`.
- The three required DECISIONS lines are present.

**Rest of the brief.**
- No frozen contract file changed.
- Nothing was copied, so `THIRD_PARTY.md` needs no row.
- No UI was built.

**Note for TOAUS06 (not a defect here).**
- `storeTokens` accepts `kind: 'refresh'` without a `leaseId`, because the brief makes it optional.
- The refresher must always pass its lease, or a stale refresh could overwrite newer tokens.

## Other changes

- Appended the TOAUS03 row to `autobuild/FABLE_OWED.md`, as the brief asks.

## Commands run

- `pnpm test packages/server/test/connectors/oauth-store.test.ts packages/server/test/procedures/connections.test.ts packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/isolation/connectors.test.ts`: 5 files passed (111 tests before my addition). After my addition, `oauth-store.test.ts` gives 15 passed.
- `pnpm verify`, run in the background: `verify: ok in 924.1 s`, exit 0.
