# Review C of main: sign-in, sessions, keys, portal, connector sign-in, restore and staff access

Reviewer: an independent Claude session (Fable 5.2) that did not see the work being made.
Code read: main at `b069e2035` (the files of this area did not change up to `984d47cce`).
Date: 24 December 2026. No product file, test or git state was changed; the proofs are throw-away
tests kept in `/tmp/claude-0/s/418002599696/scratchpad/review-c/`, each run once through the
shared database lock and removed from the repository afterwards.

Result in one line: 3 proven findings (1 medium, 2 low), no way found to take over an account, to
keep a session past a removal, to cross the app and the portal, or to get access back by a restore.

How deep each verdict goes is said in its row: "read" means the code on main was read in full for
the question of the line; "partly" means only the named part was read; "not read" lines are listed
again in section 4 and carry no verdict.

## 1. Verdict per owed line

### T05 (sign-in methods)

| Step | Verdict | What was read |
|---|---|---|
| T05S02 sign-in tables and definer functions | stands (partly) | execute rights of the hand-off, OAuth-state and portal-domain functions read from the catalog of the test database (`platform_api.handoff_*`, `signin_handoff_*`, `oauth_state_*`: definer, fixed `search_path`, client and admin only, never dispatch); the `auth_*`/`signin_*` function bodies were not read |
| T05S03a `effectivePolicy`, `deployedMethods` | stands (partly) | `packages/server/src/auth/index.ts` 75-260 (`getSession`, `signinSwitchedOff`); `signin-policy.ts` not read in full |
| T05S03b allow-list and router | stands (read) | `packages/server/src/auth/router.ts`, `allow-list.ts` in full: change-email, link-social, update-user, delete-user, sign-up and the password routes without a code answer 404 before the library |
| T05S04 session rule | **finding C-1** for the limits; the rest stands (read) | `auth/signin-hooks.ts` 140-560, `middleware/session.ts`, `middleware/rpc.ts` in full: host tenant and membership are checked on every request, no request input reaches the session columns |
| T05S05 hand-off | stands (read) | `routes/handoff.ts` in full, `auth/handoff.ts` 270-295, `procedures/tenants.ts` (hand-off bound to the session's user), `safeNext`/`localPath`. Login CSRF is the known F-06 |
| T05S06 tenant policy | stands (partly) | `procedures/signin.ts` 330-410 (support sessions refused, step-up); the race handling was not re-derived |
| T05S07a password sign-in | **finding C-1** (limits) and **finding C-2** (code limit); the rest stands (read) | `auth/rate-limit.ts` in full, `auth/instance.ts` 520-870 |
| T05S08a, T05S08b authenticator, enrolment-only sessions | stands (partly) | the session hook's R-A and R-B branches and `getSession`'s second layer; the library's two-factor plugin was not read |
| T05S09 passkeys | not read | |
| T05S10 staff passkeys, `signin.authenticatorRemove` | stands (partly: the handler of the removal was not read) | `packages/server-admin/src/auth/router.ts`, `session.ts` in full; the staff contract's permissions dumped (`signin.authenticatorRemove` needs `tenants.write`) |
| T05S11 account and devices | not read | |
| T05S13 Google and Microsoft | stands (read) | `auth/signin-providers.ts` 40-150, `auth/signin-hooks.ts` 596-650, `auth/instance.ts` 550-562: linking only when the provider and the local address are both verified, never a different address, never to a person with an authenticator; Microsoft token checked for signature, audience and issuer of its own `tid`; the plain `email` claim is not trusted |
| T05S14a, T05S14b threat-model pass and repairs | stands (partly: the rows were compared with the code read above only), with C-1 and C-2 as new rows | `docs/THREAT_MODEL.md` 318-407 against the code above |
| plan review | not judged (a plan, not code) | |

### TOAU (connector sign-in)

| Step | Verdict | What was read |
|---|---|---|
| TOAUS01 `integration_oauth`, `oauth_state_put/peek/take` | stands (partly) | grants from the catalog; `connectors/oauth/state.ts` in full; the SQL bodies not read |
| TOAUS02 flow code | stands (read) | `connectors/oauth/pkce.ts`, `redirect.ts`, `start.ts` in full |
| TOAUS03 token store | not read | |
| TOAUS04 `connections.oauth.start`, `.status` | stands (read) | `start.ts`: grant `config.edit.workflows`, state of 32 random bytes stored hashed, verifier, user and host sealed |
| TOAUS05 callback and finish | stands (read) | `routes/oauth-callback.ts`, `connectors/oauth/callback.ts` in full: two hops, the state is taken once on the tenant host and only by the session of the user who started; redirect targets are fixed |
| TOAUS06 refresh | stands (partly) | `connectors/oauth/refresh.ts` 1-120 (lease, no token in answers or logs); the rest not read |
| TOAUS07 schedule, TOAUS08 revoke on remove | not read | |
| TOAUS10 whole track | stands (partly) for state, PKCE, redirect and user binding; token handling and refresh races not judged | as above. The points of board orders 229 and 230 are known and not repeated |
| closing S1/S2 fix (refresh lease, `connectors.core`) | not read | |
| plan review | not judged | |

### T20A and T20E (portal)

| Step | Verdict | What was read |
|---|---|---|
| T20AS02 host mapping | stands (read) | `portal/host.ts` in full |
| T20AS08 code start | **finding C-3**; the rest stands (read) | `portal/signin.ts` in full: equal answers, 800 ms floor, hash of `<challengeId>:<code>` |
| T20AS09 verify and sessions | stands (read) | `portal/signin.ts` 286-430, `portal/session.ts` in full: counted tries, one use, lock order, host-bound session |
| T20AS10 session access and containment | stands (read) | `portal/app.ts`, `portal/session.ts`: the portal app loads nothing of the sign-in library; cookie `erp_portal` and table `tenant.portal_sessions` are its own, so neither session is accepted by the other app |
| T20AS11 settings procedures | not read | |
| T20AS12 user procedures | stands (partly) | `procedures/portal-users.ts` 74-90 and 440-530: a disabled or re-addressed user loses sessions and open codes in the same transaction |
| T20AS15 end-to-end sign-in and session | stands (read); C-3 is new | as above |
| T20AS14 portal suite and K1 coverage | not read | |
| T20A merge of main (5); T20E merges M1, M3 | not read (contract text) | |
| T20ES01 migration 2002, six domain functions | stands (partly) | grants from the catalog (`portal_domain_*`: client and admin, never dispatch); bodies not read |
| T20ES02 custom-host resolution, host-bound session read | stands (read) | `portal/host.ts`, `portal/session.ts` |
| T20ES03a, T20ES03b, T20ES04 | not read | |
| plan reviews | not judged | |

### TRST1 (restore of one tenant)

| Step | Verdict | What was read |
|---|---|---|
| TRST1S01 owner functions | stands (partly) | grants from the catalog: `restore_stage_put`, `restore_stage_clear`, `restore_swap` are executable by the admin role only, not the client or dispatch role; bodies not read |
| TRST1S03, TRST1S04, TRST1S05a, TRST1S06, TRST1S10, merge and merge-fix reviews | not read (isolation of the engine; outside this area's question) | |
| TRST1S07 sign-in after a restore | stands (read and run) | `packages/server-admin/src/auth/tenant-restore.ts`, `restore/access.ts`, `packages/db/src/tenant-tables.ts`, `packages/server/src/auth/left-roles.ts` in full; `packages/server-admin/test/restore/auth.test.ts` run: 20 of 20 pass. Memberships are only narrowed, never added; invitations made after the point go; every session of the tenant ends. Role rows of a person removed since come back but are dead (no membership), and all three ways back in (invitation `auth/instance.ts:900`, SCIM `scim/mapping.ts:143`, single sign-on `sso/membership.ts:134`, re-adding `procedures/members.ts:272`) clear them first |
| TRST1S08 permissions of the procedures | stands (partly: permissions and gate, not the handlers) | staff contract dump: `tenantRestore.start/preview/cancel` need `tenants.restore`, which only `owner` holds (`packages/api-contract-admin/src/roles.ts`); `packages/server-admin/src/gate.ts` in full |
| TRST1S09 `pnpm tenant:restore` | not read | |
| TRST1S12 whole track | stands (partly) for sign-in and permissions; isolation not judged | The restore preview of order 452 is known and not repeated |

### T11F (deletion), T11D, T11E, T11A (staff side)

| Step | Verdict | What was read |
|---|---|---|
| T11FS05 deletion | stands (partly) | `packages/server-admin/src/auth/tenant-data.ts` in full, `lifecycle/delete.ts` head: subscriptions, invitations, members, sessions and the organization go; a user goes only when they belong to no other tenant |
| T11FS10 staff procedures | stands (partly: permissions and gate, not the handlers) | staff contract dump: `lifecycle.*` need `tenants.read`/`tenants.write`, archives `audit.read` |
| T11FS01, T11FS08, T11FS09, T11FS14a, T11FS02 | not read | grants of `purge_*` from the catalog only (admin role only) |
| T11DS04, T11DS04b permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: fleet and alert procedures need `fleet.read`/`alerts.manage` |
| T11DS02, T11DS03b, T11DS05 | not read | |
| T11ES04 permissions | stands (partly: permissions and gate, not the handlers) | staff contract dump: `rollouts.*` need `upgrades.run`, `changeSets.*` `templates.read`/`templates.write` |
| T11ES05, T11E closing test repair | not read | |
| T11A (all lines) | not read | outside sign-in; dated log tables |
| plan reviews | not judged | |

### T09B, T09D, T09F

| Step | Verdict | What was read |
|---|---|---|
| T09FS08 firing as its owner | stands (partly) | `packages/server/src/import-schedules/fire.ts` (grep): the firing takes the owner's rights as they are now, so a removed or demoted owner's schedule does not keep the old rights |
| T09FS01, T09FS03, T09FS06, T09FS09, first merge | not read | |
| T09B (all lines), T09D plan review | not read | views; not sign-in |

### Other parts of the brief with no owed line

- API keys (`packages/server/src/api-keys/access.ts`, `stage.ts`, `kind.ts`, `format.ts`, parts of
  `store.ts`): stands. A key names its tenant, is compared in constant time, is read on every
  request, and its rights are those of its role in the published configuration now, so a change of
  the role reaches the key at once. A key is not ended when its maker leaves; that is the written
  decision of `docs/design/part-09.md` 2.9 and is not reported.
- E-mail provider webhook (`routes/email-events.ts`, `adapters/email-provider.ts`): the signature is
  checked before anything is read and a missing secret refuses; stands.
- Support sessions (`routes/handoff.ts`, `packages/server-admin/src/procedures/support.ts`,
  `auth/user-store.ts` 141-165): one use, one hour, rights read fresh under the lock, a disabled
  staff member or a role that loses `support.signin` ends the tenant sessions and unused hand-offs.
  Stands. A support session is judged as its member (threat model TD-1), so staff signed in as an
  administrator can invite an address of their own; that is audited with both identities and is
  the written design, not a finding.
- SCIM (`scim/users.ts`, `scim/tokens.ts` head): an account's address is never changed by the
  directory. The token that outlives its maker is the known F-T12E-1.

## 2. Proven findings

### C-1 (medium): the sign-in limits per client are off for every request with more than one entry in `x-forwarded-for`

Where: `packages/server/src/auth/rate-limit.ts:54` and `:129` (`UNCOUNTED` holds `no-trusted-ip`,
which is answered "allowed" without a count); `packages/server/src/auth/instance.ts:616` and
`packages/server-admin/src/auth/instance.ts:204` (the library is told to read `x-forwarded-for`
but is given no trusted proxies); `packages/server/src/auth/signup-code.ts:229` (the count of
trials per network takes the leftmost entry, which the client writes).

Scenario: the sign-in library (better-auth 1.7.29, `getIPFromHeader`) uses the header only when it
has exactly one entry; with two or more it finds no address and keys the request
`no-trusted-ip|<path>`. The product's storage then never counts that key. So behind any proxy that
appends to the header (the set-up `docs/RUNBOOK.md` 450-465 supports with `TRUSTED_PROXY_HOPS` of 2
or more, a CDN in front of the host), or when the host passes a client-sent header on, none of the
library's limits apply: not the per-client limits on code requests, on `/sign-in/email-otp`, on
`/sign-in/email`, on the two-factor and passkey routes, on either instance. One client can then ask
codes for any number of addresses (mail abuse at the platform's cost and sender reputation) and try
passwords across any number of addresses. The trial count per network is evaded by changing the
leftmost entry. What still holds: 5 codes an hour per address, 3 tries per code, 10 password tries
an hour per address. On Vercel alone the header has one entry (still to be confirmed,
`docs/HUMAN_TODO.md` 12.T12F-1), so today this is a latent fault that a change of hosting switches on
silently. `packages/server/src/middleware/client-ip.ts` already reads the right entry; the sign-in
library does not use it.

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

## 3. Suspicions that were not proven

- A restore brings back a role definition that was narrowed or deleted after the point, and API
  keys and portal users are kept (`TENANT_TABLES` kind `keep`), so a key or portal role that was
  cut down since may get its older, wider rights back. The start demands an access review
  (`access_review_required`), which may already cover it. Not run.
- The Microsoft account is keyed by the token's `oid` alone, not `tid` and `oid`
  (`auth/signin-providers.ts:94`). The ids are issued by Microsoft and not chosen by a caller, so no
  attack is known; pairing them would cost nothing. Not run.
- `GET /api/signin/options?workspace=` names the id and name of any active workspace to anybody.
  Read as intended (the sign-in page needs it); no record of the decision was found.

## 4. What was not looked at

- Passkeys (T05S09), account and devices (T05S11), the library's two-factor plugin internals, the
  bodies of the `auth_*` and `signin_*` database functions, `signin-policy.ts` in full.
- Single sign-on of a company (`packages/server/src/sso`: SAML, OIDC, the link code) beyond the
  membership file; SCIM beyond the user mapping and the token head.
- OAuth token store, the refresh beyond its first 120 lines, the refresh schedule, revoke on remove
  (TOAUS03, 06, 07, 08).
- Portal settings procedures, portal domain procedures and their job, migrations 2002 to 2004
  (T20AS11, T20ES03a, T20ES03b, T20ES04) and the merged contract texts.
- The restore engine: stage, swap, snapshot sources, Neon, counts, `pnpm tenant:restore`
  (TRST1S01 bodies, S03, S04, S05a, S06, S09, S10, merge reviews).
- Deletion batches, export and archives (T11FS01, 08, 09, 14a); all of T11A; T11DS02, 03b, 05;
  T11ES05; all of T09B and T09D; T09F except the firing's rights.
- Incoming hooks of workflows, inbox and schedules, the Stripe webhook, the signing of outgoing
  webhooks; the handlers of the override procedures (only their permissions were read).
- No browser suite was run and `pnpm verify` was not run (shared machine, by the brief).

## 5. Counts

- Owed lines of the twelve tracks: 98. Judged "stands": 34 (12 read in full for the question of
  the line, 22 partly). With a finding: 3 lines (T05S04, T05S07a, T20AS08). Not read or not judged:
  61 (of them 11 plan reviews and all 12 lines of T11A).
- Proven findings: 3 (C-1 medium, C-2 low, C-3 low). Unproven suspicions: 3.
- Runs: 1 existing suite (20 of 20 pass), 4 throw-away test files, 1 production-mode script, 1
  catalog query.
