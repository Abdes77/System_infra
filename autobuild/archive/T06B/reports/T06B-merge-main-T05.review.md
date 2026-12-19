# T06B: review of the merge of main (T05) — 1daf4b8a

Independent review (sign-in, docs/REQUIREMENTS.md section 12) of `1daf4b8a`, the merge of
`8b634840` (T06B) and `9c096490` (main with T05). Reviewed with `git diff 9c096490 1daf4b8a`,
`git diff 8b634840 1daf4b8a` and a three-way `git merge-file` of each named file against the
merge base `3e8f9662`.

Verdict: PASS. No product code was wrong. Two tests were missing for what the merge claims; both
are added (no product code changed).

## 1. `packages/server/src/auth/rate-limit.ts`: one count of codes per address

- Key string: `codeKey(email)` = `otp-email:${email.trim().toLowerCase()}`, character for character
  the literal T06B's `countCodeRequest` used and main's `codeKey`. Stored identifier
  `rate-limit:otp-email:<address>` as before (the F-03 tests of server and server-admin read it
  by that name), so no count is reset and there is no second bucket.
- Limit and window: `CODES_PER_ADDRESS` = `{ window: 3600, max: 5 }` on both sides and in the merge.
- Callers: `limitCodeRequests` (client instance `auth/instance.ts`, staff instance
  `server-admin/src/auth/instance.ts`) now goes through `countCodeRequest` for both
  `SEND_CODE_PATH` and `PASSWORD_CODE_PATH`; `auth/signup-code.ts` `sendSignupCode` calls
  `countCodeRequest(tx, 'auth', email)`. No other caller of the key exists (grep).
- Missing test (moderate, test only): main's `signin-password.test.ts` proves sign-in codes and
  password codes share the count, but nothing proved that signup codes share it with them.
  Added to `packages/server/test/signup/signup-code.test.ts`, "the count of codes per address":
  two sign-in codes + one password code (through the real `limitCodeRequests` hook) + two signup
  codes (one with another spelling of the address) fill the five, the counter row reads 5, the
  sixth signup code is `limited` and not mailed, and the sixth sign-in and password code get 429;
  five signup codes then refuse sign-in and password codes, another address unaffected. Checked
  that the test fails (2 of 7) when the signup codes are given a separate key.

## 2. `procedures/signup.ts`, `auth/index.ts`

- `signup.start`, `signup.verify`, `signup.status` are T06B's text unchanged apart from the
  hand-off; `auth/index.ts` is main's file plus T06B's `./signup-code.ts` export block.
- `signup.status` ends, for every kind of signup (paid, trial with card, card-less trial), in the
  one path: `sessionProof` (401 without), `handoffPolicy`, `addressVerified`, `founderProof`,
  `platform.signin_handoff_create`. The old `handoff_create` is no longer called.
- Nothing of T05 is bypassed: `signup.verify` is a procedure on `app.<domain>`, so the session
  middleware's rule R-B (`pending = 'second-factor'` answers SIGNIN_REQUIRED) and the rpc
  `signinSwitchedOff` cut apply to it as to `start` and `status`; `provision()` is the same for a
  trial (only `signup_mark_paid` and `payment_completed` are skipped); T06B's migrations 0640 to
  0645 define no sign-in or hand-off function.
- Missing test (minor, test only): the card-less trial test checked only that a hand-off URL came
  back. `packages/server/test/signup/trial-cardless.test.ts` now reads the hand-off row
  (`platform.handoffs.methods` = `['email-code']`, the founder's proof), redeems it (302 with a
  session cookie) and calls `me.get` on the workspace with that session (200).

## 3. `billing-stage/matrix.test.ts`, `auth/census.json`

Both equal the three-way merge with the conflicts resolved as the union: the read list has T06B's
`billing.plans`, `billing.preview` and T05's `signin.policyGet`, `signin.account`,
`signin.devices`; the spend list has T06B's `billing.change`, `billing.checkout`; the app-scope
list has `signup.verify` and T05's four `signin.*` procedures, with main's `mover` session and
inputs. The census has main's account/passkey/twoFactor/`forgetCount` rows and T06B's
`attachSubscription` and two `signupCode` rows; nothing dropped.

## 4. `docs/DECISIONS.md`, frozen `docs/contracts/tenancy.md`

- sha256 at the commits: `8b634840` = a4ce9ff7…, `9c096490` = 9fd7667d…, `1daf4b8a` = f60de132….
- The merged file equals `git merge-file` of the two sides over the base (clean, no hand edits).
- The old merge line of a4ce9ff7… (parents 4f2709a7…, 7f98873b…) is replaced by a change line for
  a4ce9ff7… whose clause (T06B's §3 rows and the `provision_tenant` / `funnel_track` sentences on
  main's 7f98873b…) matches the diff; its review `autobuild/reports/T06BS09b.review.md` exists in
  the archive (`autobuild/archive/T06B/reports/`), where `frozen.mjs` finds it. The new line
  `f60de132… | merge of: a4ce9ff7…, 9fd7667d…` names the right parents.
- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and
  are reviewed", exit 0.

Changed frozen file in this merge: `docs/contracts/tenancy.md`.

## 5. `tools/accept/suites.json`

Per id against base, T06B, main: only the extras browser specs of S093, S094, S095, S098 differ
from a side (base 240, T06B 215, main 240, merged 165); recorded runs in
`docs/acceptance/suites.json` 20, 10.7, 16, 17.3 s. `S097:kpi:k1`, `S099:kpi:k1` take main's 220,
`S099:kpi:k2` T06B's 105, `kpi:billing` 420 and the four `signin:*` 75 kept. Nothing raised above
either side, no suite dropped.

## Commands run

- `pnpm vitest run packages/server/test/auth packages/server/test/signup
  packages/server/test/billing-stage/matrix.test.ts packages/server/test/security/F-03-rate-limit.test.ts`:
  44 files, 456 tests passed.
- `pnpm check`: exit 0. `tsc --noEmit` of packages/server: exit 0. biome on the changed tests: clean.
- Full `pnpm verify` not run: no product code changed.
