# Spec of track T12E: company sign-on and directory provisioning

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: company single sign-on (OIDC and SAML)
and automatic user provisioning (SCIM), on higher plans. The design is
`docs/design/part-12.md`, sections 2.16 to 2.22, 3.1 (`1204`), 3.2 (`1210`), 4.1, 4.3 to 4.5,
5, 6 (rows T12E), 8 and 9.1. Step ids `T12ES01` to `T12ES19`. Migrations `platform/1204`,
`tenant/1210`; no online step. Branch `claude/final-build-t12e`.

Words: a *connection* is one company identity provider set up by a tenant; a *subject* is the
provider's permanent id of a person; a *verified domain* is an email domain the tenant proved
by a DNS TXT record.

## Where the track starts

Merged before it: T00, T01A (function adapter `auth_<table>_<verb>`, `auth.session.host`,
`tenantDomain()`, the DNS adapter of custom domains), T05 (`effectivePolicy`,
`SIGNIN_FIRST_FACTORS`, `satisfies`, `assertFreshSignIn`, the session creation with carried
methods used by the hand-off redeem, `signin_sessions_end_in_tenant`,
`signin_sessions_apply_policy`, `tenant.signin_policy`, `tools/idp-mock`), T12B (org units,
groups and their store). The planner compares design section 10 with the code first.

## Requirements

- **Q12.48 The libraries are proven first.** `openid-client` 6 and `@node-saml/node-saml` 5 in
  the catalog and `tools/checks/pins.mjs`, `xml-crypto` 6 as a development dependency of
  `tools/idp-mock`; all MIT, listed by `pnpm check:licences`. Facts S1 to S12 of design 9.1
  hold in `packages/server/test/sso/sso-library-facts.test.ts`; a failing fact is replaced by
  its fallback (another option of the same library, or our own check around it), named in the
  report and in `docs/research/company-sign-on.md`. The step checks the libraries'
  documentation where it can be reached; otherwise the stand-in proof stands and a line goes to
  `docs/HUMAN_TODO.md`.
- **Q12.49 The stand-in.** `tools/idp-mock` gains: OIDC clients per connection, a SAML identity
  provider at `/saml/sso` that signs responses with a test key (and can be told to send an
  unsigned, wrapped, expired, wrong-audience, wrong-recipient or replayed response), and
  `tools/idp-mock/directory.mjs`, a SCIM client replaying a directory file.
- **Q12.50 Data.** Migrations of design 3.1 (`1204`) and 3.2 (`1210`) exactly; every tenant table
  protected, with row factories; the new platform function in `client-role.allow.json` and
  tenancy §3 with record lines; `pnpm db:migrate` twice and the migration check pass.
- **Q12.51 Sealed secrets.** `sealTenantSecret` and `openTenantSecret`
  (`packages/server/src/secrets/box.ts`, design 3.2) with `TENANT_SECRET_KEY`; a sealed value of
  tenant A does not open as tenant B; without `TENANT_SECRET_KEY` (or with one that is not 32
  bytes of base64) sealing throws, so saving an OIDC connection answers `VALIDATION` with
  `secret_key_missing` and nothing is stored, and the client API logs one warning at start. If part 8
  already built a sealing helper, it is used and this requirement is met by its tests.
- **Q12.52 Verified domains.** `signin.domainAdd` returns the TXT record to create;
  `signin.domainCheck` checks it through the DNS adapter and sets `verified_at`; the daily
  schedule `sso.domains.recheck` removes `verified_at` after 7 days of failure and emails the
  admins. A domain is lower-case, has a dot, is not the platform's or the tenant domain, at most
  20 per tenant.
- **Q12.53 Connections.** `signin.ssoList`, `ssoSave`, `ssoRemove` (design 4.3) with the checks:
  OIDC issuer is `https`, discovery works when saving with status `active`; SAML SSO URL is
  `https`, at least one certificate that parses; `default_role_ids` name live roles;
  `claim_map` keys among `email`, `name`, `groups`. The client secret is sealed and never
  returned. Disabling a connection emits `sso.connection.disabled`, whose handler ends the
  tenant's SSO sessions (`signin_sessions_end_method`).
