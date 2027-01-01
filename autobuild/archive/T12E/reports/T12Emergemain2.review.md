# Independent review of track T12E on the merged tree (T12Emergemain2)

Reviewed: `git diff b97228fce HEAD -- packages apps tools docs/contracts` (the whole track) and the merge
commit `f186e9d70` (parents `ba4a39312`, `b97228fce`). I did not see the work before. Two defects were
proven by a test and repaired in the working tree; nothing is committed.

## Result in short

| # | Finding | Severity | State |
| --- | --- | --- | --- |
| F1 | OpenID Connect mix-up: a member who manages members signs in as any person known at another OIDC connection of the workspace | high | repaired, test added |
| F2 | A lesser admin's own directory token strips and removes a greater admin (builder's gap 2) | high for the permission rule (no rights gained) | repaired, test added |
| F3 | A directory token outlives its maker's roles and membership | medium | open |
| F4 | Org units and user groups of the map are not judged (builder's gap 1) | medium | stays, with finding T12D-F4 |
| F5 | The directory and a map do not ask `last_admin` (builder's gap 3) | medium (lock-out, no leak) | stays |
| F6 | A deactivation that races a sign-on can leave a session row of somebody who is no member | low | open |
| F7 | A link to the start of a connection signs the browser in as whoever that provider names | low | stays, written as a residual risk |
| F8 | Default roles of a connection are not judged again when a person joins by them | low | stays |

## F1. OpenID Connect mix-up (high, repaired)

Scenario, shown end to end by a test before the repair. All connections of a workspace shared one
redirect address, `/api/sso/oidc/callback`.

1. A member with `manageMembers` and nothing else saves an active OIDC connection whose provider is
   their own (allowed: no default roles).
2. In their own browser they begin a sign-in at the honest connection and stop. They keep the `nonce`
   and `code_challenge` of the address they were sent to.
3. They send a person a link to `/api/sso/start?connection=<their connection>`. Their provider's page
   sends that browser on to the honest provider as the honest client, with their own nonce and
   challenge and the state of the person's browser.
4. The honest provider signs the person in and sends the browser back with a code. The browser's
   cookie names the attacker's connection, so the product posted the code to the attacker's token
   endpoint.
5. The attacker redeemed that code in the sign-in of step 2. Result before the repair: `302 /` with a
   session cookie of the person. Any member who follows the link is taken over inside the workspace,
   an admin included. No other workspace and no global account is reached.

The library's check of `iss` beside the code does not help: it only applies when the provider sends
one, and the stand-in, like most providers, sends none (the claim about most providers is from memory,
not checked against vendor documentation).

Repair (RFC 9700 section 4.4): every connection has a redirect address of its own,
`GET /api/sso/oidc/callback/<connection id>`. An answer that comes to another connection's address than
the browser's cookie names is refused (`sso_state_invalid`) before the connection is read or any
provider is asked. The address without an id answers 404. SAML keeps its one address: its answer goes
to the workspace only, never to a provider.

- `packages/server/src/sso/oidc.ts` (`oidcCallbackUrl`), `packages/server/src/routes/sso.ts`
  (`answered`, the route), `packages/server/src/sso/connections.ts` (`connectionView.callbackUrls`).
- New test `packages/server/test/sso/mix-up.test.ts`: fails on the old code (the code reached the
  attacker's token endpoint), passes now; it has a control that the spy sees what does reach it.
- Tests adapted to the new address, none loosened: each registers the connection's own address at
  the stand-in after saving it (`oidcCallbackOf`, `registerClient`, `noCallbackYet` in
  `packages/server/test/sso/support.ts`); `oidc-flow`, `harden`, `sso-takeover`, `integration`,
  `entry`, `connections`, `isolation/sso`, `network/harden`, `request-path/route-limiter`, and the
  live check, which now uses one fixed connection id.
- `docs/THREAT_MODEL.md` (a row), `docs/DECISIONS.md` (a line), and `docs/HUMAN_TODO.md` 9.T12E-3: the
  two redirect addresses of the live check were corrected. My brief names no line of that file; I
  changed it because the old text would have had the owner register an address that now answers 404.

Deviation: design 2.18 names the one address. The design is never edited by a step.

## F2. A lesser admin's directory token (builder's gap 2: not acceptable, repaired)

Proven by a probe before the repair: `members.remove` refused the lesser admin (422,
`exceeds_own_rights`); the same member then made a token (200), named the admin as a user of the
directory while the map gave a role (the admin's roles became `[]`), and deactivated them (no member
any more). Design 2.13 says "Removing counts too, so a lesser admin cannot strip a greater one", and
main enforces it in `members.*`. The threat-model row of this merge claimed it for the map only.

Repair: `signin.scimTokenCreate` also refuses (`exceeds_own_rights` at `roleIds.<id>`) while anybody
of the workspace holds a role the caller does not cover (`heldRoles` in
`packages/server/src/scim/mapping.ts`, asked in `packages/server/src/procedures/signin-sso.ts`). Every
held role is asked, not only those of people in a verified domain, because a domain can be verified
later. Tests in `packages/server/test/scim/delegation.test.ts`: one case replaced by three (the map
gives more; somebody holds more; allowed where nobody holds more). The old case expected a lesser
admin to get a token while an admin was a member; that expectation was the defect. Both new refusal
cases fail without the repair. `docs/ARCHITECTURE.md` (the row), `docs/THREAT_MODEL.md` (the residual
risk text of this track) and `docs/DECISIONS.md` follow.

## The other two gaps the builder left

- **Gap 1, org units and user groups of the map are not judged (F4): acceptable before the merge,
  medium.** A lesser admin reaches nothing through the map that `org.membershipSet` and
  `org.groupMembersSet` do not already give them by hand on main (finding T12D-F4, open, "must be
  closed before `org.units` enters a plan"). The repair of T12D-F4 must cover `signin.directoryMapSet`
  for the kinds `org_unit` and `user_group`, and must be in before `signin.scim` enters a plan too.
- **Gap 3, the directory can take the last member who manages members (F5): acceptable before the
  merge, medium.** It is a lock-out of the tenant's own administration, not a leak, and with F2
  repaired only a token made by somebody who covered every held role can cause it. Refusing a
  deactivation would break the deprovisioning bound of Q12.61, which matters more. Not checked by me:
  that staff can give the role back, as the threat model says. Proposed for a later step: refuse a
  role recomputation (not a deactivation) that leaves no member with `manageMembers`, and say in the
  runbook how a tenant gets an admin back.

## Open findings

- **F3 (medium), `packages/server/src/scim/tokens.ts`.** The coverage of F2 is asked when the token is
  made. A member who is demoted or removed afterwards still knows the token, and it works from any
  network. With it they can remove members, and, if they hold a mailbox in a verified domain, create
  a user in a mapped group and sign in as that user. Proposed repair, as main does for invitations:
  when a member loses a role or is removed, revoke the tokens they made that they no longer cover.
  Until then the token list names who made each token. Must be closed before `signin.scim` enters a
  plan.
- **F6 (low), `packages/server/src/auth/handoff.ts` `createSsoSession`.** A deactivation between the
  membership check of a sign-on and its session leaves a session row. It opens nothing: the request
  path asks membership on every request. It would count again if the person is re-added while it
  lasts. Proposed repair: ask `isMember` again in the `confirm` step, after the row exists.
- **F7 (low).** The start is a plain `GET`. Written into `docs/THREAT_MODEL.md` as a residual risk.
- **F8 (low), `packages/server/src/sso/membership.ts`.** Who saved the default roles was asked then,
  not when somebody joins by them; an invitation is asked again at acceptance.

## What I looked hardest at, and found sound

- **Identity linking.** A known identity is found by connection and subject only. A new subject for an
  existing person, or for whom the directory names by the address, gets a session only after the
  mailed code, which always goes to the address of that person's account (`directoryPerson`), also
  after a SCIM rename in either direction. The code is hashed with its link id, counted by the
  statement that reads it, and never moves an existing identity. Two confirmations at once give one
  session.
- **Session scope.** `createSsoSession` is called from one place, behind `signingIn`. The session hook
  refuses `sso` without a tenant and host or with a hand-off; `handoffRefusal` refuses it; the
  authenticator routes refuse it; no procedure changes a global person.
- **Network allow-list.** The callback, the ACS and the confirmation ask `networkRefuses` before
  anything is read, with the same features as the hand-off route. The entries not asked make no
  session of a member.
- **SAML.** Claims, NameID, recipient, `InResponseTo` and validity are read from the assertion the
  library verified; replay is the primary key in the transaction of the sign-in. I timed five shapes
  of unsigned answers under the limits (4,000 tags, 256 KB): at most about 200 ms each. I did not read
  the library's source.
- **Outgoing calls.** Only OIDC makes them, all through the gate, to the issuer's host and the hosts
  its discovery document names. The stored client secret does not follow an issuer to another host.
- **Secrets.** No token, client secret or link code in an audit row, event, answer or log line that I
  read. `pnpm audit --prod` names no advisory for `openid-client`, `@node-saml/node-saml`,
  `xml-crypto` or their XML dependencies.
- **Data.** Migration 1210 only creates tables and adds two columns with defaults; every table starts
  with `tenant_id`, is protected and is `keep` in the restore manifest. No statement I read joins
  platform and tenant schemas. Writes I read go through `commitChange`.
- **`signingIn`, `ofTheDatabase`, `afterAcceptInvitation`, `remove`.** As the merge report describes.
  In `remove`, an invitation of the person is cancelled before the library can still refuse the
  removal (the owner); it is an unused invitation of somebody who is a member, so nothing is lost.

## B. The merge of main (`f186e9d70`)

No rule of either side is lost or doubled in what I read: `--remerge-diff` of
`packages/server/src/app.ts`, `auth/{index,instance,members,signin-hooks,signin-policy}.ts`,
`middleware/common.ts`, `procedures/{index,members,signin}.ts`, `routes/handoff.ts`,
`scim/provision.ts`, `sso/membership.ts`. In the session hook main's order holds (features, policy,
network list), then `mustUseSso`, then the accepted method. Migration 1206 replaces
`signin_sessions_apply_policy` and `signin_sessions_end_weak`: only `0501` and `1206` define them, so
no migration of main is overwritten. Not looked at: how the merge resolved the shared documents, the
test files, `tools/checks/pins.mjs`, `jobs/index.ts` and the files git merged by itself (I saw those
only in the diff against main).

## Frozen files changed

- `/home/user/System_infra/docs/contracts/tenancy.md`: correct. §1.3 names the two new functions and
  migration `1206`; §6.1, §6.5, §6.6 and the new §6.8 say what the code does (`createSsoSession`,
  `mustUseSso`, `sso` as a second factor, never handed over, ended by `sso.connection.disabled`). The
  file's hash is the one of `tools/contract-frozen.json` and of its record line in
  `docs/DECISIONS.md`. My repairs do not touch a clause: the contract names no callback address.
- `/home/user/System_infra/packages/db/test/contract/client-role.allow.json`: correct. Two lines,
  `EXECUTE` on `platform_api.signin_sessions_end_method` and `signin_sessions_sso_required`, as
  migration 1206 grants them. Hash and merge line match.

I changed no frozen file.

## What I read, so nobody takes this for more than it is

- **Read in full:** `packages/server/src/routes/{sso,scim}.ts`; `sso/{state,protocol,refusal,replay,
  identity,membership,oidc,saml,fetch,connections,features,secrets,domains}.ts`;
  `scim/{tokens,provision,users,mapping}.ts`; `procedures/signin-sso.ts`;
  `jobs/sso-domains-recheck.ts`; `network-policy.ts`; migrations `platform/1206` and `tenant/1210`;
  `packages/server/test/scim/delegation.test.ts`.
- **Read as the diff against main, not the whole file:** `auth/{handoff,index,instance,left-roles,
  members,router,signin-apply,signin-hooks,signin-methods,signin-policy,signin-session,
  signin-step}.ts`; `procedures/{signin,members,org,tenants}.ts`; `cron.ts`; `app.ts`;
  `delegation.ts`; `middleware/{common,route-limiter}.ts`; `routes/{handoff,oauth-callback,
  signin}.ts`; `packages/db/src/{contract,platform-api,tenant-tables}.ts`; both frozen files;
  `packages/config/src/features.ts`; the contract files of `packages/api-contract`.
- **Skimmed:** `scim/groups.ts` (its statements and structure); `packages/db/src/schema/tenant.ts`
  (two tables); `packages/server/test/sso/{entry,oidc-flow}.test.ts` and the test support files; the
  names of the cases of `session`, `harden`, `sso-takeover` and `identity`.
- **Not read:** `scim/{discovery,errors,filter,list,patch}.ts`; the two email templates;
  the diffs of `adapters/email.ts` and `connectors/secret-box.ts`; `tools/idp-mock/**` except the
  lines that check a redirect address; `packages/db/test/**`; the bodies of most test files
  (`saml-flow`, `policy`, `domains`, `connections`, the SCIM protocol, deprovision, groups, mapping,
  harden and tokens suites, `isolation/sso`, `isolation-jobs/sso`); `apps/client/server` beyond its
  four added lines. Races between parallel SCIM requests were judged from `provision.ts` and
  `users.ts`, not probed.

## Commands run

- `pnpm vitest run packages/server/test/{sso,scim,network,auth}
  packages/server/test/isolation/sso.test.ts packages/server/test/request-path/route-limiter.test.ts
  packages/server/test/procedures/{members,signin}.test.ts packages/api-contract`: 74 files, 1,174
  tests passed, on the final code.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok on the final tree.
- Not run, as the brief says: the full `pnpm verify`, `test:e2e`, the KPI suites. Also not run:
  `pnpm test:live sso` (no accounts) and the `.slow` tests.

## Plan changes needed

- T12ES18: add `packages/server/test/sso/mix-up.test.ts` to the takeover suite (KS5) or to a suite of
  its own.
- T12ES19: `docs/HOWTO.md` "Connect a company identity provider": the redirect address belongs to one
  connection; save it as a draft, register the address it shows at the vendor, then switch it on.
  "Give a tenant a SCIM token": only a member who covers every role that is held can make one; revoke
  the tokens of an admin who leaves (F3). `docs/ARCHITECTURE.md` section 11: the per-connection
  address. The design (2.18, never edited) still names the one address.
- UI_DEFERRED (T12E, `company-sign-on`): an OIDC connection shows its redirect addresses only once it
  is saved, so the screen saves a draft first; `signin.scimTokenCreate` can answer
  `exceeds_own_rights` at `roleIds.<role id>` for a role somebody holds, not only one the map gives.

Verdict: ready to merge
