VERDICT: OK TO MERGE

Independent security review of `origin/main...origin/claude/final-build-toau` (track TOAU, OAuth 2 for connectors), done 2026-12-18 by a reviewer that did not write the work. Read from git objects only; no branch checked out, nothing run. Paths are on the branch.

## MUST

None.

## SHOULD

- S1 packages/server/src/connectors/oauth/refresh.ts:206-221 and oauth/store.ts:50: suppose the vendor rotates the refresh token and then `storeTokens` cannot write. This happens when the 30 s lease ran out (`OAuthLeaseLostError`), the box does not open, or the commit fails. The new refresh token is then lost and the old one is already spent at the vendor. The next refresh gets `invalid_grant`, the connection is marked failed, and an administrator has to sign in again. The design accepts this and it is not a security hole: a stale writer never overwrites newer tokens, and it fails closed. The token call has a 10 s timeout (flow.ts:53), so the lease margin is small. A longer lease (for example 60 s), or a check that the time left on the lease is above the egress timeout before the vendor call, would make token loss less likely.
- S2 packages/server/src/connectors/oauth/refresh.ts:151 and jobs/connections-oauth-refresh.ts:104-108: `refreshConnection` and the refresh schedule check `oauthUsable` (the connector's own feature and `connectors.oauth`) but not `connectors.core`. `startOAuthFlow` (start.ts:74) and the finish (callback.ts:187) do check it. So a tenant that has `connectors.core` turned off while `connectors.oauth` stays on still has its tokens refreshed at the vendor every 30 minutes. No data crosses tenants and no token is exposed. It is still a feature rule that is applied differently in different places: add the `connectors.core` check to the job's `usable` filter.

## NOTE

- N1 State (checklist 1): the state is 32 random bytes in base64url (state.ts:10). Only its SHA-256 is stored, in `platform.oauth_states` (3741:11). It is single-use: it is taken with `delete … returning` (3741:78-82), it expires after 10 minutes, and each tenant can hold at most 20. The tenant, connection, user and host are bound to it inside a secret box sealed for the tenant and the owner `oauth_state:<hash>` (start.ts:85-88), so a copied box opens nowhere.
- N2 Callback (checklist 1): the callback has two hops. Hop 1, on the app host, only peeks at the state, and takes the tenant from the stored row, never from the request (callback.ts:127-142). It forwards only to a host that `resolveWorkspace` maps to that same active tenant, or else to the tenant's registered subdomain. That is not an open redirect. Hop 2, the finish (callback.ts:212-285), runs on the tenant's own host and checks the following before the state is taken (oauth-callback.ts:84-91):
  - the signed-in user is the user who started the flow (`oauth_wrong_user`), which blocks login CSRF and code injection;
  - the workspace is active and its billing stage allows the change;
  - the features are on;
  - the user holds `config.edit.workflows` in the published configuration.
  The finish requires the state row's tenant to equal the host's tenant, and the taken connection to equal the peeked one. The tokens are stored through `getTenantDb(tenant.id)` as the finisher's own actor.
- N3 PKCE and redirect (checklist 1): PKCE S256 is always used (pkce.ts, flow.ts:100-102). The redirect URI is built only from `platformAppHost()` in the environment (redirect.ts:17-21), never from a request. `extraParams` cannot override reserved parameters (registry.ts RESERVED_PARAMS). OAuth URLs must be `https` on one of the connector's fixed hosts, with no port, no user info and no fragment (registry.ts `oauthUrlIssue`).
- N4 Tokens (checklist 2):
  - Tokens are sealed into the existing connection secret box (`sealSecrets`/`boxOwner`, oauth/store.ts:213-220). `tenant.integration_oauth` holds metadata only.
  - The status schema (connections.ts contract) holds no token. `listConnections` filters out the reserved names. An administrator cannot set or clear them: `secretIssues` answers `unknown_secret`, and `defineConnector` refuses to declare them.
  - The refresh token is never handed to the gate or to connector code; it is only cleaned from answers (call.ts secretsOf). Audit rows hold flow, scopes, expiry and codes only. Errors are codes; logs go through `scrubError`.
  - Removal revokes at the vendor first, outside any transaction, then deletes the connection row and its `integration_oauth` row (store.ts removeConnection). A host or auth move drops the tokens and the OAuth row.
  - Concurrency: a refresh lease (an upsert with `refresh_lease_until`) plus lease-id checks on every write; waiters poll and do not spend the refresh token twice.
- N5 Tenant isolation (checklist 3):
  - `tenant.integration_oauth`: its primary key is `(tenant_id, connection_id)`, `tenant_fn.protect` is applied (3740:32), and it is `keep` in TENANT_TABLES. Its tokens live in `integration_connections`, also `keep`, so a restore never brings old tokens back.
  - `platform.oauth_states`: erp_client has no grant on the table, only three security-definer functions with `search_path = pg_catalog, platform, pg_temp` and schema-qualified types. They are registered in client-role.extras.json and the CF-8 surface. It is in RESTORE_OUTSIDE as `keep`, and tenant deletion removes its rows (server-admin delete.ts:61-62, with a test).
  - No SQL joins the platform and tenant schemas. The joins in 3741 are platform-only, and the ones in oauth/store.ts and the refresh job are tenant-only.
- N6 Egress (checklist 4): all token, refresh and revoke calls go through `egress().request` with a policy limited to the URL's own host, port 443, no redirects, a 10 s timeout and a 64 KiB response cap (flow.ts:113-121).
- N7 Permissions (checklist 5): `connections.oauth.start` and `connections.oauth.status` name `connectors.oauth` with grant `config.edit.workflows` (contract connections.ts:90-95). The key is new, comes last in FEATURES, and is in no plan, so it starts off. The job and the notification kind also name it. No staff code was added outside the staff packages; the server-admin changes are deletion and restore-manifest rows only.
- N8 Contract test (checklist 6): packages/api-contract/test/contract.test.ts only appends `connectors.oauth` to the ordered key list and its title. No clause was removed, and the change is recorded in docs/DECISIONS.md (TOAUS02). The other edited tests only add rows or counts: tenant-tables keep count 24 to 25 with an exact assertion, the billing-stage matrix classifies `connections.oauth.status` as read, plus the client-role extras and the CF-8 surface. No assertion was loosened.
- N9 packages/server/src/adapters/egress.ts (unchanged): in dev and test, the file fake (FAKE_EGRESS_DIR) writes request bodies to disk. For token calls those bodies include the authorization code, the PKCE verifier and the refresh token. This is development only and fails safe in production, but keep those directories out of shared artefacts.
- N10 3741:48-51: expired states are removed only when the same tenant starts a new flow, or when they are taken. A tenant that stops starting flows keeps up to 20 dead rows. Each row is hashed, sealed and useless after 10 minutes, so this is housekeeping only.
- N11 procedures/connections.ts remove: the vendor revoke runs before the removal transaction. If the delete then fails (for example the connection is not found), the grant at the vendor is already revoked. This is accepted by design (Q37.65).
- N12 docs/DECISIONS.md TOAUS09: platform-wide client credentials (one client per vendor) for a connector that picks the vendor account by a setting the tenant types could reach another customer's account. That is a known, documented constraint, and no such connector is in this diff. Keep it as a review gate for TINT2.
