# Plan: the second-factor page of the client app (UI_DEFERRED.md line 263, T05S08a/b)
Read against origin/main 2e056ed73, 25 December 2026. Nothing was run; every statement comes from reading code. "Library" is better-auth 1.7.29, `dist/plugins/two-factor/`. To be built on `claude/chain-f-second-factor`.

**Own files**
- `apps/client/src/views/login-second-factor.tsx`: the page and its states.
- `apps/client/src/views/login-second-factor-calls.ts`: plain `fetch` calls, error mapping, `safeNext`, code clean-up.
- `apps/client/src/views/login-second-factor-qr.tsx`: the QR drawing.
- Tests: `apps/client/test/login-second-factor.test.tsx`, `e2e/signin-second-factor.spec.ts`, `e2e/a11y/second-factor.spec.ts`.

**Route:** `/login/second-factor?next=<path>`, a lazy chunk under the root route (not under `auth`). All checks run in the page, not in `beforeLoad`, so the shell stays small.

## 1. States
On mount the page asks `GET /api/signin/options` and **never `me.get`**. An UNAUTHENTICATED answer of the API client makes `root.tsx:83` navigate to `/login`; a SIGNIN_REQUIRED answer wipes the device copy (`device.ts:155`, `runtime/src/device/boot.ts:202`).
During a challenge there is no session, so `options.session` is `none`, the same as for a stranger. The sign-in page therefore passes a marker in history state, `{ secondFactor: 'challenge' }`: no secret, and it survives a reload.

| State | Entered when | Left by |
| --- | --- | --- |
| checking | mount | options answer; no answer: message and "Try again" |
| code | session `none` with the marker | right code: `forgetSession()`, then `next`; link to `backup`; "Start again" |
| backup | link in `code` | right code: as above; link back to `code` |
| intro | session `pending` and `authenticator: true` | "Set up": POST `enable {}` gives `scan`, or `password` |
| password | `enable` answers 400 `INVALID_PASSWORD` (the person has a password, section 7.1) | right password gives `scan`; "Start again" |
| scan | `enable` answers 200: QR, key, field for the first code | right first code gives `codes` |
| codes | `verify-totp` answers 200 | box "I have saved these codes" ticked, then Continue: forget, `next` |
| ended | see "Expired" and "Too many tries" | "Sign in again": to `/login` with `next`; a pending session first through `signOut()` of `api.ts` |
| unavailable | `pending` and `authenticator: false`, or 404 from `/two-factor/*` | sign out |

- **No marker and session `none`:** replace with `/login`. **Already signed in** (`full`): replace with `next`; nothing is shown.
- **Errors are mapped by status and `code`, never by message.** Any unknown error gives the general text, never the server's.
- **Expired.** Challenge (600 s): 401 `INVALID_TWO_FACTOR_COOKIE`, or 403 `sign_in_again` (step cookie missing, `signin-hooks.ts:309`). Enrolment: `enable` 403 `SIGNIN_REQUIRED` with `reason: 'fresh'` (sign-in over 15 minutes old), any 401 without `INVALID_CODE`, 400 `TOTP_ALREADY_ENABLED` (set up elsewhere). All go to `ended`.
- **Wrong code:** 401 `INVALID_CODE` or `INVALID_BACKUP_CODE`: stay, empty the field, focus it, show the alert. 409 on a backup code (used at the same moment elsewhere): "try again".
- **Too many tries, three kinds:** 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` (the sixth try of one challenge): `ended`. 429 `ACCOUNT_TEMPORARILY_LOCKED` (10 wrong for the person): "wait 15 minutes", stay. 429 without `code` (10 requests a minute per address, `instance.ts:580`): wait `X-Retry-After` seconds with the button off.
- **Backup code used:** it works once; the answer does not say how many are left, so the page only says "each code works once". Codes are compared exactly: trim, drop spaces, add the missing hyphen after five characters, **never change upper or lower case**.
- **Reload in `intro`, `password` or `scan`:** the page starts at `intro`. Secret and codes are gone from memory. The next `enable` writes a new secret and new codes over the unconfirmed ones, so nothing is shown twice. A line under the QR says to delete an entry left by an earlier try.
- **Reload or closing in `codes`:** `beforeunload` asks first (this also catches the reload of `pwa/register.ts:13` when a new build takes over). If they leave all the same, they are signed in with an authenticator and without codes; the codes never come back. New ones: section 7.2.
- **Network lost on the first code:** the server may have accepted it. Keep the codes in memory and ask options: `full` gives `codes`; otherwise show the codes with "your authenticator may already be set up; keep these and sign in again".
- **Going back:** the sign-in page enters with `replace`, and the page leaves with `replace`. Browser Back during `scan` drops the secret; coming again starts at `intro`.
- **Return address:** `safeNext` repeats the server's `localPath` (`signin-hooks.ts:536`): one leading `/`, no `//`, no `\`, printable ASCII only, at most 512 characters. It also refuses `/login…` (loop) and `/api/…`, and checks `new URL(next, origin).origin`. Anything else gives `/`. Leave with `router.history.replace(next)`, never `location.assign`.
- **Two tabs, a real trap:** tab 2 pressing "Set up" replaces the secret and codes of tab 1. Someone who scans tab 2's QR and types its code into tab 1 would be shown **tab 1's dead codes**. Repair: `BroadcastChannel('erp-second-factor')` sends the word `started`, nothing else; the other tab drops its secret and returns to `intro` with "continued in another tab". Two different browsers stay open to this; that is accepted.
- **Double press:** one call at a time (a ref, not only `disabled`). `enable` is called by the button, never in an effect: `StrictMode` runs effects twice in development.

