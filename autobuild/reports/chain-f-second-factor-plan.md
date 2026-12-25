# Plan: the second-factor page of the client app (UI_DEFERRED.md line 263, T05S08a/b)
Third version: the second reading's 3 MUST and 3 SHOULD are worked in. Read against origin/main fccd63fb6, 25 December 2026. Nothing was run; every statement comes from reading code. "Library" is better-auth 1.7.29. Branch: `claude/chain-f-second-factor`.
**Route:** `/login/second-factor?next=<path>`, a lazy chunk under the root route (not under `auth`). All checks run in the page, not in `beforeLoad`.

## 1. States
On mount the page asks `GET /api/signin/options`, **never `me.get`**. In a challenge there is no session, so `options.session` is `none`, as for a stranger. The sign-in page therefore passes a marker in history state, `{ secondFactor: 'challenge' }`: no secret, and it survives a reload.

| State | Entered when | Left by |
| --- | --- | --- |
| checking | mount, or `pageshow` after `pagehide` | options answer; no answer: message and "Try again" |
| code | session `none` with the marker | right code: `forgetSession()`, then `next`; link to `backup`; "Start again" |
| backup | link in `code` | right code: as above; link back to `code` |
| intro | session `pending`, `authenticator: true` | "Set up": `enable {issuer}` gives `scan`, or `password` |
| password | `enable` answers 400 `INVALID_PASSWORD` | right password: `scan` |
| scan | `enable` answers 200: QR, key, first code | right first code: `codes` |
| codes | `verify-totp` answers 200 | box "I have saved these codes" ticked, then Continue: `forgetSession()`, `next` |
| ended | section 2 | "Sign in again": `/login?next=…` |
| unavailable | `pending` and `authenticator: false`, or 404 from `/two-factor/*` | the text says to ask the workspace's administrator; link to `/login?next=…` |

- No marker and session `none`: replace with `/login?next=…`. Session `full`: replace with `next`.
- **Never `signOut()` here.** `wipeOnSignOut` empties every store, the unsent changes too (`packages/runtime/src/offline-app/wipe.ts:59`). It is not needed: `/login` stays open for a pending session (`router.tsx:130`, the error counts as not signed in), the sign-in routes are not in `SESSION_GATED_ROUTES` (`signin-hooks.ts:720`), and a new sign-in replaces the cookie.
- **`codes` and leaving.** `useBlocker({ shouldBlockFn: () => !saved, enableBeforeUnload: () => !saved, disabled: state !== 'codes' })` (react-router 1.171.0; first use in the app; `saved` is read from a ref). Back inside the app is refused, and the page shows an alert at the box and focuses it. Closing, reloading, and the reload of `pwa/register.ts:13` bring the browser's own question. The blocker also holds back `root.tsx:83`. If they leave all the same, they are signed in with an authenticator and without codes.
- **`pagehide`** clears secret, codes, password and typed code; **`pageshow`** with `persisted` starts at `checking`. After `codes` that means: options say `full`, so `next`; the codes do not come back.
- **`password`** says: "Enter the password of your account. Forgotten it? Ask your workspace's administrator." The person cannot reset it (section 8.1).
- **Reload in `intro`, `password`, `scan`:** starts at `intro`; the next `enable` overwrites the unconfirmed secret and codes. A line under the QR says to delete an entry left by an earlier try.
- **Two tabs:** "Set up" in tab 2 replaces tab 1's secret; tab 1 would then show dead codes. `BroadcastChannel('erp-second-factor')` sends the word `started`, nothing else, **only after `enable` answered 200**. Only a tab in `scan` reacts: it drops its secret and returns to `intro` with a note. A tab in `codes` never reacts. Two different browsers stay open to this; accepted.
- **Double press:** one call at a time (a ref). `enable` is called by the button, never in an effect (`StrictMode`).
- **Backup codes** are compared exactly: trim, drop spaces, add the missing hyphen after five characters, never change upper or lower case.

## 2. Answers of the server
Mapped by status and `code`, never by message; the server's text is never shown.

