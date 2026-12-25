# Independent review: chain F repairs 3 (sign-in limits behind a proxy, emailed-code count, session tries, SSO link code, staff forms)

Written by the independent reviewer (did not see the work; did not read `autobuild/reports/chain-f-repairs-3.md`, the commit messages, or any `claude/chain-f-*` branch other than through `git diff` of the named commits).

- Commit reviewed and tested: `a9b983db8f35ca6e057cf8d3c56398d173f235e8` (worktree `/tmp/claude-0/s/249717326252/scratchpad/review`).
- Later commit `894be4be7` (tests only): read as a diff of the files under `packages/` (not the report file); its three test files were applied as a patch on `a9b983db8`, run twice, and taken out again. See section 5.
- State of this report: PART 2 ended at the 03:00 UTC limit. What was not run is named in section 8.

## 1. Verdict

**May ship, on two conditions.** The product code holds: no critical, no high finding; every planted fault in the product code that changes behaviour was caught, or is now caught by a case given in section 6.

1. Finding M-1 (the gate became order- and time-dependent) must be repaired. Commit `894be4be7` is that repair for the two files it touches: I read it and ran its two files twice in a row with its changes applied (2 files, 69 tests, passed both times). One race between two other files stays (M-1, last paragraph); it is small and can follow.
2. Finding M-2 (a deployment whose requests arrive without a countable address, or all with one address, shares one sign-in count and nothing tells the operator) needs a readiness fact or a recorded acceptance by the owner. The behaviour itself (count them together, never let them pass) is right.

## 2. Findings

### M-1 (medium, tests/gate). Unchanged test files now depend on each other and on the clock through the shared `no-trusted-ip` rows

Where: `packages/server/src/auth/rate-limit.ts:159-171` (requests without an address are now counted under `no-trusted-ip|<path>` unless `localRun()`); `packages/server/test/auth/deploy-mode-session.test.ts` and `packages/server/test/tenant-domain/deploy-mode.test.ts` (sign in with `signInAs`, no `x-forwarded-for`, under `APP_DOMAIN=<x>.vercel.app`, so not a local run); `packages/server/test/security/F-03-rate-limit.test.ts:124-139` (asserts that no row `rate-limit:no-trusted-ip|/email-otp/send-verification-otp` exists); `packages/server/test/security/C-1-client-address.test.ts:112-133` (creates that row, deletes it before and after).

Reproduced on the clean tree at `a9b983db8`, one command after the other, same database, within ten minutes:

```
npx vitest run packages/server/test/auth/deploy-mode-session.test.ts      -> 4 passed; rows left: send 4, sign-in 4
npx vitest run packages/server/test/security/F-03-rate-limit.test.ts      -> 1 FAILED: "F-03: requests without x-forwarded-for are not counted": expected [ Array(1) ] to deeply equal []
npx vitest run packages/server/test/auth/deploy-mode-session.test.ts      -> 3 FAILED: "signInAs: sending a code answered 429"
```

Also seen: `npx vitest run packages/server/test/auth packages/server/test/security packages/server/test/contract` three times in ten minutes: third run, clean tree, 2 failed (`deploy-mode-session`, "signInAs: signing in answered 429": the 11th and 12th hit of `no-trusted-ip|/sign-in/email-otp`, which no test clears).

Why it matters: in a full run the shared files (`deploy-mode-session`) go before the isolated ones (`F-03-rate-limit`, `C-1`), all three are in CI shard 2/3 (`npx vitest list --filesOnly --shard=2/3`), and F-03 passes only when the C-1 case that deletes the row ran in between or ten minutes passed. (The shard list was made with one extra untracked file of mine in the tree; a boundary can move by one file.) A second run of the gate, or of these files, within ten minutes fails with no change of code. During my unfinished `pnpm verify` the send row stood at 7 and then 10 (limit 5) and the sign-in row at 5 and 9; another test run from the builder's tree used the same database at that time, so those numbers are not mine alone and prove nothing by themselves.

Repair: sign in with a client address in every test that takes a deployment's settings (what `894be4be7` does). Still open after `894be4be7`, by reading: `F-03-rate-limit.test.ts:133` asserts the absence of a row that is shared by the whole database, while `C-1-client-address.test.ts:112-133` creates it for the length of six requests in a parallel worker (both `node-isolated`, same shard). Let F-03 check only its own two rows (`otp-email:<its address>`, `127.0.0.1|...`) and read the shared row's value before and after instead of asserting that it is absent, or run the two files in one file. This is not weakening: an assertion about a row that another file may legitimately write proves nothing about this file's requests.