## 2. Security rules
1. Secret, `otpauth://` address, backup codes, password and typed codes live only in component state. Never in the address, history state, `localStorage`, `sessionStorage`, IndexedDB, a BroadcastChannel message, `console` or an error text.
2. **No `useQuery` and no `useMutation`:** the app's client has a `MutationCache` (`api.ts:202`) that keeps answers and inputs for minutes. Plain `fetch` with `cache: 'no-store'`.
3. The answers of `verify-totp` and `verify-backup-code` hold the raw session token in the body. On success the page does not read the body.
4. Clear the state on unmount, on leaving `scan` or `codes`, and on `pagehide` (else the back-forward cache can bring the codes back).
5. Never send `trustDevice` (refused, `signin-hooks.ts:519`); never offer it.
6. The service worker never touches `/api/*` (`pwa/sw.ts`): nothing to change. The client has no error reporter today; if one is added, this page must be left out of its recordings.
7. "Copy" and "Download" of the codes happen only on a press; the file is a local Blob whose address is revoked at once. No "send by email".
8. Texts never say whether an address has an account. The page shows no email address.

**"The client treats a pending session as signed in today": partly true.**
- *Person with an authenticator:* `verifyCode` returns only `res.ok` (`api.ts:367`), and 200 `{ twoFactorRedirect: true }` is ok without any session. `login.tsx:38-40` goes to `/`, the server answers 401, and the person is back at an empty `/login`. **They can never sign in.** The same mistake is in `accept-invitation.tsx:61` and `signup.tsx:81-83` (shows the workspace step to nobody signed in).
- *Enrolment-only session:* `login.tsx` goes to `/`, `hasSession()` (`router.tsx:105-113`) throws SIGNIN_REQUIRED again, and the person sees the general error page. They are not let in. No data leaks in either case: the server refuses every procedure (`middleware/session.ts:102`).
- **It cannot be repaired inside this page's own files:** without the lines below nobody reaches the page.

