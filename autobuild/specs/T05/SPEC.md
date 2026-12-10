# Spec of track T05: every sign-in method

Part 5 of `docs/plan/BUILD_ORDER.md`, work group F11 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-05.md`; it holds the exact names (tables, columns, functions, routes, files)
and the wording of the frozen clauses, and this spec points at its sections. Step ids are
`T05S01` to `T05S16`. Migrations of this track: platform `0500` to `0502`, tenant `0500`; no
online step. Branch `claude/final-build-t05`.

Words: a *method* is one way to prove who you are. First factors: `email-code`, `password`,
`passkey`, `google`, `microsoft`. Second factors: `totp` (authenticator app), `backup-code`.
The *platform address* is `app.<APP_DOMAIN>`; a *tenant host* is a workspace's own address.
The *hand-off* is the one-time link from the platform address to a tenant host (tenancy §6.3).

## Where the track starts

Tracks T00 and T01A are merged. From T00 this track uses the frozen-contract guard
(`pnpm contract:record`, `- CONTRACT` lines in `docs/DECISIONS.md`,
`node tools/checks/frozen.mjs --reviewed`) and `--gate` on the KPI commands. From T01A it uses
what `docs/design/part-01.md` describes: the client role has no privilege in schema `auth`;
the client sign-in instance reaches its tables through `platform_api.auth_<table>_<verb>`
functions (`packages/server/src/auth/adapter-functions.ts`, `keys.ts`); `auth.session.host`;
`TENANT_DOMAIN` with `tenantDomain()`; `effect` in the procedure meta; `TENANT_READ_ONLY`.
The first thing the planner does is compare section 10 of the design ("Assumed of T01A") with
the code.

Sign-in today: one method, a six-digit emailed code, on every host
(`packages/server/src/auth/instance.ts`: Better Auth 1.7.29 with the plugins email code,
organization and Stripe). Sessions last 30 days and the library renews them daily. The
allow-list (`allow-list.ts`) passes six routes and a frozen test pins them. A person signed in
on the platform address reaches a workspace through the hand-off, which carries only "this
user, this tenant". Staff sign in to the admin app with an emailed code and an authenticator
code (`packages/server-admin/src/auth/`). No Google or Microsoft registration exists.

## Requirements

- **Q5.1 The library is proven before anything is built on it.** `@better-auth/passkey`
  1.7.29 and `@simplewebauthn/browser` 13 are in the catalog and in `tools/checks/pins.mjs`;
  both are MIT. A test proves the sixteen facts L1 to L16 of design section 9.1 against a
  scratch instance; where a fact fails, the fallback written beside it is what later steps
  build, and the step report says so. The result and the adapter calls of every new route are
  in `docs/research/sign-in-methods.md`.
- **Q5.2 Data.** The migrations of design section 3 exist with exactly those tables, columns,
  indexes and functions; all are additive; `pnpm db:migrate` passes twice and the migration
  check passes. `erp_client` has no table privilege on `auth.two_factor`, `auth.passkey` or
  `staff.passkey`. Each function is tested as `erp_client`: it reads or changes only the rows
  of its key, `auth_account_insert` stores no provider token and no provider but `credential`,
  `google`, `microsoft`, and `auth_session_update` cannot raise `expires_at` past
  `least(now() + idle_seconds, absolute_expires_at)` nor write one of the six new session
  columns. `tenant.signin_policy` starts its key with `tenant_id`, is protected with
  `tenant_fn.protect` and has a row factory.
- **Q5.3 The release changes nothing.** With `SIGNIN_METHODS` unset and no tenant holding a
  new feature key, the sign-in page, the routes that answer and the length of a session are
  as before. A session created before the release stays valid with the same cookie; its
  total limit is set at its first use to the later of 90 days after its start and 30 days
  from then. Old code with the new database and new code with old hand-offs both work (K4).
- **Q5.4 Three switches.** `SIGNIN_METHODS` (a comma list out of `password, passkey, google,
  microsoft, totp`; an unknown name is a start-up error; `google` and `microsoft` count only
  with their client id and secret; a name whose method is not built yet is refused through
  `BUILT_METHODS`), and the feature keys `signin.methods` and `signin.policy`, which no plan
  holds at the start. `effectivePolicy` returns exactly the table of design section 2.5 for
  every combination, including the two fallbacks (never an empty method list; `required`
  only when `totp` or `passkey` is deployed).
- **Q5.5 The allow-list is contained by host and by switch.** `authRouter` passes a request to
  the library only when the three conditions of design section 4.4 hold; otherwise 404 without
  reaching the library. The routes of that section's table are the only allowed ones; every
  route the instance registers is in exactly one of `AUTH_ALLOWED` and `AUTH_BLOCKED`; every
  platform-only route answers 404 on a tenant host; every new route answers 404 on every host
  while `SIGNIN_METHODS` is empty; a route of a method the tenant's policy does not accept
  answers 404 on that tenant's host.
- **Q5.6 A session records how and when.** Each new session row has `methods`,
  `authenticated_at`, `remember`, `idle_seconds`, `absolute_expires_at` and, where it applies,
  `pending`. `methods` comes from the route that created the session (design section 4.2), or
  from the hand-off row; no request input reaches any of them except the stay-signed-in
  choice, which only selects between the two idle limits the policy allows. A sign-in on a
  host whose policy does not accept the method creates no session. `AuthSession` exposes
  `methods`, `authenticatedAt`, `remember`, `pending`; `assertFreshSignIn(session, seconds)`
  exists.
- **Q5.7 A session ends by its own limits.** The library's renewal is off. Only
  `signin_session_touch` extends a session: to `least(now() + idle, total end)`, only when
  less than 90 % of the idle limit is left, never for a support session. With a fake clock: a
  session unused for its idle limit is refused; a used one lives until its total limit and
  not longer. An ordinary request adds no database statement (a test counts them).
- **Q5.8 Stay signed in.** Where the policy offers it, the sign-in request carries the
  stay-signed-in choice (header `x-erp-remember`; the "Stay signed in" box of the sign-in page
  is deferred to UI_DEFERRED.md (owner, 9 December 2026)). Chosen, the session's
  idle limit is the policy's remembered limit (default 30 days); unticked, the plain one
  (default 12 hours). Where the policy does not offer it, the header is ignored.
- **Q5.9 The hand-off carries the sign-in.** `tenants.handoff` (input `{ tenantId, host?,
  next? }`) passes the methods, the sign-in time and the stay-signed-in choice of the calling
  session through `signin_handoff_create`. The redeem route creates a session only when the
  carried methods satisfy the tenant's policy and the sign-in is within the idle and total
  limits; the new session keeps `methods` and `authenticated_at`. `tenants.handoff` answers
  `SIGNIN_REQUIRED` with what is missing before a link is made. `host` must resolve to the
  tenant; `next` is followed only when it is a plain path (design section 2.9), else `/`. A
  hand-off without methods counts as an emailed-code sign-in made when it was created.
  Support hand-offs are unchanged: outside the policy, one hour, never extended.
  `handoff_create` and `handoff_redeem` keep their rows in tenancy §3.
- **Q5.10 An invited person can be handed over.** A person who holds an open, unexpired
  invitation to a tenant for their own verified address gets a hand-off to it and can accept
  the invitation there; a person invited under another address, or not at all, gets
  `NOT_FOUND`. An API-level test has an invited person without an account join a workspace
  that accepts only passkeys.
- **Q5.11 A tenant sets its policy.** `signin.policyGet` and `signin.policySet` (feature
  `signin.policy`, grant `manageMembers`) with the inputs, outputs, errors and validation
  codes of design section 4.6. `policySet` needs a sign-in no older than 15 minutes
  (`SIGNIN_REQUIRED`, reason `fresh`), the stored `version` (`CONFLICT`), and a caller whose
  own session satisfies the new policy (`own_session`). It writes through `commitChange`
  (audit action `signin.policy_set`, event `signin.policy_changed`). A member without the
  grant gets `FORBIDDEN`; a tenant without the key gets `NOT_FOUND`.
- **Q5.12 A stricter policy signs out.** After `policySet`, every session of that tenant that
  no longer satisfies the policy is gone and the limits of the others are the smaller of old
  and new; a looser policy lengthens no session; sessions of other tenants and of the
  platform address are untouched; the caller's session survives. `dryRun` returns the count
  and changes nothing. A sign-in that races the change leaves no session under the old
  policy. If the process stops between the commit and the apply, the outbox handler applies
  it.
- **Q5.13 An admin can sign a member out of the workspace.** `signin.sessionsEnd({ userId })`
  (feature `core`, grant `manageMembers`, `lockExempt`) ends that member's sessions of this
  tenant only, writes an audit row, and answers `NOT_FOUND` for a person who is not a member
  here.
- **Q5.14 Password.** With `password` switched on: a person sets or resets a password only
  with an emailed six-digit code; minimum 12 characters, maximum 128, not equal to the
  address or its local part; setting one ends every session of the person; sign-in with
  address and password works on a tenant host whose policy accepts it and on the platform
  address. Wrong password, unknown address and "no password set" get the same status and
  body; a reset for an unknown address answers the same and sends nothing; after 10 wrong
  tries in an hour for one address the answer is the same without a check. `/sign-up/email`
  and `/change-password` answer 404.
- **Q5.15 Authenticator and backup codes.** With `totp` switched on: a person enrols an
  authenticator (in a full session no older than 15 minutes, or in an enrolment-only session)
  and receives ten backup codes once. After a correct emailed code or password, a person who
  has an authenticator gets no session until the authenticator code or a backup code is
  right; 5 wrong codes end the challenge, 10 lock the account for 15 minutes; a backup code
  works once; "trust this device" is refused. The session's methods name both steps.
- **Q5.16 Rule R-A.** A person who has an authenticator never holds a usable session whose
  methods lack `passkey`, `totp` and `backup-code`: none is created on any route (Google and
  Microsoft sign-in are refused for that person with a message naming the other methods), a
  hand-off of such a session is refused, an existing one is treated as absent, and the
  person's other such sessions are deleted when they enrol. Support sessions are excepted.
- **Q5.17 Rule R-B.** On a tenant that requires a second factor, a person without an
  authenticator who signs in with the emailed code or a password gets an enrolment-only
  session: every procedure answers `SIGNIN_REQUIRED` (reason `second-factor`), accepting an
  invitation is refused, and only the enrolment routes work; after the first correct code
  the session is full. A hand-off without a second factor to such a tenant is refused before
  a link is made. A policy with `required` cannot list `google` or `microsoft`.
- **Q5.18 Passkeys on the platform address.** With `passkey` switched on: a person adds a
  passkey through the passkey routes on the platform address in a full session no older than 15 minutes
  and signs in with it on the platform address; user verification is required; the routes
  answer 404 on tenant hosts; the session that registered a passkey gains the method
  `passkey`. A response for another origin or `rpID`, without user verification, or with a
  counter that went back is refused. A person removes only their own passkeys.
- **Q5.19 Google and Microsoft.** With `google` or `microsoft` switched on and configured:
  sign-in on the platform address through the provider, return to
  `/api/auth/callback/google` or `/api/auth/callback/microsoft` there. The six rules of design
  section 2.13 hold, and every row of the takeover matrix (design section 5.4) ends as it
  says: in particular an address the provider does not assert as verified creates no session,
  no person and no link; a known account is found by its subject id; no provider token is
  stored.
- **Q5.20 Stand-in identity provider.** `tools/idp-mock/server.mjs` on port 12112 serves the
  Google and Microsoft shapes and the control endpoints of design section 8, and is started
  by `tools/dev/stack.mjs`. `GOOGLE_OIDC_DISCOVERY_URL` and `MICROSOFT_AUTHORITY` are honoured
  only when `APP_ENV` is `development` or `test`; set otherwise, the client API refuses to
  start.
- **Q5.21 From a tenant's host to the platform and back.** With `signin.methods`,
  `GET /api/signin/options` answers as design section 4.5 says (the methods the tenant's
  policy accepts). A sign-in started for `workspace=<host>&method=<m>` on the platform address
  ends with the person back on the host they came from (custom domain included), on the path
  they wanted, proven by API-level tests. A tenant with neither key sees the page exactly as
  before. The sign-in page's method buttons and the credential screens with the tenant's logo
  and `auth:securedBy` are deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q5.22 Account and devices.** The procedures `signin.account`, `signin.devices`,
  `signin.deviceEnd` and `signin.devicesEndOthers` give and change the person's password,
  authenticator, backup codes and passkeys, list linked accounts and the devices they are
  signed in on (every host), end one or all others. A person reaches only their own; no
  session token leaves the server. `me.get` carries `signIn.accountUrl` unless the deployment
  is dormant. The `/account` page and the user-menu link are deferred to UI_DEFERRED.md
  (owner, 9 December 2026).
- **Q5.23 Staff passkeys.** A staff member adds a passkey through the staff passkey routes (in a full,
  marked staff session no older than 15 minutes) and signs in with it instead of emailed code
  plus authenticator; the session is marked as second-factor verified. An unmarked staff
  session cannot list, add or remove passkeys. The emailed-code path still works.
- **Q5.24 Staff can remove a person's authenticator.** Admin procedure
  `signin.authenticatorRemove({ tenantId, userId })`, permission `tenants.write`: removes the
  authenticator, ends the person's sessions, writes a staff audit row, emails the person;
  refused for a user who is not a member of that tenant. A tenant admin has no such action.
- **Q5.25 People are told.** The person gets an email after: password set, authenticator
  added, authenticator removed (by themselves or by support), passkey added, passkey removed.
  All built-in text of pages and emails comes from the catalogs; layout uses `start` and
  `end`; the client shell does not grow (K6). (The scan of new screens is deferred with the
  screens, owner 9 December 2026.)
- **Q5.26 Documents and owner work.** Added lines only: `docs/ARCHITECTURE.md`,
  `docs/HOWTO.md` ("add a sign-in route", "require a fresh sign-in"), `docs/RUNBOOK.md`
  (what a change of `AUTH_SECRET` or `APP_DOMAIN` breaks; how to switch methods on),
  `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (the lines of design section 8),
  `docs/OPEN_QUESTIONS.md` (E1: the F11 half answered, with the facts), `.env.example`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table and three more tenant procedures than at the start, all covered; the 16 attack cases of design section 5.2 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3 list page | not worse than at the start; 0 extra statements per ordinary request | `pnpm kpi:k3`; `pnpm test packages/server/test/auth/signin-session.test.ts` |