| Answer | Goes to |
| --- | --- |
| 401 `INVALID_CODE` or `INVALID_BACKUP_CODE` | stays: empty the field, focus it, alert. In `code` and `scan` the text also says to set the phone's time to automatic |
| 409 on a backup code | stays: "try again" |
| 429 without `code` (10 a minute per address, `instance.ts:580`) | stays: button off for `X-Retry-After` seconds |
| 400 `INVALID_PASSWORD` | from `intro` to `password`; in `password` stays. **Exception to the rule below: it is how the page learns that the person has a password** |
| 404 | `unavailable` |
| 429 `ACCOUNT_TEMPORARILY_LOCKED` | `ended`: "wait 15 minutes, then sign in again" |
| 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` (the sixth submission) | `ended`: too many tries |
| 403 `NETWORK_NOT_ALLOWED` | `ended`, with a text of its own: signing in again from here does not help |
| 400 `TOTP_ALREADY_ENABLED` | `ended`: set up elsewhere |
| every other 4xx (cookie gone, `sign_in_again`, `fresh`, `policy_changed`, …) | `ended`: expired |
| 5xx, or no answer | ask options, see below |

After a 5xx or a lost answer in `code`, `backup`, `intro`, `password`: `full` goes to `next`; otherwise the state stays for one more try, and a second failure in a row shows "try again later".

**`scan` has rules of its own, or the ten codes are lost** (the server may have accepted the first code, or set the person half up; they win over the table):
- `INVALID_CODE` and a 429 without `code` stay. `NETWORK_NOT_ALLOWED` goes to `ended` (the server takes the mark back, `signin-hooks.ts:351-357`).
- **After any other failure of `verify-totp`** (5xx, no answer, `policy_changed`, …), and after a 401 or 4xx on a retry that follows an unanswered one, ask the options. `full` or `none` goes to **`codes`**; `pending` stays in `scan`; no answer **keeps secret and codes** and offers "Try again", which asks the options again.
- `codes` shown after `none` says "your authenticator may already be set up; keep these and sign in again" and leaves to `/login?next=…`.

**400 `TOTP_NOT_ENABLED` in `code`** goes to `backup`, with a text of its own: this person is half enrolled (section 8.8) and only a backup code lets them in.

## 3. Return address
`safeNext` in `apps/client/src/next-path.ts` repeats the server's `localPath` (`signin-hooks.ts:536`): one leading `/`, no `//`, no `\`, printable ASCII, at most 512 characters. It also refuses `/login…` (loop) and `/api/…`, and compares `new URL(next, origin).origin`.
- It runs inside `validateSearch` of both routes: `(s) => ({ ...s, next: safeNext(s.next) })`, type `Record<string, unknown> & { next?: string }`. Other keys stay.
- **`next` must be returned even when it is undefined.** The router puts the validated keys over the raw ones (router-core `router.js:683-694`), so a left-out key would let the refused value through.
- Leave with `router.history.replace(next)`, never `location.assign`. In `beforeLoad`: `redirect({ href: next })`.

## 4. Security rules
1. Secret, `otpauth://` address, backup codes, password and typed codes live only in component state: never in the address, history state, storages, IndexedDB, a BroadcastChannel message, `console` or an error text. Cleared on unmount, on leaving `scan` or `codes`, and on `pagehide`.
2. No `useQuery` and no `useMutation` (`api.ts:202` keeps inputs and answers): plain `fetch`, `cache: 'no-store'`.
3. Success answers of `verify-*` hold the raw session token: their body is not read. So does the body `signInWithCode` gets: keep only `twoFactorRedirect === true`; a 200 that cannot be read is `refused`.
4. Never send or offer `trustDevice` (refused, `signin-hooks.ts:519`).
5. Copy and download only on a press; a local Blob, revoked at once. No "send by email". No email address on the page.
6. If an error reporter is added to the client, this page is left out of its recordings.