## 3. Lines outside the page's own files
1. `api.ts:367`: replace `verifyCode` by `signInWithCode(): Promise<'refused' | 'challenge' | 'session'>`. A new name on purpose: the string `'refused'` is truthy, so an old `if (await verifyCode())` must fail to compile.
2. `views/login.tsx:38-40`: `challenge`: replace with the page, marker and `next`. `session`: ask options first; `pending` goes to the page, `full` to `next` or `/`. (Asking first avoids `me.get` and with it the wipe of the device copy.)
3. `views/settings/accept-invitation.tsx:61`: the same, with `next=/accept-invitation?id=<id>`; a 403 `SIGNIN_REQUIRED` from `accept()` goes there too.
4. `views/signup/signup.tsx:81`: `challenge` goes to the page with `next=/signup` (`pending` cannot happen on the platform address).
5. `router.tsx`: one `pageChunk`, one route with `validateSearch` for `next`, one entry in the tree, the header comment.
6. `router.tsx:139` (`authRoute`): SIGNIN_REQUIRED with `reason: 'second-factor'` redirects to the page with `next` = the wanted address.
7. `views/root.tsx:83`: also stay on `/login/second-factor`. A late `device.open` after a reload would otherwise throw the person out of the challenge.
8. `router.tsx:124` (`/login`): `validateSearch` for `next`, so "Sign in again" keeps it. TUI01's wish for `/login?shared=<id>` becomes `next=/shared/<id>`.
9. `apps/client/package.json` (`"qrcode-generator": "catalog:"`) and `pnpm-lock.yaml`.
10. `packages/i18n/locales/en.json` (section 5); `ar-XB.json` through `pnpm i18n:test-language`.
11. `tools/checks/design-colors-allow.json`: two entries (`#000`, `bg-white`) for the QR file, the reason as for `apps/admin/src/qr.tsx`.
12. `.env.e2e`: `SIGNIN_METHODS=password,totp`. The browser suite is dormant today, so `/two-factor/*` answers 404 there. This reverses `docs/DECISIONS.md:2732` and needs its own line there; the whole browser suite must be run after it.
13. `tools/accept/suites.json`: `test:e2e` 191 and `test:a11y` 29 rise by the new tests, through `node tools/accept/run.mjs --floor --raise` after a run, never by hand; the run also changes `docs/acceptance/suites.json`.
14. Documents: UI_DEFERRED line 263, `docs/ARCHITECTURE.md` section 9 (routes), `docs/HUMAN_TODO.md` item 12.T05-1 ("the sign-in screens wait"; add "not before the second-factor page is live"), `e2e/README.md`, `docs/DECISIONS.md`.

Lines 1 to 8 are in files TUI01 also changes (`login.tsx`, `router.tsx`, `root.tsx`): one small commit of their own, so that track can take it as it is. The page and that commit change sign-in: independent review before shipping.

## 4. QR code
- `qrcode-generator` 2.0.4, MIT, already in the catalog, in `pins.mjs` and used by `apps/admin/src/qr.tsx`. No new package. It draws in the page as inline SVG; nothing is sent anywhere, and the content policy (`connect-src 'self'`) would stop it.
- Copy the 20 lines of drawing into the own file: the client may not import `apps/admin`, and an export from `@erp/ui`'s index could pull the package into the shell.
- **Do not use `qrSvg` of `@erp/print`:** it writes the whole value, so the secret, into an SVG `<title>` (`print/src/svg/qr.ts:60`), and it refuses values over 213 bytes, which a long email address reaches.
- Black on white in both schemes, quiet zone of four modules, 192 px.
- **Size:** the package is 11.2 kB gzip unminified, in the page's lazy chunk (the `vendor` group takes `$initial` modules only). The shell grows by the route and the lines of section 3, estimated under 1 kB. Recorded: 320.77 kB on main, 332 to 335 kB on TUI01's branch, limit 350. Measure with `pnpm bundle:report`.

## 5. Texts, layout, focus
- Namespace `auth`, group `secondFactor`: `title`, `codeHint`, `code`, `verify`, `useBackup`, `backupTitle`, `backupHint` (each works once), `backupCode`, `useAuthenticator`, `introTitle`, `introHint`, `setUp`, `passwordHint`, `scanHint`, `qrLabel`, `key`, `copyKey`, `oldEntryHint`, `firstCode`, `confirm`, `codesTitle`, `codesHint`, `codesList`, `copyCodes`, `downloadCodes`, `copied`, `saved`, `continue`, `startAgain`, `problem.{wrongCode,wrongBackup,wrongPassword,locked,wait,network,general}`, `ended.{expired,tooMany,elsewhere,maybeSetUp}`, `otherTab`, `unavailable`. Reuse `auth:password`, `common:loading`. No literal text; numbers through `{{seconds}}`.
- **Design:** mock-up `SignIn.dc.html` (board 16) has no such step, so the same parts: `AuthLayout`, workspace logo or `BrandMark`, one column, full-width main button, link buttons under it, `LanguageSwitch`. Only tokens (`text-muted-foreground`, `text-destructive`), only `start`/`end` classes.
- Key and codes stand in `<code dir="ltr">`, key in groups of four, codes as an `<ol>` in two columns; copying gives them without the added spaces.
- Fields: `inputMode="numeric"` and `autoComplete="one-time-code"` for the app's code; the backup code has `autoCapitalize="none"`, `spellCheck={false}`, `autoComplete="off"`, `dir="ltr"`; password `current-password`. Arabic-Indic digits are turned into 0-9 before sending.
- `CardTitle` is a `div`: pass an `<h1 tabIndex={-1}>` as title. A new state focuses its field, or the heading where there is none (`intro`, `codes`, `ended`), so a screen reader hears the change. Errors: `role="alert"`, tied with `aria-invalid` and `aria-describedby`; "copied": `role="status"`. The QR has a label that does not hold the key; the key as text is the way without a camera. No automatic sending at the sixth digit.