### M-2 (medium, operation). A deployment that counts everybody as one client says so nowhere

By reading `packages/server/src/network.ts:70-77`, `packages/server/src/middleware/client-ip.ts:86-122`, `packages/server/src/auth/rate-limit.ts:159-171`, `packages/server/src/health/readiness.ts`, `packages/server/src/health/facts.ts`.

`countedAddress` gives null (count `no-trusted-ip|<path>`, one for the whole deployment and instance) only when:

| Case | Cause | Likely on a hosted deployment |
| --- | --- | --- |
| N1 | no `x-forwarded-for` at all, and `CLIENT_IP_HEADER` unset, absent in the request, or sent with a list | only on a way in that passes no proxy that writes the header. The documents say Vercel writes it on every way in (custom domain, `*.vercel.app`, the function's own address); that is "written from memory" (`docs/HUMAN_TODO.md` 12.T12F-1) and not proven in the build. On another host (Render is in `docs/ACCOUNTS.md`) it depends on that host's router |
| N2 | `CLIENT_IP_HEADER` names a header (`cf-connecting-ip`), the request comes past that edge (direct to the host) and carries no `x-forwarded-for` | as N1 |
| N3 | the entry that counts is no address: `unknown`, an obfuscated identifier (`_hidden`), a host name, more than 64 characters | a proxy in front that hides client addresses (a customer's own reverse proxy before a custom domain; privacy relays) |

Not null but the same effect, and more likely (everybody shares `<one address>|<path>`):

| Case | Cause |
| --- | --- |
| S1 | a second proxy in front (a CDN, a customer's proxy before a custom domain) and `TRUSTED_PROXY_HOPS` left at 1 with no `CLIENT_IP_HEADER`: the entry that counts is the outer proxy's address, so everybody who comes through that proxy is one client |
| S2 | `CLIENT_IP_HEADER` set to a header the edge does not overwrite, or the app reachable past the edge: the client writes it (escapes the limit; no lock-out). More hops than proxies: with exactly as many entries as hops the leftmost, client-written entry counts (escape; documented as residual) |

A chain shorter than the hops is not a lock-out: `clientIp` takes the nearest entry, an address.

How fast the shared count fills (fixed window; hits above the limit count but do not extend it), per route and per instance (client `auth`, staff `staff`), `packages/server/src/auth/instance.ts:575-589`:

| Route | Limit | Requests that keep it shut for everybody |
| --- | --- | --- |
| `/email-otp/send-verification-otp` | 5 in 600 s | 6 in ten minutes: one every 100 s (0.6 a minute) |
| `/email-otp/request-password-reset` | 5 in 600 s | the same |
| `/sign-in/email-otp` | 10 in 600 s | 11 in ten minutes (1.1 a minute) |
| `/sign-in/email`, `/email-otp/reset-password`, `/two-factor/*` | 10 in 60 s | 11 a minute |
| `/passkey/verify-authentication`, `/sign-in/social` | 20 in 60 s | 21 a minute |
| every other route of `/api/auth` (session reads included) | 100 in 60 s | 101 a minute |
| staff: send 5 in 600 s, sign-in 10 in 600 s | | as above |

So in N1 to N3 and S1 ordinary use alone locks people out: the sixth person who asks for a code within ten minutes gets 429, and one stranger with a request every 100 seconds keeps the code route shut for all.

Does the deployment say so? No. `readiness.ts` and `facts.ts` name neither `TRUSTED_PROXY_HOPS` nor `CLIENT_IP_HEADER` nor requests without an address; `rateLimitStorage` logs nothing when it counts under `no-trusted-ip`; `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER` are read only in `client-ip.ts`. The only guard is the manual check 12.T12F-1 (six codes, then one from a second network), done once at go-live; a proxy put in front later, or a customer's proxied custom domain, is not seen by it.

Repair (counting stays as it is; letting such requests pass is not a repair): (a) a readiness fact for both instances: live rows `rate-limit:no-trusted-ip|%` in `auth.verification` and `staff.verification` (a hosted request without an address arrived in the last window: N1 to N3), `fail` or `warn` with the route names; (b) a reported error, once a minute per process, when a hosted request is counted under `no-trusted-ip`; (c) for S1, which no static fact can see, a fact that reads the share of one address among the live `<address>|/email-otp/send-verification-otp` rows, or at least the refusals: "N code requests refused for one client address in the last ten minutes"; (d) `docs/RUNBOOK.md`: repeat 12.T12F-1 after every change in front of the app, and per proxied custom domain.

### L-1 (low, tests). Two statements of the changed client instance had no case; both faults survived every existing file

- "The sweep runs before the count: a failed clean-up refuses the request, which then counts and mails nothing" (`packages/server/src/auth/instance.ts:684-686`): swapping the two lines back survived `C-1`, `F-03-rate-limit`, `signin-reset-order`, `signin-instance`.
- "A failed tenant look-up no longer drops the sign-in mail" (`instance.ts:758-766`): throwing again for the sign-in code survived the same files; `signin-reset-order.test.ts:155` proves it for the password code only.

My two cases in section 6 catch both (run: 2 passed on the clean tree; 1 failed with each fault). Add them or their like.

### L-2 (low, tests). `apps/admin/test/typed-by.test.tsx` cannot tell "who typed" from "who the page knows now"

`apps/admin/src/routes/credits/page.tsx:147` (`typedBy ?? knownStaffId()` replaced by `knownStaffId()`) and `apps/admin/src/routes/email/page.tsx:231` (`setReason('')` on opening removed) survive. Both are equal in effect today, because `Root` redraws every page when the page learns of another staff member (`apps/admin/src/views/root.tsx:38`), so the state `typedBy` never differs from `knownStaffId()` while the form lives. The same holds for `isMine()` in `members.tsx:65`. No security effect: the server's refusal is what protects, and that is proven (faults 15a, 17, 18). The state is a second layer without a case; say so in the test's head, or drop the claim "who typed it" from the two case titles.

### Notes (no change asked)

- N-a: `emailOps.resume` and `credits.setUptime` accept a request without `staffId` (`procedures/email.ts:150`, `credits.ts:147`), unlike `support.start`. Recorded in `docs/DECISIONS.md` as chosen. A console page whose `me` was never read would send none; the shell reads `me` first, so no such page exists today.
- N-b: `sendLinkCode` (`packages/server/src/sso/identity.ts:333`) counts on `authDb()`, outside the tenant transaction: a refusal `sso_code_limit` takes back the spent assertion and the stored code, and keeps its own hit (fixed window, so replays of a refused answer do not lengthen the hour: `0100_launch_auth_functions.sql:339-346`). A commit that fails after the count keeps the count with no mail; not reachable by a caller.
- N-c: the console has five forms with a typed text (members, email resume, month's availability, waived credit, rollback note): three are done, two are named open in `docs/THREAT_MODEL.md`. The row is true. Other staff procedures that take a `reason` (`emailOps.pause`, trial `extend`, `operations.cancel`, rollout `pause`, experiments `stop`/`switch`, ...) have no typed-text form in `apps/admin/src` today; when one gets a form, the row needs it.
- N-d (carried over): `countedAddress` reads past a blank entry (`network.ts:74`); the library's own origin check trusts every origin on both instances (`allowedHosts: ['*']`), so `originStage` and the body guards are the origin check; sessions made by server-side `auth.api` calls store no address.
- N-e: `F-03-rate-limit.test.ts:3-4` says counts left by an earlier run do not interfere because addresses are random in `198.18.0.0/16`. After about 40 runs in ten minutes (mine) 1,049 such rows were live and single cases failed by collision. Not a defect of the change; a full run uses few.
- Findings of my earlier reports that are answered at `a9b983db8`: the two kinds of session tries and the guard-refused request (case added, catches faults 14 and 14b); the staff case for the navigation refusal (added, catches fault 10); `two-factor-tries.test.ts` named in the proof column of SM-2.

## 3. Faults planted (one at a time, file restored with `git checkout --` each time)

Test files: C1 = `packages/server/test/security/C-1-client-address.test.ts`, F03s = `packages/server-admin/test/security/F-03-staff-rate-limit.test.ts`, TF = `packages/server/test/security/two-factor-tries.test.ts`, START = `packages/server-admin/test/support/start.test.ts`, REASON = `apps/admin/test/support-reason.test.tsx`, TYPED = `apps/admin/test/typed-by.test.tsx`, SSO = `packages/server/test/sso/identity.test.ts`, CRED = `packages/server-admin/test/credits/procedures.test.ts`, MAIL = `packages/server-admin/test/email-ops.test.ts`.

| # | File | Fault | Result (first case that failed) |
| --- | --- | --- | --- |
| 01 | server `auth/instance.ts` | `ipAddressHeaders` back to `['x-forwarded-for']` | caught, C1 "counts the entry the proxy wrote" (+3) |
| 02 | server-admin `auth/instance.ts` | handler without `withClientAddress` | caught, F03s "C-1: behind a proxy that appends" (+2) |
| 02b | server `auth/instance.ts` | handler without `withClientAddress` | caught, C1 (7 cases) |
| 03 | `network.ts` | first entry of `x-forwarded-for` counts | caught, C1 (11 cases) and F03s |
| 04 | `network.ts:74` | `clientIp` asked about the whole request | caught, C1 "blank entries and x-real-ip", "a list in the edge header" |
| 05 | `network.ts:71` | hops fixed at 1 | caught, C1 "the hop count is the setting", "three entries, hops 2" |
| 05b | `network.ts:76` | IPv6 zone not removed | caught, C1 "IPv6 with a zone" |
| 06 | `rate-limit.ts` `localRun` | `NODE_ENV=test` with any domain | caught, C1 "the storage exempts a missing address in a local run only" |
| 06b | `rate-limit.ts` `localRun` | `refusalApplies()` not asked | caught, same case |
| 07 | `rate-limit.ts` storage | no-address requests never counted | caught, C1 (2 cases), F03s "in production staff requests ... share one count" |
| 08 | `limitCodeRequests` | no `x-forwarded-for` never counted per address | caught, C1 "one address asked for codes without a client address" |
| 09 | `withClientAddress` | a header the client brought is kept | caught, C1 "counted in one bucket" |
| 10 | `limitCodeRequests` | no `formCsrfMiddleware` before the count | caught, C1 "refused by the library as a navigation" and F03s "C-2: a navigation from another site" |
| 11 | `codeRequestEmail` | every `type` counted | caught, C1 (3 cases), F03s |
| 11b | `codeRequestEmail` | address with blanks counted | caught, C1 "an address the library refuses", F03s |
| 12 | `unmailedCodeRequest` | always false | caught, C1 "stores no code either", F03s |
| 13a | `SESSION_CODE_PATHS` | without `verify-backup-code` | caught, TF "authenticator and backup codes together" |
| 13b | `SESSION_PASSWORD_PATHS` | without `disable` | caught, TF "ten an hour ... over all routes and sessions" |
| 13c | `SESSION_PASSWORD_PATHS` | without `generate-backup-codes` | caught, same case |
| 13d | `clearSessionTries` | forgets after a refused try too | caught, TF (3 cases) |
| 13e | server `auth/instance.ts` | `clearSessionTries` not called | caught, TF (4 cases) |
| 14 | `limitSessionTries` | one key for passwords and codes | caught, TF "codes and passwords are two counts" |
| 14b | server `auth/instance.ts` | session tries counted before the guards | caught, same case |
| 14c | `limitSessionTries` | one key for all people | caught, TF (6 cases) |
| 15a | `procedures/support.ts` | no `other_staff` refusal | caught, START "a reason typed by one staff member" |
| 15b | `procedures/support.ts` | request without `staffId` accepted | caught, same case (expected 422) |
| 15c | `members.tsx:67` | link opened without asking `me` again | caught, REASON "in another tab, unknown to this page" |
| 15d | `members.tsx:65` | `isMine()` not asked | **survived**: equal in effect (L-2) |
| 15e | `members.tsx` `show` | reason not cleared on closing (still on opening) | **survived**: equal in effect; 15f is the real fault |
| 15f | `members.tsx` `show` | reason never cleared | caught, REASON "what was typed is gone when the form is closed" |
| 15h | `members.tsx:54` | sends who the page shows now | caught, REASON "a form opened by the first stays the first one's" |
| 16 | `sso/identity.ts` | count before the assertion is spent | caught, SSO "one answer posted again and again" |
| 16b | `sso/identity.ts` | no count | caught, SSO "at most five codes an hour" and the new case |
| 17 | `procedures/email.ts` | no `other_staff` refusal in `resume` | caught, MAIL "pauses a tenant ... resumes it" |
| 18 | `procedures/credits.ts` | no `other_staff` refusal in `setUptime` | caught, CRED "a note another staff member typed" |
| 19a | `routes/email/page.tsx` | no `staffId` sent | caught, TYPED "the reason of a resumed tenant" |
| 19b | `routes/email/page.tsx` | `me` not asked after `CONFLICT` | caught, same case |
| 19c | `routes/email/page.tsx:231` | reason not cleared on opening | **survived** (L-2) |
| 20a | `routes/credits/page.tsx` | no `staffId` sent | caught, TYPED "the note of a month" |
| 20b | `routes/credits/page.tsx` | `me` not asked after `CONFLICT` | caught, same case |
| 20c | `routes/credits/page.tsx:147` | `knownStaffId()` at sending instead of `typedBy` | **survived** (L-2) |
| 21a | server `auth/instance.ts:683` | hook does not answer the unmailed types | caught, C1 "stores no code either" |
| 21b | server-admin `auth/instance.ts:216` | the same for staff | caught, F03s C-2 |
| 22 | server `auth/instance.ts:685-686` | sweep after the count | **survived** C1, `F-03-rate-limit`, `signin-reset-order`, `signin-instance`; caught by my case (section 6) |
| 23 | server `auth/instance.ts:764` | failed tenant look-up throws for the sign-in code | **survived** the same files; caught by my case (section 6) |

45 faults: 39 caught by existing cases, 2 caught only by my cases (L-1), 4 survived as equal in effect (L-2). Faults 22 and 23 also showed 2 failures each in a wide run (`test/auth`, `test/security`, `test/contract`); those were M-1 and address collisions (N-e), not the faults: alone, the files passed with the faults in.

## 4. What I checked and found right (PART 2)

- Baseline at `a9b983db8`: the nine files above, 124 tests, all passed.
- `sendLinkCode`: the count is the last statement of `apply`; a replayed answer is refused by `spendAssertion` before it; two posts of one answer at the same moment give one `confirm` and one `saml_replayed`; a refused sixth is not used up (posted twice, twice `sso_code_limit`); five mails. The window is fixed, so replays of a refused answer do not lengthen the hour.
- `emailOps.resume`, `credits.setUptime`: the refusal comes after input checks and before any statement; `resumed_by` and the audit row take `context.staff.staffId`; 409 with `other_staff` reaches the client through the real app in both tests (the contract's error shapes pass).
- `support.start`: 422 without `staffId`, 409 for another's, nothing written (hand-off rows and audit rows counted by the test).
- The console: on `CONFLICT` both new pages ask `me`, `followStaff` empties the cache and `Root` redraws; the typed text is gone.
- The session-tries case added at `a9b983db8` tells the two kinds apart and shows that a support session adds to neither (faults 14, 14b).
- `docs/THREAT_MODEL.md` rows "Texts typed by one of two staff members", "Sign-in limits behind a proxy", SM-1, SM-2 and the new lines of `docs/DECISIONS.md`: each statement I could test agrees with the code, except that none names M-2's silence.

## 5. Commit `894be4be7` (read as a diff of `packages/`, not run)

What it does: `signInAtDeployment(email, host)` in `packages/server/test/auth/support.ts` forgets the count `otp-email:<email>` and signs in through `authRouter()` with `x-forwarded-for: 203.0.113.<1-254>`; `deploy-mode-session.test.ts` and `tenant-domain/deploy-mode.test.ts` import it under the name `signInAs`.

- Run: the diff of `packages/` applied on `a9b983db8`, `npx vitest run packages/server/test/auth/deploy-mode-session.test.ts packages/server/test/tenant-domain/deploy-mode.test.ts` twice within one minute: 2 files, 69 tests passed, both times (before: the second run failed). Patch taken out again.
- Does it weaken a test? No assertion of either file changes; both prove sessions between hosts, not limits. What they no longer do is send a request without an address under a deployment's settings; that is proven in C1 ("counted in one bucket") and F03s. I tried the same idea on `a9b983db8` (an address in the helper's request when `DEPLOY_MODE=test`): `deploy-mode-session` three times in a row, then `F-03-rate-limit`: all passed, no `no-trusted-ip` row left. So the repair cures M-1 for these files.
- Two remarks. (1) `forgetCount(authDb(), 'auth', 'otp-email:<email>')` removes a limit of the product before each sign-in. It is needed because with an address the five codes an hour per person apply and the files sign one person in more often; it is honest (the comment says "the sign-ins of one person lie an hour apart"), but it is a test reaching round a control: keep it in this helper only, and never in a file that proves limits. The key is built without `toLowerCase()`; an address with capitals would not be forgotten (harmless: the case would fail loudly). (2) 254 addresses: a count per address of 5 in 600 s is shared by every call that draws the same one within ten minutes. A file needs six draws of one address to fail; fine for these two files, not for a helper used widely. `198.18.<r>.<r>` as in F-03 would be safer.
- Is the behaviour it works round right for a real deployment? Yes, with M-2. A hosted request without a countable address must not pass uncounted (that was finding C-1: behind an appending proxy nothing was counted), and it cannot be counted alone. One shared count fails closed. What is missing is that the deployment says so (M-2), since in that state the sixth code request of everybody in ten minutes is refused.
- Not cured by it: the race between `F-03-rate-limit.test.ts:133` and the C1 case (M-1, last paragraph).

## 6. My own cases (full text; they passed on the clean tree and catch faults 22 and 23)

File as I ran it: `packages/server/test/auth/review-own-order.test.ts` (removed again; a copy is `/tmp/claude-0/s/249717326252/scratchpad/p2/review-own-order.test.ts`).

```ts
// Reviewer's own cases (independent review of chain F repairs 3): two statements of the changed
// client instance that no case proved. (1) A sign-in code is mailed although the tenant of the host
// cannot be looked up. (2) The expired codes are swept before the code is counted, so a failed
// sweep counts nothing against the address and mails nothing. The fake of signin-reset-order.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_BASE_PATH, createAuth } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  verifications: [] as Record<string, unknown>[],
  sent: [] as { sql: string; values: unknown[] }[],
  tenant: (async () => null) as (host: string) => Promise<unknown>,
  sweepFails: false,
}));

vi.mock('@erp/db', async (original) => {
  const answer = (sql: string, values: readonly unknown[]): Row[] => {
    const name = /platform_api\.(\w+)/.exec(sql)?.[1];
    const rows = (list: Row[]) => list.map((r) => ({ r }));
    switch (name) {
      case 'auth_counter_hit':
        return [{ count: 1, expires_at: new Date(Date.now() + 60_000).toISOString() }];
      case 'auth_verification_delete_expired':
        if (fake.sweepFails) throw new Error('the sweep failed');
        return [{ v: 0 }];
      case 'auth_user_by_email':
        return [];
      case 'auth_verification_insert': {
        const row = values[0] as Row;
        fake.verifications.push(row);
        return rows([row]);
      }
      case 'auth_verification_by_identifier':
        return rows(fake.verifications.filter((v) => v.identifier === values[0]));
      case 'auth_verification_get':
        return rows(fake.verifications.filter((v) => v.id === values[0]));
      case 'auth_verification_delete': {
        const ids = values[0] as unknown[];
        fake.verifications = fake.verifications.filter((v) => !ids.includes(v.id));
        return [];
      }
      default:
        throw new Error(`the fake has no ${sql}`);
    }
  };
  const db = {
    async query(sql: string, values: readonly unknown[] = []) {
      fake.sent.push({ sql, values: [...values] });
      return answer(sql, values);
    },
    transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return {
    ...(await original<typeof import('@erp/db')>()),
    authDb: () => db,
    resolveTenant: (host: string) => fake.tenant(host),
  };
});

const SEND = '/email-otp/send-verification-otp';
const EMAIL = 'person@example.test';
const appHost = platformAppHost('localhost');

/** A code request as the edge forwards it: with a client address, so the address asked is counted. */
const ask = (host: string) =>
  new Request(`https://${host}${AUTH_BASE_PATH}${SEND}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      'x-forwarded-for': '198.18.77.77',
    },
    body: JSON.stringify({ email: EMAIL, type: 'sign-in' }),
  });

function instance() {
  const codes: { email: string; tenantId: string | null }[] = [];
  const auth = createAuth({ sendCode: async (m) => void codes.push(m), sendNotice: async () => {} });
  return { auth, codes };
}

beforeEach(() => {
  fake.verifications = [];
  fake.sent = [];
  fake.tenant = async () => null;
  fake.sweepFails = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('reviewer: the sign-in code of the client instance', () => {
  it('is mailed although the tenant of the host cannot be looked up', async () => {
    const { auth, codes } = instance();
    fake.tenant = async () => {
      throw new Error(`no route for ${EMAIL}`);
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await auth.handler(ask('acme.ws.localhost'));
    expect(res.status).toBe(200);
    expect(codes).toMatchObject([{ email: EMAIL, tenantId: null }]);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/^\[auth\] sign-in code: tenant not looked up: /);
    expect(logged.mock.calls[0]?.[0]).not.toContain(EMAIL);
  });

  it('sweeps before it counts: a failed sweep uses up none of the codes and mails nothing', async () => {
    // The sweep runs once a minute per process: each request here is its own minute.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 });
    const { auth, codes } = instance();
    const names = () =>
      fake.sent.map(({ sql, values }) =>
        sql.includes('auth_counter_hit')
          ? `count ${String(values[0]).split(':')[0]}`
          : (/platform_api\.(\w+)/.exec(sql)?.[1] ?? sql),
      );
    expect((await auth.handler(ask(appHost))).status).toBe(200);
    const order = names();
    expect(order).toContain('auth_verification_delete_expired');
    expect(order).toContain('count otp-email');
    expect(order.indexOf('auth_verification_delete_expired')).toBeLessThan(
      order.indexOf('count otp-email'),
    );
    expect(codes).toHaveLength(1);

    vi.setSystemTime(Date.now() + 2 * 60_000);
    fake.sweepFails = true;
    fake.sent = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = await auth.handler(ask(appHost)).then(
      (res) => res.status,
      () => 500,
    );
    expect(status).toBe(500);
    expect(names()).not.toContain('count otp-email');
    expect(names()).not.toContain('auth_verification_insert');
    expect(codes).toHaveLength(1);
  });
});
```

## 7. What I ran

- `npx vitest run` on the nine files (baseline, 124 passed), then once per fault on the files named in section 3 (runner: `/tmp/claude-0/s/249717326252/scratchpad/p2/run_fault.py`, results `p2/out-a.txt` to `out-e.txt`, `p2/res-<fault>.json`).
- Wide runs of `packages/server/test/auth`, `test/security`, `test/contract` (571 tests): twice with faults 22 and 23, once clean (2 failed: M-1).
- The M-1 reproduction (section 2) and the trial of the repair idea (section 5); `npx vitest list --filesOnly --shard=N/3`.
- Reads of the test database with `psql` (counter rows). One `delete` of four counter rows that my own runs had left (`no-trusted-ip|/email-otp/send-verification-otp`, `no-trusted-ip|/sign-in/email-otp`, and `session-password:all`, `session-code:all` from fault 14c).
- `pnpm verify` at `a9b983db8`, started 02:29:52 UTC with a logger of the shared rows; stopped by me at 02:48 UTC for the time limit, unfinished (section 8).
- The test files of `894be4be7` as a patch, run twice (section 5).
- No server started, no database dropped, no browser suite, no install.

## 8. Not run, not looked at

- `pnpm verify` did NOT finish: stopped at 02:48 UTC after 18 minutes; 888 test files had passed and none had failed by then (about a third of the files; typecheck, lint and check results not read). So the gate at `a9b983db8` is not confirmed by me, in either direction.
- WARNING for the coordinator: from 02:29:52 to 02:48:30 UTC my `pnpm verify` ran on the same test database as another vitest run from `/home/user/System_infra` (pid 23952, `packages/server/test/health`, `security`, `auth`, ...; not mine, not touched). A failure of that run in those minutes, above all `F-03: requests without x-forwarded-for are not counted` or a 429 in a sign-in helper, may come from my run (it left `no-trusted-ip` rows, M-1) and should be run again before it is believed.
- `894be4be7` was not checked out; only its three test files were run (section 5). Nothing was planted against it.
- Faults not planted: none of the plan is left out; not planted are faults in `sessionUserId` (`signin-hooks.ts:704`), `sameCodeRefusal`, the allow-lists, and the documents.
- `pnpm test:e2e` (browser suites; `e2e/support.spec.ts` and `e2e/device/helpers.ts` changed mechanically: read in PART 1, not run).
- The trial count per network (`clientAddressHash`, `signup-code.ts`, `client-ip.ts`): another track's, excluded by the coordinator.
- Real proxies: what Vercel, Render or a CDN write into `x-forwarded-for` is taken from the repository's documents, not measured.
- Not read: `autobuild/reports/chain-f-repairs-3.md`, commit messages, the builder's tree.
- The worktree ends clean apart from the deleted report file (`git status --short`: ` D autobuild/reports/chain-f-repairs-3.md`).
