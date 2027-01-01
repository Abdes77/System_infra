# Design of part 5: every sign-in method (track T05, work group F11)

The requirements are in `autobuild/archive/T05/SPEC.md` (Q5.1 to Q5.26). Steps are `T05S01` to
`T05S19`. This design was written after `docs/design/part-01.md` and builds on what track T01A
(part 1, sign-in and tenancy) leaves (section 10). Migration block: 0500 to 0599.

Words used below. A **method** is one way to prove who you are. First factors: `email-code` (a
six-digit code sent by email), `password`, `passkey` (a key held by the device, unlocked with
a fingerprint, face or PIN), `google`, `microsoft`. Second factors: `totp` (a six-digit code
from an authenticator app), `backup-code` (a one-time code kept for when the phone is lost).
The **platform address** is `app.<APP_DOMAIN>`; a **tenant host** is a workspace's own address
(`<name>.<TENANT_DOMAIN>` or a custom domain). The **hand-off** is the existing one-time link
that carries a signed-in person from the platform address to a tenant host (tenancy §6.3).

## 1. What this part delivers, and what stays out

A person can sign in with a passkey, with a password, or with a Google or Microsoft account,
next to the emailed code, and can protect the account with an authenticator app and backup
codes. They can choose to stay signed in, see the devices they are signed in on, and end any
of them. Each tenant can set a sign-in policy: which methods it accepts, whether a second
factor is required, and how long a session lasts; a stricter policy signs out the sessions
that no longer satisfy it. The emailed code, the password and the authenticator code are
typed on the tenant's own page. Passkeys, Google and Microsoft happen on the platform address
and return through the hand-off. Staff can sign in to the admin app with a passkey. Everything
starts switched off: after the release, sign-in behaves as before until the owner switches
methods on.

Stays out:

- Company single sign-on (SAML, OIDC of a customer's own directory) and SCIM: F12, track T12.
- Signing up for a new workspace with Google or Microsoft (the signup flow is unchanged).
- An authenticator step after a Google or Microsoft sign-in (section 2.10 says what happens
  instead).
- A second factor required for chosen roles only, "fresh credentials at every sign-in", a
  check of passwords against lists of leaked passwords, SMS codes, remembered devices that
  skip the second factor.
- Requiring a passkey for staff. Staff may use one; the authenticator path stays.
- Changing the cookie name or the secret (either would sign everyone out).
- The real Google and Microsoft registrations: they are owner work (section 8).

## 2. Design decisions

### 2.1 The library stays; one package is added

Decision 014 is superseded in part: Better Auth stays (`docs/DECISIONS.md`). Vendor check E1
(`docs/OPEN_QUESTIONS.md`) asks whether its passkeys and Google and Microsoft sign-in are good
enough. **Choice:** they are used, and the first step proves the facts this design relies on
(section 9.1), each with a fallback decided here. This closes the F11 half of E1; the SSO and
SCIM half stays with T12.

What was read in the installed library (1.7.29):

- Passkeys are not in `better-auth/plugins`. They are the package `@better-auth/passkey`
  1.7.29 (MIT; it brings `@simplewebauthn/server`, MIT). The browser side needs
  `@simplewebauthn/browser` 13 (MIT). Both go into the catalog of `pnpm-workspace.yaml` and
  into `allowedMajor` of `tools/checks/pins.mjs` (`'@better-auth/passkey': '1'`,
  `'@simplewebauthn/browser': '13'`).
- The two-factor plugin (already used by the staff instance) asks for its code only after
  `/sign-in/email`, `/sign-in/username` and `/sign-in/phone-number`. The staff instance widens
  this to `/sign-in/email-otp` (`twoFactorAfterEmailCode()` in
  `packages/server-admin/src/auth/instance.ts`). The client instance does the same.
- The built-in Google provider has fixed addresses, so it cannot be pointed at a stand-in. The
  `genericOAuth` plugin can register a provider with the id `google` from a discovery address;
  it then runs through the same core routes (`POST /sign-in/social`, `GET /callback/google`)
  and verifies the identity token (signature, issuer, audience, expiry, nonce).
- The built-in Microsoft provider takes an `authority` (base address), so a stand-in works.

Rejected: a hosted sign-in service for F11 (a second place holding identities, a redirect for
every sign-in, and the owner has no account). A method whose facts fail stays switched off and
is reported; nothing else waits for it.

### 2.2 Credentials belong to the person, the policy to the tenant

Decision 014 decides: one global person; proof is a verified email, a passkey, or a Google or
Microsoft account with a verified email; only the person edits their own credentials.
So passwords, passkeys, authenticator secrets and linked accounts hang on `auth."user"`, and
are managed at one place, `https://app.<APP_DOMAIN>/account`. A tenant decides which proofs
open *its* workspace. A tenant admin never sets, sees or resets a person's credentials.

### 2.3 Where each method is typed

Decided by decision 014, `docs/REQUIREMENTS.md` section 3 (C7) and decision 015:

| Method | Tenant host | Platform address |
| --- | --- | --- |
| `email-code`, `password`, `totp`, `backup-code` | typed here | typed here |
| `passkey`, `google`, `microsoft` | a button that leads to the platform address | happens here |

A passkey is bound to one domain name, and Google and Microsoft need fixed return addresses.
The tenant page's buttons link to
`https://app.<APP_DOMAIN>/login?workspace=<tenant host>&method=<passkey|google|microsoft>`
(plus `&next=<path>` when the person was on their way somewhere). After the sign-in there, the
page calls `tenants.handoff` and follows the returned link. The person lands on the host they
came from, custom domain included.

There is no hand-off in the other direction. Rejected: letting a tenant session open the
platform address (a tenant host is the less trusted side; decision 015: a hostname is a
routing hint, never a permission).

### 2.4 Three switches, all off at the start

1. **The deployment switch** `SIGNIN_METHODS` (environment, both hosting projects of the
   client API): a comma list out of `password, passkey, google, microsoft, totp`. Empty (the
   default) means the deployment is *dormant*: only the emailed code exists, exactly as before
   this part. A name the code does not know is a start-up error. `google` and `microsoft` also
   need their client id and secret; without them the name is ignored and a warning is logged.
2. **Feature key `signin.methods`** (per tenant, through plan or override): the tenant's own
   page offers and accepts the deployed methods, and offers "Stay signed in".
3. **Feature key `signin.policy`** (per tenant): admins can set the policy. A saved policy holds
   without it (J-3, 25 December 2026): the key opens the editor, not the rule.

Reason for the first switch: the platform address belongs to no tenant, so a feature key
cannot gate it, and a release must change nothing until the owner acts. Rejected: gating the
platform address by "the person is a member of some tenant with the key" (a query on every
sign-in, and a new person has no tenant yet).

A switch decides what is offered and accepted. It never removes a protection: a person who
has an authenticator is always asked for it (section 2.10).

### 2.5 The effective policy

One pure function, `effectivePolicy(row, features, deployed)` in
`packages/server/src/auth/signin-policy.ts`, used everywhere:

| Case | Methods accepted | Second factor | Limits |
| --- | --- | --- | --- |
| Tenant with neither key and no row (*legacy*) | `email-code` | optional | every session counts as "stay signed in": idle 30 days, total 90 days; no box |
| Tenant with a key, no row | all five | optional | idle 12 hours; with "Stay signed in" 30 days; total 90 days |
| Tenant with a row, whatever keys | the row's | the row's | the row's |
| Platform address, dormant | `email-code` | optional | as legacy |
| Platform address, not dormant | `email-code` plus the deployed first factors | optional | idle 12 hours; "Stay signed in" 30 days; total 90 days |

Then, for a tenant: methods are cut down to `email-code` plus the deployed first factors (without a
row only with `signin.methods`). A saved row is never read as less than it says (J-3): if none of its
methods is deployed nobody can sign in, and `required` stays `required`. Only a row of `sso` alone
without an active connection becomes `email-code`. Such a rule is refused when it is saved, counted
by the staff alert `signin_rule_unmet` and loosened with `signin.policyLoosen`.

The numbers are decision 014's: 30 days from last use when the person chose to stay signed in,
12 hours otherwise, never more than 90 days in total.

A session **satisfies** a policy when one of its first-factor methods is accepted and, if a
second factor is required, its methods hold `passkey`, `totp` or `backup-code`. A passkey
counts as both factors: it is something the person has, unlocked by something they are or
know (user verification is required, section 2.11).

### 2.6 Policy storage

**Choice:** a tenant table, `tenant.signin_policy`, one row per tenant, written only through
`commitChange` (audit row and outbox entry in the same transaction).
Rejected: a table in `platform` with a setter the client role may call (finding F-02 was
exactly that: a `platform_api` function trusts its caller, so any tenant id could be passed);
a new kind of configuration document (F9 in T04 reworks those, and a policy must not travel
with a template or a rollback).

No row means the default. Values are checked in code, not by a constraint on the method names,
so T12 can add `sso` without a migration.

### 2.7 Who may change the policy

The existing grant `manageMembers`, plus a sign-in no older than 15 minutes
(`SIGNIN_FRESH_SECONDS` = 900). Decision 014 asks for a step-up on this change.
Rejected: a new grant (`GRANT_KEYS` is frozen in permissions §1.2 and §2.8, and T04 and T12
change that area). The step-up is "sign in again": the page says so and links to
`/login?next=/settings/sign-in`.

### 2.8 Session lifetime

Today the library extends a session by itself (30 days, renewed daily). **Choice:** the
library's renewal is switched off (`session.disableSessionRefresh: true`, and `getSession`
is called with `disableRefresh`). Each session row carries its own limits. One function,
`platform_api.signin_session_touch(p_token)`, is the only thing that extends a session:

- it sets `expires_at = least(now() + idle_seconds, absolute_expires_at)`;
- only for a session that is not expired, is not a support session, and has less than 90 % of
  its idle limit left. So an idle session ends between 90 % and 100 % of its limit, and there
  is at most one write per tenth of the limit. The server calls it only when the row it has
  just read shows that less than 90 % is left: an ordinary request costs no extra statement.

T01A's `auth_session_update` keeps `expires_at` writable. Its body is replaced so that a raise
is capped at the same `least(...)`; nothing can extend a session past its limits.

The cookie keeps its name, prefix (`erp`) and signing; its lifetime is 90 days and the row
decides. So the release signs nobody out (section 3.5).

The "Stay signed in" box is unticked at first and remembers its last state on the device
(`localStorage` key `erp.signin.remember`; a preference, not a credential). The choice reaches
the server as the request header `x-erp-remember: 1` on the request that starts a sign-in. It
only ever selects between the two idle limits the policy allows.

Rejected: keeping the library's renewal with a shorter `updateAge` (it knows one lifetime for
everybody; a tenant's limits and the total limit cannot be expressed).

### 2.9 The hand-off carries the sign-in

Today a hand-off carries only "this user, this tenant". A long platform session would then
slip past a tenant's limits and methods. **Choice:** the hand-off row also carries the
methods, the time of the sign-in and the stay-signed-in choice of the platform session. The
tenant host accepts it only when:

- the methods satisfy the tenant's policy, and
- `now − authenticated_at` is within the idle limit for that choice and within the total
  limit.

The new tenant session keeps `methods` and `authenticated_at`; its total limit runs from the
original sign-in, not from the hand-off. `tenants.handoff` checks the same rule first and
answers `SIGNIN_REQUIRED` with what is missing, so the page can say "Acme asks for a passkey"
instead of failing at the tenant.

`platform_api.handoff_create` and `handoff_redeem` are frozen (tenancy §3) and stay, as T01A
kept them. Following T01A's pattern (`handoff_staff`), two functions are added:
`signin_handoff_create` (same as `handoff_create`, plus the three values) and
`signin_handoff_proof(p_handoff_id)` (reads them after `handoff_redeem`). A hand-off without
methods (made by code from before this part during the release) counts as an emailed-code
sign-in made when the hand-off was created (`expires_at` minus 60 seconds).

**Invited people.** Today only a member gets a hand-off. A tenant that accepts only passkeys
would then be closed to a newly invited person: they cannot sign in on the tenant's page, and
cannot be handed over. **Choice:** a hand-off is also made and redeemed for a person who holds
an open invitation to that tenant for their own verified address. Their session can do what an
invited person's session can do today (sign-in on a tenant host already works for people who
are not members yet): accept the invitation, nothing else. Rejected: forcing every policy to
keep the emailed code (it would make "passkeys only" impossible).

**`next` and `host`.** `tenants.handoff` takes an optional `host` (must resolve to that
tenant) and an optional `next` (a path). The redeem route redirects to `next` only when it
starts with one `/`, has no `//`, no backslash and no control character, and is at most 512
characters; otherwise to `/`.

Support hand-offs are outside the policy. They keep their one-hour limit, never extend, and
get the methods `{support}`.

**Signing out ends the whole sign-in** (keeper repairs 16, 1 January 2027; platform migration
`1291`). Every session names the sign-in it belongs to in its browser (`auth.session.browser_id`);
a hand-off carries it (`signin_handoff_from`), so the session at `app.<domain>` and every workspace
opened from it share one. `POST /sign-out` at any of them ends them all in one transaction
(`signin_sign_out`), so nothing is left that leads back in. The person's other browsers stay signed
in; "sign out everywhere" is the page of the devices. A person who signs in again where an
earlier sign-in of theirs still has sessions (the platform session ran out while a workspace was in
use) joins it: the host-only cookie `erp.browser` names it (and the three before it, for people
who take turns), and a name counts only for a person who has a session of it (`signin_browser_join`). The picker takes that name along when it sends somebody to
sign in at a workspace's own address (`GET /api/handoff/signin`, a signed link good for two minutes). A sign-in at a workspace the person
went to by themselves is one of its own, for no address sees the cookies of another; company sign-on
too: our session ends, the company's own login is not touched, and no page
says it is. A support session ends alone. A workspace session from before the migration names no
sign-in and ends alone. What another workspace's address still keeps in the browser goes when that
address is opened next and learns that its session is over, as after any session that ended.

### 2.10 The second factor

- **How it is asked.** Through the library's own challenge: after a correct emailed code or
  password, no session exists until the authenticator code is right. Failures are counted per
  challenge (5) and per account (10, then 15 minutes locked). The library's "trust this
  device" is refused. Never after a passkey.