- **Q12.54 The flow.** Routes of design 4.3 on tenant hosts only (404 on the platform address and
  the admin host); state, nonce and PKCE in a 10-minute cookie bound to the host; the SAML
  request id kept for `InResponseTo`; every check of 5.4's T12E item; a replayed assertion
  refused through `tenant.sso_replay` (rows expire). `next` follows T05's rule for `next`.
- **Q12.55 Identity rules.** Design 2.17, all five: verified domains only; lookup by
  connection and subject; the link to an existing person only after the six-digit code
  (`/sso/confirm`, 10 minutes, 5 tries, code stored hashed); a new person created with
  `email_verified = true`; no change to a global person's name, email or credentials.
- **Q12.56 Membership and session.** Design 2.19 for membership (JIT with default roles and the
  seat limit; ignored while SCIM tokens are active; `sso_not_member` otherwise); the session is
  created by T05's session creation with `methods = ['sso']`, the host's tenant, and the policy's
  limits; never on the platform address; never handed over. Tenancy §6.1 and new §6.7 with
  record lines.
- **Q12.57 Policy.** `sso` in `SIGNIN_FIRST_FACTORS`; `effectivePolicy` offers it with the key and
  an active connection; `sso_required` and `break_glass_user_id` (design 2.20) in
  `signin.policySet` and `satisfies`; saving `sso_required` shows the count of sessions it would
  end (`p_dry_run`), then ends them.
- **Q12.58 The takeover matrix (KS5).** `packages/server/test/sso/sso-takeover.test.ts`, every row
  refused with no session issued: an assertion of tenant A posted to B; an IdP of A asserting an
  address of an unverified domain; an IdP of A asserting the address of B's admin (outside A's
  verified domains); a known subject with a changed email (still the same person, email not
  changed globally); an unsigned, wrapped, expired, wrong-audience, wrong-recipient, replayed or
  unsolicited (`InResponseTo` unknown) SAML response; an OIDC callback with a wrong state, nonce,
  audience or issuer; a link code of another subject; a sixth code attempt; an SSO session used
  on the platform address or another tenant's host.
- **Q12.59 SCIM tokens.** `signin.scimTokens`, `scimTokenCreate` (the token, 48 random bytes
  base64url, shown once; SHA-256 stored; at most two active), `scimTokenRevoke`; feature
  `signin.scim`; `last_used_at` updated at most once a minute.
- **Q12.60 The SCIM server.** `/scim/v2/*` (design 2.21) answering the resources, filters,
  paging and patch operations listed there with SCIM's JSON shapes, `ETag` from `version`, errors
  in SCIM's error shape (`400 invalidFilter`, `invalidValue`, `409 uniqueness`, `404`, `401`,
  `403` for the seat limit, `429`), body at most 1 MB, `application/scim+json`. Tested in
  `packages/server/test/scim/protocol.test.ts` against the requests Entra ID and Okta send
  (written from memory; the step checks their documentation where it can be reached).
- **Q12.61 Provisioning effects.** Creating a user adds the membership (with T12B's and the
  library's audit rows), linking an existing person without changing them; deactivation and
  delete remove the membership, roles, units and groups and end the person's sessions in that
  tenant within one request (a test reads `auth.session` right after); reactivation restores the
  membership; every change is a `commitChange` with `via: 'scim:<tokenId>'`.
- **Q12.62 Group mapping.** `signin.directoryGroups`, `directoryMapGet`, `directoryMapSet`;
  roles, units and groups of directory-managed members recomputed after each directory change
  and after a mapping change (design 2.22); `members.setRoles`, `org.membershipSet` and
  `org.groupMembersSet` refuse `directory_managed` for a kind the directory decides.
- **Q12.63 Isolation.** The cases of design 5.2 for T12E; every new table, procedure, route
  and the handler `on.sso.connection.disabled` and schedule `sso.domains.recheck` covered.
- **Q12.64 Screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `views/settings/company-sign-on.tsx` (design 4.5), the "Sign in with <name>"
  buttons on the tenant's sign-in page (only for active connections of the host's tenant),
  `views/sso-confirm.tsx`; text from the catalogs; `start`/`end`; accessibility scan;
  `e2e/sso.spec.ts` (OIDC and SAML sign-in against the stand-in, the confirm step, a directory
  replay that adds and removes a member).