## 5. Look, texts, QR
- Same parts as `/login`: `AuthLayout`, logo or `BrandMark`, one column, `LanguageSwitch`. Tokens only, `start`/`end` only. The mock-up (`SignIn.dc.html`) has no such step.
- Namespace `auth`, group `secondFactor`: titles and hints per state, `problem.{wrongCode,wrongBackup,wrongPassword,wait,network,later,general}`, `ended.{expired,tooMany,locked,networkRefused,elsewhere,maybeSetUp}`, `otherTab`, `unavailable`, `saveFirst`, `copied`.
- Key and codes: `<code dir="ltr" translate="no">`; their container and the page's own container also have `translate="no"`, so no translation service reads them. Key in groups of four, codes as an `<ol>`; copying gives them without the added spaces.
- "Continue" is `disabled` until the box is ticked and has `aria-describedby` to the hint "Tick the box first".
- App code: `inputMode="numeric"`, `autoComplete="one-time-code"`, Arabic-Indic digits become 0-9. Backup code: `autoCapitalize="none"`, `spellCheck={false}`, `autoComplete="off"`, `dir="ltr"`. Password: `current-password`, at most 128 characters.
- `CardTitle` is a `div`: pass `<h1 tabIndex={-1}>`. A new state focuses its field, or the heading. Errors: `role="alert"`, `aria-invalid`, `aria-describedby`. "Copied": `role="status"`. The QR's label does not hold the key.
- QR: `qrcode-generator` 2.0.4 (MIT, in the catalog and `pins.mjs`). Copy the drawing of `apps/admin/src/qr.tsx`; **not `qrSvg` of `@erp/print`**, which writes the secret into `<title>` (`qr.ts:60`). Black on white, four modules of quiet zone, 192 px. 11.2 kB gzip in the page's own chunk; the shell grows by an estimated 1 kB (limit 350 kB, TUI01's branch 332 to 335). Measure with `pnpm bundle:report`.

## 6. Commits
In this order. (a) compiles and is tested without (b), because it names the page through a constant and `href`, not through the typed route. (a) and (b) change sign-in: independent review before shipping. **(a) and (b) reach main in one merge.** TUI01 may take (a) into its branch, but may not merge it before (b): until the route exists, a challenged or pending person would get "not found", with no link and no sign-out, which is worse than today.