## 6. Tests
**Unit** (fake `fetch`, clock and channel; no real code needed):
1. Every row of the table in section 1, and every error answer to its state; catches a mapping by message or a missing one.
2. `safeNext` with `//evil`, `/\evil`, `https:…`, `javascript:`, encoded and control characters, 513 characters, `/login`, `/api/x`; catches an open redirect.
3. After `scan` and `codes`: secret and codes are not in `location`, `history.state`, both storages, the query and mutation caches, `console`; gone from the DOM after leaving and after `pagehide`.
4. Double press and `StrictMode`: one `enable`. A second tab's `started`: secret dropped. Lost first code: codes stay on screen.
5. In the router with the real tree: challenge and pending from `/login`, from an invitation and from sign-up arrive at the page, never at `/`; `me.get` was not called. This is the test of today's defect: see it red first.
6. QR: the drawn modules equal the package's matrix, and no attribute or title holds the secret.

**Browser** (`e2e/signin-second-factor.spec.ts`), codes from `totpCode(secret)` of `e2e/admin/helpers.ts` (RFC 6238 with `node:crypto`; the server accepts one step before and after, so no waiting at the edge):
- *Challenge*, on `app.localhost` with a `unique()` address, so no seeded user changes: enrol through the API, sign in on the page, right code; wrong code; five wrong then ended; backup code once, then refused; reload in the middle.
- *Enrolment*, on the gallery: `withPlan` with `signin.policy` and `signin.methods` added, a `tenant.signin_policy` row (`required`) and an own member written with `psql`, all taken back in `finally`. Key read from the page, first code, ten codes, one of them signs in later; reload gives another key; the person with a password; `next` kept; `me.get` 403 before and 200 after.
- A 429 by address does not happen locally (no `x-forwarded-for`): unit test only.

**Accessibility** (`e2e/a11y/second-factor.spec.ts`): `scanBoth` (en and `ar-XB`, so both directions) on `code`, `backup`, `scan`, `codes`, `ended`, each in light and dark. Dark by answering `/api/branding/colors` with `mode: 'dark'` through `page.route`, first checking that the root has the class `dark`. Catches contrast, missing labels and a mirrored key. No `skip`, no `exclude` (`e2e-gate`).

## 7. Gaps in the server
1. **Enrolment asks for the password of anyone who has one** (`allowPasswordless` frees only people without: library `index.mjs`, `utils/password.mjs` `shouldRequirePassword`; `instance.ts:956`). The deferred row does not say so. With the password known the page works (state `password`). **Forgotten: a dead end**, because the reset page is not built and a workspace whose policy lacks `password` closes the reset routes (`allow-list.ts` `AUTH_ROUTE_METHOD`); only the platform address could do it.
2. **Lost backup codes cannot be renewed on a workspace:** `generate-backup-codes` is platform-only (`allow-list.ts:57`) and the account page does not exist; the rest is staff's `authenticatorRemove`, also without a screen (RUNBOOK line 1709). So do not require a second factor for a real customer before the account page is live.
3. **Wrong passwords at `enable` are not counted per person:** `limitPasswordTries` looks at `/sign-in/email` only (`rate-limit.ts:189`), leaving 10 a minute per client address. Someone who holds the mailbox could guess there and then add their own authenticator. Small server repair, wanted before go-live.
4. A workspace may require a second factor when only `passkey` is deployed (`signin-policy.ts:158`): the session is `pending`, but `enable` answers 404. State `unavailable`.
5. A backup code is spent before the session is made (library `backup-codes/index.mjs`): if the session is then refused, that code is gone. The page says "use another code".
6. `issuer: 'ERP'` (`instance.ts:956`) is the name people see in their authenticator app; the brand is Vanyre. `enable` accepts `issuer` in its body, so the page can send `t('common:brand')`.
7. The answer of `enable` carries no `cache-control: no-store` of ours (`app.ts:224` covers `/api/rpc` only). Low: browsers do not keep POST answers.
