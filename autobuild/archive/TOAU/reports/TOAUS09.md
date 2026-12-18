STATUS: DONE

# TOAUS09 · Hardening: the attack cases of Q37.66 and of the session binding, threat-model rows, K1

New file `packages/server/test/isolation/oauth.test.ts` in the K1 suite. It has 20 cases written
`it('TOAU attack <n>: …'`. The setup is one `createWorld` in `beforeAll` (A and B with
`oauthConnectionId`), a tenant C made in the file, and the fake vendor of
`packages/server/test/connectors/oauth-fake.ts` behind the real gate. Ages, expiries, the billing
stage and the tenant status are moved as the migrator. Nothing sleeps. `afterEach` deletes the
tenants' `platform.oauth_states` rows as the migrator. The cases that need a connected
connection share one completed flow of A (`connectA`). The file runs in about 10 s.

## Done when

1. `pnpm verify` exits 0.
   - Ran `pnpm verify`: `verify: ok in 765.7 s`, exit 0. Test files: 896 passed, 17 skipped (913). Tests: 32622 passed, 30 skipped.
2. `pnpm test packages/server/test/isolation/oauth.test.ts` passes with the 20 cases written `it('TOAU attack <n>: …'`.
   - Ran it: `Test Files  1 passed (1)`, `Tests  20 passed (20)`, about 10 s.
   - `grep -c "^it('TOAU attack\|^it(\"TOAU attack" packages/server/test/isolation/oauth.test.ts` gives 20, numbered 1 to 20.
