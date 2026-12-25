# Review C of main: sign-in, sessions, keys, portal, connector sign-in, restore and staff access

Reviewer: an independent review session that did not see the work being made.
Code read: main at `b069e2035` (the files of this area did not change up to `984d47cce`). The third part read
the tree at `403f2e537`: of the files this review names, only `packages/server-admin/src/lifecycle/delete.ts`
changed after `b069e2035` (one import and a lock on the tenant's row at the start of the deleting transaction,
line 174; nothing else of what the second part read there changed).
Date: 24 and 25 December 2026 (UTC), in three parts (the second closed the gaps of the first, the third read
the lines the first two had left unread, company sign-on, the directory feed and the staff API; this file
is the whole of all three). No product file, test or git state was changed; the proofs are throw-away
tests kept in `/tmp/claude-0/s/418002599696/scratchpad/review-c/`, each run through the shared
database lock and removed from the repository afterwards.

Result in one line: 4 proven findings, all low (C-1 was medium before Vercel's own page was read);
no way found to take over an account, to keep a session past a removal, to cross the app and the
portal, or to get a removed person's access back by a restore. Two of the three suspicions of the
first part are dropped with their reason, the third is proven and is now C-4. The third part, done by
reading above all, added no finding: one new suspicion is named in section 3 and is not proven.

How deep each verdict goes is said in its row: "read" means the code on main was read in full for
the question of the line; "partly" means only the named part was read; "Suite" names the existing
test file that covers the line; section 6 says for each whether it ran and with what result (13 of
them were never run here, by the coordinator's order: the checks on GitHub run them on every head). Plan reviews were
skipped by the coordinator's order and carry no verdict.

## 1. Verdict per owed line

### T05 (sign-in methods)

| Step | Verdict | What was read |
|---|---|---|
| T05S02 sign-in tables and definer functions | stands (partly) | execute rights of the hand-off, OAuth-state and portal-domain functions read from the catalog of the test database (`platform_api.handoff_*`, `signin_handoff_*`, `oauth_state_*`: definer, fixed `search_path`, client and admin only, never dispatch); of the function bodies only `platform_api.auth_session_insert` was read (`packages/db/migrations/platform/0501_signin_functions.sql`: fixed column list, a support session only from a hand-off redeemed in the last two minutes for the same user, tenant and staff member, one session per hand-off). Suite: `auth/adapter-functions.test.ts`, `isolation/sign-in-tables.test.ts` |
| T05S03a `effectivePolicy`, `deployedMethods` | stands (partly) | `packages/server/src/auth/index.ts` 75-260 (`getSession`, `signinSwitchedOff`); `signin-policy.ts` not read in full. Suite: `auth/signin-methods.test.ts` |
| T05S03b allow-list and router | stands (read) | `packages/server/src/auth/router.ts`, `allow-list.ts` in full: change-email, link-social, update-user, delete-user, sign-up and the password routes without a code answer 404 before the library. Suite: `contract/auth-routes.test.ts`, `auth/signin-routes.test.ts` |
| T05S04 session rule | **finding C-1** for the limits; the rest stands (read) | `auth/signin-hooks.ts` 140-560, `middleware/session.ts`, `middleware/rpc.ts` in full: host tenant and membership are checked on every request, no request input reaches the session columns. Suite: `auth/signin-session.test.ts`, `contract/session-tenant.test.ts` |
| T05S05 hand-off | stands (read) | `routes/handoff.ts` in full, `auth/handoff.ts` 270-295, `procedures/tenants.ts` (hand-off bound to the session's user), `safeNext`/`localPath`. Login CSRF is the known F-06. Suite: `auth/signin-handoff.test.ts`, `handoff.test.ts`, `contract/session-handoff.test.ts` |
| T05S06 tenant policy | stands (partly) | `procedures/signin.ts` 330-410 (support sessions refused, step-up); the race handling was not re-derived. Suite: `auth/signin-policy.test.ts` |
| T05S07a password sign-in | **finding C-1** (limits) and **finding C-2** (code limit); the rest stands (read) | `auth/rate-limit.ts` in full, `auth/instance.ts` 520-870. Suite: `auth/signin-password.test.ts` |
| T05S08a, T05S08b authenticator, enrolment-only sessions | stands (partly) | the session hook's R-A and R-B branches and `getSession`'s second layer; the library's two-factor plugin was not read. Suite: `auth/signin-second-factor.test.ts`, `auth/signin-pending.test.ts` |
| T05S09 passkeys | stands (partly) | `auth/instance.ts` 957-968 (relying party and origin fixed to the platform address, user verification required), `auth/signin-hooks.ts` 797-836 (`guardPasskey`: a support session, a session of another address and a session whose method was switched off are refused before the library), the allow-list rows; the library's passkey plugin was not read. Suite: `auth/signin-passkey.test.ts` |
| T05S10 staff passkeys, `signin.authenticatorRemove` | stands (read) | `packages/server-admin/src/auth/router.ts`, `session.ts`, `allow-list.ts` in full (twelve routes reach the library; every route that changes an address, a password or a user is in the blocked list); `packages/server-admin/src/procedures/signin.ts` in full: the person is named through a workspace and must be its member, the authenticator row, the flag and every session of the person go in one transaction with the staff audit row, the notice is mailed after the commit; the staff contract's permissions dumped (`signin.authenticatorRemove` needs `tenants.write`). Suite: `server-admin/test/auth/passkey.test.ts`, `support/authenticator-remove.test.ts` |
| T05S11 account and devices | stands (partly) | `procedures/signin.ts` 292-356: every call takes the user id of the caller's own session, an ended session is looked up under that user id, a support session may not end devices. Suite: `auth/signin-account.test.ts` |
| T05S13 Google and Microsoft | stands (read) | `auth/signin-providers.ts` 40-150, `auth/signin-hooks.ts` 596-650, `auth/instance.ts` 550-562: linking only when the provider and the local address are both verified, never a different address, never to a person with an authenticator; Microsoft token checked for signature, audience and issuer of its own `tid`; the plain `email` claim is not trusted. The key by `oid` alone is what Microsoft's page says (section 3). Suite: `auth/signin-social.test.ts` |
| T05S14a, T05S14b threat-model pass and repairs | stands (partly: the rows were compared with the code read above only), with C-1 and C-2 as new rows | `docs/THREAT_MODEL.md` 318-407 against the code above. Suite: `auth/signin-takeover.test.ts` |
| plan review | skipped | |

### TOAU (connector sign-in)

| Step | Verdict | What was read |
|---|---|---|
| TOAUS01 `integration_oauth`, `oauth_state_put/peek/take` | stands (partly) | grants from the catalog; `connectors/oauth/state.ts` in full; the SQL bodies not read. Suite: `isolation/oauth.test.ts` |
| TOAUS02 flow code | stands (read) | `connectors/oauth/pkce.ts`, `redirect.ts`, `start.ts` in full; `flow.ts` for its call policy (own host only, no redirect followed, no log line). Suite: `connectors/oauth-flow.test.ts` |
| TOAUS03 token store | stands (read) | `connectors/oauth/store.ts` 1-420: the tokens live only in the connection's sealed box; the table, the audit row and the event hold flow, scopes and times; one lock order; a refresher writes only while it holds its lease. Suite: `connectors/oauth-store.test.ts` |
| TOAUS04 `connections.oauth.start`, `.status` | stands (read) | `start.ts`: grant `config.edit.workflows`, state of 32 random bytes stored hashed, verifier, user and host sealed. Suite: `connectors/oauth.test.ts` |
| TOAUS05 callback and finish | stands (read) | `routes/oauth-callback.ts`, `connectors/oauth/callback.ts` in full: two hops, the state is taken once on the tenant host and only by the session of the user who started; redirect targets are fixed |
| TOAUS06 refresh | stands (read) | `connectors/oauth/refresh.ts` in full: the vendor is called with no transaction open, the lease is made to outlive the call, a refused grant is not asked again, answers are codes. Suite: `connectors/oauth-refresh.test.ts` |
| TOAUS07 schedule and notification | stands (partly) | `packages/server/src/jobs/connections-oauth-refresh.ts` 1-95: the run reads only its own tenant's connections through the tenant database, goes through `refreshConnection` and keeps no text of a failure. Suite: `connectors/oauth-job.test.ts` |
| TOAUS08 revoke on remove | stands (read) | `connectors/oauth/revoke.ts` in full: the token travels in the form body through the gate, the answer is a code, the removal never waits on the vendor |
| TOAUS10 whole track | stands (read) | as above. The points of board orders 229 and 230 are known and not repeated |
| closing S1/S2 fix (refresh lease, `connectors.core`) | stands (read) | `refresh.ts` step 2 (`oauthFlowUsable`) and steps 6 to 9, `store.ts` `storeTokens` (the lease id is compared, never its time) |
| plan review | skipped | |

### T20A and T20E (portal)

| Step | Verdict | What was read |
|---|---|---|
| T20AS02 host mapping | stands (read) | `portal/host.ts` in full. Suite: `portal/host.test.ts` |
| T20AS08 code start | **finding C-3**; the rest stands (read) | `portal/signin.ts` in full: equal answers, 800 ms floor, hash of `<challengeId>:<code>`. Suite: `portal/signin.test.ts` |
| T20AS09 verify and sessions | stands (read) | `portal/signin.ts` 286-430, `portal/session.ts` in full: counted tries, one use, lock order, host-bound session. Suite: `portal/session.test.ts` |
| T20AS10 session access and containment | stands (read) | `portal/app.ts`, `portal/session.ts`: the portal app loads nothing of the sign-in library; cookie `erp_portal` and table `tenant.portal_sessions` are its own, so neither session is accepted by the other app. Suite: `portal/containment.test.ts` |
| T20AS11 settings procedures | stands (partly) | `procedures/portal-settings.ts` 1-30 and 100-120: grant `manageMembers`; switching off deletes every session and code, a shorter limit cuts the sessions |
| T20AS12 user procedures | stands (partly) | `procedures/portal-users.ts` 74-90 and 440-530: a disabled or re-addressed user loses sessions and open codes in the same transaction |
| T20AS14 portal suite and K1 coverage | stands (partly: the suite was read as test code and had run, 85 passed; the review report it answers was not read) | `packages/server/test/isolation/portal.test.ts` 1-60 and its 30 case titles: every portal procedure from the contract with A's session on B's portal host (401); a portal cookie on the workspace host and a member cookie on the portal host (401 each); every path of one API on the host of the other (404); a challenge of B verified at A, and the challenge of user X for user Y (`CODE_INVALID`); a disabled user's session ends at the next request; a portal user's id in `members.setRoles`/`members.remove` (`NOT_FOUND`); a portal that is off, closed, unknown or has two labels (404 on every route); the four portal tables of B through every procedure of A |
| T20AS15 end-to-end sign-in and session | stands (read); C-3 is new | as above |
| T20A merge of main (5); T20E merges M1, M3 | stands (partly) | `packages/db/migrations/platform/2004_portal_domains_provision_merge.sql` in full: one body of `provision_tenant` with both rules (the trial without card of 0643 and the hostname lock and portal-name refusal of 2003), definer with `pg_temp` last, execute for the client and admin roles only; it is the newest of the eight files that define the function, so it is the body on every database. `docs/contracts/tenancy.md` §6.7 and §7.4 (portal sessions, portal sign-in) compared with `portal/session.ts` and `portal/signin.ts`: they agree, and §7.4 itself fixes the five codes an hour that C-3 rests on. The record lines in `docs/DECISIONS.md` and the rest of the merged contract were not compared |
| T20ES01 migration 2002, six domain functions | stands (partly) | grants from the catalog (`portal_domain_*`: client and admin, never dispatch); bodies not read. Suite: `isolation/portal-domains.test.ts` |
| T20ES02 custom-host resolution, host-bound session read | stands (read) | `portal/host.ts`, `portal/session.ts`. Suite: `portal/custom-host.test.ts` |
| T20ES03a, T20ES03b procedures and job | stands (partly) | `packages/server/src/custom-domains.ts` 1-20 and 150-170 (the sessions made on a name end with the name, in a change of their own), `procedures/portal-domains.ts` head (feature `portal.domains`, grant `customize`) |
| T20ES04 track review, migration 2003 | stands (partly) | `packages/db/migrations/platform/2003_portal_domains_provision_lock.sql` in full: `provision_tenant` takes the hostname lock of the domain requests and refuses a hostname a portal holds, so one hostname is a workspace or a portal, never both; migration 2004 is in the row of the merges above |
| plan reviews | skipped | |

### TRST1 (restore of one tenant)

| Step | Verdict | What was read |
|---|---|---|
| TRST1S01 owner functions | stands (read) | `packages/db/migrations/tenant/3810_restore_stage.sql`: `restore_stage_put` (table from the catalog, never a log table or `staff_access`, every column checked, every row must carry the tenant id), `restore_stage_clear`, the argument checks of `restore_swap`; executable by the admin role only (catalog). Suite: `isolation/tenant-restore.test.ts` |
| TRST1S03 snapshot reads | stands (partly: `restore/fake.ts` not read) | `packages/db/src/snapshot.ts` 1-190: the URL is composed inside the file and never leaves it; an override may name only a host and a database name; a host is refused before any connection unless it is the configured host or under a registered suffix; every connection is `default_transaction_read_only` and every read sets the tenant first. `packages/server-admin/src/restore/source.ts` in full: a `ref` holds ids and names only; `RESTORE_SOURCE` unset refuses every call |
| TRST1S04 Neon source | stands (partly) | `restore/neon.ts` 1-60 and 228-275 (the one function that calls Neon): the key goes only in the `Authorization` header to the host of the checked API address (https, or loopback http outside production), redirects refused, errors carry a code and a status only; `close` and `sweep` delete only branches whose name begins with the source's own prefix; the one suffix registered for snapshot hosts is `.neon.tech` |
| TRST1S05a read grant for the admin role | stands (read) | `packages/db/src/migrate.ts` 296-322: usage of the schema and `select` on `schema_migrations` and `online_steps` only; neither table holds a tenant row |
| TRST1S10 K1 cases | stands (partly: read as test code; it had run, 10 passed) | `packages/server/test/isolation/tenant-restore.test.ts` 1-30: the three owner functions called for A with rows of B (`wrong_tenant`), a never-rewound table or a trick name (`invalid_table`), the client and dispatch roles (`42501`); the snapshot handle reads no row of B and refuses writes; the auth phase with a forged plan naming B's rows changes nothing of B, also for a user of both |
| TRST1 merge and merge-fix reviews | stands (partly: isolation of record storage, outside this area) | `restore/outside.ts` in full: every table outside schema `tenant` that names a tenant has its treatment (members and invitations narrowed, sessions ended, everything else kept; a test reads the catalog and fails for an unlisted table); `restore/swap.ts` 14-17 and 441-450 (the layout of the records is checked again after the rows were replaced) |
| TRST1S06 stage and swap, config republish | stands (partly) | `restore/swap.ts` head and `republishConfig` 244-300: the restored published configuration becomes a new version. That republish is what C-4 rests on |
| TRST1S07 sign-in after a restore | stands (read and run) | `packages/server-admin/src/auth/tenant-restore.ts`, `restore/access.ts`, `packages/db/src/tenant-tables.ts`, `packages/server/src/auth/left-roles.ts` in full; `server-admin/test/restore/auth.test.ts` run: 20 of 20 pass. Memberships are only narrowed, never added; invitations made after the point go; every session of the tenant ends. Role rows of a person removed since come back but are dead (no membership), and all ways back in (invitation `auth/instance.ts:900`, SCIM `scim/mapping.ts:143`, single sign-on `sso/membership.ts:134`, re-adding `procedures/members.ts:272`) clear them first |
| TRST1S08 permissions of the procedures | stands (partly: permissions and gate, not the handlers) | staff contract dump: `tenantRestore.start/preview/cancel` need `tenants.restore`, which only `owner` holds (`packages/api-contract-admin/src/roles.ts`); `packages/server-admin/src/gate.ts` in full. Suite: `server-admin/test/restore/procedures.test.ts` |
| TRST1S09 `pnpm tenant:restore` | stands (partly) | `tools/tenant-restore/cli.ts` 1-60: each sub-command checks the staff member, `tenants.restore` and the feature, writes the staff audit row, prints codes only. It runs with the admin database credential, so whoever can run it is trusted already |
| TRST1S12 whole track, access review at start | **finding C-4**; the rest stands (partly) for sign-in and permissions; isolation not judged | `restore/count.ts` 1-30, 500-520, 640-665; `restore/engine.ts` 240-250, 405-415. Suite: `server-admin/test/restore/access-review.test.ts`, `restore/api-keys.test.ts`. The restore preview of order 452 is known and not repeated |

### T11F (deletion), T11D, T11E, T11A (staff side)

| Step | Verdict | What was read |
|---|---|---|
| T11FS01 `purge_order`, `purge_tenant_batch` | stands (read) | `packages/db/migrations/tenant/1135_purge_batch.sql` in full: the table name must be a table of schema `tenant` in the catalog and is quoted, the delete names the tenant id, the limit is bounded, the tenant setting is put back; admin role only |
| T11FS05 deletion | stands (partly) | `packages/server-admin/src/auth/tenant-data.ts` in full, `lifecycle/delete.ts` 1-75: only a closed tenant, re-read before anything is removed, audit rows kept before they are purged; subscriptions, invitations, members, sessions and the organization go; a user goes only when they belong to no other tenant. Suite: `server-admin/test/lifecycle/delete.test.ts` |
| T11FS08 export from a Neon branch | stands (partly) | heads of `lifecycle/export.ts` and `lifecycle/branch.ts`; `exportAuthRows` (`auth/tenant-data.ts` 28-50) in full: of the sign-in tables only organization, members with name and address, invitations and subscriptions are exported, no password hash, session, passkey or authenticator secret. Suite: `server-admin/test/lifecycle/export.test.ts` |
| T11FS09 archive runs, retained expiry | stands (partly) | heads of `lifecycle/archive.ts` and `lifecycle/retained.ts` (one file per tenant under its own prefix) |
| T11FS10 staff procedures | stands (partly: permissions and gate, not the handlers) | staff contract dump: `tenants.delete`, `tenants.export`, `lifecycle.exportLink`, `lifecycle.archiveLink`, `lifecycle.cancel` need `tenants.write` (not held by `support`); `lifecycle.archives` `audit.read`. Suite: `server-admin/test/lifecycle/procedures.test.ts` |
| T11FS14a lock order of the archive drop; T11FS02 build attempts | stands (partly: owner code, read for who can call it, not for its lock order) | `packages/db/src/archive-drop.ts` 1-60 and `dropArchivedPartOn` (`packages/db/src/dated-parts.ts` 726-772): not exported from the package entry, refused for any role but the owner before a lock or a statement, drops a part only when its rows per tenant are exactly the counted ones; the forced row security it switches off is inside a savepoint that is rolled back |
| T11DS04, T11DS04b permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: `fleet.health`, `fleet.overview`, `alerts.list`, `isolation.checks` need `fleet.read`; `alerts.acknowledge`, `isolation.run` `alerts.manage`. Suite: `server-admin/test/fleet/permissions.test.ts` |
| T11DS02 health pass, T11DS03b hourly isolation check | stands (partly) | heads of `fleet/health.ts` and `fleet/isolation.ts`: read-only tenant reads in their own transactions, nothing written to a tenant database, an unreadable database stored as a code. Suite: `server-admin/test/fleet/health.test.ts`, `fleet/isolation.test.ts` |
| T11DS05 K1 cases | stands (partly: read as test code; it ran in the third part, 6 passed) | `packages/server/test/isolation/fleet.test.ts` 1-16 (6 cases: the health pass records every statement it sends to a tenant database, all reads in read-only transactions naming no record table) and `server-admin/test/fleet/isolation.test.ts` head (4 passed, section 6) |
| T11ES04 permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: `rollouts.*` need `upgrades.run`, `changeSets.*` `templates.read`/`templates.write`. Suite: `server-admin/test/rollouts/permissions.test.ts`, `rollouts/procedures.test.ts` |
| T11ES05 rollout and change-set isolation cases | stands (partly: read as test code; it had run, 8 passed) | `packages/server/test/isolation/rollouts.test.ts` 1-16: three tenants, a rollout whose selector names a tenant that does not pin the template leaves no target row and no changed row there; through the real staff API and tick, no seam |
| T11E closing test repair (`signin-social.test.ts`) | stands (suite) | the test file passes as it is on main (section 6); its repair was not compared with the earlier version |
| T11AS01 schema, flag, dated tables | stands (partly) | catalog of the test database: all 73 parts in schema `tenant_time` have row security on and forced, the client role has no right on any of them and no usage of the schema; `tenant.audit_log_v2` and `tenant.outbox_v2` have row security forced and one policy each, the client role cannot update or delete an audit row |
| T11AS02 owner function with security off inside it | stands (partly) | `packages/db/migrations/tenant/1123_dated_parts.sql` in full: the only function it adds reads the catalog (part names, bounds, row estimates), holds no tenant row and is for the admin role only; parts are made and dropped by the owner from TypeScript, which was not read |
| T11AS03 write path; merge of main (T06A) | stands (partly) | `packages/db/src/write-path.ts` 1-45 and `packages/db/src/logs.ts` 1-120: the four log table names are constants of one file, chosen by the flag of the database, never by input; the audit row and the outbox rows are written in the transaction of the change. Row security on all four is forced (catalog, row T11AS01). Suite: `isolation/logs.test.ts` |
| T11AS04, T11AS05 readers, `audit.list`; merge of main (T20A) | stands (partly) | `logs.ts` (`AUDIT_LOG_SOURCE`, `OUTBOX_SOURCE`: both tables, read inside a tenant transaction); `packages/server/src/procedures/audit.ts` 325-340 and its contract line (feature `audit.log`, grant `manageMembers`, the tenant of the request); the eighteen files that name a log table or source were listed, of them `scim/provision.ts` and the count of portal invitations (`procedures/portal-users.ts` 596-611: both outbox tables, the tenant named) were read. The staff `jobs.retry` handler was not read |
| T11AS07 the migrator's copies and deletes | stands (partly: head only) | `packages/db/src/logs-switch.ts` 1-40: owner code not exported from the package entry; every batch is a `commitChange` of one tenant whose statements name the tenant, and a row is deleted only when its twin is equal in every column |
| T11AS01 attempts 3 and 4, T11AS10 attempt 3 | nothing of their own to judge | build attempts: the code of T11AS01 is judged in its row; attempt 3 of T11AS10 changed no code (`autobuild/archive/T11A/reports/T11AS10.md`) |
| plan reviews | skipped | |

### T09B, T09D, T09F

| Step | Verdict | What was read |
|---|---|---|
| T09BS02 keep rule of views, `views.core` | stands (partly) | `packages/config/src/resolve.ts` 620-655 and 1072-1076: a view is given only with the feature, a held role, a type kept for the user and no hidden field anywhere in it; the `draftApply` rule was not read. Suite: `packages/config/test/views-resolve.test.ts` |
| T09BS04 every path of a view, the expansion | stands (partly) | `packages/runtime/src/data/views.ts` in full: a view is expanded in the browser into an ordinary `records.list` or `records.totals` query, so the server judges it with the rights of the person as any other query; a view that is not in the person's resolved configuration is `view_unavailable`. The draft paths (`config-edit-rules.ts`) were not read |
| T09D plan review | skipped (the track has no other owed line) | |
| T09FS01 what a user is given of a data source | stands (partly) | `packages/config/src/resolve.ts` 657-690 (`dataSourceKept`, `previewsDraftSources`: connection, operation and input never reach the browser) |
| T09FS03 `dataSources.rows` | stands (partly) | `procedures/data-sources.ts` 1-60: the member's right is judged again on every call before anything is answered from memory; every refusal about who may see it is the same `NOT_FOUND` |
| T09FS08 firing as its owner | stands (partly) | `packages/server/src/import-schedules/fire.ts` (grep): the firing takes the owner's rights as they are now. Suite: `import-schedules/owner.test.ts` |
| T09FS06 match branch of `records.import`; T09FS09; first merge | stands (partly) | `packages/server/src/jobs/records-import.ts` 1-60 and 360-430: every slice builds the importer's rights again as they are now (`recipientAccess`; no member any more, or a tenant that is not active, ends the import `failed`), the type, the header and the match field are judged again with those rights, and the rows are written through the shared row function of the procedure. The preview rule of the merge is `resolve.ts` 657-690 (row T09FS01). The rest of the job was not read |
| plan reviews | skipped | |

### Other parts of the brief with no owed line

- API keys (`packages/server/src/api-keys/access.ts`, `stage.ts`, `kind.ts`, `format.ts`, parts of
  `store.ts`): stands. A key names its tenant, is compared in constant time, is read on every
  request, and its rights are those of its role in the published configuration now, so a change of
  the role reaches the key at once. A key is not ended when its maker leaves; that is the written
  decision of `docs/design/part-09.md` 2.9 and is not reported. Suite: `api-keys/attacks.test.ts`,
  `api-keys/stage.test.ts`.
- E-mail provider webhook (`routes/email-events.ts`, `adapters/email-provider.ts`): the signature is
  checked before anything is read and a missing secret refuses; stands.
- Support sessions (`routes/handoff.ts`, `packages/server-admin/src/procedures/support.ts`,
  `auth/user-store.ts` 141-165): one use, one hour, rights read fresh under the lock, a disabled
  staff member or a role that loses `support.signin` ends the tenant sessions and unused hand-offs.
  Stands. A support session is judged as its member (threat model TD-1), so staff signed in as an
  administrator can invite an address of their own; that is audited with both identities and is
  the written design, not a finding. Suite: `support/support-signin.test.ts`,
  `server-admin/test/support/start.test.ts`.
- Overrides: the permissions only (`overrides.setFeature/setLimit/setPlan` need `plans.write`,
  `setGrace/setStage` and `trials.extend` `billing.override`, which `support` holds by the seeded
  roles); the handlers were not read.
- Company sign-on (`packages/server/src/routes/sso.ts`, `sso/saml.ts`, `sso/oidc.ts`, `sso/state.ts`,
  `sso/replay.ts`, `sso/identity.ts`, `sso/membership.ts`, `sso/domains.ts`, `sso/fetch.ts`,
  `sso/secrets.ts` in full; `sso/connections.ts` 1-40 and 256-420 (the rules of a save: an identity-
  defining change unlinks everybody, a stored secret never follows an issuer to another host);
  `auth/signin-policy.ts` 100-260; `auth/handoff.ts` 140-250; `auth/signin-hooks.ts` 655-950):
  stands. The routes exist only on a workspace's own host while the tenant holds the feature. The
  answer of a provider is bound to the browser, the host, one connection and its version by a signed
  ten-minute cookie; an OpenID Connect answer that comes to another connection's address is refused
  before any provider is asked. A SAML answer is read only from the signed assertion, must name our
  request, our address and our audience, is refused on SHA-1, and its id is used once in the
  transaction of the sign-in. An address must be in a domain the tenant proved by DNS. A known
  identity is found by connection and subject, never by address; a new subject whose address belongs
  to an existing person is linked only with the six-digit code mailed to that person's account (ten
  minutes, five counted tries, the hourly count of codes of the address). Nothing here changes a
  person's address, name or credentials. The session is for that tenant and host only, is never
  handed over (`handoffRefusal`), cannot change the authenticator (`guardSecondFactor`) and cannot
  register a passkey (`guardPasskey`: a session whose only method is company sign-on does not pass
  the method cut). Outgoing calls go through the gate for public https addresses. The libraries in
  use are `@node-saml/node-saml` 5.2.0, `xml-crypto` 6.4.0 and `openid-client` 6.9.1. That a member
  removed by hand comes back at the next company sign-on while the connection adds people is the
  recorded decision of `docs/DECISIONS.md` 9384 and a residual risk in `docs/THREAT_MODEL.md`; it is
  not reported. `sso_connections`, `sso_identities`, `sso_domains`, `scim_tokens` and the directory
  tables are `keep` in a restore, so a restore brings no old provider, link or token back. Suites:
  `sso/mix-up.test.ts` ran (3 passed); `sso/sso-takeover.test.ts` and `isolation/sso.test.ts` did
  not get the lock; the other files of `packages/server/test/sso/` were not started.
- SCIM (`routes/scim.ts`, `scim/tokens.ts`, `scim/provision.ts` in full; `scim/users.ts` 1-27,
  384-530 and 580-625; `procedures/signin-sso.ts` by search): stands. Every path, discovery
  included, needs a bearer token of the host's own tenant, found by its SHA-256 inside that tenant
  and never a revoked one; a tenant without the feature answers 404. A user's address must be in a
  verified domain; the account of a row is found or made by the address and never changed from
  here. A deactivated or deleted user loses the open invitations, the membership, then the sessions
  in that tenant, then roles, units and groups, and the removal runs again after the row is written.
  Default roles of a connection, the directory's map and a new token are held to the delegation
  rule of `members.setRoles`. An account's address is never changed by the directory. The token
  that outlives its maker is the known F-T12E-1. Suite: `scim/deprovision.test.ts` ran (24 passed).
- The staff API's open routes (`packages/server-admin/src/app.ts` 255-544 in full): stands. Before
  the gate there are only: `GET /api/health` (ok or a reason word), `GET /api/design/default` (one
  pack key), `/api/internal/cron` (the secret compared in constant time; an unset secret refuses
  everyone), the local download links of the ops store (mounted only outside production, signed
  token, key shape checked; `lifecycle/ops-local-route.ts`), and the twelve allow-listed sign-in
  routes. Everything under the procedure prefix passes the gate; any other `/api` path is 404. A
  state-changing call from another origin is refused before anything runs.
- Staff users and roles (`packages/server-admin/src/procedures/staff-users.ts` in full,
  `staff-roles.ts` 1-40 and its checks by search): stands. The editor's rights are read fresh under
  the lock of staff changes, never from the gate's cache; nobody gives or takes a role that grants
  what they do not hold, changes their own account or removes the last manager; a new role or a
  disable ends the person's staff sessions, and without `support.signin` also the tenant sessions
  and unused hand-offs they opened; a role that loses `support.signin` does the same for all its
  holders.

## 2. Proven findings

### C-1 (low, latent; was medium): the sign-in limits per client are off for every request with more than one entry in `x-forwarded-for`

Where: `packages/server/src/auth/rate-limit.ts:54` and `:129` (`UNCOUNTED` holds `no-trusted-ip`,
which is answered "allowed" without a count); `packages/server/src/auth/instance.ts:616` and
`packages/server-admin/src/auth/instance.ts:204` (the library is told to read `x-forwarded-for`
but is given no trusted proxies); `packages/server/src/auth/signup-code.ts:229` (the count of
trials per network takes the leftmost entry, which the client writes).

Scenario: the sign-in library (better-auth 1.7.29, `getIPFromHeader`) uses the header only when it
has exactly one entry; with two or more it finds no address and keys the request
`no-trusted-ip|<path>`. The product's storage then never counts that key. Where the header arrives
with more than one entry, none of the library's limits apply: not the per-client limits on code
requests, on `/sign-in/email-otp`, on `/sign-in/email`, on the two-factor and passkey routes, on
either instance. One client can then ask codes for any number of addresses and try passwords
across any number of addresses, and the trial count per network is evaded by changing the leftmost
entry. What still holds everywhere: 5 codes an hour per address, 3 tries per code, 10 password
tries an hour per address.

Reach (corrected with Vercel's own page): **not reachable on Vercel as documented.** Address:
`https://vercel.com/docs/headers/request-headers`, section "x-forwarded-for", page marked "Last
updated November 20, 2026", read on 24 December 2026. Its words: "The public IP address of the
client that made the request. If you are trying to use Vercel behind a proxy, we currently
overwrite the X-Forwarded-For header and do not forward external IPs. This restriction is in place
to prevent IP spoofing." Under "Custom X-Forwarded-For IP": "Trusted Proxy is available on
Enterprise plan. Enterprise customers can purchase and enable a trusted proxy to allow your custom
X-Forwarded-For IP." And for `x-vercel-forwarded-for`: "This header is identical to the
x-forwarded-for header. However, x-forwarded-for could be overwritten if you're using a proxy on
top of Vercel." So on Vercel the server sees one entry, a header the client sends does not arrive,
and the limits count. The fault is switched on only by a change of hosting: Vercel's paid trusted
proxy, a host that appends to the header, or the set-up `docs/RUNBOOK.md` 450-465 describes with
`TRUSTED_PROXY_HOPS` of 2 or more. Then it is silent, which is why it stays a finding.
`docs/HUMAN_TODO.md` 12.T12F-1 (confirm on Vercel) can cite the page; the live check there is
still worth doing once. A side effect the same words imply, not run: behind a CDN in front of
Vercel the one entry is the CDN's address, so all visitors through it share one count.

Proof: `/tmp/claude-0/s/418002599696/scratchpad/review-c/xff.test.ts` (copied to
`packages/server/test/security/` for the run, removed after). Control with a one-entry header: the
sixth code request of one client answers 429. With `"<random>, <true client>"`: 12 code requests to
12 addresses all answer 200, 12 codes are mailed, no counter row exists, while `clientIp()` names the
true client each time; 14 wrong `/sign-in/email-otp` tries never answer 429 (the limit is 10); two
requests of one true client give two different trial hashes. The production branch of the library:
`/tmp/claude-0/s/418002599696/scratchpad/review-c/prod-ip.mts` with `NODE_ENV=production` prints
`one entry -> 203.0.113.7 | two entries -> null`, and `rateLimitStorage('auth', db).consume('no-trusted-ip|/sign-in/email', ...)`
answers `{ allowed: true }` without a query.

Smallest repair: give the library the address `clientIp()` gives (set the header it reads from
`clientIp(request)` in the router before the hand-over, or configure its trusted proxies from
`TRUSTED_PROXY_HOPS`), count `no-trusted-ip` in one shared bucket when `NODE_ENV` is production
(keep the exemption for `127.0.0.1` in test and development only), and let `clientAddressHash` use
`clientIp(request)`. The test of F-03 that asserts `no-trusted-ip` is never counted then changes
with a line in `docs/DECISIONS.md`.

### C-2 (low): a stranger keeps a named person from signing in with the emailed code, with five requests an hour, without the person seeing anything

Where: `packages/server/src/auth/rate-limit.ts:166-183` (`limitCodeRequests` counts every request
to the code route against the address, whatever its `type` and whoever asks);
`packages/server/src/auth/instance.ts:741-742` (only `sign-in`, and `forget-password` on its own
route, are mailed); the same hook on the staff instance, `packages/server-admin/src/auth/instance.ts:209`.

Scenario: five `POST /api/auth/email-otp/send-verification-otp` with `type: "email-verification"`
for the person's address, from anywhere, answer 200 and mail nothing. For the rest of the hour the
person's own request for a sign-in code answers 429. Repeated each hour, a person whose only method
is the emailed code (the default; also every invited person before the first sign-in, and a staff
member without a passkey, by reading) cannot sign in at all. With `type: "sign-in"` the same works,
with five mails as a warning; three wrong tries by the stranger also kill the last mailed code.
`docs/design/part-05.md` 301-302 and the comment in `rate-limit.ts` say the opposite ("a stranger
can block a person's password for an hour; the emailed code still works"), and the threat model has
no row accepting it. No access is gained; this is denial of sign-in aimed at one person.

Proof: `/tmp/claude-0/s/418002599696/scratchpad/review-c/lockout-silent.test.ts`: stranger's five
requests `200,200,200,200,200`, mails to the person `0`, the person's own request from another
address `429 too many sign-in codes for this address`. `/tmp/claude-0/s/418002599696/scratchpad/review-c/lockout.test.ts`
(type `sign-in`, plus three wrong tries): the person's request 429 and every mailed code refused
(`403,400,400,400,400`).

Smallest repair: refuse a code request whose `type` is not one the instance mails, before the
count (400, no count). For the mailed kind the trade against mail flooding stays: either record it
as accepted in `docs/THREAT_MODEL.md` and correct the two sentences, or count per address and
client network with a higher cap per address alone (for example 5 per pair, 20 per address).

### C-3 (low): five starts by a stranger leave a portal user without a way in for the hour

Where: `packages/server/src/portal/signin.ts:46` and `:102-113` (`PORTAL_CODES_PER_HOUR`, counted
per portal user whoever asks), `:205-222` (above the limit the answer is a made-up challenge and no
mail).

Scenario: a stranger who knows a portal user's address posts five times to
`/api/portal/signin/start` on the portal host. The user gets five mails whose codes fit only the
stranger's challenge ids. The user's own start answers 200 with a challenge that has no code and no
mail arrives; the page tells them nothing. Repeated each hour, the user (a customer of the tenant)
never gets in; the portal has no other sign-in method. The accepted residual risks of the portal
(`docs/THREAT_MODEL.md` 500-513) name the limits only as a bound on mail, not this.

Proof: `/tmp/claude-0/s/418002599696/scratchpad/review-c/portal-lockout.test.ts`: stranger's starts
`200,200,200,200,200`, five codes mailed; the person's start `200`, new mails `0`; the five mailed
codes tried with the person's own challenge all answer `400 CODE_INVALID`.

Smallest repair: the throttle per network that the threat model leaves to track T20C, placed
before the per-user count, so one network cannot spend a user's five; or record the lock-out as
accepted. Putting the challenge into the mail as a link would let the user use a code the stranger
caused and is not advised.

### C-4 (low): a restore gives back a role as it was defined at the point, to kept API keys, portal users and members alike, and the access review does not see it

Where: `packages/server-admin/src/restore/count.ts:15-18` and `:500-518` (the access part of the
dry run compares only who holds a role: the rows of `user_roles`, `user_group_members`,
`user_org_units`, and the sign-in plan); `packages/server-admin/src/restore/count.ts:640-665` and
`restore/engine.ts:405-415` (`access_review_required` is raised only from that list);
`packages/server-admin/src/restore/swap.ts:244-300` (`config.republish`: the configuration of the
point, with its role definitions, becomes the published version); `packages/db/src/tenant-tables.ts:128`,
`:177` (`api_keys` and `portal_users` are kept live and stay bound to their role ids).

Scenario: an administrator finds that the role of an integration key may write and delete a record
type it should only read, cuts the role down to reading and publishes. Later staff restore the
tenant to a moment before that change, for another reason. The dry run's access part is empty in
every list, the start is accepted without `confirmAccessChanges`, and after the swap the same key,
never touched and never revoked, may create, update and delete again. The same holds for a portal
role of kept portal users (by reading: `portal/access.ts:63` builds a portal user's access from the published configuration and the kept `role_ids`) and
for every member holding the role, also for a field a role was told to hide since. Design part 38
section 2.7 promises that sign-in rows are "narrowed, never widened" and that no tenant role row is
given back unseen; what a role may do is given back unseen. Nobody removed gets in again, and only
staff with `tenants.restore` can cause it, hence low.

Proof: `/tmp/claude-0/s/418002599696/scratchpad/review-c/restore-role.test.ts` (copied to
`packages/server-admin/test/restore/` for the run, removed after; its own capture tag, cleaned up
by the file). Before the restore the key opens and its role has the rules `["read"]` (configuration
version 2). Dry run: `done`, `access` =
`{"rolesRaised":[],"rolesLowered":[],"rolesKeptLive":[],"sessionsEnded":[],"membersRemoved":[],"membersRestored":[],"invitationsRemoved":[],"membersNotRestored":[],"tenantRolesChanged":[]}`.
Real run started with `confirmAccessChanges: false`: `done`, swapped. After it the same key opens
and `roleAccess` (what every `/api/v1` call reads) gives the rules
`["create","delete","read","update"]` (version 3).

Smallest repair: in the count, compare the role objects (member and portal roles: grants, rules,
field rules, tags) of the live published configuration with the snapshot's; list the ids that
differ as `access.roleDefinitionsChanged`, with the number of active API keys and portal users
bound to each, and let `tenantRestore.start` and the real run's own recount refuse
`access_review_required` without `confirmAccessChanges` when that list is not empty. One sentence in
design 2.7 and the threat model's restore section then says so.

## 3. Suspicions: what became of them

- "A restore revives wider role definitions for kept API keys and portal users": proven, now C-4.
- "The Microsoft account is keyed by `oid` alone": **dropped.** Microsoft's own page says this is
  right. Address: `https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference`
  (page marked "Last updated on 2025-03-27", read on 24 December 2026). Its words on `oid`: "The
  immutable identifier for an object, in this case, a user account. [...] If a single user exists
  in multiple tenants, the user contains a different object ID in each tenant - they're considered
  different accounts, even though the user logs into each account with the same credentials. The
  oid claim is a GUID and can't be reused." And on the key to store by: "To correctly store
  information per-user, use sub or oid alone (which as GUIDs are unique), with tid used for routing
  or sharding if needed." The code also checks the token's issuer against its own `tid`
  (`auth/signin-providers.ts:83-84`), so a token of one tenant cannot claim another's.
- "`GET /api/signin/options?workspace=` names any active workspace": **dropped.** It is a recorded
  decision (`docs/design/part-05.md` 4.5; `docs/DECISIONS.md` 2955: "a parameter over 253
  characters, unknown or naming a closed tenant gives `workspace: null`"; 9402: "is main's own
  decision"), and it tells nothing the workspace's own sign-in page at `<subdomain>.<domain>` does
  not already show to anybody: the name and the accepted methods (`routes/signin.ts` 49-56, 96-103).

Of the third part, one suspicion, **not proven by a run** and named as such:

- A connection whose OpenID Connect issuer serves many organisations (Google with a client open
  to every account, or any provider where a stranger can register) lets in every account of that
  issuer whose address is in a verified domain. `packages/server/src/sso/oidc.ts` 70-86
  (`claimsOf`) refuses an address only when the provider itself says `email_verified: false`, and
  only for the default `email` claim; nothing ties the token to the company's own directory at that
  issuer (Google's `hd`, say). What bounds it: the address must be in a domain the tenant proved, an
  existing person still needs the code mailed to their account, and a new person enters only while
  the connection adds people (`jit`) and no directory feed is on, with the default roles. The case
  that is left: somebody who once held a mailbox of the domain and made a personal account with it
  at that provider. It was not proven because it depends on the provider's own rules, which no local
  run shows. Smallest repair, if the owner wants one: a line on the settings page for an issuer of
  that kind, or an optional claim a connection requires with a fixed value.

A second thought of the third part was looked up and is no suspicion: that a member removed by hand
comes back at the next company sign-on is the recorded decision of `docs/DECISIONS.md` 9384.

## 4. What was not looked at

- The library's own plugins (two-factor, passkey) and the SAML and OpenID Connect libraries
  themselves (their versions are named in section 1); the bodies of the `auth_*` and `signin_*`
  database functions but `auth_session_insert`.
- Company sign-on: `sso/connections.ts` 40-255 and after line 420, `sso/protocol.ts`,
  `sso/refusal.ts`, `sso/features.ts`. SCIM: `scim/groups.ts`,
  `scim/mapping.ts`, `scim/patch.ts`, `scim/filter.ts`, `scim/list.ts`, `scim/discovery.ts`,
  `scim/errors.ts`, and `scim/users.ts` outside the lines named in section 1.
- `connectors/oauth/store.ts` after line 520 and the refresh job after line 95.
- The restore engine's fake source (`restore/fake.ts`), stage paging and `restore_swap` after its
  argument checks; the lock order of the archive drop; the staff `jobs.retry` handler; the draft
  paths of views; `records-import.ts` outside the lines named; `logs-switch.ts` and
  `write-path.ts` after their heads. The rows of section 1 say "partly" for each.
- The review reports and the record lines in `docs/DECISIONS.md` that the "second look" lines name
  were not compared with the code: the code on main was judged, as the brief asks.
- Handlers of the staff procedures other than staff users, staff roles, support sign-in and the
  removal of an authenticator (for the rest only their permissions and the gate were read).
- Incoming hooks of workflows, inbox and schedules, the Stripe webhook, the signing of outgoing
  webhooks.
- No browser suite was run and `pnpm verify` was not run (shared machine, by the brief).

## 5. Counts

- Owed lines of the twelve tracks: 98.
  - Stands: 80, of which 21 were read in full for the question of the line and 59 partly (the row
    says which part).
  - With a finding: 4 lines (T05S04, T05S07a, T20AS08, TRST1S12).
  - Nothing of their own to judge: 3 (build attempts of T11A whose code is judged in another row,
    or that changed no code).
  - Not read: 0 (27 after the second part; the third part read them, 1 in full and 23 partly, and
    found the 3 above).
  - Plan reviews, skipped by order: 11.
- Proven findings: 4, all low (C-1 latent on the documented hosting, C-2, C-3, C-4). The third part
  added none.
- Suspicions: 3 of the first part, of which 1 proven (C-4) and 2 dropped with their reason; 1 of the
  third part, not proven and named in section 3.
- Runs: 46 existing test files passed and none failed (section 6): 43 in the first two parts and 3
  in the third. 13 were queued in the second part and never run here (the checks on GitHub run
  them on every head); 3 more of the third part did not get the shared lock in two waits of four
  minutes each. 5 throw-away test files, 1 production-mode script, 2 catalog queries, all of the
  first two parts; the third part wrote no test.
- Outside pages read: Vercel's request-headers page and Microsoft's identity-token claims page
  (addresses, dates and words in C-1 and section 3). They were fetched with `curl` through the
  session's proxy; the page-reading tool could not reach either host.

## 6. Existing suites run for the lines above

Each file alone, through the shared lock, on 24 and 25 December 2026 (UTC). The result is vitest's own count.

| File | Result |
|---|---|
| `packages/server-admin/test/restore/auth.test.ts` (first part) | exit 0, 20 passed (20) |
| `packages/server/test/contract/auth-routes.test.ts` | exit 0, 9 passed (9) |
| `packages/server/test/auth/signin-routes.test.ts` | exit 0, 21 passed (21) |
| `packages/server/test/auth/adapter-functions.test.ts` | exit 0, 13 passed (13) |
| `packages/server/test/auth/signin-methods.test.ts` | exit 0, 21 passed (21) |
| `packages/server/test/auth/signin-session.test.ts` | exit 0, 16 passed (16) |
| `packages/server/test/contract/session-tenant.test.ts` | exit 0, 5 passed (5) |
| `packages/server/test/auth/signin-handoff.test.ts` | exit 0, 25 passed (25) |
| `packages/server/test/handoff.test.ts` | exit 0, 9 passed (9) |
| `packages/server/test/contract/session-handoff.test.ts` | exit 0, 2 passed (2) |
| `packages/server/test/auth/signin-policy.test.ts` | exit 0, 47 passed (47) |
| `packages/server/test/auth/signin-password.test.ts` | exit 0, 12 passed (12) |
| `packages/server/test/auth/signin-second-factor.test.ts` | exit 0, 17 passed (17) |
| `packages/server/test/auth/signin-pending.test.ts` | exit 0, 20 passed (20) |
| `packages/server/test/auth/signin-passkey.test.ts` | exit 0, 12 passed (12) |
| `packages/server/test/auth/signin-account.test.ts` | exit 0, 4 passed (4) |
| `packages/server/test/auth/signin-social.test.ts` | exit 0, 16 passed (16) |
| `packages/server/test/auth/signin-takeover.test.ts` | exit 0, 34 passed (34) |
| `packages/server-admin/test/auth/passkey.test.ts` | exit 0, 9 passed (9) |
| `packages/server-admin/test/support/authenticator-remove.test.ts` | exit 0, 6 passed (6) |
| `packages/server-admin/test/support/start.test.ts` | exit 0, 11 passed (11) |
| `packages/server/test/support/support-signin.test.ts` | exit 0, 10 passed (10) |
| `packages/server/test/connectors/oauth.test.ts` | exit 0, 35 passed (35) |
| `packages/server/test/connectors/oauth-flow.test.ts` | exit 0, 34 passed (34) |
| `packages/server/test/connectors/oauth-store.test.ts` | exit 0, 16 passed (16) |
| `packages/server/test/connectors/oauth-refresh.test.ts` | exit 0, 22 passed (22) |
| `packages/server/test/api-keys/attacks.test.ts` | exit 0, 33 passed (33) |
| `packages/server/test/api-keys/stage.test.ts` | exit 0, 35 passed (35) |
| `packages/server-admin/test/restore/access-review.test.ts` | exit 0, 2 passed (2) |
| `packages/server-admin/test/restore/api-keys.test.ts` | exit 0, 1 passed (1) |
| `packages/server-admin/test/restore/procedures.test.ts` | exit 0, 10 passed (10) |
| `packages/server/test/isolation/logs.test.ts` | exit 0, 9 passed (9) |
| `packages/server/test/isolation/rollouts.test.ts` | exit 0, 8 passed (8) |
| `packages/server/test/isolation/oauth.test.ts` | exit 0, 22 passed (22) |
| `packages/server/test/isolation/portal.test.ts` | exit 0, 85 passed (85) |
| `packages/server/test/isolation/portal-domains.test.ts` | exit 0, 9 passed (9) |
| `packages/server/test/isolation/sign-in-tables.test.ts` | exit 0, 102 passed (102) |
| `packages/server/test/isolation/tenant-restore.test.ts` | exit 0, 10 passed (10) |
| `packages/config/test/views-resolve.test.ts` | exit 0, 165 passed (165) |
| `packages/server-admin/test/fleet/isolation.test.ts` | exit 0, 4 passed (4) |
| `packages/server-admin/test/fleet/health.test.ts` | exit 0, 6 passed (6) |
| `packages/server-admin/test/lifecycle/export.test.ts` | exit 0, 6 passed (6) |
| `packages/server-admin/test/rollouts/procedures.test.ts` | exit 0, 4 passed (4) |

43 files passed, 0 did not. Not run (the shared lock was held by other sessions for most of an hour, among them a whole `pnpm verify`; these were still queued when the review ended): `packages/server/test/connectors/oauth-job.test.ts`, `packages/server/test/portal/signin.test.ts`, `packages/server/test/portal/session.test.ts`, `packages/server/test/portal/containment.test.ts`, `packages/server/test/portal/host.test.ts`, `packages/server/test/portal/custom-host.test.ts`, `packages/server-admin/test/lifecycle/delete.test.ts`, `packages/server-admin/test/lifecycle/procedures.test.ts`, `packages/server-admin/test/fleet/permissions.test.ts`, `packages/server-admin/test/rollouts/permissions.test.ts`, `packages/server-admin/test/coverage.test.ts`, `packages/server/test/import-schedules/owner.test.ts`, `packages/server/test/auth/invitation-session-host.test.ts`.

Third part, 25 December 2026 (UTC): each file alone through the shared lock, waiting at most four
minutes for it.

| File | Result |
|---|---|
| `packages/server/test/scim/deprovision.test.ts` | exit 0, 24 passed (24) |
| `packages/server/test/sso/mix-up.test.ts` | exit 0, 3 passed (3) |
| `packages/server/test/isolation/fleet.test.ts` | exit 0, 6 passed (6) |

Not run in the third part (the lock was held by other sessions through two waits of four minutes
each; no test of these files started, so this says nothing about them):
`packages/server/test/sso/sso-takeover.test.ts`, `packages/server/test/isolation/sso.test.ts`,
`packages/server-admin/test/staff-roles/users.test.ts`.