### (a) The callers, for TUI01 to take as it is
- `apps/client/src/next-path.ts` (new): `safeNext`, `secondFactorHref(next)`, the `HistoryState` type of the marker.
- `apps/client/src/api.ts:367`: `verifyCode` becomes `signInWithCode(): Promise<'refused' | 'challenge' | 'session'>`. A new name, because `'refused'` is truthy: an old `if (await verifyCode())` must not compile.
- `views/login.tsx:38-40`: `challenge` replaces with the page, marker and `next`; `session` goes to `next` or `/`. **No options request;** a pending person is sent on by `router.tsx:139`.
- `views/settings/accept-invitation.tsx:12-20, 61`: the same with `next=/accept-invitation?id=<id>`; a 403 `SIGNIN_REQUIRED` from `accept()` goes there too.
- `views/signup/signup.tsx:81`: `challenge` goes to the page with `next=/signup`. `pending` cannot happen on the platform address.
- `views/picker.tsx:18-27`: `SIGNIN_REQUIRED` with reason `second-factor` opens `/login` on the workspace's own address: `location.assign(redeemUrl('https://' + w.host + '/login'))` (`host.ts:108` sets scheme and port). The server gives this reason in two cases (`tenants.ts:113` and `:126`): the workspace requires it, or the person has an authenticator that this session did not use. The way out is the same. Reason `policy` keeps today's text.
- `router.tsx:124` (`/login`): `validateSearch`; a full session is redirected to `next` or `/`. `router.tsx:139`: `SIGNIN_REQUIRED` with reason `second-factor` redirects to the page with `next` = the wanted address (check whether the router's `publicHref` is needed, so that a non-ASCII address does not fall back to `/`).
- `views/root.tsx:83`: also stay on `/login/second-factor`.
- Tests: `apps/client/test/next-path.test.ts` (`//evil`, `/\evil`, `https:…`, `javascript:`, encoded and control characters, 513 characters, `/login`, `/api/x`; a refused value is gone from `useSearch()`, other keys stay). `apps/client/test/signin-callers.test.tsx`, real route tree: challenge and pending from `/login`, invitation, sign-up and picker end at the page, never at `/`. See it red first.

**What dropping the options request means:** a pending person passes `me.get`, whose `SIGNIN_REQUIRED` removes the device copy and the working sets (`device.ts:155`, `wipe.ts:117`). Unsent changes and the grant stay. `/login` does the same today when a pending person opens it. Accepted.

### (b) Page, route, texts, unit tests
- `apps/client/src/views/login-second-factor.tsx` (page), `login-second-factor-calls.ts` (fetch, section 2), `login-second-factor-qr.tsx`.
- `apps/client/src/router.tsx`: `pageChunk`, the route with `validateSearch`, the tree, the header comment.
- `apps/client/package.json`, `pnpm-lock.yaml`: `"qrcode-generator": "catalog:"`.
- `packages/i18n/locales/en.json`; `ar-XB.json` through `pnpm i18n:test-language`.
- `tools/checks/design-colors-allow.json`: `#000` and `bg-white` for the QR file, the reason as for admin's.
- `apps/client/test/login-second-factor.test.tsx`: every row of sections 1 and 2. **Back in `codes` is refused until the box is ticked; `beforeunload` is prevented until then and not after. `pagehide` clears the DOM; `pageshow` restarts at `checking`.** `signOut` is never called and the queue store is untouched. Secrets are in no address, history state, storage, cache or `console`. Double press and `StrictMode` give one `enable`. A second tab's `started`. A lost first code: options `full`, `none`, `pending` and unanswered; the retry after it answered 401; `policy_changed` on the first code; `TOTP_NOT_ENABLED` in `code`; `started` does nothing in `codes`. QR modules equal the package's matrix, no attribute holds the secret.

### (c) The browser suite of its own
- `playwright.second-factor.config.ts`, from `playwright.pwa.config.ts`: `testDir: 'e2e/second-factor'`, `retries: 0`, `browserUse()`, `stack.mjs --target e2e --no-seed` without `--client preview`, `webServer.env: { SIGNIN_METHODS: 'password,totp' }`. `stack.mjs` spreads `process.env` and `.env.e2e` does not name the variable, so it arrives; `.env.e2e` stays as it is.
- Inside the config's reset block, right after `reset.mjs`, by `psql(…, { db: 'erp_e2e' })`: globex gets `signin.policy` in `platform.tenant_overrides.features` (added to what the seed wrote) and a `tenant.signin_policy` row (`'{email-code}'`, `required`, idle 720 minutes, absolute 720 hours). Acme stays `optional`.
- `e2e/second-factor/flow.spec.ts`, few long journeys. Enrolment on globex: `next` kept, reload gives another key, wrong code, ten codes, Back refused. **The picker journey first, while its person has no authenticator** (afterwards the hand-off simply opens globex). One person of its own per test (`e2e/README.md`: no test relies on another's rows; the scan of `scan` needs someone not yet enrolled). An enrolled person: challenge on acme, wrong code, backup code once and then refused, **six submissions, the sixth ends it**; before that, picker on `app.localhost` to globex `/login`. A password set through the API on `app.localhost`: state `password`. Codes from `totpCode` (`e2e/admin/helpers.ts:21`). **No `withPlan`.** The 429 by address cannot happen locally: unit test only.
- `e2e/second-factor/a11y.spec.ts`: `scanBoth` on `code`, `backup`, `scan`, `codes`, `ended`, light and dark. **Dark on a workspace address,** by answering `/api/branding/colors` with `mode: 'dark'`; first check that the root has the class `dark`.
- `package.json`: `"test:second-factor": "playwright test --config playwright.second-factor.config.ts --trace off"`.
- `playwright.config.ts:20` and `tools/checks/e2e-gate.mjs:19`: `['pwa/**', 'perf/**', 'second-factor/**']`; the five `playwright.config.ts` under `tools/checks/fixtures/e2e-gate/`; `tools/checks/test/e2e-gate/e2e-gate.test.ts:39, 51-52, 176`; **`tools/test/e2e-shards.test.ts`** (its own `(?:pwa|perf)` pattern, else red). `shard.mjs` reads `IGNORE` and needs nothing.
- CI: **a job of its own, `second-factor`, which the joining job `e2e` needs** (decided by the reviewer; the shell condition in shard 1 would hide that shard's tests when red, and slips past the wording of a rule that refuses exactly such a condition).
  - The job: machine, service, environment (`E2E_BROWSER: bundled`) and preparation steps of `browser`; no matrix, `if`, `continue-on-error` or secret; a time limit; a concurrency group of its own naming `github.ref`, not cancelled on main; last step `pnpm test:second-factor`.
  - `e2e`: `needs: [browser, second-factor]`, both results tested for `success`.
  - `ci-workflow.test.ts` demands today exactly `needs: browser` (585-594). It is made to demand MORE, in the form `verify` has for `[static, tests]` (572-584): both jobs, both results. Its broken examples (901-906) and the command test (1089-1097) get the second result; the new job is added to "no secret" (630) and "bounds its tries" (606); a new rule: its last command is the suite and nothing in it is conditional. No demand is taken away; seen red with each part broken; a line in DECISIONS; independently reviewed.
  - Both copies of `ci.yml` and the literal in the test.
- `tools/accept/suites.json`: core suite `test:second-factor`, step `T05S08b` (done in the archive, so it counts as built), `minPassed`, timeout at least 1.5 times the reading; `docs/acceptance/suites.json` from the run; the row in `docs/BUILD_REPORT.md`.

**Room, open.** The core list stands at 12,594 of 12,600 s; about 180 s are planned (coord order 610), so 174 are missing. 1.5 times the slowest recorded pass frees too little in the four suites named there: `workflow-engine` 34 (217 s), `billing-stage:matrix` 12 (31.9), `workflow-permissions` 19 (46.9), `kpi:lifecycle:kl4` 18 (164.2): **83 s**, and pull request 138 takes 16 first. Orders 463 and 594 also leave limits to the keeper's one table. So: measure the suite first, report the seconds to the table, and land without the entry if the keeper says so (CI still runs the suite). No cap raised, no `minPassed` of another suite changed.

### (d) Documents
- `docs/HOWTO.md:438` (the list) and the command table; `docs/ARCHITECTURE.md` section 11 (line 3107, the client sign-in and the new route), 4016 and 4060 (suites, never two at once: same ports and `erp_e2e`); `e2e/README.md`.
- `docs/DECISIONS.md`: a suite of its own (`.env.e2e` stays dormant, line 2732; CHAIN.md line 238 wants no growth of `test:e2e`), the CI form, the time limits.
- `docs/HUMAN_TODO.md` item 12.T05-1: "Do not switch `totp` on before the second-factor page is live. No customer may be REQUIRED to use a second factor before the pages for renewing backup codes and for a forgotten password exist."
- `autobuild/UI_DEFERRED.md:263`: built; rows 266 (its `second-factor` part) and 268 (one spec) updated too; new rows for those two pages.

## 7. Order of proof
Unit tests red then green, `pnpm verify`, `pnpm bundle:report`, `pnpm test:second-factor`, `pnpm test:e2e` (its list of files must be the same as before), independent review of (a) and (b).

## 8. Gaps in the server
1. Enrolment asks for the password of anyone who has one (library `shouldRequirePassword`). Forgotten: a dead end, no reset page exists, and a workspace without `password` in its policy closes the reset routes (`allow-list.ts` `AUTH_ROUTE_METHOD`).
2. `generate-backup-codes` is platform-only (`allow-list.ts:57`) and has no page; what is left is staff's `authenticatorRemove` (RUNBOOK 1709).
3. Wrong passwords at `enable` are not counted per person (`rate-limit.ts:189` looks at `/sign-in/email` only). Wanted before go-live.
4. A workspace may require a second factor when only `passkey` is deployed (`signin-policy.ts`, `canRequire`): state `unavailable`.
5. A backup code is spent before the session is made; if the session is refused, it is gone. The page says "use another code".
6. `issuer` is 'ERP' (`instance.ts:956`); the page sends `t('common:brand')`.
7. The answer of `enable` has no `no-store` of ours (`app.ts:224`). Low.
8. A first code refused with `policy_changed` leaves the person half enrolled: `twoFactorEnabled` is set, `verified` is not, so `verify-totp` answers `TOTP_NOT_ENABLED` for ever and only a backup code works (`signin-hooks.ts:372, 471-473`). The page keeps the codes in that case; the repair belongs in the server.