| K6 navigation and shell size | not worse than at the start | `pnpm kpi:k6` |
| K5, K7 | not worse than at the start | `pnpm kpi:k5`, `pnpm kpi:k7` |
| KA browser suite | 100 % pass, none skipped (the existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings (existing screens) | `pnpm test:a11y` |
| KS1 takeover matrix | 100 % of rows; 0 sessions issued in a refusal row | `pnpm test packages/server/test/auth/signin-takeover.test.ts` |
| KS2 route containment | every registered route in exactly one list; 0 new routes reachable while dormant or on the wrong host | `pnpm test:contract`; `pnpm test packages/server/test/auth/signin-routes.test.ts` |
| KS3 nobody signed out by the release | 100 % of sessions shaped as before the release stay valid | `pnpm test packages/server/test/auth/signin-existing-sessions.test.ts` |
| KS4 library facts | 16 of 16 hold, or the fallback is built and named | `pnpm test packages/server/test/auth/signin-library-facts.test.ts` |

## What changes for people using the app

At the release: nothing. Nobody is signed out; the page is the same. From then on a person
signed in without a break for more than 90 days signs in once (never sooner than 30 days after
their next use).

When the owner switches methods on for a tenant: new buttons on the sign-in page and a "Stay
signed in" box; unticked, a new sign-in lasts 12 hours without use (existing sessions keep
their 30 days). When an admin makes the policy stricter: people whose session no longer
satisfies it are signed out of that workspace once; the admin sees the count first. When an
admin requires a second factor: people without one set up an authenticator at their next
sign-in. A person who adds an authenticator loses their other sessions without one and can no
longer use Google or Microsoft sign-in. Setting a password signs the person out everywhere.
Passkey, Google and Microsoft sign-in pass through the platform's address for a moment. The
full table is design section 7.

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step (design section 6 has the
wording).

