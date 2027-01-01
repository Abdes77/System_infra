# signin: independent review on Fable of the sign-in core (public)

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Second look the owner's rules require, by a reviewer that did not see the work. The code was read as it stands
in main (2efc83bb8), with tenancy.md section 6, design part 5 (2.9 to 2.14, 4.2 to 4.7) and the tests; then it
was attacked by runs and by planted faults. Portal, company sign-on (SSO) and the directory feed (SCIM) are
another review and were read only where they meet the policy.

## Verdict

No way was found for anybody to get a session, or a stronger session, than the rules allow: not through the
member app, the staff app, the hand-off or a neighbour path. Two findings, both low; neither gives anybody
access. All 38 planted faults were found by the tests.

## Findings (open)

| Id | Area | Severity | How shown |
| --- | --- | --- | --- |
| SI-1 | authenticator enrolment | low | reproduced |
| SI-2 | staff sign-in | low | read |

Details are in the private record.

## Verdict per row

- [75] TDEPS03 review (test hosting mode, platform hosts, self-signup off): sound.
- [76] TDEPS04 (the `APP_ENV` spelled as production): sound.
- [77] TDEPS04 review: sound.
- [231] T11E, test repair in `signin-social.test.ts`: sound. The repair was compared: the case now proves "never
  rewritten" by the row's version, and it turns red when the account is rewritten at a sign-in.
- [352] T05S02 (sign-in tables, `auth_*` and `signin_*` functions): sound. Every such function was read as the
  database holds it, `auth_session_insert` among them. Not judged: `client-role.allow.json` line by line.
- [353] T05S03a (`effectivePolicy`, `deployedMethods`, start-up refusal): sound; `signin-policy.ts` read whole.
- [357] T05S06 (tenant policy and its race with a sign-in): sound. The race was derived again: a change that
  commits before the hook's second look deletes the session, one that commits after it meets the session when
  the policy is applied; the row is never deleted, so no version repeats.
- [359] T05S08a (challenge, step cookie, enrolment, backup codes): finding SI-1; everything else sound. The
  library's two-factor plugin was read whole.
- [360] T05S08b (enrolment-only sessions, `gateSession`, R-A and R-B at the hand-off, removal rule): sound.
- [361] T05S09 (passkeys): sound. The library's passkey plugin was read whole.
- [362] T05S10 (staff passkeys, `signin.authenticatorRemove`): sound; the handler was read. See SI-2.
- [363] T05S11 (account and devices): sound; `procedures/signin.ts` read whole.
- [365] T05S14a (threat-model pass): sound as far as it goes; SI-1 and SI-2 are not in it.
- [366] T05S14b (repairs of its findings): sound.
- [426] T12FS02 (address and range functions): sound.
- [427] T12FS03 (the check on requests): sound.
- [428] T12FS04 (session creation, hand-off, tenancy 6.2): sound for who gets a session; see SI-1.
- [430] T12FS06 (hardening): sound; see SI-1.
- [459] TVSP2S06c (`METAS`): the change the row names is not in main, and neither is the test file it names
  (`docs/DECISIONS.md` records that main's version stood at the merge). What stands was judged: sound.
- [714] K10R1 (sign-in): sound, the test added after its review included.
- [716] K11R1 (sign-in): sound. K11R2 (permissions) is not this review's subject: not judged.
- [721] TUI01 part A, last merges: the sign-in half is sound (`api.ts`, `own-api.ts`, `gate.ts`, the runtime's
  own-work guard). Not judged: `router.tsx` and `screens`, and the permission half of the six procedure files,
  of which only the feature key and grant in the contract were looked at.

## What was read

- `packages/server/src/auth`: `instance.ts`, `signin-hooks.ts`, `signin-session.ts`, `signin-policy.ts`,
  `signin-apply.ts`, `signin-step.ts`, `signin-methods.ts`, `handoff.ts`, `index.ts`, `router.ts`,
  `allow-list.ts`, `two-factor.ts`, whole; `rate-limit.ts` and `signin-providers.ts` in part.
- `packages/server/src/middleware`: `session.ts`, `network.ts`, `client-ip.ts`, `host.ts`, `rpc.ts`, `gate.ts`,
  whole; `packages/server/src/network.ts`, `network-policy.ts`, `domain.ts`, whole.
- `packages/server/src/routes/handoff.ts`, `routes/signin.ts`; `procedures/signin.ts`, `signin-network.ts`,
  `signin-shared.ts`, whole; `procedures/tenants.ts` (hand-off) and `procedures/signup.ts` (hand-off) in part.
- `packages/server-admin/src/auth`: `instance.ts`, `router.ts`, `session.ts`, `allow-list.ts`, `users.ts`;
  `procedures/signin.ts`, `procedures/support.ts`, the head of `procedures/staff-users.ts`.
- The database: the 73 functions `platform_api.auth_*`, `signin_*`, `handoff*` as the test database holds them.
- The sign-in library (`better-auth` 1.7.29, the patch is its `package.json` only): the two-factor plugin
  (index, verification, TOTP, backup codes, session replacement), the passkey plugin, the emailed-code sign-in
  route, session creation and its hooks, the session middlewares, the resource-ownership check.
- `apps/client/src`: `api.ts`, `own-api.ts`, `gate.ts`, the enrolment page's calls;
  `packages/runtime/src/data/own.ts`.
- `docs/contracts/tenancy.md` section 6, `docs/design/part-05.md` 2.9 to 2.12, and afterwards
  `docs/THREAT_MODEL.md` (sign-in section) and `autobuild/FINDINGS.md`.

## What was run

- As they stand: 73 test files, 1,015 tests, all green (`packages/server/test/auth` whole: 43 files, 452 tests;
  network, contract, request path, test hosting mode, hand-off, policy procedures: 18 files, 400 tests; staff
  sign-in, the authenticator removal, client and runtime own-work cases: 12 files, 163 tests).
- One throw-away file of the reviewer, 3 cases (removed again; the worktree is clean).
- Every run went through the shared lock, by named files.

## Planted faults

38 planted, one at a time, each file copied back and compared afterwards; 38 turned at least one test red.
They covered: R-A in the session hook and its second layer, the tenant of the session, the policy's first
factor, the network list (hook, router, hand-off), the hand-off's membership and state checks, the policy race,
enrolment-only sessions, passkeys of another address, the platform-only routes, the staff mark and the staff
router's gate, the staff removal's membership, the trusted address and the ranges (5), the test hosting mode (5),
the switched-off methods, the provider rules (3), the procedure metas and scope, the own-work guard and the
client gate. One remark: the test case named for R-A's second layer stays green without that layer; two other
cases hold it.

## Not looked at

- Portal sessions, company sign-on, the directory feed, API keys of `/api/v1`: another review.
- The staff workspace's own instance (`AuthDeps.workspace`): its branches were read in passing, not attacked.
- Hosted facts: which proxy writes the client address, real authenticators and passkeys, the live Google and
  Microsoft checks.
- `packages/server/src/auth/members.ts`, `seats.ts`, `signup-code.ts`, `adapter.ts`, `adapter-functions.ts`
  beyond what the hooks call; the migrations as files (the live definitions were read instead).
- `apps/client/src/router.tsx` and `screens`.