3. The mutation script's 20 lines, each `failed`, and `git diff packages/server/src` empty.
   - The script was a Python file in the session scratch folder, outside the repository. For each case it:
     - applies the mutation (file mutations copy the file to a backup first; database mutations first read the original function definition with `pg_get_functiondef`, or switch row security off);
     - runs `pnpm test packages/server/test/isolation/oauth.test.ts -t 'TOAU attack <n>:'`;
     - restores the file with `cp`, or runs the original definition again / turns row security back on with `enable` and `force`;
     - prints one line.
   - Run once in full; output:
     ```
     1 packages/server/src/connectors/oauth/callback.ts:218 failed
     2 packages/db/migrations/tenant/0800_integration_connections.sql:35 failed
     3 packages/db/migrations/platform/3741_oauth_states.sql:78 failed
     4 packages/db/migrations/platform/3741_oauth_states.sql:106 failed
     5 packages/server/src/connectors/oauth/callback.ts:76 failed
     6 packages/server/src/connectors/oauth/start.ts:125 failed
     7 packages/server/src/connectors/call.ts:358 failed
     8 packages/api-contract/src/contract/connections.ts:93 failed
     9 packages/server/src/connectors/oauth/start.ts:69 failed
     10 packages/db/migrations/tenant/3740_integration_oauth.sql:32 + packages/server/src/connectors/oauth/store.ts:327 failed
     11 packages/server/src/connectors/secret-box.ts:63 failed
     12 packages/server/src/connectors/oauth/flow.ts:224 failed
     13 packages/server/src/connectors/oauth/callback.ts:116 failed
     14 packages/db/migrations/platform/3741_oauth_states.sql:104 failed
     15 packages/server/src/connectors/oauth/callback.ts:172 failed
     16 packages/server/src/connectors/oauth/callback.ts:201 failed
     17 packages/server/src/connectors/oauth/callback.ts:178 failed
     18 packages/server/src/connectors/oauth/callback.ts:118 failed
     19 packages/server/src/connectors/oauth/callback.ts:131 failed
     20 packages/server/src/connectors/oauth/callback.ts:168 failed
     ```
   - What each mutation removed. I read each case's log to confirm it fails on the assertion its title names, not on a crash:
     1. The finish's `row.tenantId !== tenant.id`. The starter's B session on B's finish route then gets a `302`, not a `400`.
     2. The row security of `integration_connections`, its `tenant_fn.protect`. A's finish then reseals and writes B's twin row too.
     3. `oauth_state_take` no longer deletes. The second finish reaches the vendor (`302`).
     4. The 10-minute condition of `oauth_state_peek`. The callback forwards an 11-minute-old state.
     5. `states.length !== 1` in `readOAuthQuery`. Two `state` parameters are taken.
     6. `challenge: challengeOf(verifier)` became `challenge: verifier`. The verifier appears in the start answer.
     7. The refresh-token cleaning `cleanOf(def, own, kept)` became `cleanOf(def, own)`. A vendor answer that names the refresh token leaks it in the call's output.
     8. `grant: 'config.edit.workflows'` of the OAuth procedures in the contract. A member without the grant then gets `200`.
     9. `if (connection === null) throw new ConnectionNotFoundError()` in `startOAuthFlow`. The answer becomes `500`, not `NOT_FOUND`.
     10. Two layers had to go, so the line names both. The first run removed only the row security of both OAuth tables, and the case still held (`PASSED`): the lease claim's own `tenant_id = $1` filter stopped it. Removing that filter as well makes A's job send B's and C's refresh tokens to `/token`.
     11. The tenant in the box's key and additional data (`secret-box.ts:63` and `:67`). B's box copied into A's row then opens, and B's access token reaches the vendor (`http_401`).
     12. The `VENDOR_ERROR` test in `vendorErrorCode`. `oauth_<script>…` appears in the forward.
     13. The `HOSTNAME` check of the sealed host. `https://<A>:8443` is forwarded to.
     14. The active-tenant join of `oauth_state_peek`. A closed tenant's state is forwarded.
     15. The `oauth_wrong_user` line. Another member's session finishes the flow.
     16. The grant check of the finish. It finishes without the grant.
     17. The billing-stage refusal. It finishes on a shut workspace.
     18. `ref.tenantId === tenantId` in `sealedHost`. The forward goes to B.
     19. The callback's `oauth_state_peek` was replaced by `oauth_state_take`. The second callback answers `400`.
     20. The `oauth_not_signed_in` line. The finish answers `oauth_error` instead.
   - Restored afterwards:
     - `git status --short` shows only `autobuild/state.json` (the orchestrator's), `docs/DECISIONS.md`, `docs/THREAT_MODEL.md` and the new test.
     - `git diff --stat packages/server/src packages/api-contract packages/db` is empty.
     - `pg_class` shows `relrowsecurity` and `relforcerowsecurity` true on both OAuth tables.
     - The script checks after each function mutation that `pg_get_functiondef` again equals the original.
4. `node tools/checks/findings.mjs --schema` and `pnpm check:selftest` exit 0.
   - `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`, exit 0.
   - `selftest ok: 157 fixtures of 28 checks`, exit 0.
   - I did not run `pnpm kpi:k1 --gate`, as the brief allows. The new file runs inside `pnpm verify`'s test phase.

## Other work

- **Threat-model rows.** Four rows were added at the end of the table under "## Boundaries" of `docs/THREAT_MODEL.md`:
  - "OAuth callback and finish (track TOAU)"
  - "OAuth tokens (track TOAU)"
  - "OAuth refresh (track TOAU)"
  - "OAuth client credentials (track TOAU)"

  Their proofs are plain paths, as the findings check reads them: the new test file, and `docs/DECISIONS.md` for client credentials.
- **`docs/DECISIONS.md`.** One `TOAUS09:` line at the end, on platform client credentials and tenant-typed account settings (TINT2).
- **Seams across TOAUS01–08.** I read the combined diff (`git diff origin/main --stat`, then the OAuth source and the earlier reviews) and found no seam that needed a repair, so `packages/server/src` is unchanged. Checked:
  - the finish's tenant against the host;
  - the box host against the registered host;
  - start for a client-credentials connector (refused) and the finish on one (`oauth_off` after the take);
  - the connect write against a refresher in flight: the lease is cleared, so the stale writer gets `OAuthLeaseLostError`;
  - the `heldSince` re-read in `callConnector` after a token stored by another caller;
  - the revoke before removal against the grant on the request path;
  - removing the states when a tenant is deleted (server-admin);
  - the K1 inputs of the procedures, job and platform functions against the routes.

  Two notes, neither a defect:
  - The start stores its state before its audit `commitChange`. If the connection is removed in between, the state row is left. It runs out within 10 minutes and the finish answers `connection_missing`.
  - Under the case-10 mutation, a single layer (row security alone) did not let A's job touch B. The lease claim's explicit tenant filter is a real second layer. The threat-model row names it.

Deviations:
- **Tenant C.** `world.ts` builds only A and B. C is made in this file (`seedTenant` and a connection of `oauth_probe`), the way `jobs.test.ts` makes its C. `world.ts` is unchanged, so no other K1 file pays for a third tenant.
- **Not every mutation is a single deleted line in `packages/server/src`.** Where the guard is the database, the mutation is the database's own guarding line: row security (the `tenant_fn.protect` lines), and the age, active-tenant and delete parts of the `platform_api.oauth_state_*` functions. Where removing a whole line would only crash, the condition was neutralised instead (cases 1, 5, 6, 7, 11, 12, 16, 17, 18, 19). Case 10 removes two layers, as described above.
- **Case 14.** On a closed tenant the finish answers `404`, not `400`: the host stage answers "not found" for a closed tenant on every route, before the finish route runs. The case asserts `404` with no `location`, and the callback answers `400` (`oauth_state_invalid`). Nothing is written.
- **Case 2.** The twin is a new OAuth connection of A, not A's `oauthConnectionId`, and B's twin row (with its own sealed box) is written by the migrator, the way `connections.create` writes it. Under the mutation (row security off), `connections.create` itself refuses the twin (`id_taken`). The case would then fail before the finish's write was on trial. Case 11 makes its twin of `oauthConnectionId` through `connections.create`, which still proves that ids are the client's.
- **Case 7, the echo.** The gate is wrapped outside, after its own cleaning, to play a vendor whose `/api/me` answer names the refresh token. The real gate is never handed the refresh token, so this is where such text would arrive. The echoed output comes from `callConnector` directly, because `connections.test` returns no output.
- **Case 10, the job.** `connections.oauth.refresh` is run for A by calling the job's handler (`refreshOAuthConnections`) with a `JobContext` of A. The runner path of the job has its own generated entry (`isolation-jobs/connections.ts`).
- **Other tracks' rows in `docs/THREAT_MODEL.md`.** `findings.mjs --schema` already failed on two of them:
  - TPERF's proof named a folder, `packages/records/test/scope-index`. It now names the three test files in that folder.
  - Part 10's proof had a "(cases 1 to 11)" remark after a path. The remark was removed.

  The `--schema` exit 0 this step must reach needs both. Only the format of those proof cells changed.
- **Rule 14.** No search: the step is platform-specific tests, not generic code. Nothing was copied, so `THIRD_PARTY.md` is unchanged.
- **Rule 16.** No screen. Nothing for `autobuild/UI_DEFERRED.md`.

Skipped: none. Everything ran against the fake vendor, and no live check applies.
