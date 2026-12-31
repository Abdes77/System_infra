# Chain F repairs 17: portal sign-in lock-out, saved sign-in rules, sign-on suspicion

Repair branch (no spec, no claim). Base: chain F's bundle 1 (5db49481b) with main 0f415bde3 merged in.

## C-3 and T20C-F13

- Red first: `packages/server/test/portal/signin-lockout.test.ts`, 14 of 15 red before the repair (the
  15th holds a limit of the new procedure and could only pass), 15 green after it, run twice.
- Repair: the start counts by network in the count it had; `portalUsers.resetSignIn`; a write held up
  by the tenant's locks is answered as a refusal of the database's cap.
- `packages/server/test/portal`, `procedures/portal-users`, `isolation/portal`: green.
- Open and written down: two networks still use up one person's codes until a member resets them.

## J-3

- Red first, then green: `procedures/signin-loosen.test.ts` (all red: no way to read or loosen a kept
  policy without the key), `network/procedures.test.ts` (4 red: a kept list could be edited without the
  key, not emptied by support or in a read-only workspace), `sso/saved-rule.test.ts` (7 of 9 red: a rule
  that relies on company sign-on lost its connection with the key).
- What changed: a saved policy and a saved network list hold whatever the keys say, and nothing is read as
  less than it says; `signin.policyLoosen` is new; a support session may empty a list or loosen a policy
  with a reason; the command `pnpm signin:rules` and the staff alert `signin_rule_unmet`. No migration.
- Tests that stated the old behaviour changed: `auth/signin-policy`, `auth/signin-policy-sso`,
  `auth/signin-handoff`, `sso/policy`, `sso/session`, `sso/entry`, `sso/connections`, `network/check`
  (check 8, 9), `network/sessions` (1, 9), `network/procedures` (1, save 5), `network/harden` (8),
  `api-keys/network`, `procedures/signin`.
- Contract: `docs/contracts/tenancy.md` §6.2, §6.5, §6.9.
- Changed before the review: readiness had a code for a rule that cannot be met and answered 503 for one
  workspace's setting. The code, its look in every process and their tests are gone (the cases of the pure
  function are in `auth/unmet-rules.test.ts`); the readiness tests are again as before J-3. In its place:
  `pnpm signin:rules` exits 1 for such a rule, and staff get the alert `signin_rule_unmet`, whose rule asks
  the client which methods it offers. Red first: the tests of the command's exit code, of the list, the
  number (15 rules, 9 of them the fleet's own) and the text of the rules, and `fleet/signin-rules.test.ts`.
- Before the release, read only: `pnpm signin:rules --methods <SIGNIN_METHODS of the deployment>` against
  each target. The counts: `policy-without-key`, `network-without-key` and `sso-without-key` are workspaces
  where a rule starts to hold again; `methods`, `second-factor` and `no-method` are those where people would
  be kept outside: agree with them first. Rules that start to hold again bind new sign-ins and, for the
  accepted methods, every request; the other sessions made meanwhile keep their old limits (at most 90 days)
  unless the policy is applied: `docs/RUNBOOK.md`, "Sessions made while a saved policy did not hold".
- After the review (`autobuild/reports/FR17.review.md`): `signin.policyLoosen` accepts the emailed code
  where company sign-on held by the rule alone leaves (a required second factor stays required); four tests for faults that no test had caught.
- Open: the screens (`autobuild/UI_DEFERRED.md`, J-3). Readiness says nothing
  of a production deployment that can send no mail (`RESEND_API_KEY` missing), where the emailed code
  reaches nobody: older than J-3 and not changed here. The alert's call to a hosted client was not tried.

## Whose account an OpenID Connect sign-on proves (severity high)

Area: `packages/server/src/sso/`. Rule: a sign-on makes a person only for an address the provider's
answer proves (`docs/ARCHITECTURE.md`, "Identity rules and the link code").

- Red first: `packages/server/test/sso/oidc-company.test.ts`, 21 of 30 red before the repair. Green
  before and after, as they must stay: a Google account of a verified domain; at an issuer that says
  nothing a known person, an existing person and one the directory names; `email_verified` true or the
  text `true`; the statement; an Entra directory, an Okta organisation and a host in a verified domain.
  `connections.test.ts`: four of the five cases of the statement and `issuerKind` red, the case of the
  grant and the fresh sign-in green. `identity.test.ts`: the case that nobody is made was red, the one
  with the mailed code green. `issuer.test.ts` is a table of the new file.
- What changed: `sso/issuer.ts` is new; `emailProven` is a required claim of every protocol; two refusal
  codes, `sso_account_not_company` and `sso_email_unproven`; `oidc.companyOnly` and `oidc.issuerKind` in
  `signin.ssoList` and `signin.ssoSave`, issue `oidc_issuer_shared`; tenant migration
  `1221_sso_company_only.sql` (one column, off by default). No frozen contract changed.
- Existing tests changed: the stand-in's default people say `emailVerified: true` (`oidc-flow`,
  `sso-takeover`, `entry`, `harden`, `integration`, `mix-up`, `saved-rule`, `isolation/sso`);
  `oidc-flow`, "claims are taken under the names of the connection", uses the statement, and its refusal
  of an address the provider calls unverified expects the new code; `identity` gives `emailProven`;
  `connections` has the two new fields of the view; `live/sso.live` the new member of the type.
- Before the release, read only, on every tenant database, with a role that row security does not bind
  (the first answer must be `f`, else the counts are empty and say nothing):

  ```sql
  begin read only;
  select row_security_active('tenant.sso_connections') as rows_hidden; -- must be f, else the counts are empty
  select case
           when c.oidc_issuer ~* '^https://accounts\.google\.com\.?/?$' then 'google'
           when c.oidc_issuer ~* '9188040d-6c67-4c5b-b112-36a304b66dad|login\.microsoftonline\.com/consumers(/|$)'
             then 'personal microsoft'
           when c.oidc_issuer ~* '^https://(login\.microsoftonline\.com/[0-9a-f-]{36}/v2\.0/?$|[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com(/|$))'
             then 'company by its address'
           else 'other'
         end as issuer,
         count(*) as active_connections,
         count(distinct c.tenant_id) as workspaces,
         count(distinct c.tenant_id) filter (where p.sso_required) as sso_required,
         count(distinct c.tenant_id) filter (where p.sso_required and p.break_glass_user_id is null)
           as required_without_break_glass
    from tenant.sso_connections c
    left join tenant.signin_policy p on p.tenant_id = c.tenant_id
   where c.protocol = 'oidc' and c.status = 'active'
   group by 1 order by 1;
  rollback;
  ```

  `google`: accounts outside a Google organisation of a verified domain stop at once. `personal
  microsoft`: the whole connection stops. `other`: new colleagues are refused unless the provider sends
  `email_verified: true`, its host is in a verified domain or the statement is made. A workspace under
  `required_without_break_glass` with one of the first two has only the help of staff
  (`signin.policyLoosen` in a support session): write to it before the release.
- The release ends no open session: they run to their limits. Saving a Google connection `disabled` ends
  those made through single sign-on. People made before by a Google account without an organisation keep
  their account and membership; an administrator removes them.
- Open: the screens (`autobuild/UI_DEFERRED.md`); no real provider was tried:
  whether Okta sends `email_verified` in the ID token, and which domain Google names in `hd` for a
  secondary one (`docs/HUMAN_TODO.md`, 9.T12E-3); the list of shared issuers holds only Google, personal
  Microsoft accounts, Apple and GitLab.com; the other clouds of Microsoft count as `unknown`.
