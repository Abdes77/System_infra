# Review C of main: sign-in, sessions, keys, portal, connector sign-in, restore and staff access

Reviewer: an independent Claude session that did not see the work being made.
Code read: main at `b069e2035` (the files of this area did not change up to `984d47cce`).
Date: 24 and 25 December 2026 (UTC), in two parts (the second part closed the gaps of the first; this file is
the whole of both). No product file, test or git state was changed; the proofs are throw-away
tests kept in `/tmp/claude-0/s/418002599696/scratchpad/review-c/`, each run through the shared
database lock and removed from the repository afterwards.

Result in one line: 4 proven findings, all low (C-1 was medium before Vercel's own page was read);
no way found to take over an account, to keep a session past a removal, to cross the app and the
portal, or to get a removed person's access back by a restore. Two of the three suspicions of the
first part are dropped with their reason, the third is proven and is now C-4.

How deep each verdict goes is said in its row: "read" means the code on main was read in full for
the question of the line; "partly" means only the named part was read; "Suite" names the existing
test file that covers the line; section 6 says for each whether it ran and with what result (13 of
them were still waiting for the shared lock when the review ended and are named there). Plan reviews were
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
| T05S10 staff passkeys, `signin.authenticatorRemove` | stands (partly: the handler of the removal was not read) | `packages/server-admin/src/auth/router.ts`, `session.ts` in full; the staff contract's permissions dumped (`signin.authenticatorRemove` needs `tenants.write`). Suite: `server-admin/test/auth/passkey.test.ts`, `support/authenticator-remove.test.ts` |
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
| T20AS14 portal suite and K1 coverage | not read | Suite only: `isolation/portal.test.ts` |
| T20AS15 end-to-end sign-in and session | stands (read); C-3 is new | as above |
| T20A merge of main (5); T20E merges M1, M3 | not read (contract text) | |
| T20ES01 migration 2002, six domain functions | stands (partly) | grants from the catalog (`portal_domain_*`: client and admin, never dispatch); bodies not read. Suite: `isolation/portal-domains.test.ts` |
| T20ES02 custom-host resolution, host-bound session read | stands (read) | `portal/host.ts`, `portal/session.ts`. Suite: `portal/custom-host.test.ts` |
| T20ES03a, T20ES03b procedures and job | stands (partly) | `packages/server/src/custom-domains.ts` 1-20 and 150-170 (the sessions made on a name end with the name, in a change of their own), `procedures/portal-domains.ts` head (feature `portal.domains`, grant `customize`) |
| T20ES04 track review, migration 2003 | stands (partly) | `packages/db/migrations/platform/2003_portal_domains_provision_lock.sql` in full: `provision_tenant` takes the hostname lock of the domain requests and refuses a hostname a portal holds, so one hostname is a workspace or a portal, never both; migration 2004 not read |
| plan reviews | skipped | |

### TRST1 (restore of one tenant)

| Step | Verdict | What was read |
|---|---|---|
| TRST1S01 owner functions | stands (read) | `packages/db/migrations/tenant/3810_restore_stage.sql`: `restore_stage_put` (table from the catalog, never a log table or `staff_access`, every column checked, every row must carry the tenant id), `restore_stage_clear`, the argument checks of `restore_swap`; executable by the admin role only (catalog). Suite: `isolation/tenant-restore.test.ts` |
| TRST1S03, TRST1S04, TRST1S05a, TRST1S10, merge and merge-fix reviews | not read (snapshot sources, Neon, K1 cases: isolation of the engine) | |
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
| T11FS14a lock order of the archive drop; T11FS02 build attempts | not read | |
| T11DS04, T11DS04b permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: `fleet.health`, `fleet.overview`, `alerts.list`, `isolation.checks` need `fleet.read`; `alerts.acknowledge`, `isolation.run` `alerts.manage`. Suite: `server-admin/test/fleet/permissions.test.ts` |
| T11DS02 health pass, T11DS03b hourly isolation check | stands (partly) | heads of `fleet/health.ts` and `fleet/isolation.ts`: read-only tenant reads in their own transactions, nothing written to a tenant database, an unreadable database stored as a code. Suite: `server-admin/test/fleet/health.test.ts`, `fleet/isolation.test.ts` |
| T11DS05 K1 cases | not read | |
| T11ES04 permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: `rollouts.*` need `upgrades.run`, `changeSets.*` `templates.read`/`templates.write`. Suite: `server-admin/test/rollouts/permissions.test.ts`, `rollouts/procedures.test.ts` |
| T11ES05 rollout and change-set isolation cases | not read | Suite only: `isolation/rollouts.test.ts` |
| T11E closing test repair (`signin-social.test.ts`) | stands (suite) | the test file passes as it is on main (section 6); its repair was not compared with the earlier version |
| T11AS01 schema, flag, dated tables | stands (partly) | catalog of the test database: all 73 parts in schema `tenant_time` have row security on and forced, the client role has no right on any of them and no usage of the schema; `tenant.audit_log_v2` and `tenant.outbox_v2` have row security forced and one policy each, the client role cannot update or delete an audit row |
| T11AS02 owner function with security off inside it | stands (partly) | `packages/db/migrations/tenant/1123_dated_parts.sql` in full: the only function it adds reads the catalog (part names, bounds, row estimates), holds no tenant row and is for the admin role only; parts are made and dropped by the owner from TypeScript, which was not read |
| T11AS03, S04, S05, S07, the two merges of main, the three build attempts | not read | Suite only: `isolation/logs.test.ts` |
| plan reviews | skipped | |

### T09B, T09D, T09F

| Step | Verdict | What was read |
|---|---|---|
| T09BS02 keep rule of views, `views.core` | stands (partly) | `packages/config/src/resolve.ts` 620-655 and 1072-1076: a view is given only with the feature, a held role, a type kept for the user and no hidden field anywhere in it; the `draftApply` rule was not read. Suite: `packages/config/test/views-resolve.test.ts` |
| T09BS04 every path of a view, the expansion | not read | |
| T09D plan review | skipped (the track has no other owed line) | |
| T09FS01 what a user is given of a data source | stands (partly) | `packages/config/src/resolve.ts` 657-690 (`dataSourceKept`, `previewsDraftSources`: connection, operation and input never reach the browser) |
| T09FS03 `dataSources.rows` | stands (partly) | `procedures/data-sources.ts` 1-60: the member's right is judged again on every call before anything is answered from memory; every refusal about who may see it is the same `NOT_FOUND` |
| T09FS08 firing as its owner | stands (partly) | `packages/server/src/import-schedules/fire.ts` (grep): the firing takes the owner's rights as they are now. Suite: `import-schedules/owner.test.ts` |
| T09FS06, T09FS09, first merge | not read | |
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
- SCIM (`scim/users.ts`, `scim/tokens.ts` head): an account's address is never changed by the
  directory. The token that outlives its maker is the known F-T12E-1.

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

## 3. Suspicions of the first part: what became of them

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

No suspicion is left open.

## 4. What was not looked at

- The library's own plugins (two-factor, passkey), the bodies of the `auth_*` and `signin_*`
  database functions but `auth_session_insert`, `signin-policy.ts` in full.
- Single sign-on of a company (`packages/server/src/sso`: SAML, OIDC, the link code) beyond the
  membership file; SCIM beyond the user mapping and the token head.
- `connectors/oauth/store.ts` after line 420 and the refresh job after line 95.
- Portal K1 coverage (T20AS14), migration 2004, the merged contract texts of T20A and T20E.
- The restore engine's snapshot sources, Neon, stage paging, counts and K1 cases (TRST1S03, S04,
  S05a, S10, the two merge reviews); `restore_swap` after its argument checks.
- T11FS14a, T11DS05, T11ES05; T11AS03, S04, S05, S07 and its merges; T09BS04; T09FS06, S09 and its
  merge. Handlers of the staff procedures (only their permissions and the gate were read).
- Incoming hooks of workflows, inbox and schedules, the Stripe webhook, the signing of outgoing
  webhooks.
- No browser suite was run and `pnpm verify` was not run (shared machine, by the brief).

## 5. Counts

- Owed lines of the twelve tracks: 98.
  - Stands: 56, of which 19 were read in full for the question of the line and 37 partly (the row
    says which part).
  - With a finding: 4 lines (T05S04, T05S07a, T20AS08, TRST1S12).
  - Not read: 27 (all listed in section 4 or in their row).
  - Plan reviews, skipped by order: 11.
- Proven findings: 4, all low (C-1 latent on the documented hosting, C-2, C-3, C-4).
- Suspicions of the first part: 3, of which 1 proven (C-4) and 2 dropped with their reason; none
  left open.
- Runs: 43 existing test files passed and none failed (section 6); 13 more were queued and not run;
  5 throw-away test files, 1 production-mode script, 2 catalog queries.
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