- **Q12.65 Live check, skipped without accounts.** `packages/server/test/live/sso.test.ts`
  (`pnpm test:live sso`) signs in once through a real Entra ID and Okta developer tenant when
  their settings are present; the line of design 8 goes to `docs/HUMAN_TODO.md`.
- **Q12.66 Documents.** Added lines: `docs/ARCHITECTURE.md` section 11, `docs/HOWTO.md`
  ("Connect a company identity provider", "Give a tenant a SCIM token"), `docs/RUNBOOK.md`
  (`TENANT_SECRET_KEY`: never rotated without re-sealing; a locked-out tenant: disable the
  connection by override), `docs/THREAT_MODEL.md`, `docs/OPEN_QUESTIONS.md` (E1, the SSO and
  SCIM half answered with the facts), `docs/HUMAN_TODO.md`, `.env.example`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; ten more tenant tables, the new procedures, routes, handler and schedule covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 shell size | not worse | `pnpm kpi:k6` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| KS5 takeover matrix | 100 % of rows; 0 sessions issued in a refusal row | `pnpm test packages/server/test/sso/sso-takeover.test.ts` |
| Deprovisioning bound | sessions gone in the same request | `pnpm test packages/server/test/scim` |
| Library facts | 12 of 12 hold, or the fallback is built and named | `pnpm test packages/server/test/sso/sso-library-facts.test.ts` |

## What changes for people using the app

Nothing until a plan holds `signin.sso` or `signin.scim`. Then admins set up domains,
connections, SCIM tokens and group mapping; a "Sign in with <company>" button appears; people
of verified domains confirm their existing account once with a code; with "require company
sign-on" their other sessions end once; directory changes apply at once, a deactivated person
is signed out at once.

## Frozen clauses changed

Design section 6, rows T12E: tenancy.md §6.1 and new §6.7, §3 and the residual-risk text of
§1.3; `packages/db/test/contract/client-role.allow.json`. The allow-list of tenancy §7.1 is not
changed (our own route module).

## Out of scope

Network allow-lists (T12F); SSO on the platform address or for staff; signing SAML requests;
encrypted SAML assertions (refused with a clear message: "turn assertion encryption off");
single logout; SCIM bulk operations and `/Me`; WorkOS (the fallback, not built).

## Decisions taken by default

- Our own flow on `openid-client` and `@node-saml/node-saml`, not the library plugin and not a
  vendor (design 2.16).
- Verified domains only; no tenant-only identities (2.17).
- Callbacks on the host the flow started from (2.18).
- JIT membership on by default, off while SCIM is active (2.19).
- SSO satisfies "second factor required" (2.20) (owner may change).
- The directory decides only the kinds a tenant mapped (2.22).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12ES15 | Client `settings/company-sign-on` (design 4.5): domains with verification, OIDC and SAML connections, SCIM tokens, directory group mapping, `sso_required` with the count of sessions it would end, break-glass user | `signin.ssoList` and the connection procedures, `signin.domainAdd`, `signin.domainCheck`, `signin.scimTokens`, `scimTokenCreate`, `signin.directoryGroups`, `directoryMapGet`, `directoryMapSet`, `signin.policySet` (dry run) |
| old T12ES16 | "Sign in with <name>" buttons on the tenant's sign-in page (active connections of the host's tenant only) and the page `sso-confirm`; `e2e/sso.spec.ts` (OIDC and SAML sign-in against the stand-in, confirm step, a directory replay adding and removing a member) | `GET /api/signin/options`, the SSO start, callback, ACS and confirm routes |
| old T12ES18 | Accessibility scan and whole browser suite with the screens above | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12ES17 → T12ES15, T12ES19 → T12ES16, T12ES20 → T12ES17, T12ES21 → T12ES18, T12ES22 → T12ES19; removed: T12ES15, T12ES16, T12ES18.

## Step outline

