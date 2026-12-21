# Sign-in methods: the library facts L1 to L16

Step T05S01 (`docs/design/part-05.md` section 9.1). Each fact was proved by one case of
`packages/server/test/auth/signin-library-facts.test.ts` against scratch Better Auth 1.7.29
instances on the library's memory adapter, configured as design 4.2 (client) and 2.14 (staff) say.
Nothing of the library is mocked: requests go through `auth.handler`, passkey responses come from
the software authenticator `packages/server/test/auth/webauthn-fake.ts` (ES256, attestation
`none`), and Google and Microsoft are stand-ins that answer the library's own discovery, key and
token calls. Run it with `pnpm test packages/server/test/auth/signin-library-facts.test.ts`.

Installed: `better-auth` 1.7.29, `@better-auth/passkey` 1.7.29 (brings `@simplewebauthn/server`
13.3.3), `@simplewebauthn/browser` 13.3.0 (catalog only; its screen is deferred).

## Facts

| # | Result | Evidence | Fallback taken |
| --- | --- | --- | --- |
| L1 | holds | The plugin's id is `passkey` and its version 1.7.29, the version of the installed library's own plugins; it mounts on a client-shaped instance. Its routes are the five of 4.4 plus `GET /passkey/list-user-passkeys` and `POST /passkey/update-passkey` (both blocked). Every route 4.4 allows or names as blocked exists. Its fields are the columns of 3.1, and the two-factor schema is `two_factor` of 3.1 plus `user.two_factor_enabled`; one naming detail is under "Fields" | — |
| L2 | holds | With `rpID: app.erp.test` and `origin: https://app.erp.test` on an instance with `allowedHosts: ['*']`: registration for another origin or rpID is 400 and stores nothing; authentication posted on a tenant host with that host's own origin and rpID, with another origin, or with the parent domain as rpID, is 400 and creates no session; the right response is 200 | — |
| L3 | holds | With `userVerification: 'required'` a registration and an authentication without the UV bit are 400 (no passkey row, no session); the same ceremonies with UV are 200 | — |
| L4 | holds | With the matcher widened as the staff instance does, `/sign-in/email-otp` for a person with a confirmed authenticator answers `{ twoFactorRedirect: true, twoFactorMethods: ['totp'] }`, sets the `two_factor` cookie and expires the session cookie; no session row is left. The library creates a session for the first factor and its after-hook deletes it in the same request, so `session.create.before` runs once at `/sign-in/email-otp` (see "Notes"). Five wrong codes end the challenge (the sixth, even right, is 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`); `failed_verification_count` counts across challenges and at 10 sets `locked_until` 15 minutes ahead; a right code then is 429 `ACCOUNT_TEMPORARILY_LOCKED` | — |
| L5 | holds | `allowPasswordless: true`: a person with no credential account enables (`POST /two-factor/enable` with an empty body), confirms and disables (`POST /two-factor/disable` with an empty body) the authenticator; the row and `two_factor_enabled` follow | — |
| L6 | holds | At the enrolment code (`/two-factor/verify-totp` in a session) `session.create.before` sees `ctx.path` `/two-factor/verify-totp`, `ctx.context.session` is the old session, and the request's session cookie names it. The data handed to the hook is built from the old row: its `created_at` and its additional fields (the old `methods`) come along | — |
| L7 | holds | `/sign-in/email` answers 401 with the same body (`INVALID_EMAIL_OR_PASSWORD`) for a wrong password, an unknown address and a person without a password (the library hashes the given password in all three); `disableSignUp` makes `/sign-up/email` 400 `EMAIL_PASSWORD_SIGN_UP_DISABLED` and creates nobody | — |
| L8 | holds | `/email-otp/request-password-reset` answers 200 `{ success: true }` for an unknown and a known address alike and calls `sendVerificationOTP` (type `forget-password`) only for the known one. `/email-otp/reset-password` for a person without a password creates the `credential` account (`account_id` = the user id), sets `email_verified` and deletes every session of the person (`revokeSessionsOnPasswordReset`); a second reset updates the password | — |
| L9 | holds | `genericOAuth` provider `google` from a discovery address: `POST /sign-in/social` answers the discovered authorization address with `redirect_uri` `https://app.erp.test/api/auth/callback/google`, a nonce and the scopes `openid email profile`; `GET /callback/google` signs in and redirects to the path given. A token with a foreign signature, another issuer, another audience, another nonce or past its expiry ends at `onAPIError.errorURL` with `error=unable_to_get_user_info`, no session and no person; the same subject and address with a sound token then signs in (the control) | — |
| L10 | fails | The built-in provider works against the stand-in through `authority` (authorization and token addresses under it; the account is keyed by `oid`). But in the code flow it only decodes the identity token: the `tid`/issuer check and the signature check of its `idToken` settings run only for an `idToken` posted to `/sign-in/social`. A token whose issuer names another tenant than its `tid`, signed by a key the provider never published, signed in. The fallback's precondition holds: `genericOAuth` takes a provider `microsoft` with fixed addresses and our own `getUserInfo` (jose `jwtVerify` against the keys, audience, issuer `<authority>/<tid>/v2.0`), served at `/callback/microsoft`; it signs the good token in and refuses the wrong issuer and the foreign signature (`?error=unable_to_get_user_info`). For the fallback too, `session.create.before` sees `/callback/:id` with `ctx.params.id` `microsoft` (L14) and the callback's adapter calls are those listed for `GET /callback/microsoft` (L15) | `genericOAuth` with id `microsoft`, fixed addresses and our own `getUserInfo` that verifies the token and the issuer pattern |
| L11 | holds | A Google token with `email_verified: false` for a new address: `user.create.before` runs with `ctx.path` `/callback/:id` and `ctx.params.id` `google`, its refusal ends at the error address, and no person, account or session exists. For a known, locally verified person, an unverified Google address and a Microsoft token with `email` but no verified claim are refused with `account_not_linked`; a Microsoft token listing the address in `verified_primary_email` links the same person | — |
| L12 | holds | With `updateAccountOnSignIn: false` and the account's token columns stored as null (the wrapper does what `auth_account_insert` will), the same Google subject signs in three times; one account row, its six token columns still null, and no update of `account` at all | — |
| L13 | holds | `session.create.before` sets `expiresAt` (one hour) and the six additional fields (`methods`, `authenticatedAt`, `remember`, `idleSeconds`, `absoluteExpiresAt`, `pending`), and the row holds them; `GET /get-session` returns `methods`. With `disableSessionRefresh` that read changes no `expires_at` and makes no session update; the same instance without it moves `expires_at` 90 days out (the contrast) | — |
| L14 | holds | A passkey sign-in runs `session.create.before` with `ctx.path` `/passkey/verify-authentication`; the Google and Microsoft callbacks run it with `ctx.path` `/callback/:id` (the route's pattern) and `ctx.params.id` `google` or `microsoft`, so the method is read from the path and, for a callback, its parameter | — |
| L15 | holds | Every new allowed route of 4.4 was called and its adapter calls recorded by a wrapper around the memory adapter; every call but an insert names a key. The list is under "Adapter calls" and is asserted by the test | — |
| L16 | holds | On a staff-shaped instance (`rpID` `admin.erp.test`), an after-hook on `/passkey/verify-authentication` reads `ctx.context.newSession` and writes the verification row `staff-second-factor-<session id>` with the user id as value; a refused passkey (no UV) writes none | — |

## Adapter calls

Recorded on the routes of design 4.4 that are new, plus `/sign-in/email-otp` with an
authenticator (the challenge adds calls) and the existing code routes for comparison. Model names
are the library's (`twoFactor` is table `two_factor`). The key is every condition of the call in
column names (`credentialID` written `credential_id`, see "Fields"); `eq` is left unnamed, other
operators follow the column; `+ join` names the model the library asks to have joined. An insert
is listed with key `id` (the product's function adapter records a session insert under its write
key `token`). The test also asserts the columns each update writes (below the list).

| Route | Model | Operation | Key |
| --- | --- | --- | --- |
| `POST /email-otp/send-verification-otp` | user | findOne | email |
| | verification | create | id |
| | verification | findMany | identifier |
| `POST /sign-in/email-otp` (no authenticator) | session | create | id |
| | user | findOne | email |
| | verification | consumeOne | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /sign-in/email-otp` (challenge) | session | create | id |
| | session | delete | token |
| | session | findMany | token |
| | twoFactor | findOne | user_id |
| | user | findOne | email |
| | verification | consumeOne | id |
| | verification | create | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /sign-in/email` | session | create | id |
| | user | findOne | email + join account |
| `POST /email-otp/request-password-reset` | user | findOne | email |
| | verification | create | id |
| | verification | findMany | identifier |
| `POST /email-otp/reset-password` (first password) | account | create | id |
| | account | findOne | user_id & provider_id & account_id |
| | session | deleteMany | user_id |
| | session | findMany | user_id |
| | user | findOne | email |
| | verification | consumeOne | id |
| | verification | create | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /email-otp/reset-password` (password change) | account | findOne | user_id & provider_id & account_id |
| | account | updateMany | user_id & provider_id & account_id |
| | session | deleteMany | user_id |
| | session | findMany | user_id |
| | user | findOne | email |
| | verification | consumeOne | id |
| | verification | create | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /two-factor/enable` | account | findOne | user_id & provider_id & account_id |
| | session | findOne | token + join user |
| | twoFactor | create | id |
| | twoFactor | findOne | user_id |
| | twoFactor | update | id |
| `POST /two-factor/verify-totp` (enrolment) | session | create | id |
| | session | delete | token |
| | session | findMany | token |
| | session | findOne | token + join user |
| | twoFactor | findOne | user_id |
| | twoFactor | update | id |
| | user | update | id |
| `POST /two-factor/verify-totp` (challenge) | session | create | id |
| | twoFactor | findOne | user_id |
| | twoFactor | incrementOne | id |
| | twoFactor | update | id |
| | user | findOne | id |
| | verification | consumeOne | id |
| | verification | create | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /two-factor/verify-totp` (challenge, lock) | session | create | id |
| | twoFactor | findOne | user_id |
| | twoFactor | incrementOne | id |
| | twoFactor | incrementOne | id & failed_verification_count gte |
| | twoFactor | incrementOne | id & locked_until lte |
| | twoFactor | update | id |
| | user | findOne | id |
| | verification | consumeOne | id |
| | verification | create | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /two-factor/verify-backup-code` | session | create | id |
| | twoFactor | findOne | user_id |
| | twoFactor | incrementOne | id & backup_codes |
| | twoFactor | update | id |
| | user | findOne | id |
| | verification | consumeOne | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /two-factor/disable` | account | findOne | user_id & provider_id & account_id |
| | session | create | id |
| | session | delete | token |
| | session | findMany | token |
| | session | findOne | token + join user |
| | twoFactor | delete | user_id |
| | user | update | id |
| `POST /two-factor/generate-backup-codes` | account | findOne | user_id & provider_id & account_id |
| | session | findOne | token + join user |
| | twoFactor | findOne | user_id |
| | twoFactor | update | id |
| `GET /passkey/generate-register-options` | passkey | findMany | user_id |
| | session | findOne | token + join user |
| | verification | create | id |
| `POST /passkey/verify-registration` | passkey | create | id |
| | session | findOne | token + join user |
| | verification | consumeOne | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `GET /passkey/generate-authenticate-options` | verification | create | id |
| `POST /passkey/verify-authentication` | passkey | findOne | credential_id |
| | passkey | update | id |
| | session | create | id |
| | user | findOne | id |
| | verification | consumeOne | id |
| | verification | deleteMany | identifier & id ne & created_at lte |
| | verification | findMany | identifier |
| `POST /passkey/delete-passkey` | passkey | delete | id |
| | passkey | findOne | id |
| | session | findOne | token + join user |
| `POST /sign-in/social` | verification | create | id |
| `GET /callback/google`, `GET /callback/microsoft` (first sign-in, new person) | account | create | id |
| | account | findMany | provider_id & account_id + join user |
| | session | create | id |
| | user | create | id |
| | user | findOne | email + join account |
| | verification | delete | identifier |
| | verification | findMany | identifier |

Columns written: `account` updateMany `password`; `passkey` update `counter`; `twoFactor`
update `backup_codes`, `failed_verification_count`, `locked_until`, `secret`, `verified`;
`twoFactor` incrementOne `backup_codes`, `failed_verification_count`, `locked_until`; `user`
update `two_factor_enabled`.

Against the table of design 3.2 (for T05S02 and the census of T05S03b):

- `passkey`: every call is served by the six functions of 3.2; only `counter` is written by an
  allowed route (`name` only by the blocked `update-passkey`).
- `two_factor`: `incrementOne` is not in 3.2. The library uses it four ways, each an atomic
  conditional write on one row by `id`: `failed_verification_count + 1`; set `locked_until` when
  `failed_verification_count >= n`; clear the count and the lock when `locked_until <= now`;
  replace `backup_codes` only when it still equals the value read (a backup code is used once).
  `update` also writes `secret` (enable again before the first code), which the writable list
  of 3.2 lacks.
- `account`: a password change is `updateMany` by `user_id & provider_id & account_id`, not an
  update by `id`; the first password is an insert with `provider_id` `credential`. No route
  updates an account's tokens (L12).
- `session`: `deleteMany` and `findMany` by `user_id` (password reset) and `delete`/`findMany`
  by `token` are in the census already; `auth_session_delete_by_user` of 3.2 serves the first.
- `user` and `verification`: no key the census lacks.

## Fields

- No field of the library's passkey or two-factor schema is missing from design 3.1.
- `passkey.credentialID` (capital `ID`): the snake case rule of the product's adapter
  (`snakeCase` in `packages/server/src/auth/adapter.ts`) turns it into `credential_i_d`, not
  the column `credential_id` of 3.1, and reads `credential_id` back as `credentialId`. The
  plugin's `schema` option maps it (`schema: { passkey: { fields: { credentialID:
  'credential_id' } } }`, proved in L1); T05S02 sets that option on both instances, or the
  adapter maps the field.
- The library's `passkey` schema has no `updated_at` (3.1 has none either).

## Notes for later steps

- L4: for a person with an authenticator, `/sign-in/email-otp` (and, by the plugin's source,
  `/sign-in/email`) make a session row first and the two-factor after-hook deletes it. So `session.create.before` runs at
  the first factor with `methods` `{email-code}` (or `{password}`). Rule R-A of design 4.2
  ("a person with an authenticator and no second factor in `methods` is refused") must let that
  row through, or the challenge never fires: a refusal there ends the sign-in with an error
  instead of the challenge.
- L6: the enrolment session inherits the old row's `created_at`, so the library's
  `freshSessionMiddleware` (passkey registration, `freshAge`) measures from the first sign-in,
  not from the enrolment.
- L14: in hooks the callback's path is the pattern `/callback/:id`; the provider is
  `ctx.params.id`.
- The two-factor plugin brings its own rate rule for `/two-factor/*` (3 requests in 10 s),
  read in its source, not measured here (the scratch instances run without rate limits).

## E1

Question Q5.26, E1, the F11 half of the vendor check: do passkeys, Google and Microsoft sign-in work
through the library (`better-auth` 1.7.29 with `@better-auth/passkey` 1.7.29) on the platform's
function adapter, or is a separate vendor needed? Answer: through the library, with one fallback.

- Passkeys: facts L1, L2, L3, L14 and L16 hold. The origin and relying-party id checks refuse another
  origin although every host is allowed, user verification is enforced, and the session hook sees the
  route. No fallback.
- Google: L9, L11 and L12 hold; `genericOAuth` with id `google` and a discovery address runs the
  flow, refuses a wrong signature, issuer, audience, nonce or expiry, creates nothing for an
  unverified address, and works with no provider token stored. No fallback; the redirect address is
  `.../api/auth/callback/google`.
- Microsoft: L10 failed. The built-in provider only decodes the identity token in the code flow, so
  a token signed by an unpublished key, or with an issuer naming another tenant than its `tid`,
  signed in. Fallback taken: a `genericOAuth` provider `microsoft` with fixed addresses under
  `MICROSOFT_AUTHORITY` and our own `getUserInfo` (jose `jwtVerify`, audience, issuer
  `<authority>/<tid>/v2.0`); it refuses the wrong issuer and the foreign signature. The redirect
  address is `.../api/auth/callback/microsoft`.
- Other facts all hold (L3 to L8, L11 to L16 as listed above), so no vendor was needed for the
  second factor, the password, the session limits or the adapter calls.
- The live checks against the real Google and Microsoft are not run (no accounts): `docs/HUMAN_TODO.md`
  items 9.T05-1 and 9.T05-2; passkeys on real devices are item 12.T05-1.
- The SSO and SCIM half of E1 stays with T12.