- **Rule R-A (the person's own protection).** A person who has an authenticator gets a
  session only from a passkey, or from the emailed code or password followed by the
  authenticator or a backup code. This holds on every host, whatever the switches say. A
  Google or Microsoft sign-in by such a person is refused with a message naming the other
  methods. Reason: we cannot see whether Google or Microsoft asked for a second step, and a
  code challenge in the middle of a redirect is a second flow to secure. A person who prefers
  Google or Microsoft sign-in removes their authenticator on the account page.
- **Second layer.** `getSession` in `packages/server/src/auth/index.ts` treats a session as
  absent when its user has an authenticator and its methods hold none of `passkey`, `totp`,
  `backup-code` (support sessions excepted). When an authenticator is enrolled, the person's
  other sessions without a second factor are deleted.
- **Rule R-B (the tenant's requirement).** On a tenant that requires a second factor, a
  person without an authenticator who signs in with the emailed code or a password gets an
  *enrolment-only* session (`pending = 'second-factor'`). Every procedure answers
  `SIGNIN_REQUIRED`; only enrolment works. After the first correct code the session is
  replaced by a full one. Through the hand-off there is no enrolment-only session:
  `tenants.handoff` answers `SIGNIN_REQUIRED` (`reason: 'second-factor'`) and the platform
  page leads to the account page.
- **A policy with `required` may not list `google` or `microsoft`** (validation issue
  `needs_second_factor`): by R-A and R-B such a button could never work.
- **Recovery.** Ten backup codes, shown once at enrolment. If they are lost too, staff remove
  the authenticator (admin procedure `signin.authenticatorRemove`, permission `tenants.write`,
  which only the `owner` role holds): it ends the person's sessions, writes a staff audit row
  and emails the person. A tenant admin cannot do this: the credential is the person's, and
  the person may be in other workspaces.
- **Which first factor preceded the code.** The policy needs to know (`email-code` or
  `password`). Between the two steps it is kept in our own cookie `erp.signin_step`
  (`packages/server/src/auth/signin-step.ts`): method, stay-signed-in choice, SHA-256 of the
  address, expiry (600 s); signed with a key derived from `authSecret()`; `HttpOnly`,
  host-only, `SameSite=Lax`, `Path=/api/auth`. A missing or foreign cookie at the second step
  means "sign in again". The same cookie carries the stay-signed-in choice across the Google
  or Microsoft redirect.

### 2.11 Passkeys

`passkey({ rpID: <host of app.<APP_DOMAIN> without port>, rpName: 'ERP', origin: <origin of
the platform address>, authenticatorSelection: { residentKey: 'required', userVerification:
'required' } })`. `rpID` and `origin` are set explicitly because the instance accepts any host
(`baseURL.allowedHosts: ['*']`). The routes exist on the platform address only. Prompts show
the platform's domain (REQUIREMENTS section 3). A passkey is added only in a full session no
older than 15 minutes, checked by our own gate (section 4.3), not only by the library.

Registering a passkey proves it just as using it does (the device signs with user
verification). So the session that registered one gains the method `passkey`
(`signin_session_add_passkey`). An invited person can then go on to a passkeys-only workspace
without signing in twice.

Changing `APP_DOMAIN` makes every passkey unusable; this goes into the runbook.

### 2.12 Password

`emailAndPassword: { enabled: true, disableSignUp: true, requireEmailVerification: true,
minPasswordLength: 12, maxPasswordLength: 128, revokeSessionsOnPasswordReset: true }`, the
library's hashing. Rules, the same for every tenant (decision 014):

- A password is set or changed only with an emailed six-digit code
  (`POST /email-otp/request-password-reset`, then `POST /email-otp/reset-password`). So a
  password exists only for an address that was proven. `/change-password` and
  `/sign-up/email` stay blocked.
- Refused when equal to the address or its local part (case ignored).
- Setting a password ends every session of the person; the page says so.
- Wrong password, unknown address and "no password set" give the same answer.
- Limits: 10 wrong passwords an hour per address (`limitPasswordTries` in
  `packages/server/src/auth/rate-limit.ts`, beside `limitCodeRequests`), then the same answer
  without checking; reset codes share the 5 an hour per address of sign-in codes. A stranger
  can so block a person's password for an hour; the emailed code still works, unless the stranger
  also asks for the person's five codes of the hour (each is mailed; a request that mails nothing
  whatever the address is not counted: `docs/THREAT_MODEL.md`, "Sign-in limits behind a proxy").

Rejected: a lookup of leaked passwords (a call to an outside service on every password); a
tenant that wants more requires a second factor or accepts passkeys only.

### 2.13 Google and Microsoft

- **Google:** `genericOAuth` provider id `google`, `discoveryUrl` from `GOOGLE_OIDC_DISCOVERY_URL`
  (default `https://accounts.google.com/.well-known/openid-configuration`),
  `requireIdTokenVerification: true`, scopes `openid email profile`. Tests and production run
  the same code.
- **Microsoft:** the built-in provider, `tenantId: 'common'`, `disableProfilePhoto: true`,
  `disableDefaultScope: true`, `scope: ['openid', 'profile', 'email']`, `authority` from
  `MICROSOFT_AUTHORITY` (default: Microsoft's own).
- `GOOGLE_OIDC_DISCOVERY_URL` and `MICROSOFT_AUTHORITY` may be set only when `APP_ENV` is a
  local environment (the set `LOCAL_ENVS` of `instance.ts`). Set anywhere else, the client API
  refuses to start.
- Return address: `GET https://app.<APP_DOMAIN>/api/auth/callback/google` and
  `.../callback/microsoft`; `onAPIError.errorURL` is the platform's `/login`.

Rules against account takeover:

1. The address must be asserted as verified by the provider. Google: `email_verified`.
   Microsoft: `email_verified`, or the address is in `verified_primary_email` or
   `verified_secondary_email`. Otherwise the sign-in is refused and nothing is created
   (`databaseHooks.user.create.before` refuses at `/callback/*`; the library's linking rule
   refuses the link). The plain `email` claim of a Microsoft work account can be set by that
   company's admin, so it is never trusted alone.
2. A known Google or Microsoft account is found by the provider's subject id, never by its
   address.
3. First sign-in with a verified address: if a person with that address exists, the account
   is linked to them, but only when their address is verified here too
   (`requireLocalEmailVerified` stays `true`); if not, a person is created, exactly as the
   emailed code does today. No `trustedProviders`, `allowDifferentEmails: false`.
   `/link-social` and `/unlink-account` stay blocked.
4. No token of the provider is stored: `account.updateAccountOnSignIn: false`, and
   `auth_account_insert` writes no token column.
5. `POST /sign-in/social` accepts only `provider` (`google` or `microsoft`, deployed and
   configured) and a `callbackURL` that is a path; any other field (an `idToken`, scopes,
   other addresses) is refused.
6. R-A applies (section 2.10).

### 2.14 Staff passkeys

`@better-auth/passkey` on the staff instance, `rpID` the host of `admin.<APP_DOMAIN>`, table
`staff.passkey`, the same `authenticatorSelection`. A passkey sign-in replaces both staff
steps (email code and authenticator) and writes the second-factor mark
(`secondFactorKey(sessionId)`) that `readStaffSession` requires. A passkey is added or removed
only in a marked session no older than 15 minutes; the staff router checks this itself before
the library sees the request. Without that check, a staff member half-way through enrolling
their authenticator could add a passkey and skip the authenticator. The email code plus
authenticator path stays; decision 014's "passkey required" is not adopted now, because the
first passkey and every new device need the other path.

### 2.15 Names

Procedures, feature keys, modules and functions of this part start with `signin`
(`autobuild/CHAIN.md`, rule 2). One exception, required by T01A: functions through which the
library reaches its tables are named `platform_api.auth_<table>_<verb>`.

## 3. Data

All migrations are additive. Files, in `packages/db/migrations/`:

### 3.1 `platform/0500_signin_tables.sql`

- `auth.session`, new nullable columns (a null is read as the value in brackets):
  `methods text[]` (`{email-code}`), `authenticated_at timestamptz` (`created_at`),
  `remember boolean` (true), `idle_seconds integer` (2592000),
  `absolute_expires_at timestamptz` (set at the first touch, section 3.5), `pending text`
  (none; the only value is `second-factor`).
- `auth."user"`: `two_factor_enabled boolean default false`.
- `auth.two_factor (id uuid primary key, user_id uuid not null references auth."user"(id) on
  delete cascade, secret text not null, backup_codes text not null, verified boolean not null
  default true, failed_verification_count integer not null default 0, locked_until
  timestamptz)`; unique index `two_factor_user_id_key (user_id)`.
- `auth.passkey (id uuid primary key, user_id uuid not null references auth."user"(id) on
  delete cascade, name text, public_key text not null, credential_id text not null, counter
  bigint not null, device_type text not null, backed_up boolean not null, transports text,
  aaguid text, created_at timestamptz not null default now())`; unique index
  `passkey_credential_id_key (credential_id)`; index `passkey_user_id_idx (user_id)`.
- `staff.passkey`: the same columns, `user_id` references `staff."user"(id)`.
- `platform.handoffs`: `methods text[]`, `authenticated_at timestamptz`, `remember boolean`,
  all nullable.
- No grant to `erp_client` on anything. `erp_admin` gets its table privileges through the
  default privileges of `0001`.

Column names follow the library's fields in snake case, as tenancy §1.3 says. If the first
step finds a field this list lacks, it is added here.

### 3.2 `platform/0501_signin_functions.sql`

Every function: `security definer`, `set search_path = pg_catalog, auth` (plus `platform`
where named), owned by `erp_migrator`, execute revoked from `public` and granted to
`erp_client` and `erp_admin`, never overloaded, no dynamic SQL.

**Library access, in T01A's form** (rows as `setof jsonb`, inserts as `jsonb` accepting only
the table's columns, patches limited to a writable list, at most 200 rows):

| Table | Functions | Notes |
| --- | --- | --- |
| `passkey` | `auth_passkey_get(p_id uuid)`, `auth_passkey_by_user(p_user_id uuid)`, `auth_passkey_by_credential(p_credential_id text)`, `auth_passkey_insert(p_row jsonb)`, `auth_passkey_update(p_id uuid, p_patch jsonb)`, `auth_passkey_delete(p_id uuid)` | Writable: `counter`, `name` |
| `two_factor` | `auth_two_factor_by_user(p_user_id uuid)`, `auth_two_factor_insert(p_row jsonb)`, `auth_two_factor_update(p_id uuid, p_patch jsonb)`, `auth_two_factor_delete_by_user(p_user_id uuid)` | Writable: `backup_codes`, `verified`, `failed_verification_count`, `locked_until` |
| `account` | `auth_account_by_account_id(p_account_id text)`, `auth_account_insert(p_row jsonb)`, `auth_account_update(p_id uuid, p_patch jsonb)` | Insert accepts only `provider_id` in `credential`, `google`, `microsoft` (else `AUTH_PROVIDER_NOT_ALLOWED`) and stores null in `access_token`, `refresh_token`, `id_token`, `access_token_expires_at`, `refresh_token_expires_at`, `scope`, whatever the row says. Writable: `password`, `updated_at` |
| `session` | `auth_session_delete_by_user(p_user_id uuid)` | For the library's "end every session after a password change". Returns the number deleted |

Replaced with the same signature (`create or replace`): `auth_user_update` (the writable list
gains `two_factor_enabled`); `auth_session_update` (a raise of `expires_at` is capped at
`least(now() + coalesce(idle_seconds, 2592000) seconds, coalesce(absolute_expires_at,
'infinity'))`, beside the support rule it already has; the six new columns are not writable);
`auth_session_insert` only if it does not already accept the new columns.

The exact list is fixed by step T05S01, which records every (model, operation, key) the new
allowed routes use (T01A's census, `AUTH_CENSUS_FILE`). A key outside the table above is added
in the same form and named in the step report; a function above that no route uses is not
built.

**This part's own functions:**

| Function | Returns | Behaviour |
| --- | --- | --- |
| `signin_session_touch(p_token text)` | `timestamptz` | Section 2.8. For a row with null `absolute_expires_at` it first stores `greatest(created_at + 90 days, now() + 30 days)`. Returns the new `expires_at`, or null when nothing changed or no such session |
| `signin_session_add_passkey(p_token text)` | `boolean` | Adds `passkey` to `methods` when the session's user owns a passkey created in the last 5 minutes |
| `signin_sessions_of_user(p_user_id uuid)` | `table (id uuid, tenant_id uuid, host text, user_agent text, created_at timestamptz, authenticated_at timestamptz, updated_at timestamptz, expires_at timestamptz, methods text[])` | Unexpired, not support sessions. Never a token |
| `signin_session_end_one(p_user_id uuid, p_session_id uuid)` | `boolean` | Deletes that session if it is that user's and not a support session |
| `signin_sessions_end_others(p_user_id uuid, p_keep_token text)` | `integer` | Deletes the user's sessions except the kept one and support sessions |
| `signin_sessions_end_weak(p_user_id uuid, p_keep_token text)` | `integer` | The same, but only sessions whose methods hold none of `passkey`, `totp`, `backup-code` |
| `signin_sessions_end_in_tenant(p_user_id uuid, p_tenant_id uuid)` | `integer` | Deletes the user's sessions of that tenant, support sessions excepted |
| `signin_sessions_apply_policy(p_tenant_id uuid, p_methods text[], p_second_factor boolean, p_idle_seconds integer, p_remember_idle_seconds integer, p_absolute_seconds integer, p_keep_token text, p_dry_run boolean)` | `integer` | For the non-support sessions of that tenant: deletes those that do not satisfy (section 2.5) and those already past the new limits; for the rest sets `idle_seconds`, `absolute_expires_at` and `expires_at` to the `least` of the old and the new value, and `remember = false` where `p_remember_idle_seconds` is null. A looser policy lengthens nothing. `p_keep_token` is never deleted. With `p_dry_run` it changes nothing. Returns the number deleted (or that would be) |
| `signin_handoff_create(p_user_id uuid, p_tenant_id uuid, p_methods text[], p_authenticated_at timestamptz, p_remember boolean)` | `table (id uuid, token text, expires_at timestamptz)` | As `handoff_create` (kind `self`, 60 s, hashed token, `TENANT_NOT_FOUND`), plus the three values |
| `signin_handoff_proof(p_handoff_id uuid)` | `table (methods text[], authenticated_at timestamptz, remember boolean, expires_at timestamptz)` | One row for a known hand-off, none otherwise |
| `signin_invitation_open(p_tenant_id uuid, p_email text)` | `boolean` | True when the tenant's organization has an invitation for that address (case ignored) with status `pending` that has not expired |

All of them trust their caller, as every `platform_api` function does (tenancy §3). What SQL
run as `erp_client` could newly do with them: end sessions of a user id or tenant id it knows
(a nuisance, not a leak), read device descriptions (no token) of a known user id, and insert
a passkey or a password hash for a known user id. The last is no new class of risk: T01A
already says the same role can create a session for a known user id. It goes into the
residual-risk text of tenancy §1.3 and `docs/THREAT_MODEL.md`.

### 3.3 `platform/0502_signin_session_index.sql`

First line `-- erp:no-transaction`. `create index concurrently if not exists
session_tenant_user_idx on auth.session (tenant_id, user_id);` (for the policy and the
by-tenant functions; `auth.session` is an existing table, so the index is built concurrently.)

### 3.4 `tenant/0500_signin_policy.sql`

`tenant.signin_policy (tenant_id uuid not null, methods text[] not null, second_factor text
not null default 'optional' check (second_factor in ('optional', 'required')), idle_minutes
integer not null check (idle_minutes between 15 and 43200), remember_idle_days integer check
(remember_idle_days between 1 and 90), absolute_hours integer not null check (absolute_hours
between 1 and 2160), version integer not null default 1, updated_at timestamptz not null
default now(), updated_by uuid, primary key (tenant_id))`, then `tenant_fn.protect` and the
grants of `docs/HOWTO.md` ("add a migration"). `remember_idle_days` null means "Stay signed
in" is not offered. A row factory goes into `packages/db/test/tenant-rows.ts`. Purge and
export pick the table up from the catalog.

### 3.5 What happens to what exists

- **No online step.** Existing rows are read through the null rules above.
- **Existing sessions stay valid.** Cookie name, prefix and secret do not change. A session
  from before the release has null columns: it counts as an emailed-code sign-in with "stay
  signed in", idle 30 days. Its total limit is set at its first touch to the later of
  `created_at + 90 days` and "30 days from now", so nobody is signed out at the release, and
  nobody keeps a session for more than 90 days from then on.
- **Existing tenants** have neither key: legacy policy, same page, same behaviour.
- **Existing people** have no password, passkey or authenticator; nothing is asked of them.
- **Release order.** Old code with the new database: the replaced `auth_session_update`
  changes nothing for rows with null columns, the old hand-off pair still works. New code
  creating hand-offs that old code redeems: the old code ignores the new columns. K4 proves
  the mix.

## 4. Server, API and client

### 4.1 Settings (`.env.example`, all "client")

`SIGNIN_METHODS`; `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; `MICROSOFT_CLIENT_ID`,
`MICROSOFT_CLIENT_SECRET`; `GOOGLE_OIDC_DISCOVERY_URL`, `MICROSOFT_AUTHORITY` (local
environments only). The staff API needs none: its passkeys are on whenever the code is.

### 4.2 Modules in `packages/server/src/auth/`

| File | Holds |
| --- | --- |
| `signin-methods.ts` | `BUILT_METHODS` (the names this build can serve; each method step adds its name, so a half-built method cannot be switched on), `deployedMethods()` (parses `SIGNIN_METHODS`, drops unconfigured providers, throws on unknown names), `dormant()` |
| `signin-policy.ts` | `SigninPolicy`, `DEFAULT_POLICY`, `effectivePolicy`, `policyOf(tenantId \| null)` (the features through a runtime reader that `AuthDeps` in `types.ts` gains; the row through `getTenantDb`), `satisfies(policy, methods)`, `limitsFor(policy, remember, authenticatedAt, now)` |
| `signin-session.ts` | What a new session gets (below), `touchIfDue(session)`, `sessionState(session, user)` giving `full`, `pending` or `insufficient`, `assertFreshSignIn(session, seconds)` |
| `signin-step.ts` | The `erp.signin_step` cookie: `writeStep`, `readStep`, `clearStep` |
| `signin-hooks.ts` | The before and after hooks of section 4.3 |
| `signin-providers.ts` | The Google and Microsoft settings of section 2.13 and the start-up checks |
| `signin-apply.ts` | `applyPolicy(tenantId, keepToken?, dryRun?)`: computes the effective policy and calls `signin_sessions_apply_policy` |
| `keys.ts`, `adapter-functions.ts` (T01A) | The new models and keys of section 3.2 |

The names of the methods (`SIGNIN_FIRST_FACTORS`, `SIGNIN_SECOND_FACTORS`) live in
`packages/api-contract/src/signin-methods.ts` (browser-safe) and are imported by the server.

**What a new session gets** (`databaseHooks.session.create.before`, next to today's
`tenantId`). The method comes from the route that creates the session, never from input:

| Route | `methods` |
| --- | --- |
| `/sign-in/email-otp` | `{email-code}` |
| `/sign-in/email` | `{password}` |
| `/passkey/verify-authentication` | `{passkey}` |
| `/callback/google`, `/callback/microsoft` | `{google}`, `{microsoft}` |
| `/two-factor/verify-totp`, `/two-factor/verify-backup-code` after a challenge | the first factor from the step cookie, plus `totp` or `backup-code` |
| `/two-factor/verify-totp` in an existing session (enrolment) | the old session's methods plus `totp`; `authenticated_at` kept; `pending` cleared |
| server calls (`createHandoffSession`, `createSupportSession`) | given by the caller |

Then, in this order: R-A (a person with an authenticator and no second factor in `methods` is
refused); the policy of the host (`policyOf`) must accept the first factor (else refused,
code `method_not_allowed`); R-B (second factor required and missing: `pending =
'second-factor'`); `authenticated_at = now()` (kept for enrolment and hand-off);
`remember` = header `x-erp-remember` or the step cookie, and false where the policy does not
offer it; `idle_seconds`, `absolute_expires_at` and `expires_at` from `limitsFor`.
`databaseHooks.session.create.after` reads the policy's `version` again and deletes the
session when it changed since `before` read it (the race with a policy change).

Instance options added: the plugins `twoFactor({ issuer: 'ERP', allowPasswordless: true })`
with the widened matcher, `passkey(...)`, `genericOAuth(...)`; `socialProviders.microsoft`;
`emailAndPassword` (section 2.12); `account: { accountLinking: { enabled: true },
updateAccountOnSignIn: false }`; `session: { expiresIn: 90 days, disableSessionRefresh: true,
freshAge: 900 }` with the six additional fields (`input: false`); `onAPIError.errorURL`; rate
rules for `/sign-in/email` (10 a minute), `/email-otp/request-password-reset` (as the send
route), `/email-otp/reset-password` and `/two-factor/*` (10 a minute),
`/passkey/verify-authentication` and `/sign-in/social` (20 a minute); `emailOTP`'s
`sendVerificationOTP` also delivers type `forget-password`.

`getSession` and `AuthSession` (`types.ts`) gain `methods: string[]`, `authenticatedAt: Date`,
`remember: boolean`, `pending: 'second-factor' | null`. `getSession` returns null for an
`insufficient` session and calls `touchIfDue`.

### 4.3 Hooks (`signin-hooks.ts`)

Before:

- `guardSocialStart` (`/sign-in/social`): rule 5 of section 2.13.
- `guardBodies`: `/sign-in/email` with a `callbackURL` is refused; `trustDevice: true` on the
  two-factor routes is refused.
- `passwordRules` (`/email-otp/reset-password`): section 2.12.
- `limitPasswordTries` (`/sign-in/email`).
- `gateSession`: for every allowed route that works inside a session
  (`/organization/accept-invitation`, `/two-factor/*` without a challenge, passkey
  registration and deletion): an `insufficient` session is refused; a `pending` session may
  only reach `/two-factor/enable`, `/two-factor/verify-totp`, `/get-session`, `/sign-out`;
  `/two-factor/enable`, `/two-factor/disable`, `/two-factor/generate-backup-codes`,
  `/passkey/generate-register-options`, `/passkey/verify-registration` and
  `/passkey/delete-passkey` need `assertFreshSignIn(session, 900)`.

After:

- the step cookie is written when the library answers with its two-factor challenge and when
  `/sign-in/social` starts; it is cleared when a session is created;
- after a first correct enrolment code: `signin_sessions_end_weak`;
- after `/passkey/verify-registration`: `signin_session_add_passkey`;
- a notice email to the person after: password set, authenticator added, authenticator
  removed, passkey added, passkey removed.

### 4.4 Router and allow-list (`allow-list.ts`, `router.ts`)

`authRouter` passes a request to the library only when all three hold; otherwise 404 without
reaching the library:

1. method and exact path are in `AUTH_ALLOWED`;
2. the path is not in `AUTH_PLATFORM_ONLY`, or the host is the platform address;
3. the method the route belongs to (`AUTH_ROUTE_METHOD`) is in `deployedMethods()` and, on a
   tenant host, in that tenant's effective policy (`email-code` routes: in the policy; `totp`
   routes: `totp` deployed).

| Route | Method | Hosts |
| --- | --- | --- |
| The six of today (`POST /email-otp/send-verification-otp`, `POST /sign-in/email-otp`, `GET /get-session`, `POST /sign-out`, `POST /organization/accept-invitation`, `POST /stripe/webhook`) | the first two: `email-code`; the others: none | any |
| `POST /sign-in/email`, `POST /email-otp/request-password-reset`, `POST /email-otp/reset-password` | `password` | any |
| `POST /two-factor/enable`, `POST /two-factor/verify-totp`, `POST /two-factor/verify-backup-code` | `totp` | any |
| `POST /two-factor/disable`, `POST /two-factor/generate-backup-codes` | `totp` | platform only |
| `GET /passkey/generate-authenticate-options`, `POST /passkey/verify-authentication`, `GET /passkey/generate-register-options`, `POST /passkey/verify-registration`, `POST /passkey/delete-passkey` | `passkey` | platform only |
| `POST /sign-in/social` | `google` or `microsoft` (by the body, in `guardSocialStart`) | platform only |
| `GET /callback/google`, `GET /callback/microsoft` (the library's `GET /callback/:id`, expanded by `AUTH_CALLBACK_PROVIDERS`) | `google`, `microsoft` | platform only |

Everything else the instance registers stays in `AUTH_BLOCKED`, among them
`POST /callback/:id`, `GET /error`, `POST /sign-up/email`, `POST /change-password`,
`GET /list-sessions`, `POST /revoke-session` and its siblings, `POST /link-social`,
`POST /unlink-account`, `GET /passkey/list-user-passkeys`, `POST /passkey/update-passkey`,
`POST /two-factor/send-otp`, `POST /two-factor/verify-otp`, `POST /two-factor/get-totp-uri`.
(The library's session list returns tokens; devices and passkeys are listed by our own
procedures.)

### 4.5 Route `GET /api/signin/options` (`packages/server/src/routes/signin.ts`, stage `host`)

No session needed. On a tenant host: that tenant. On the platform address: the platform, or
with `?workspace=<host>` the tenant that host resolves to (the parameter is ignored on a
tenant host; an unknown host gives `workspace: null`). Output:

`{ methods: Method[], workspaceMethods: Method[] | null, secondFactor: 'optional' | 'required',
remember: boolean, authenticator: boolean, platformUrl: string, platformDomain: string,
workspace: { tenantId: string, host: string, name: string } | null, session: 'none' |
'pending' | 'full' }`

`methods` is what this page offers and accepts. `secondFactor` and `remember` describe the
host's own policy. `authenticator` says whether `totp` is deployed. With `workspace` on the
platform address, `methods` stays the platform's own and `workspaceMethods` lists what that
workspace accepts, so the page can mark them ("Acme accepts: passkey"); otherwise it is null.
The answer tells nothing a visitor of the tenant's own sign-in page cannot see.

### 4.6 Procedures (`packages/api-contract/src/contract/signin.ts`, `packages/server/src/procedures/signin.ts`)

`Policy = { methods: Method[], secondFactor: 'optional' | 'required', idleMinutes: number,
rememberIdleDays: number | null, absoluteHours: number }`.

| Procedure | Meta | Input | Output |
| --- | --- | --- | --- |
| `signin.policyGet` | feature `core`, scope `tenant`, grant `manageMembers`, effect `read`, `lockExempt` | none | `{ policy: Policy, isDefault: boolean, version: number, editable: boolean, available: { methods: Method[], secondFactor: boolean } }` |
| `signin.policySet` | feature `signin.policy`, scope `tenant`, grant `manageMembers`, effect `change` | `{ policy: Policy, version: number, dryRun?: boolean }` | `{ version: number, applied: boolean, sessionsEnded: number }` |
| `signin.policyLoosen` | feature `core`, scope `tenant`, grant `manageMembers`, effect `change`, `lockExempt` | `{ version: number, drop: ('secondFactor' \| 'ssoRequired' \| 'methods' \| 'limits')[], reason?: string }` | `{ version: number }` |
| `signin.sessionsEnd` | feature `core`, scope `tenant`, grant `manageMembers`, effect `change`, `lockExempt` | `{ userId: string }` | `{ ended: number }` |
| `signin.account` | feature `core`, scope `app`, effect `read` | none | `{ email: string, deployed: string[], password: boolean, authenticator: boolean, providers: ('google' \| 'microsoft')[], passkeys: { id: string, name: string \| null, createdAt: string, deviceType: string, backedUp: boolean }[], fresh: boolean }` |
| `signin.devices` | feature `core`, scope `app`, effect `read` | none | `{ devices: { id: string, host: string \| null, workspace: string \| null, userAgent: string \| null, createdAt: string, lastActiveAt: string, expiresAt: string, methods: string[], current: boolean }[] }` |
| `signin.deviceEnd` | feature `core`, scope `app`, effect `change` | `{ sessionId: string }` | `{ ended: boolean }` |
| `signin.devicesEndOthers` | feature `core`, scope `app`, effect `change` | none | `{ ended: number }` |

- `signin.policySet`: `SIGNIN_REQUIRED` (`reason: 'fresh'`) when the sign-in is older than 15
  minutes; `CONFLICT` when `version` is not the stored one (0 when there is no row);
  `VALIDATION` with issue codes `no_method`, `method_unavailable` (not deployed or the tenant
  lacks `signin.methods`), `needs_second_factor`, `second_factor_unavailable`, `limits`
  (`idleMinutes * 60 > absoluteHours * 3600`, `rememberIdleDays * 24 > absoluteHours`, or
  outside the ranges of section 3.4), `own_session` (the caller's own session would not
  satisfy the new policy: sign in the new way first; this keeps an admin from locking
  themselves out). With `dryRun` it validates and returns the count without writing. Otherwise:
  `commitChange` (upsert, `version + 1`; audit action `signin.policy_set`, object kind
  `signin_policy`, detail the old and new policy; outbox topic `signin.policy_changed`), then
  `applyPolicy(tenantId, <caller's token>)`. The outbox handler
  `outboxHandlers['signin.policy_changed']` (`packages/server/src/cron.ts`) calls
  `applyPolicy(tenantId)` again, so a crash between commit and apply loses nothing.
- `signin.policyLoosen` (J-3): drops parts of the saved policy, with or without `signin.policy`; no value
  gets stricter. Without `signin.sso`, dropping what made the rule rely on company sign-on ends that way
  in and its sessions, and the emailed code is accepted instead. `NOT_FOUND` without a row, `SIGNIN_REQUIRED` and `CONFLICT` as above; a
  support session must give a `reason`, which the workspace's audit log keeps.
- `signin.sessionsEnd`: `NOT_FOUND` when the user is not a member of this tenant; a
  `commitChange` that writes only the audit row (action `signin.sessions_ended`, object kind
  `member`), then `signin_sessions_end_in_tenant`. It is `lockExempt`: ending sessions is safe
  in every billing stage.
- `signin.deviceEnd` answers `ended: false` for a session that is not the caller's.
- `tenants.handoff` (`packages/api-contract/src/contract/tenants.ts`,
  `packages/server/src/procedures/tenants.ts`): input `{ tenantId, host?: string, next?:
  string }`. The target is a workspace of `tenants.mine`, or a tenant where
  `signin_invitation_open` holds for the caller's address and the address is verified;
  otherwise `NOT_FOUND`. `host` must resolve to the tenant (`NOT_FOUND` otherwise). The
  pre-check of section 2.9 answers `SIGNIN_REQUIRED` with `{ reason: 'policy' |
  'second-factor', methods, secondFactor }`. Then `signin_handoff_create`.
  `packages/server/src/procedures/signup.ts` uses `signin_handoff_create` too.
- `GET /api/handoff/redeem` (`packages/server/src/routes/handoff.ts`, `redeemSelf`):
  `handoff_redeem`, then `signin_handoff_proof`, member or open invitation, the rule of
  section 2.9, `createHandoffSession(userId, tenantId, handoffId, { methods, authenticatedAt,
  remember })`, redirect to `next` or `/`. A refusal is a 4xx as today.
- `me.get` gains `signIn: { methods: string[], authenticatedAt: string, accountUrl: string |
  null }` (`accountUrl` is null while the deployment is dormant).
- Error code `SIGNIN_REQUIRED` (`packages/api-contract/src/errors.ts`): status 403, data
  `{ reason: 'second-factor' | 'fresh' | 'policy', methods?: string[], secondFactor?: boolean
  }`. `packages/server/src/middleware/session.ts` answers it with `reason: 'second-factor'`
  for a `pending` session on every procedure.
- Feature keys in `packages/config/src/features.ts`: `signin.methods`, `signin.policy`. No
  plan holds them until the owner gives them.

Emails (`packages/server/src/emails/`): `password-code.tsx` (the code to set a password) and
`security-notice.tsx` (one template, six texts, the sixth for "removed by support"); texts in
`packages/server/src/emails/locales/en.json`. No job is added. One event:
`signin.policy_changed`.

### 4.7 Staff (the four staff packages only)

- `packages/server-admin/src/auth/instance.ts`: the passkey plugin; an after-hook on
  `/passkey/verify-authentication` writes the second-factor mark. `allow-list.ts` gains
  `GET /passkey/generate-authenticate-options`, `POST /passkey/verify-authentication`,
  `GET /passkey/generate-register-options`, `POST /passkey/verify-registration`,
  `GET /passkey/list-user-passkeys`, `POST /passkey/delete-passkey`. `router.ts`: the last
  four answer 401 unless `readStaffSession` accepts the session; registration and deletion
  also need a session no older than 900 s. The old adapter gains the model `passkey`.
- `packages/api-contract-admin/src/contract.ts`: router `signin` with
  `authenticatorRemove: adminProcedure('tenants.write')`, input `{ tenantId: string, userId:
  string }`, output `{ removed: boolean, sessionsEnded: number }`.
  `packages/server-admin/src/procedures/signin.ts` checks that the user is a member of that
  tenant, then (SQL in `packages/server-admin/src/auth/users.ts`) deletes the `auth.two_factor`
  row, sets `two_factor_enabled` false, deletes the person's sessions, writes a staff audit
  row and sends the notice email.
- `apps/admin`: a passkey button on `src/views/login.tsx`; a page `src/views/passkeys.tsx`
  (route `/passkeys`: list, add, remove); "Remove authenticator" with a confirmation in
  `src/views/tenants/members.tsx`.

### 4.8 Client (`apps/client`)

- `src/views/login.tsx` reads `GET /api/signin/options` and shows what it lists. With one
  method (`email-code`) it looks exactly as today. Otherwise: the address field with "Email me
  a code", a password field with "Set or reset password", buttons for passkey, Google and
  Microsoft, the "Stay signed in" box, and under the form the line `auth:securedBy` with the
  platform's domain (REQUIREMENTS C7; the tenant's logo and colours stay). On the platform
  address with `workspace`, the heading names the workspace; after sign-in the page calls
  `tenants.handoff` and follows the link, or shows what `SIGNIN_REQUIRED` says is missing.
  With `method=google` or `microsoft` it starts that sign-in at once; with `method=passkey`
  it shows one button (browsers want a press).
- `src/views/login-second-factor.tsx`: the code step (authenticator or backup code), and the
  enrolment for a `pending` session (QR code and secret, first code, then the backup codes).
- `src/views/login-password.tsx`: address, emailed code, new password.
- `src/views/account.tsx`, route `/account`, platform address only: password, authenticator
  and backup codes, passkeys, linked accounts (shown, not editable), devices. Actions that
  need a fresh sign-in say so and link to `/login?next=/account`.
- `src/views/settings/sign-in.tsx`, route `/settings/sign-in`, linked from the members
  settings when the tenant has `signin.policy`: the policy form; before saving it calls
  `signin.policySet` with `dryRun` and shows "N sessions will be signed out". Data as
  `src/views/settings/members.tsx` gets it.
- `src/views/settings/members.tsx`: "Sign out of this workspace" per member
  (`signin.sessionsEnd`).
- The user menu of `src/views/shell.tsx` shows "Account security" (`me.get`'s `accountUrl`)
  when it is not null.
- `src/api.ts`: the new calls; `src/passkey.ts`: the only importer of
  `@simplewebauthn/browser`, loaded only by the platform's login and account views (a static
  path, split by the bundler), so the shell does not grow (K6).
- Every text is in `packages/i18n/locales/en.json` under `auth:` and `settings:`; layout uses
  `start` and `end`.

## 5. Isolation, sign-in and permissions

Every step of this part that changes the following ships only after an independent review by
an agent that did not see the work (REQUIREMENTS section 12); the report is
`autobuild/reports/<step>.review.md`.

### 5.1 What changes

- New ways to obtain a session (password, passkey, Google, Microsoft, second-factor step).
- The session row decides its own lifetime; the library no longer extends it.
- The hand-off carries proof and may be refused; invited people may be handed over.
- A tenant policy can refuse and end sessions.
- The allow-list grows, is split by host, and is gated by the switches.
- The client role can call new functions on sign-in data (no table grant).
- One new tenant table and three new tenant procedures; one new error code.
- Staff: a passkey can replace email code plus authenticator; staff can remove a person's
  authenticator.

### 5.2 Attack cases for the isolation suite (K1)

In `packages/server/test/isolation/cross-cutting.test.ts` unless another file is named; titles
start with `signin:`.

1. Tenant table `signin_policy`: rows of B are invisible and unwritable for A
   (`tables.test.ts`, through the row factory).
2. `signin.policyGet`, `signin.policySet`, `signin.sessionsEnd` with a session of B on A's
   host: 401 (`procedures.test.ts`, inputs in `packages/server/test/isolation-inputs/signin.ts`).
3. `signin.sessionsEnd` on A with the id of a person who is only in B: `NOT_FOUND`, and that
   person's session on B still works.
4. `signin_sessions_apply_policy` and `signin_sessions_end_in_tenant` with A's id leave every
   session of B and of the platform address untouched.
5. After A tightens its policy, a member's session on A answers 401 and the same person's
   session on B still works.
6. A hand-off whose carried methods A's policy refuses: 4xx, no cookie, no session, token
   spent. The same for a hand-off whose sign-in is older than A's idle or total limit.
7. Extra fields in the input of `tenants.handoff` (`methods`, `authenticatedAt`, `remember`)
   change nothing in the hand-off row.
8. `tenants.handoff` for a tenant where the caller is neither member nor invited, or is
   invited under another address: `NOT_FOUND`. With `host` of tenant B and `tenantId` of A:
   `NOT_FOUND`.
9. `next` of `//evil.example`, `https://evil.example`, `/\evil.example`, 600 characters:
   the redirect goes to `/`.
10. Every platform-only route on a tenant host: 404. Every new route on every host while
    `SIGNIN_METHODS` is empty: 404. A password route on a tenant whose policy lacks
    `password`: 404.
11. A session without a second factor whose user has an authenticator: 401 on every tenant
    and app procedure and on `/organization/accept-invitation`.
12. An enrolment-only session: `SIGNIN_REQUIRED` on every tenant procedure; refused on
    `/organization/accept-invitation`.
13. `signin.deviceEnd` with another person's session id: `ended: false`, the session lives.
14. `GET /api/signin/options?workspace=<B's host>` on A's host answers for A.
15. `auth_session_update` cannot raise `expires_at` past the limits; a patch naming one of
    the six new columns fails; `signin_session_touch` on a support session or an unknown
    token returns null (`sign-in-tables.test.ts`).
16. As `erp_client`: every verb on `auth.two_factor`, `auth.passkey` and `staff.passkey` fails
    with 42501; no new function returns rows without its key; `auth_account_insert` with a
    provider outside the three fails and with tokens stores none (`sign-in-tables.test.ts`).

K1 then counts one more tenant table and three more tenant procedures than at the start.

### 5.3 The permission matrix (K2)

K2 is the record store's matrix (frozen, 737 cases). This part adds no case and must keep it
at 100 %. The grant and step-up checks of the three procedures are in
`packages/server/test/procedures/signin.test.ts`: a member without `manageMembers` gets
`FORBIDDEN` on all three; a stale sign-in gets `SIGNIN_REQUIRED` on `policySet`; a stale
`version` gets `CONFLICT`; a tenant without `signin.policy` gets `NOT_FOUND`
(on `policyGet` only while nothing is saved: `signin-loosen.test.ts`).

### 5.4 The takeover matrix (`packages/server/test/auth/signin-takeover.test.ts`)

Each row must end with no session and, where it says so, no new row:

- Google: address not verified (no person created); wrong audience, issuer, nonce, signature;
  expired token; `state` used twice; `idToken` posted straight to `/sign-in/social`; an
  absolute `callbackURL`; the callback on a tenant host; a person who has an authenticator; a
  local person whose address is not verified here.
- Google, the good path for contrast: a known subject id signs in its own person even when the
  address in the token is another person's.
- Microsoft: `email` present without any verified claim; `tid` and issuer that do not match.
- Password: 11 wrong tries (the 11th gets the same answer without a check); unknown address
  and "no password" indistinguishable in status, body and (within 50 ms) time; reset for an
  unknown address answers the same and sends nothing; a reset code used twice; password equal
  to the address; `/sign-up/email` and `/change-password` are 404.
- Second factor: 5 wrong codes kill the challenge; 10 lock the account for 15 minutes; a
  backup code works once; `trustDevice: true` is refused; the second step without the step
  cookie, or with another person's, is refused.
- Passkey: a response made for another origin or `rpID`; without user verification; with a
  counter that went back; registration in a session older than 15 minutes, in an
  enrolment-only session, in a session without a second factor; deleting another person's
  passkey. Responses are built by a software authenticator in
  `packages/server/test/auth/webauthn-fake.ts` (ES256, attestation `none`).
- Staff: an unmarked staff session cannot reach the four passkey routes that need a session.

### 5.5 What the independent reviewer must examine

- **Functions and grants (T05S02):** every body for a path beyond its key; `search_path`; no
  dynamic SQL; that `auth_account_insert` cannot store a token or another provider; the cap in
  `auth_session_update`; that no new column is writable by patch; the frozen allow-list.
- **Switches and allow-list (T05S03):** `effectivePolicy` against the table of section 2.5,
  above all the fallbacks; every registered route is in exactly one list; the three
  conditions are checked before the library is reached; nothing new is reachable while
  dormant; the route patterns (`/callback/:id`) cannot be widened by encoding or case.
- **Session rule (T05S04):** that no request input reaches `methods`, `authenticated_at`,
  `idle_seconds`, `absolute_expires_at` or `pending`; that `remember` only selects a limit;
  that the library no longer extends sessions; old sessions; the per-request cost.
- **Hand-off (T05S05):** the acceptance rule and its clock; invited people (address match,
  verified, expiry); `next` and `host`; that the frozen behaviour tests still prove what they
  proved; support hand-offs untouched.
- **Policy (T05S06):** the grant and step-up; `own_session`; the race with a sign-in; that a
  looser policy lengthens nothing; the validation of the unlockable combinations.
- **Password (T05S07):** no way to set a password without the emailed code; the equal
  answers; the limits; that nothing is logged.
- **Second factor (T05S08):** R-A on every session-creating path, including the hand-off and
  future ones (the check is in the session hook, not per route); the step cookie; the
  enrolment-only session; the end of weak sessions.
- **Passkeys (T05S09):** origin and `rpID`; user verification; the freshness gate being ours;
  `signin_session_add_passkey`.
- **Staff (T05S10):** the router gate before the library; the mark; who may remove an
  authenticator and what is written and sent.
- **Google and Microsoft (T05S13):** the six rules of section 2.13, above all the verified
  address and the Microsoft claims; that the stand-in settings cannot be set in a hosted
  environment; that no token is stored.
- **Account and devices (T05S11):** that a person reaches only their own sessions and
  credentials.
- **The whole (T05S17):** the flows end to end against `docs/THREAT_MODEL.md`.

## 6. Frozen contract clauses changed

Each change follows T00's guard: `pnpm contract:record`, one `- CONTRACT` line per file at the
end of `docs/DECISIONS.md` (clause, reason, review report), and
`node tools/checks/frozen.mjs --reviewed` in the acceptance step. The wording is added to the
clauses as T01A leaves them.

| File | Clause | New wording, and why | Step |
| --- | --- | --- | --- |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.3 | `EXECUTE` entries for the functions of section 3.2 (the `auth_*` ones and the `signin_*` ones). They are the sign-in boundary, so they are in the frozen list, as T01A's are | T05S02 |
| `docs/contracts/tenancy.md` | §1.3 | Added: "`auth.account` holds one row per password (`provider_id` `credential`, the hash in `password`) and per linked Google or Microsoft account (`provider_id` `google` or `microsoft`, `account_id` the provider's subject id). No provider token is stored: the token columns and `scope` stay null. `auth.two_factor` and `auth.passkey` hold authenticator secrets and passkeys. Further columns: on `session`, `methods`, `authenticated_at`, `remember`, `idle_seconds`, `absolute_expires_at`, `pending`; on `user`, `two_factor_enabled`." The functions of section 3.2 join the table, and the residual risk gains the sentence of section 3.2. The words "no password or social accounts" go. Why: F11 stores them | T05S02 |
| same file | §7 | "plugins: email code, organization, Stripe, two-factor, passkey, generic OAuth (Google); the Microsoft provider; email and password with sign-up off." "Sessions last 30 days" becomes "A session lasts as §6.4 says." | T05S03 |
| same file | §7.1 | "`authRouter` passes a request to `auth.handler` only when (a) its method and exact path are in `AUTH_ALLOWED`, (b) the path is not in `AUTH_PLATFORM_ONLY` or the hostname is `app.<domain>`, and (c) the sign-in method the route belongs to (`AUTH_ROUTE_METHOD`) is switched on for the deployment (`SIGNIN_METHODS`) and, on a tenant host, accepted by that tenant's sign-in policy. Everything else answers `404` without reaching the library. Every route the instance registers is in exactly one of `AUTH_ALLOWED` and `AUTH_BLOCKED`." Then the table of section 4.4. "No other route is ever added to `AUTH_ALLOWED`" becomes "A route is added to `AUTH_ALLOWED` only by a change that names it, is recorded in `docs/DECISIONS.md` and is independently reviewed." Why: F11 needs the routes; the containment stays | T05S03 |
| `packages/server/test/contract/auth-routes.test.ts` | §7.1, §1.3 | It pins the full allowed list, `AUTH_PLATFORM_ONLY` and `AUTH_ROUTE_METHOD` instead of exactly five routes; keeps "every registered route is in exactly one list"; adds: each platform-only route answers 404 on a tenant host, and each new route answers 404 on every host while dormant | T05S03 |
| `docs/contracts/tenancy.md` | §6.1 | Added: "The row also carries how the person proved who they are (`methods`), when (`authenticated_at`) and its limits (`remember`, `idle_seconds`, `absolute_expires_at`). They are set when the session is created, from the route that created it or from the hand-off row. No request input reaches them, except the stay-signed-in choice, which only selects between two limits the policy allows." | T05S04 |
| same file | §6.4 (new) | "A session ends at `expires_at`. Only `platform_api.signin_session_touch` moves it, never past `absolute_expires_at` and never further than `idle_seconds` from now; `auth_session_update` caps a raise the same way; the library's own renewal is off. A support session is never extended." | T05S04 |
| same file | §6.6 (new) | "A person who has an authenticator gets a session only from a passkey, or from another first factor followed by the authenticator or a backup code, on every host. A session that lacks it is treated as absent." | T05S04 |
| same file | §6.3 | "`tenants.handoff` (input `{ tenantId, host?, next? }`, on `app.<domain>`) calls `signin_handoff_create` with the methods, the sign-in time and the stay-signed-in choice of the calling session and returns `https://<host>/api/handoff/redeem?token=<token>` (with `&next=<path>` when given); `host` must resolve to that tenant. The caller is a member of the tenant or holds an open invitation to it for their verified address. `GET /api/handoff/redeem` hashes the token and calls `handoff_redeem`, then `signin_handoff_proof`; for a `self` hand-off whose `tenant_id` is this hostname's tenant, whose user is a member or so invited, and whose carried sign-in satisfies the tenant's policy and limits (§6.5), it creates a session for that user with that `tenant_id` and the carried `methods` and `authenticated_at`, sets the host-only cookie and redirects to `next` (a path on this host) or `/`. A used, expired, unknown or foreign token, or a sign-in the policy refuses, gets a `4xx` answer, no cookie and no session. A hand-off without methods counts as an emailed-code sign-in made when it was created." | T05S05 |
| same file | §3 | Two rows: `signin_handoff_create`, `signin_handoff_proof` (section 3.2). The rows of `handoff_create` and `handoff_redeem` do not change | T05S05 |
| same file | §6.5 (new) | "Each tenant has a sign-in policy (`tenant.signin_policy`, or the default without a row): the first factors it accepts, whether a second factor is required, the idle and total limits. A session on a tenant host is created only when its methods satisfy the policy, by sign-in on that host or by hand-off. When the policy becomes stricter, the tenant's sessions that no longer satisfy it are deleted and the limits of the others are shortened. Support sessions are outside the policy and keep their one-hour limit." | T05S06 |

Expected to pass unchanged: `session-handoff.test.ts`, `session-tenant.test.ts`,
`auth-hooks.test.ts`, `client-role.test.ts`, `platform-api.test.ts`, and every permissions
contract. If one needs a change, it is recorded like the others and named in the step report.
`GRANT_KEYS` and `STAFF_PERMISSIONS` do not change.

## 7. What people using the app notice

| When | Who | What | How it is kept small |
| --- | --- | --- | --- |
| The release | nobody | Nothing. Same page, same sessions | Dormant by default; cookie and secret unchanged; old sessions read through the null rules |
| From the release on | a person signed in without a break for more than 90 days | Signs in once | At least 30 days' notice in effect: the limit of an old session is set at its next use to the later of 90 days from its start and 30 days from then |
| The owner switches methods on for a tenant | its users | New buttons; a "Stay signed in" box. Unticked, a new sign-in lasts 12 hours without use | Sessions that exist keep their 30 days. The box remembers its last state on the device |
| An admin tightens the policy | users whose session no longer satisfies it | Signed out of that workspace once; the sign-in page shows what is accepted | The admin sees the count before saving; their own session must satisfy the new policy first; other workspaces of the same person are untouched |
| An admin requires a second factor | users without one | At the next sign-in they set up an authenticator on the workspace's page (about a minute), or use a passkey | Enrolment is in the flow; ten backup codes |
| A person adds an authenticator | that person | Their other sessions without it end; Google and Microsoft sign-in stops working for them | Said on the page before they confirm |
| A person sets a password | that person | Signed out everywhere | Said on the page |
| Passkey, Google, Microsoft | the user | The browser shows the platform's address for a moment and returns | One press on the tenant's page; the tenant's name is shown on the platform page; C7 allows it |

A change of `AUTH_SECRET` now also makes authenticator secrets unreadable, and a change of
`APP_DOMAIN` makes passkeys unusable; both go into `docs/RUNBOOK.md`.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

**Stand-in identity provider:** `tools/idp-mock/server.mjs` (model: `tools/stripe-mock/server.mjs`),
port 12112 (`PORTS.idpMock` in `tools/dev/lib.mjs`), started by `tools/dev/stack.mjs` for the
targets `dev` and `e2e`. It signs tokens with a key pair made at start.

- Google shape: `/google/.well-known/openid-configuration`, `/google/authorize`,
  `/google/token`, `/google/jwks`, `/google/userinfo`.
- Microsoft shape: `/microsoft/common/oauth2/v2.0/authorize`, `/microsoft/common/oauth2/v2.0/token`,
  `/microsoft/common/discovery/v2.0/keys`; tokens with `tid`, `oid` and the matching `iss`.
- Control: `POST /control/next` with `{ provider, sub, email, emailVerified, verifiedPrimary?:
  string[], tid?, fault?: 'audience' | 'issuer' | 'nonce' | 'signature' | 'expired' }` sets
  what the next authorize returns; `POST /control/reset`.
- The stack sets `GOOGLE_OIDC_DISCOVERY_URL`, `MICROSOFT_AUTHORITY`, the four client values
  (any text) and `SIGNIN_METHODS` to all five for `dev` and `e2e`. It listens on localhost
  only.

**Passkeys in tests:** Chromium's virtual authenticator (through the browser's debugging
protocol) in the browser suite; `webauthn-fake.ts` in the server suite. No device is needed.

**Lines to add** (added lines only; the documents step writes them):

- Section 2 (accounts): "Google sign-in. In Google Cloud: a project, the OAuth consent screen
  (external, the platform's name and logo, the authorised domain `vanyre.ai`),
  an OAuth client of type web application with the redirect address
  `https://app.vanyre.ai/api/auth/callback/google`. Publish the consent screen.
  Result: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`."
- Section 2: "Microsoft sign-in. In Microsoft Entra: an app registration for accounts in any
  organisational directory and personal Microsoft accounts; redirect address (web)
  `https://app.vanyre.ai/api/auth/callback/microsoft`; under token
  configuration add the optional ID-token claims `email`, `verified_primary_email` and
  `verified_secondary_email`; a client secret (note its end date and renew it before);
  publisher verification. Result: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`."
- Section 5 (environment variables, client API): the four values above and `SIGNIN_METHODS`;
  "never set `GOOGLE_OIDC_DISCOVERY_URL` or `MICROSOFT_AUTHORITY` on a hosted project: the
  API refuses to start".
- Section 9 (live checks): "`pnpm test:live signin-google` and
  `pnpm test:live signin-microsoft` (each: the provider accepts our authorize address, and a
  token request with a made-up code is answered `invalid_grant`, not `invalid_client`). Then
  sign in once by hand with each, and once with a passkey on a phone and on a laptop."
- Section 12 (before the first paying customer): "Switch sign-in methods on: set
  `SIGNIN_METHODS=password,passkey,totp,google,microsoft`, then give tenant number one the
  keys `signin.methods` and `signin.policy` in the admin app, try every method, then add the
  keys to the plans that should have them."
- Section 11 (notes): "Changing `AUTH_SECRET` signs everyone out and makes every
  authenticator unusable. Changing `APP_DOMAIN` makes every passkey unusable."

## 9. Tests and measurements

### 9.1 Library facts (T05S01, `packages/server/test/auth/signin-library-facts.test.ts`)

Run against a scratch instance on the library's memory adapter, so they need no table. The
result, with the recorded adapter calls, is written to `docs/research/sign-in-methods.md`.

| # | Fact | If it fails |
| --- | --- | --- |
| L1 | `@better-auth/passkey` 1.7.29 loads with the installed library; its routes and fields are those of sections 3.1 and 4.4 | Pin the version that matches; correct the lists |
| L2 | With `rpID` and `origin` set, a response for another origin or `rpID` is refused although any host is allowed | Passkeys stay out of `BUILT_METHODS`; reported |
| L3 | `userVerification: 'required'` is enforced when a registration and a sign-in are verified | A before-hook reads the flags byte of the posted authenticator data and refuses without the user-verified bit |
| L4 | The two-factor challenge fires after `/sign-in/email-otp` with the widened matcher; no session row or session cookie exists before the code; failures are counted per challenge and per account | The staff wrapper is the model; if the per-account count is missing, `limitPasswordTries`' counter is reused for codes |
| L5 | `allowPasswordless: true` lets a person without a password enable and disable the authenticator | A before-hook supplies the check itself and the routes are called server-side |
| L6 | During enrolment, `session.create.before` sees the route and the old session | The hook reads the request's session cookie through `requestScope` and `auth_session_by_token` |
| L7 | `/sign-in/email`: wrong password, unknown address and no password give the same status and body; `disableSignUp` refuses sign-up | An after-hook normalises the answer |
| L8 | `/email-otp/request-password-reset` answers the same for an unknown address and sends nothing; `/email-otp/reset-password` creates the `credential` account when there is none, marks the address verified and ends the sessions | The after-hook creates the account with `auth.$context.password.hash` and `auth_account_insert`, and calls `auth_session_delete_by_user`; `requireEmailVerification` is dropped (a password exists only after a code) |
| L9 | `genericOAuth` with id `google` and a discovery address runs through `/sign-in/social` and `/callback/google` and refuses a token with a wrong signature, issuer, audience, nonce or expiry | Provider id `google-oidc`; the redirect address in section 8 changes with it |
| L10 | The Microsoft provider works against the stand-in through `authority` and checks `tid` against the issuer | `genericOAuth` with id `microsoft`, fixed addresses and our own `getUserInfo` that verifies the token and the issuer pattern |
| L11 | An unverified provider address creates no person and no link; `user.create.before` can refuse at `/callback/*` | The callback is wrapped: the session and rows of a refused sign-in are deleted before the redirect |
| L12 | With `updateAccountOnSignIn: false` and null token columns, sign-in works again and again | Tokens are nulled in `auth_account_update` too |
| L13 | `disableSessionRefresh` stops every change of `expires_at`; `session.create.before` may set `expiresAt` and the additional fields | `updateAge` is set to the session's whole life; the cap in `auth_session_update` holds anyway |
| L14 | Passkey sign-in and the callback create their session through `session.create.before` with the route visible | The method is taken from `requestScope` (the request's path), which the wrapper always has |
| L15 | The adapter calls (model, operation, key) of every new allowed route | They become the list of section 3.2 |
| L16 | On the staff instance an after-hook on `/passkey/verify-authentication` can write the mark | The staff router wraps the response and writes it |

### 9.2 Suites

- `packages/db/test/signin-functions.test.ts`: each function of section 3.2 as `erp_client`.
- `packages/server/test/auth/`: `signin-policy.test.ts` (the table of section 2.5),
  `signin-session.test.ts` (limits, touch with a fake clock, the 90 % rule, old sessions),
  `signin-existing-sessions.test.ts` (rows shaped as before the release stay valid),
  `signin-handoff.test.ts`, `signin-password.test.ts`, `signin-second-factor.test.ts`,
  `signin-passkey.test.ts`, `signin-social.test.ts`, `signin-takeover.test.ts` (section 5.4),
  `signin-routes.test.ts` (the three router conditions for every route and host kind).
- `packages/server/test/procedures/signin.test.ts`; `packages/server-admin/test/auth/passkey.test.ts`;
  `packages/server-admin/test/auth/routes.test.ts` (extended);
  `packages/server-admin/test/support/authenticator-remove.test.ts`.
- K1: section 5.2. T01A's census (`packages/server/test/auth/census.test.ts`) must hold with
  the new keys.
- Browser (`e2e/`): `signin-password.spec.ts`, `signin-second-factor.spec.ts`,
  `signin-passkey.spec.ts` (virtual authenticator), `signin-social.spec.ts` (stand-in),
  `signin-policy.spec.ts` (tighten, the count, the sign-out, the invited person into a
  passkeys-only workspace), `signin-account.spec.ts` (devices), `admin/passkey.spec.ts`.
  `e2e/signin.spec.ts` must pass unchanged. `e2e/a11y` scans the new screens.
- Live (skipped without the accounts): `packages/server/test/live/signin-google.live.test.ts`,
  `signin-microsoft.live.test.ts`.
- Tools: `tools/idp-mock/test/server.test.ts`.

### 9.3 KPIs and acceptance

K1 and K2 with `--gate`; K4 because migrations are added; K3 because every request reads the
session (it must cost no extra statement; a test counts the statements of one request); K6
because the client grows (the shell must not); K5 and K7 once, not worse.

Acceptance: `pnpm verify`; `pnpm test:e2e`; `pnpm test:a11y`; `pnpm kpi:k1 --gate`;
`pnpm kpi:k2 --gate`; `pnpm kpi:k3`; `pnpm kpi:k4 --gate`; `pnpm kpi:k5`; `pnpm kpi:k6`;
`pnpm kpi:k7`; `pnpm test packages/server/test/auth/signin-takeover.test.ts`;
`pnpm test:contract`; `node tools/checks/frozen.mjs --reviewed`;
`node tools/research/sign-in-library.mjs --check`; `pnpm db:migrate` twice on the dev target.

## 10. Interfaces other parts rely on, and assumptions

**For T12 (company single sign-on, SCIM):**

- `tenant.signin_policy.methods` is free text checked in code; T12 adds `sso` in
  `SIGNIN_FIRST_FACTORS` and in `effectivePolicy`.
- A session's `methods`, `authenticated_at`, `remember`; `satisfies`; `limitsFor`; the session
  hook that derives the method from the route (T12 adds its callback route to the table).
- `signin_handoff_create` and `signin_handoff_proof`; `tenants.handoff` with `host` and
  `next`; the platform page's `?workspace=&method=&next=` address.
- `AUTH_PLATFORM_ONLY`, `AUTH_ROUTE_METHOD`, `BUILT_METHODS`, `SIGNIN_METHODS`.
- `signin_sessions_end_in_tenant` (SCIM deprovisioning) and `signin.sessionsEnd`.
- `tools/idp-mock` (T12 adds a company directory to it).
- `SIGNIN_REQUIRED` and its reasons.

**For every track:** `AuthSession` has `methods`, `authenticatedAt`, `remember`, `pending`;
`assertFreshSignIn(session, seconds)` is the step-up for a sensitive action; a session is
extended only by `signin_session_touch`.

**Assumed of T01A** (`docs/design/part-01.md`; the planner checks them against the code):

- `erp_client` holds no privilege in schema `auth`. The client instance uses
  `functionAdapter` (`adapter-functions.ts`) with `AUTH_KEYS` (`keys.ts`); rows travel as
  `jsonb`; a new table or key needs functions `auth_<table>_<verb>`, a `keys.ts` entry, a line
  in tenancy §1.3 and in `client-role.allow.json`. The staff instance keeps the old adapter.
- `auth_session_insert(p_row jsonb)` accepts every column of the table. `auth_session_update`
  and `auth_user_update` have writable lists and can be replaced with the same signature.
- `auth.session.host` exists and is set at creation and hand-off.
- `TENANT_DOMAIN` and `tenantDomain()` exist; `app.` and `admin.` stay on `APP_DOMAIN`; the
  local stack uses `APP_DOMAIN=localhost:<port>` and `TENANT_DOMAIN=ws.localhost:<port>`, so
  the passkey `rpID` is `app.localhost` locally.
- Procedure meta has `effect`; `TENANT_READ_ONLY` exists; `--gate` and
  `tools/checks/frozen.mjs` exist (T00).
- `redeemSupport` writes `tenant.staff_access` first (item 1.13). This part does not touch it.

**Assumed of parts not built:** no job worker is needed (the one event uses the existing
outbox handlers, wherever T02A puts them). T04 may rework configuration documents; the policy
is not one. T06B decides which plans hold the two keys.

## 11. Corrections

- **Size.** `autobuild/tracks.json` gives T05 6 steps, and the build order 2.5 thousand lines
  of code and 1.8 thousand of tests. The work is 19 steps (12 with a Fable review), about 4.5
  thousand lines of code and 3.5 thousand of tests. The roadmap's estimate left out the
  session rule, the hand-off change, the stand-in and the staff side.
- **Needs.** `needs: ["T01A"]` (as `autobuild/tracks.json` now says) is right, and for more
  than items 1.1 and 1.11: this part also builds on `auth.session.host`, on `effect` in the
  procedure meta and on T00's guard (through T01A). It needs nothing of T01B or T01C. The
  build order's "—" for part 5 is wrong for the build.
- **Split.** One track is right. The steps share the session rule and two frozen files; two
  tracks would collide there.
- **Roadmap, F11:** "confirm library quality first, E1" is step T05S01. Decision 014's
  `__Host-` cookie prefix (also in decision 015) was not adopted here and is since 1 January 2027
  (`__Host-erp`, keeper repairs 16); everybody signed in once more at that release. Decision 014's "passkey required for staff" is not
  adopted (section 2.14). Decision 014's "two-factor for chosen roles" and "fresh credentials"
  stay out (section 1).
- **`autobuild/audit/code-facts-and-contracts.md`** says F11 changes tenancy §7.1, §1.3 and §6
  and two test files. After T01A it also changes `client-role.allow.json` and tenancy §3 and
  §7; `client-role.test.ts` is expected to stay as T01A leaves it.
- **`docs/plan/BUILD_ORDER.md`**, owner work of part 5: besides the two registrations, the
  owner sets `SIGNIN_METHODS` and gives the two feature keys; until then nothing changes.