"Fable": independent review of a change to sign-in or isolation (`fable`, `high`). No step is
built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12ES01 | Prove the libraries | build | Packages in the catalog and `pins.mjs`; the facts test; `docs/research/company-sign-on.md`. Proven by the test, `pnpm check` | opus, high | opus | Q12.48 |
| T12ES02 | The stand-in grows | build | OIDC clients, the SAML identity provider with its faulty modes, `directory.mjs`; `tools/idp-mock/test/`. Proven by `pnpm test tools/idp-mock` | sonnet, high | opus | Q12.49 |
| T12ES03 | Tables and the platform function | build | Migrations `1204`, `1210`; Drizzle; row factories; `client-role.allow.json`, tenancy §3 and §1.3 with record lines; `packages/db/test/signin-company.test.ts`. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | sonnet, high | Fable | Q12.50 |
| T12ES04 | Sealed secrets | build | `box.ts` and its test, the start-up warning, `.env.example`. Proven by `pnpm test packages/server/test/secrets` | opus, high | Fable | Q12.51 |
| T12ES05 | Domains | build | Domain procedures, the recheck schedule, tests. Proven by `pnpm test packages/server/test/sso/domains.test.ts` | sonnet, high | opus | Q12.52 |
| T12ES06 | Connections | build | Connection procedures, feature keys `signin.sso` and `signin.scim`, the disable handler; tests. Proven by `pnpm test packages/server/test/sso/connections.test.ts` | opus, medium | Fable | Q12.53 |
| T12ES07 | The OIDC flow | build | `packages/server/src/sso/protocol.ts`, `oidc.ts`, routes start and callback, identity rules, confirm step, membership, session with `['sso']`; tenancy §6.1, §6.7 with record lines; `packages/server/test/sso/oidc-flow.test.ts`. Proven by the test, `pnpm test:contract` | opus, high | Fable | Q12.54, Q12.55, Q12.56 |
| T12ES08 | The SAML flow | build | `saml.ts`, ACS and metadata routes, replay table use; `saml-flow.test.ts`. Proven by the test | opus, high | Fable | Q12.54, Q12.55 |
| T12ES09 | Policy | build | `sso` in the policy, `sso_required`, break-glass, `satisfies` with the email domain, the dry-run count; tests. Proven by `pnpm test packages/server/test/auth packages/server/test/sso` | opus, high | Fable | Q12.57 |
| T12ES10 | The takeover matrix | test | `sso-takeover.test.ts` with every row of Q12.58; repairs. Proven by the test | opus, high | Fable | Q12.58 |
| T12ES11 | SCIM tokens | build | Token procedures; tests. Proven by `pnpm test packages/server/test/scim/tokens.test.ts` | sonnet, high | Fable | Q12.59 |
| T12ES12 | The SCIM server: users | build | `routes/scim.ts`, `packages/server/src/scim/` (users, filters, paging, patch, errors, rate limit), provisioning effects; `protocol.test.ts` (users), `deprovision.test.ts`. Proven by the tests | opus, high | Fable | Q12.60, Q12.61 |
| T12ES13 | The SCIM server: groups and mapping | build | Groups resource, mapping procedures, recomputation, `directory_managed` refusals; tests. Proven by `pnpm test packages/server/test/scim` | opus, high | Fable | Q12.60, Q12.62 |
| T12ES14 | Isolation cases | test | The cases of design 5.2 for T12E. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.63 |
| T12ES15 | Live check | build | `packages/server/test/live/sso.test.ts`, skipped without settings; the human line. Proven by `pnpm test:live sso` (skips) | sonnet, medium | opus | Q12.65 |
| T12ES16 | Harden | harden | Every case of design 5.2 and 5.4 for T12E; repairs of what the reviews left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, KS5, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.54 to Q12.63 |
| T12ES17 | Integration | integrate | A directory replay, an SSO sign-in, a mapping change and a deactivation in one run; repairs. Proven by `pnpm verify`, `pnpm test:e2e` | opus, medium | opus | all |
| T12ES18 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 read; KS5, library facts and the SCIM suite in `tools/accept/suites.json`; `--floor --raise` | sonnet, medium | none | all |
| T12ES19 | Documents | docs | The added lines of Q12.66 | sonnet, medium | sonnet | Q12.66 |

Order: S01, S02, S03, S04 in that order; S05 after S03; S06 after S04 and S05; S07 after S02 and
S06; S08 after S07; S09 after S07; S10 after S08 and S09; S11 after S03; S12 after S11 and S07
(shared identity code); S13 after S12; S14 after S13; S15 after S08; then S16 to S19.