| File | Clause | Step |
| --- | --- | --- |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.3 (the new `auth_*` and `signin_*` functions) | T05S02 |
| `docs/contracts/tenancy.md` | §1.3 (passwords and linked accounts are stored; new tables, columns, functions; residual risk) | T05S02 |
| `docs/contracts/tenancy.md` | §7 (plugins, session length), §7.1 (allow-list by host and switch; how a route is added) | T05S03 |
| `packages/server/test/contract/auth-routes.test.ts` | §7.1, §1.3 | T05S03 |
| `docs/contracts/tenancy.md` | §6.1 (a session records how and when), §6.4 new (lifetime), §6.6 new (rule R-A) | T05S04 |
| `docs/contracts/tenancy.md` | §6.3 (the hand-off carries the sign-in; invited people; `host`, `next`), §3 (two function rows added) | T05S05 |
| `docs/contracts/tenancy.md` | §6.5 new (the tenant's policy) | T05S06 |

Expected to pass unchanged: `session-handoff.test.ts`, `session-tenant.test.ts`,
`auth-hooks.test.ts`, `client-role.test.ts`, `platform-api.test.ts`, every permissions
contract. A needed change is recorded the same way and named in the step report. `GRANT_KEYS`
and `STAFF_PERMISSIONS` do not change.

## Out of scope

- Company single sign-on and SCIM (F12, track T12). The interfaces T12 builds on are design
  section 10.
- Signing up for a new workspace with Google or Microsoft.
- An authenticator step after a Google or Microsoft sign-in; a second factor for chosen roles
  only; "fresh credentials at every sign-in"; a leaked-password lookup; SMS; remembered
  devices that skip the second factor.
- Requiring a passkey for staff.
- Renaming the cookie, changing its prefix or the secret.
- Revoking `handoff_create` from the client role (it must work during a release).
- The real Google and Microsoft registrations, and switching anything on in a hosted
  environment: owner work, listed in `docs/HUMAN_TODO.md`.
- Deploys, DNS, hosted databases: none exists and none is created.

## Decisions taken by default

Nobody could be asked. Each is decided in the design with its reason; the owner may change
the ones marked (owner).

- The library stays; passkeys come from `@better-auth/passkey`; Google runs through
  `genericOAuth` so that tests and production share one code path; Microsoft through the
  built-in provider.
- A deployment switch `SIGNIN_METHODS` beside the two feature keys, so that a release changes
  nothing (owner: when to switch on).
- Limits: 12 hours idle, 30 days idle with "Stay signed in", 90 days in total (decision 014);
  the box is unticked at first (owner).
- A fresh sign-in is 15 minutes; a password has at least 12 characters (owner).
- The policy is a tenant table, changed with the existing grant `manageMembers` plus a fresh
  sign-in; no new grant.
- The hand-off carries methods and time; invited people can be handed over.
- A person with an authenticator cannot use Google or Microsoft sign-in (rule R-A) (owner).
- Recovery from a lost authenticator: backup codes, then staff with `tenants.write`; never a
  tenant admin.
- Staff passkeys are offered, not required (owner).
- One new error code, `SIGNIN_REQUIRED` (403), with a reason.
- Tenants without the keys keep today's behaviour, plus the 90-day total limit.
- The cookie prefix stays `erp` (decision 015's `__Host-` would sign everyone out).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T05S14 | Client sign-in pages: the tenant's sign-in page offering the methods its policy accepts, with the "Stay signed in" box (unticked, remembered on the device); password, second-factor (authenticator, backup code) and passkey screens; the platform login page taking `workspace`, `method` and `next`; Passkey, Google and Microsoft buttons leading to the platform address; tenant logo and colours with the line `auth:securedBy` | `GET /api/signin/options`; the Better Auth routes of design section 4.4 (email code, password, two-factor, passkey, social); `tenants.handoff` |
| old T05S15 | Account page on the platform address (password, authenticator, backup codes, passkeys, linked accounts, devices with end and end-all-others); tenant settings page for the sign-in policy with the dry-run count; the member action "sign out of the workspace"; the user-menu link to the account page; admin app: staff passkey button and list, "Remove authenticator" action | `signin.account`, `signin.devices`, `signin.deviceEnd`, `signin.devicesEndOthers`, `me.get` (`signIn.accountUrl`), `signin.policyGet`, `signin.policySet` (`dryRun`), `signin.sessionsEnd`; admin `signin.authenticatorRemove`; the staff passkey routes |
| old T05S16 | Accessibility scans and browser suites for the screens of T05S14 and T05S15 | those of old T05S14 and T05S15 |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T05S17 → T05S14, T05S18 → T05S15, T05S19 → T05S16; removed: T05S14, T05S15, T05S16.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that
did not see the work. No step builds on Fable. T05S02 to T05S11 and T05S13 change sign-in,
isolation or permissions and have a Fable review; they come first, in the order their
dependencies allow. Each step leaves `pnpm verify` green on its own. Until its step is done, a
method is not in `BUILT_METHODS` and cannot be switched on.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T05S01 | Prove the library | build | The two packages in the catalog and `pins.mjs`; `packages/server/test/auth/signin-library-facts.test.ts` (L1 to L16 on the memory adapter, with `packages/server/test/auth/webauthn-fake.ts`); `docs/research/sign-in-methods.md` (facts, fallbacks taken, adapter calls per route). Proven by `pnpm test packages/server/test/auth/signin-library-facts.test.ts`, `pnpm check` | opus, high | opus, high | Q5.1 |
| T05S02 | Tables, columns and functions | build | Platform migrations `0500`, `0501`, `0502`, tenant `0500`; `packages/db/src/platform-api.ts` and `contract.ts` methods; row factory; `packages/db/test/signin-functions.test.ts`; `sign-in-tables.test.ts` cases 15 and 16; `client-role.allow.json` and tenancy §1.3 with record lines. Nothing uses them yet. Proven by `pnpm db:migrate` twice, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q5.2 |
| T05S03 | Switches, plugins and the allow-list by host | build | `signin-methods.ts` (`BUILT_METHODS` empty), `signin-policy.ts` (`effectivePolicy`, `policyOf`), the two feature keys, `packages/api-contract/src/signin-methods.ts`; the plugins and options of design section 4.2 on the client instance; `keys.ts` entries; `allow-list.ts` and `router.ts` (three conditions); `signin-providers.ts` start-up checks; `.env.example`; `auth-routes.test.ts`, tenancy §7 and §7.1 with record lines; `signin-routes.test.ts`, `signin-policy.test.ts`; K1 case 10; `docs/research/sign-in-library.md` regenerated. Proven by `pnpm test:contract`, `pnpm test packages/server/test/auth`, `pnpm test:e2e e2e/signin.spec.ts` | opus, high | fable, high | Q5.3, Q5.4, Q5.5 |
| T05S04 | The session rule | build | `signin-session.ts`; the session hooks (methods from the route, policy check, R-A, limits, the version re-check); renewal off; `touchIfDue`; `getSession` and `AuthSession` fields, `insufficient` treated as absent; `assertFreshSignIn`; `SIGNIN_REQUIRED`; header `x-erp-remember`; `signin-session.test.ts` (fake clock, statement count), `signin-existing-sessions.test.ts`; tenancy §6.1, §6.4, §6.6 with a record line. Proven by those tests, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q5.3, Q5.6, Q5.7, Q5.8, Q5.16 |
| T05S05 | The hand-off carries the sign-in | build | `tenants.handoff` (`host`, `next`, pre-check, invited people), `signup.ts`, `routes/handoff.ts`, `createHandoffSession` with the carried values; `signin-handoff.test.ts`; K1 cases 6 to 9; tenancy §6.3 and §3 with a record line. Proven by the test, `pnpm test packages/server/test/contract`, `pnpm test:e2e e2e/signin.spec.ts e2e/picker.spec.ts e2e/signup.spec.ts e2e/support.spec.ts` | opus, high | fable, high | Q5.9, Q5.10 |
| T05S06 | The tenant's policy | build | `packages/api-contract/src/contract/signin.ts` and `packages/server/src/procedures/signin.ts` (`policyGet`, `policySet`, `sessionsEnd`); `signin-apply.ts` and the outbox handler; `GET /api/signin/options`; isolation inputs; `packages/server/test/procedures/signin.test.ts`; K1 cases 1 to 5 and 14; tenancy §6.5 with a record line. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q5.11, Q5.12, Q5.13 |
| T05S07 | Password | build | `password` in `BUILT_METHODS`; `passwordRules`, `limitPasswordTries`, `guardBodies`; the code email for `forget-password` (`password-code.tsx`), `security-notice.tsx` with its first text; `signin-password.test.ts`; the password rows of the takeover matrix. Proven by both tests | opus, high | fable, high | Q5.14, Q5.25 |
| T05S08 | Authenticator, backup codes, enrolment-only sessions | build | `totp` in `BUILT_METHODS`; the widened challenge on the client instance; `signin-step.ts`; `gateSession`; `pending` sessions and the answer in `middleware/session.ts`; weak sessions ended at enrolment; notice texts; `signin-second-factor.test.ts`; the second-factor rows of the takeover matrix; K1 cases 11 and 12. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q5.15, Q5.16, Q5.17, Q5.25 |
| T05S09 | Passkeys on the platform address | build | `passkey` in `BUILT_METHODS`; the freshness gate; `signin_session_add_passkey` after registration; notice texts; `signin-passkey.test.ts`; the passkey rows of the takeover matrix. Proven by the tests | opus, high | fable, high | Q5.18, Q5.25 |
| T05S10 | Staff: passkeys, and removing a person's authenticator | build | In the staff packages only: the plugin, the mark after a passkey sign-in, the router gate, the allow-list (`packages/server-admin/src/auth/`); admin router `signin` with `authenticatorRemove` and its handler; `packages/server-admin/test/auth/passkey.test.ts`, `routes.test.ts`, `test/support/authenticator-remove.test.ts`. Proven by `pnpm test packages/server-admin/test` | opus, high | fable, high | Q5.23, Q5.24 |
| T05S11 | Account and devices | build | `signin.account`, `signin.devices`, `signin.deviceEnd`, `signin.devicesEndOthers`; `me.get` field `signIn`; tests in `packages/server/test/procedures/signin.test.ts`; K1 case 13. Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high | Q5.22 |
| T05S12 | Stand-in identity provider | build | `tools/idp-mock/server.mjs` and `tools/idp-mock/test/server.test.ts`; `PORTS.idpMock`; `tools/dev/stack.mjs` starts it and sets the local settings; `.env.e2e`. Proven by `pnpm test tools/idp-mock/test/server.test.ts`, `pnpm check` | sonnet, high | opus, medium | Q5.20 |
| T05S13 | Google and Microsoft | build | `google` and `microsoft` in `BUILT_METHODS`; `guardSocialStart`; the verified-address rule; R-A at the callback; the stay-signed-in choice across the redirect; `signin-social.test.ts` against the stand-in; the remaining rows of the takeover matrix; the two live tests. Proven by `pnpm test packages/server/test/auth/signin-social.test.ts packages/server/test/auth/signin-takeover.test.ts` | opus, high | fable, high | Q5.19, Q5.20 |
| T05S14 | Harden: the attack cases and the whole flow | harden | Every case of design sections 5.2 and 5.4 present and passing; `docs/THREAT_MODEL.md` lines; repairs of what the reviews of T05S02 to T05S13 left open. The review reads the finished flows end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the takeover matrix, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q5.5, Q5.16, Q5.19 |
| T05S15 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and of design section 9.3, through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (takeover matrix, route containment, existing sessions, library facts); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| T05S16 | Documents | docs | The added lines of Q5.26 | sonnet, medium | sonnet, medium | Q5.26 |

Order and dependencies: T05S01, T05S02, T05S03, T05S04 in that order. T05S05 and T05S06 after
T05S04 (T05S06 does not need T05S05). T05S07, T05S08, T05S09 after T05S04; T05S08 after T05S07
(the challenge follows a password too). T05S10 after T05S02 only. T05S11 after T05S04.
T05S13 after T05S08 (rule R-A at the callback) and T05S12. Each frozen file is changed in the step named
above and nowhere else; `docs/contracts/tenancy.md` is changed by five steps, each with its
own record line.
