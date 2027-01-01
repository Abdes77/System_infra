STATUS: DONE

## Built

- `packages/server/src/hosting/writable.ts`: `assertTenantWritable(db, actor)`.
- Sign-in: `auth/router.ts` reads the tenant's policy, and with `signin.network` has its list in memory, before a code,
  password or second factor reaches the library; `auth/unavailable.ts` (`noting`, `surfacing`) and the two hooks of
  `auth/signin-hooks.ts` treat a hosting refusal as a lost connection; `network-policy.ts` got `readNetworkPolicyAhead`.
- Members: `auth/instance.ts` (accepting, leaving), `procedures/members.ts` (`invite`, `revokeInvitation`),
  `sso/membership.ts` (`addMembership`), `scim/users.ts` (before a person is made), `routes/sso.ts` (before the
  provider's answer is read).
- Reads: `procedures/data-sources.ts` (`load`), `procedures/ai.ts` (`converse`).
- Tests: `packages/server/test/hosting/signin-moving.test.ts` (28), `read-only-reads.test.ts` (10).
- `docs/ARCHITECTURE.md` section 4 (one paragraph), `docs/DECISIONS.md` (six lines).

Searched and used (rule 14): nothing to search, the step is platform-specific.

## Done when

1. The eleven test folders in one `pnpm test` call: `Test Files 223 passed (223)`, `Tests 3529 passed | 1 skipped (3530)`,
   exit 0. The slowest new case took 585 ms. Two cases that existed took over 5 s, see Findings.

   Red before the repair: `signin-moving.test.ts` against the unchanged source gave `14 failed | 14 passed (28)`.
   - `incoming` / `moved` / `restored`, `signin.policy`, only the emailed code: `expected 500 to be 503`.
   - The network list whose time in memory ends behind the check: `expected null not to be null` (no hosting refusal).
     Rewritten since; it is red again when only the router's reading of the list is taken out.
   - Authenticator, a move that begins behind the router, accepting an invitation (4 cases): `expected 500 to be 503`.
   - Single sign-on (OpenID Connect, SAML) and the directory feed in `read_only`: an account had been made.
     `addMembership` in `read_only`: a member had been made.
   - NOT red before: `signin.network` with an empty list cache, and the password cases. The network check and the policy
     read for a deployed password already refused before the library. They pass before and after.

   Without the two new questions in `ai.ts` and `data-sources.ts`, their two cases of `read-only-reads.test.ts` are red
   (outside calls made, `ai_requests`/tokens counted). The other eight of that file pass without them: as built.

   - Code, password, second factor: one body for right, wrong and (code, password) unknown address; the code cases also
     show that the library's handler is not called. Afterwards the same code, password and backup code sign in.
   - `read_only`: a code and a `self` hand-off sign in and the session reads. Accept, leave, invite, revoke, remove and
     `setRoles` answer `TENANT_MOVING`; members, invitations, sessions, roles, audit and outbox are unchanged.
   - Single sign-on, link code, directory feed (new, inactive, removed person, group) in `read_only` and `incoming`:
     `TENANT_MOVING`, nothing left behind; the same request works once `active`, with its audit row.
   - The table: one case or more per row. Both exports 503 without a file; `dataSources.rows` 0 outside calls, 0 counted,
     memory answered; `ai.converse` 0 turns, 0 tokens, daily count unchanged; a window that opens during the answer;
     `conversationGet`, `conversationList`, `ai.ask` answer.
   - Active tenant: wrong code 400 `INVALID_OTP`, outside the list 403 `NETWORK_NOT_ALLOWED`.
   - Cases that existed, not written again: `test/sso/entry.test.ts`, "a workspace on the move"; `test/api-keys/
     unavailable.test.ts`, "a workspace that is moving" (the API key).
2. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3846 cases, 0 failed; tenant tables covered 130 of 130; tenant procedures
   covered 307 of 307; tenant jobs covered 70 of 70)`.
3. One full `pnpm verify` after the last change: `Test Files 2398 passed | 34 skipped (2432)`,
   `Tests 97637 passed | 63 skipped (97700)`.

Verify: exit 0
Verify time: 2100 s

Before this report `ps -ef | grep -c "[v]itest"` printed 0.

## Findings:

- Over 5 s, both older than this step: `csv/import-version.test.ts` IV-10 (7,454 ms) and `network/harden.test.ts`
  "T12F harden 1" (5,116 ms). I did not measure them without this change; the list-reading they use is unchanged.
- Members, low, no step named: a window that opens between the question and the library's change is not covered. The
  question makes the gap small, it does not close it.
- A sign-in on a tenant's host costs one more read of the tenant's features, and with `signin.policy` one more of its policy.

Deviations:

- Two existing tests changed, because the brief's new read breaks what they assumed. `network/sessions.test.ts`
  "T12F session 9" expects 3 reads of the features at a sign-in, not 2 (still exact). `network/harden.test.ts` "T12F
  harden 12" acted at the first reading of the features, which was the hook's; it now acts at the second and checks
  that there were two. Its expected answers are the same. The reviewer should look at both.
- The brief says a call that changed something "keeps the reported 500". The library's 500 was in fact not reported. For a
  hosting refusal it now is; a lost connection there keeps the library's answer, as before.
- `scim/users.ts` is not named in the brief: the directory feed made the account there before any write to the tenant.
  `scim/provision.ts` and `scim/mapping.ts` needed no change: a removal writes its note to the tenant first, an addition
  goes through `addMembership`, and `mapping.ts` never reaches the library's membership change.
- `routes/sso.ts` asks before the provider's answer is read, not only before the membership: the provider's code works once.
- With `signin.network` alone and its list still in memory, a sign-in in `incoming` works: nothing is read from the tenant.
- While a workspace moves, a signed-in person who is not the invited one gets `TENANT_MOVING` instead of the 403.

Skipped: none.
