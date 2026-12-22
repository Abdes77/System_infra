VERDICT: CHANGES MADE

Independent security review of commit 6b0bd4f7 (`git diff 6b0bd4f7^ 6b0bd4f7`, branch claude/final-build-toau), which closes S1 and S2 of `autobuild/merge-checks/TOAU.md` (origin/claude/final-build). The reviewer did not write the work. The code around the diff was read as well: oauth/store.ts, refresh.ts, callback.ts, start.ts, revoke.ts, call.ts, registry.ts, the job, procedures/connections.ts, the workflow step and `workflowFeatureUnits`, and the egress deadline. Date: 2026-12-18.

## Findings

### MUST

None.

### SHOULD (fixed in the working tree)

- R1 packages/server/test/connectors/oauth-job.test.ts, "refreshes nothing while connectors.core is off": the test did not prove the job's own filter. When the job was switched back to `oauthUsable` (mutation M3), the test still passed, because `refreshConnection` refuses `connector_off` by itself. So the job half of S2 had no test, although DECISIONS cites this test for it. Fixed: the test now also calls `refreshOAuthConnections` directly. It uses a `JobContext` whose `db.read` is counted and expects no read at all: no usable connector, so no due rows are read and no connection is opened. Under M3 the test now fails ("called 5 times"); with the fix it passes.
- R2 packages/server/src/connectors/call.ts `prepare`: `callConnector` still applied only `oauthUsable` (the connector's own feature and `connectors.oauth`). For an OAuth connector, the only thing that kept a call from reaching the vendor with `connectors.core` off was the order of checks inside `refreshConnection`: its feature check (step 2) comes before the fresh-token shortcut (step 3). If someone later moves step 3 ahead of step 2, a still-fresh access token would be sent from a workflow while `connectors.core` is off. Fixed: `prepare` now applies `oauthFlowUsable` to OAuth connectors and keeps `oauthUsable` for the others. The file header comment says so. For OAuth connectors the observable behaviour is the same as before (`connector_off`, transient false, no call record). New test in oauth-refresh.test.ts: "a token that needs no refresh is not sent either while connectors.core is off" (token valid 10 minutes, no `/token`, no `/api/me`, no call record; with core on it calls with no refresh). With the M4 mutation (refresh and call.ts both on `oauthUsable`), this test fails together with the commit's own core test.

### NOTE (no change)

- N1 Two holders spending one refresh token: none found.
  - The claim is an upsert that takes the lease only when `refresh_lease_until` is null or in the past. Under READ COMMITTED, the conflict row is locked and checked again.
  - `ensureRefreshLease` renews only inside `lockLeased`, which takes the connection row `for key share`, then the OAuth row `for update ... and refresh_lease_id = $lease`. That is the same lock order as the claim, `storeTokens`, `markRefreshFailed` and `releaseRefreshLease`.
  - A claim and a renewal of a lease that ran out serialize on the OAuth row. If the claim commits first, the renewal finds no row with its lease id and throws `OAuthLeaseLostError`, with no vendor call. If the renewal commits first, the claim sees a running lease and gets null. Lease ids come from `newId()`, so a renewal can never extend a lease another caller has claimed.
  - The fast path (an unlocked read when at least 50 s are left) is safe, because only the expiry of the lease lets another caller claim it.
  - The egress `Deadline` is total (DNS, connect, response), 10 s. After the call, at least 40 s remain to read and store the answer.
  - `storeTokens` compares only the lease id. This was already so before the commit; only a comment was added.
  - The refresh token is read before `ensureRefreshLease`. If the lease was lost in that gap, the renewal refuses, so a stale token is never sent. A sign-in (`storeTokens` kind `connect`) or a host or auth move clears the lease or the row, so the holder then gets lost, which is intended.
  - `waitForHolder` (5 s) can now give up on a holder whose call takes up to 10 s. It answers `oauth_refresh_busy` (transient) and never calls the vendor. `heldSince` is unchanged.
- N2 Residual ways a rotated token can still be lost, all accepted and fail-closed:
  - the process stalls for more than about 50 s between the renewal and the store;
  - the database commit of `storeTokens` fails, or the process crashes after the vendor answered;
  - the vendor rotates and then answers 429 or 5xx.
  None of these is a security issue.
- N3 Writes, secrets and audit:
  - The only new write is `ensureRefreshLease`, inside `commitChange` on `getTenantDb` (through `TenantDb`). Its read uses `db.read`.
  - The audit detail is `{ seconds }` and the event payload is `{ connectionId }`. No token is logged or audited.
  - No platform/tenant join was added.
- N4 Lease length 30 s to 60 s: a crashed holder now blocks the refresh of that connection for up to 60 s (callers get `oauth_refresh_busy`, transient; the job skips it). This is acceptable.
  - `REFRESH_CALL_LEASE_SECONDS` (50) must stay ≤ `REFRESH_LEASE_SECONDS` (60). If `OAUTH_TIMEOUT_MS` is raised above 20 s, `ensureRefreshLease` throws a TypeError on every refresh: it fails closed, and the tests would fail at once. NIT: tie the two constants together.
- N5 The `connectors.core` gates:
  - Start: `oauthFlowUsable`, the same rule as before (`core && oauthUsable`, where `def.oauth` is defined).
  - Finish: the same rule as before. With a known def, `core && oauth && feature`; with the connection gone, `oauthFeaturesOn` = `core && oauth`. The answer and its order are unchanged.
  - Refresh: `oauthFlowUsable`.
  - Job: `oauthFlowUsable` in its `usable` filter.
  - `callConnector` of an OAuth connector: through the refresh, and now in `prepare` too (R2).
- N6 Revoke on `connections.remove`: it runs inside a procedure whose contract feature is `connectors.core`, so core is required. It is not gated on `connectors.oauth` or the connector's own feature, and it should not be. Revoking only ends a grant at the vendor, and blocking it after a downgrade would leave live grants nobody can end. Recorded in ARCHITECTURE and DECISIONS.
- N7 Pre-existing and out of scope: a workflow `callConnector` step of a non-OAuth connector (http, slack) does not check `connectors.core` at run time. `workflowFeatureUnits` adds only `workflows.connectors`, while that key's description says "with connectors.core". Creating connections still needs `connectors.core`. This is not a regression of this commit; it is worth a later look.
- N8 Tests of the commit:
  - M1 (no `ensureRefreshLease` call): the renew test and the take-over test fail.
  - M2 (lease 30 s): the budget test, the renew test and the store test fail.
  - M4 (`oauthUsable` in the refresh): the refresh core test fails.
  - M3 failed only after R1.
  - No existing assertion was weakened. Every other fixture change only adds `connectors.core` to the feature lists, and the expected values are unchanged.
  - The budget test's comment says "30 s more" while the code margin is 40 s. The test still uses 40 s of a lease of at least 50 s, so this is accurate enough (NIT).
- N9 Docs:
  - DECISIONS (S1, S2), THREAT_MODEL (OAuth refresh row), ARCHITECTURE (the flow step 5 and the lease section) and HOWTO step 6 match the code.
  - No stale "30-second lease" remains outside the DECISIONS history line.
  - ARCHITECTURE step 5 and the DECISIONS S2 line were extended for R1, R2 and N6.

## What changed (working tree, not committed)

- packages/server/src/connectors/call.ts: `prepare` applies `oauthFlowUsable` to OAuth connectors; the header comment is updated.
- packages/server/test/connectors/oauth-refresh.test.ts: a new test, "a token that needs no refresh is not sent either while connectors.core is off".
- packages/server/test/connectors/oauth-job.test.ts: the core-off test also proves the job's own filter (a direct `refreshOAuthConnections` with a counted `db.read`); imports `JobContext` and `refreshOAuthConnections`.
- docs/ARCHITECTURE.md (OAuth step 5) and docs/DECISIONS.md (the TOAU S2 line): `callConnector`, the gating of revoke, and this review.

## Commands

- `pg_ctlcluster 16 main start` (already running); `pnpm db:setup`: exit 0.
- `pnpm test packages/server/test/connectors packages/server/test/procedures/connections-oauth.test.ts packages/server/test/isolation/oauth.test.ts`: exit 0 (13 files, 260 tests).
- `pnpm typecheck`: exit 0.
- `pnpm exec biome check` on the three changed TS files: exit 0.
- Extra: `pnpm test packages/server/test/workflows/connector-step.test.ts packages/server/test/workflows/leak.test.ts packages/server/test/procedures/connections.test.ts`: exit 0 (61 tests).
- Mutations M1 to M4: each was run against the tests and then restored from a backup. `git diff` shows only the changes listed above.
- Not run: e2e and `pnpm verify` (outside the brief). Nothing was committed or pushed.
