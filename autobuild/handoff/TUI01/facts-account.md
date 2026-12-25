# TUI01 section B: facts on signing in and one's own account
Read only; nothing run. "NV" = not verified. Paths relative to /home/user/System_infra.
Corrected on 25 December 2026 against f85fe1386 (chain F's bundle 2) by the planner of part B; line numbers not marked as corrected are of the older tree.
S=packages/server/src, C=packages/api-contract/src, A=apps/client/src.

## 0. Common facts (apply to many steps)
- Screens today: client `/login` A/views/login.tsx (email, emailed code only) and `/login/second-factor` A/views/login-second-factor*.tsx (code, backup code, enrolment with QR and codes, built by chain F); admin `/login` apps/admin/src/views/login.tsx (code, authenticator, enrolment). No `/account`, `/settings/sign-in`, passkey or password screen in the client. SIGNIN_REQUIRED: reason `second-factor` is handled by the route guard (`needsSecondFactor`, A/api.ts), the picker and the invitation page; `fresh` and `policy` nowhere in general (the scheduling page has a text of its own).
- No caller of `/api/signin/options` in any app (grep "signin" in client/admin src).
- Server for all eleven steps exists in main (procedures, routes, contract). No server change found as required; see per step.
- `/api/auth` routes: S/auth/allow-list.ts:19 allowed, :55 platform only, :75 route->method, :112 blocked. Not passing = 404.
- Deploy switch `SIGNIN_METHODS` (S/auth/signin-methods.ts:12,48); empty = emailed code only. Feature keys `signin.methods` (packages/config/src/features.ts:223), `signin.policy` (:228). Design 4.6: no plan holds them yet. Whether seeded e2e tenants have them: NV.
- **A stack with the methods exists for one suite**: `pnpm test:second-factor` (playwright.second-factor.config.ts, folder e2e/second-factor, CI job `second-factor`) gives the web server `SIGNIN_METHODS=password,totp`; globex requires a second factor there. No stand-in for Google and Microsoft in it.
- **e2e stack is dormant**: tools/dev/stack.mjs:57-65 sets SIGNIN_METHODS and the idp stand-in only for target `dev` (comment: e2e runs the release configuration, docs/DECISIONS.md T05). Browser tests of password, passkey, social, TOTP need that changed or a second configuration. Design 9.2 says e2e/signin.spec.ts must pass unchanged; UI_DEFERRED.md row at line 256 says stack.mjs also starts the stand-in for e2e.
- Rows in autobuild/UI_DEFERRED.md: T05S14, S15, S16 (lines 31-33) and T05S09, S08a/b, S07, S13, S04, S16 (lines 250-256). Screen design: docs/design/part-05.md 2.3 (line 80), 4.6 (607), 4.8 (686), 9.2.
- Design 2.3: email code, password, TOTP, backup code are typed on the tenant host or platform; passkey/Google/Microsoft are links from a tenant page to `https://app.<APP_DOMAIN>/login?workspace=<host>&method=<m>&next=<path>`, then `tenants.handoff`.
- Router: `/login` beforeLoad (A/router.tsx:106-114) redirects to `/` when a session exists; hasSession (:87) is `tenants.mine` on app host, `me.get` on a workspace. Corrected: the login route has `next` (`nextSearch`, `safeNext` in A/next-path.ts), not `workspace`, `method`, `error`. A signed-in user on `/login?next=<path>` is sent on to `next`, so a fresh sign-in cannot be asked for that way. Without a session a page leads to `/login` without `next` (e2e/signin.spec.ts asserts it).

## 1. Sign-in page of the workspace (methods, stay signed in, logo, colours)
- Needs: `GET /api/signin/options` (S/routes/signin.ts:21,26). Answer `{methods[], workspaceMethods[]|null, secondFactor:'optional'|'required', remember, authenticator, platformUrl, platformDomain, workspace:{tenantId,host,name}|null, session:'none'|'pending'|'full'}`, and since T12E `sso` (company sign-on, TUI03); query `?workspace=<host>` on the platform only. No session, no error codes, cache no-store.
- "Stay signed in": request header `x-erp-remember: 1` on the sign-in call (or the social start) (S/auth/signin-hooks.ts:19,407,565). Design/UI_DEFERRED: unticked, remembered on the device. Show only if `remember`.
- Handoff: `tenants.handoff({tenantId, host?, next?}) -> {url}` (C/contract/tenants.ts); feature core, scope app. NOT_FOUND; SIGNIN_REQUIRED `{reason:'policy'|'second-factor', methods?, secondFactor?}`. Client helper redeemUrl A/host.ts:108.
- Logo/colours: built (brandingQuery, `/api/branding/colors`, login.tsx:20,50; A/views/root.tsx). On the platform with `workspace`, only the name comes (no logo/colours of that workspace).
- Screen today: email + code, logo or BrandMark, title = workspace name. Missing: options read, method buttons, remember box, line `auth:securedBy` (not in en.json auth: block), platform `workspace/method/next`, handoff after sign-in (today only picker.tsx calls handoff).
- Tests: e2e/signin.spec.ts:17-133; e2e/a11y/client.spec.ts:23; e2e/rtl.spec.ts:96 (only 'Acme' may be unwrapped); S server test packages/server/test/auth/signin-options.test.ts.
- Server change: none.

## 2. Password: sign in, set/reset with emailed code
- `POST /api/auth/sign-in/email {email,password}`; wrong password, unknown address, no password and over-limit all answer 401 `INVALID_EMAIL_OR_PASSWORD` (S/auth/rate-limit.ts:198). Do not send `callbackURL` (400 `callback_not_allowed`).
- `POST /api/auth/email-otp/request-password-reset {email}`; 200 same for unknown; 429 above 5 codes/hour/address (rate-limit.ts:45,166).
- `POST /api/auth/email-otp/reset-password {email, otp, password}`; 400 `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG` (12..128), `password_equals_address` (`passwordRules`, signin-hooks.ts:959), checked before the code is spent; every refusal of the code is one 400 `INVALID_OTP`. Ends all sessions (instance.ts:518 area `revokeSessionsOnPasswordReset`), so the screen must say so and sign in again. Field names otp/password follow the library; NV beyond the hooks reading `email`,`password`.
- Method `password`; both hosts. Policy without it: 404.
- Screen: nothing. Server change: none.
- Tests (server): signin-password.test.ts; signin-takeover.test.ts:123,162; signin-reset-timing.test.ts:58.

## 3. Second factor: code step, enrolment with QR and backup codes
**BUILT by chain F** (order 249): the page, its calls (A/views/login-second-factor-calls.ts: `readSession`, `enable`, `verify`, the table of refusals), the QR code (`qrcode-generator` is in apps/client), 12 browser tests. What it lacks: a full session is always sent on, so nobody can set an authenticator up of their own free will (S15 adds `setup`).
- After `/sign-in/email-otp` or `/sign-in/email` a person with an authenticator gets 200 `{twoFactorRedirect:true}` and NO session (instance.ts:899; library fact L4, test signin-library-facts.test.ts:1008).
- Repaired: `signInWithCode` (A/api.ts:406) answers `refused`, `challenge` or `session`; login, invitation and sign-up lead a challenge to the page (`toChallenge`).
- `POST /two-factor/verify-totp {code}`; `POST /two-factor/verify-backup-code {code}` (test :1481). Errors: library's; 5 tries per challenge, 10 per account then 15 min lock (design 2.10); limit 10/60s (instance.ts:552). `trustDevice` refused 400 `TRUST_DEVICE_NOT_ALLOWED`. Exact error codes: NV.
- Enrolment: `POST /two-factor/enable {}` -> `{totpURI, backupCodes[]}` then `verify-totp {code}` (test :723-737). Needs sign-in <= 15 min (403 `SIGNIN_REQUIRED` reason `fresh`).
- Required-by-policy: emailed code/password gives a `pending` session; every procedure answers SIGNIN_REQUIRED `{reason:'second-factor', secondFactor:true}` (S/middleware/session.ts:102); only enable, verify-totp, get-session, sign-out work (signin-hooks.ts:695). options.session = 'pending'. The route guard leads such a user to `/login/second-factor?next=<path>`.
- Server change: none. Tests: signin-second-factor.test.ts, signin-pending.test.ts, two-factor-widen.test.ts.

## 4. Passkey button and browser part
- Platform only: `GET /passkey/generate-authenticate-options`, `POST /passkey/verify-authentication {response}` (limit 20/60s); register: `GET /passkey/generate-register-options`, `POST /passkey/verify-registration {response,name?}` (test :743-747), `POST /passkey/delete-passkey {id}` (test :1462). verify-authentication body shape NV (library).
- Register/delete: full session, sign-in <= 15 min (403 SIGNIN_REQUIRED `fresh`), 403 `support_not_allowed`, 401 `method_switched_off`, 400 `create_session_not_allowed` (signin-hooks.ts:715,770). No rename (`update-passkey` blocked).
- Passkey counts as both factors (instance.ts:906, userVerification required).
- `@simplewebauthn/browser` 13.3.0 is in the catalog (pnpm-workspace.yaml:24), not in apps/client/package.json. Design: A/passkey.ts is the only importer, loaded only by login/account (K6).
- Screen: none. Server change: none. Tests: signin-passkey.test.ts (webauthn-fake.ts). No browser test.

## 5. Google and Microsoft buttons; refused page
- Platform only: `POST /sign-in/social {provider:'google'|'microsoft', callbackURL:<local path>}` -> `{url}`. No other field (400 `field_not_allowed`), `provider_not_offered`, `callback_not_allowed` (signin-hooks.ts:518). Header x-erp-remember applies.
- Refusal: redirect to `<platform>/login?error=<code>` (instance.ts:537; test signin-social.test.ts:267 `error=provider_email_not_verified`). Codes raised by hooks: `provider_email_not_verified`, `second_factor_required` (R-A), `provider_mismatch`, `method_not_allowed`, `NETWORK_NOT_ALLOWED`; library's own codes: NV. How each appears in the URL (spelling/case) NV except the first.
- callbackURL must lead back to a login view that keeps `workspace`/`next` and then calls handoff (design 4.8).
- Screen: none; login ignores `?error`. Server change: none. Tests: signin-social.test.ts, signin-takeover.test.ts, tools/idp-mock (dev target only).

## 6. Account page `/account` (platform only)
- `signin.account` (C/contract/signin.ts:119; S/procedures/signin.ts:240): no input -> `{email, deployed[], password, authenticator, providers[], passkeys[{id,name,createdAt,deviceType,backedUp}], fresh}`. feature core, scope app, no grant. UNAUTHENTICATED.
- Password: only the reset flow of step 2 (`/change-password` blocked), which ends every session.
- Authenticator: enable/verify (step 3); `POST /two-factor/disable` and `POST /two-factor/generate-backup-codes` -> `{backupCodes}` platform only, fresh (test :1454-1457). Corrected: the body is `{}` only for a person without a password; one who has a password sends `{password}`, else 400 `INVALID_PASSWORD` (`shouldRequirePassword` of the library, with `allowPasswordless`, auth/instance.ts:984). `enable` asks the same. No count of remaining backup codes.
- Linked accounts: shown only (link/unlink blocked). Passkeys: step 4.
- `me.get().signIn = {methods, authenticatedAt, accountUrl|null}` (C/contract/me.ts; S/procedures/me.ts:43); accountUrl null while dormant.
- Screen: no route, no component. Needs route in A/router.tsx for app host (auth layout there is a bare Outlet). Server change: none. Tests: signin-account.test.ts, signin-session.test.ts.

## 7. Devices, end one, end others; user menu link
- `signin.devices` -> `{devices[{id,host,workspace,userAgent,createdAt,lastActiveAt,expiresAt,methods[],current}]}` (procedures/signin.ts:256).
- `signin.deviceEnd {sessionId}` -> `{ended}` (:281); `signin.devicesEndOthers` -> `{ended}` (:295). core/app; FORBIDDEN for support sessions; UNAUTHENTICATED. No fresh sign-in asked.
- The rows are sign-ins, not devices: one per address, and a fresh sign-in leaves the older row. `devicesEndOthers` keeps one token (0501_signin_functions.sql:626), so called on the platform it also ends the workspace sessions of the same browser.
- User menu: A/views/shell.tsx draws the entries of `me.shell.user` (registered on the server, addresses of the workspace only) and its own (sign out); no "Account security". The account page is on another host, so shell.tsx itself draws the line from `me.signIn.accountUrl` (null while dormant).
- settings/device.tsx is the device copy, not sessions.
- Server change: none. Tests: packages/server/test/network/devices.test.ts, signin-account.test.ts.

## 8. Settings, sign-in policy; "sign out of the workspace"
- `signin.policyGet` (contract :57; handler :306): `{policy{methods,secondFactor,idleMinutes,rememberIdleDays|null,absoluteHours}, isDefault, version, available{methods,secondFactor}}`. corrected: feature `core`, lock-exempt, grant `manageMembers`; the answer also has `editable` (the tenant holds `signin.policy` now), `available.ssoRequired`, and the policy `ssoRequired` and `breakGlassUserId`. `NOT_FOUND` without the key and without a stored policy.
- `signin.policyLoosen {version, drop[secondFactor|ssoRequired|methods|limits], reason?}` -> `{version}`: core, lock-exempt, fresh; a support session gives a reason. Never stricter.
- `signin.policySet {policy, version, dryRun?}` -> `{version, applied, sessionsEnded}` (:72; :320). SIGNIN_REQUIRED `fresh` (15 min), CONFLICT `{reason:'version'}`, VALIDATION issues `no_method, method_unavailable, needs_second_factor, second_factor_unavailable, limits, own_session, sso_unavailable, unknown_member`. `sessionsEnded` of a dry run counts sessions, not people. `ssoRequired` left out of the input means false: send back what was read. `applied:false` = saved, applied later. Ranges: idle 15..43200 min, remember 1..90 d, absolute 1..2160 h.
- `signin.sessionsEnd {userId}` -> `{ended}`; feature core, grant manageMembers, lockExempt; NOT_FOUND. No fresh sign-in.
- Screen: no `/settings/sign-in`; A/views/settings/members.tsx has Remove (:195,378), no sign-out-of-workspace. Design: link from members when tenant has `signin.policy`; menu lines per QU01.2.
- Network allow-list (`signin.networkGet/Set`) belongs to TUI02, not here.
- Server change: none. Tests: signin-policy.test.ts, packages/server/test/network/signin.test.ts.

## 9. Staff app: passkeys, "Remove authenticator"
- Header since part A: one `<main>`, menu button and user menu 44 px on a phone; only the language switch (packages/i18n/src/language-switch.tsx, development and test) is still 24 px high (orders 183, 231).
- Admin `/api/auth` (packages/server-admin/src/auth/allow-list.ts:14,48): generate-authenticate-options, verify-authentication (both steps at once), generate-register-options, verify-registration, `GET list-user-passkeys`, delete-passkey. Without a marked session 401 `SECOND_FACTOR_REQUIRED`; add/delete older than 15 min 403 `SIGNIN_REQUIRED` `fresh`; `createSession` 400 (auth/router.ts).
- Staff passkeys need no SIGNIN_METHODS switch in the allow-list (NV whether the instance gates it elsewhere).
- `signin.authenticatorRemove {tenantId,userId}` -> `{removed, sessionsEnded}` (packages/api-contract-admin/src/contract.ts:704; procedures/signin.ts:38), right `tenants.write` (owner only); VALIDATION `invalid_id`, NOT_FOUND. No feature key (staff).
- Screen: no passkey button on apps/admin login (router.tsx:78), no `/passkeys` page (design 4.7), no button in apps/admin/src/views/tenants/members.tsx:29. The member list does not say who has an authenticator (NV in the schema of tenants.get).
- `@simplewebauthn/browser` needed in apps/admin too; code must stay in staff packages.
- Server change: none. Tests: server-admin/test/auth/passkey.test.ts, passkey-body.test.ts, sign-in.test.ts, test/authenticator-remove.test.ts; e2e/admin/signin.spec.ts; e2e/a11y/admin.spec.ts:14.

## 10. The app's answer when a sign-in is too old or too weak
- Error `SIGNIN_REQUIRED`, 403, `{reason:'second-factor'|'fresh'|'policy', methods?, secondFactor?}` (C/errors.ts). Raised: pending session (all procedures), handoff, policySet, networkSet, and the others that call `assertFreshSignIn`: signin.policyLoosen, signin-network, signin-sso, api-keys, webhooks, tenant-payments/access. Refusals of the sign-in routes themselves (signin-hooks.ts): 403 `NETWORK_NOT_ALLOWED`, `sso_required`, `method_not_allowed`, `second_factor_required`, `policy_changed`, `sign_in_again`, `support_not_allowed`; all after the first factor was proven. `/api/auth` answers it as JSON `{code:'SIGNIN_REQUIRED', reason}` with 403.
- Design/T05S04: second-factor -> enrolment; fresh -> `/login?next=<path>`; policy -> show methods.
- Screen: interceptor A/api.ts:~95-105 handles UNAUTHENTICATED, not SIGNIN_REQUIRED; packages/runtime writes pass the same interceptors (comment there). Blocked by the /login redirect (section 0). `next` is handled after sign-in since chain F's page. A refused hand-off (routes/handoff.ts) answers a browser with bare JSON, as docs/contracts/tenancy.md 6.3 freezes it.
- Fresh re-sign-in on the same host creates a new session; whether the old one remains is NV.
- Server change: none found. This is screen code around sign-in: review on Fable if it counts as sign-in code (SPEC line "Every change that touches sign-in code").

- After the first factor of a person with an authenticator the library ends the browser's session cookie; until the code is entered there is no session, and every read answers UNAUTHENTICATED.
- Requiring a second factor DELETES the sessions that have none (1206_signin_company.sql:196-207), so an open page gets UNAUTHENTICATED, not SIGNIN_REQUIRED.
- A support session counts as fresh for 15 minutes from its start only (hooks:268; `assertFreshAdmin` makes no exception), so it gets `fresh` as well.
- Offline queue: packages/runtime/src/offline/classify.ts knows only UNAUTHENTICATED as `auth`; SIGNIN_REQUIRED ends as `refused` (needs attention).
- The platform address has no `me`; `tenants.mine` names nobody, so `followOwner` never learns of another person there. `GET /api/auth/get-session` names the user.
- `handoffRefusal` (auth/handoff.ts:226) says `policy` for a method that is not accepted AND for an accepted one whose sign-in is too old.

## 11. Self-signup off; texts, RTL, a11y
- `signup.start/verify/status` (C/contract/signup.ts:11,42,45) answer VALIDATION `{issues:[{path:'signup',code:'self_signup_off'}]}` when DEPLOY_MODE is set (S/procedures/signup.ts:68,169,225,254).
- Screen: A/views/signup/signup.tsx:23-30,110 has no `signup:self_signup_off` entry, so shows "generic"; and only after the company step (the visitor first signs in by code). Corrected: `signup.status` answers `self_signup_off` to any signed-in person before it looks at the id, so the page can ask before the company's form; only a message before the sign-in would need a new field.
- done.tsx handling of that issue: NV.
- Texts: en.json `auth` has 11 keys (signIn, signOut, email, password, sendCode, code, codeSentTo, sendFailed, codeRefused, useAnotherEmail); `settings` is empty. ar-XB.json exists. Checks: tools/checks/literal-text.mjs, logical-css.mjs.

## Sign-in screen vs autobuild/designs/vanyre/mockups/SignIn.dc.html
Current: A/views/login.tsx + packages/ui/src/layout/auth-layout.tsx.
- Same: centered card, max width 384 (max-w-sm), two steps, muted page, "code sent to" line, inputs h-9 (36px).
- Mock-up: logo AND name side by side above the card (mark 48x40, name 34px bold); workspace's replace Vanyre's. Today: logo image or BrandMark only; name is the card title.
- Mock-up: card title is "Sign in" (18px, centered) on both steps. Today: workspace name (app host: "Sign in").
- Mock-up: email placeholder "you@company.com". Today: none.
- Mock-up: "Use another email" is a full-width quiet button, dark text. Today: variant="link" (primary, underline).
- Mock-up: card radius 14, padding 24, gap 20, shadow small; primary #1C3D63. Card/token values of today's `Card` NV; colours must come from tokens (design-colors check); a workspace's colour overrides.
- Mock-up input text 16px; today `text-base md:text-sm` (14px on wide screens).
- Not in mock-up: password, buttons, remember box, securedBy, second factor (design 4.8 adds them). Today has a dev LanguageSwitch.
- BrandMark (packages/ui/src/layout/brand-mark.tsx:7) is the mock-up's three polygons; a lock-up with the name exists at :30-43.
- e2e/signin.spec.ts:24-45 expects the name as exact visible text once and the logo as img named after the workspace: a new lock-up with alt=name plus visible name must keep these passing.

## "No message tells a stranger whether an address has an account"
- Server tests: packages/server/test/auth/signin-takeover.test.ts:123 (password: unknown = no password = wrong; timing), :162 (reset unknown sends nothing, same body); signin-library-facts.test.ts:1112 (L7), :1152 (L8); signin-reset-timing.test.ts:58; signin-password.test.ts ~:360 (unknown counted the same); limit answer identical to wrong password (rate-limit.ts:196-203, test signin-takeover ~:106).
- Emailed sign-in code: limiter counts unknown like known (rate-limit.ts:162-185); signin-reset-timing.test.ts:120 "the sign-in code is still awaited: it goes to every address alike". A separate same-body test for send-verification-otp on the client instance: not found by grep (NV).
- Staff: server-admin/test/auth/sign-in.test.ts:195 covers "unknown address gets no session", not equality of answers (body read NV).
- No browser test of this. The screens must keep one generic message: client shows `sendFailed` for any non-ok, `codeRefused` likewise.
- handoff: unknown tokens are one 404 (routes/handoff.ts); `/api/signin/options` shows nothing per address.
