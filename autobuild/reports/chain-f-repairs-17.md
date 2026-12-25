# Chain F repairs 17: portal sign-in lock-out, saved sign-in rules, sign-on suspicion

Repair branch (no spec, no claim). Base: chain F's bundle 1 (5db49481b) with main 0f415bde3 merged in.

## C-3 and T20C-F13

- Red first: `packages/server/test/portal/signin-lockout.test.ts`, 14 of 15 red before the repair (the
  15th holds a limit of the new procedure and could only pass), 15 green after it, run twice.
- Repair: the start counts by network in the count it had; `portalUsers.resetSignIn`; a write held up
  by the tenant's locks is answered as a refusal of the database's cap.
- `packages/server/test/portal`, `procedures/portal-users`, `isolation/portal`: green.
- Open and written down: two networks still use up one person's codes until a member resets them.

## J-3

- Red first, then green: `procedures/signin-loosen.test.ts` (all red: no way to read or loosen a kept
  policy without the key), `network/procedures.test.ts` (4 red: a kept list could be edited without the
  key, not emptied by support or in a read-only workspace), `sso/saved-rule.test.ts` (7 of 9 red: a rule
  that relies on company sign-on lost its connection with the key), `health/signin-rules.test.ts` and the
  readiness tests (the code did not exist).
- What changed: a saved policy and a saved network list hold whatever the keys say, and nothing is read as
  less than it says; `signin.policyLoosen` is new; a support session may empty a list or loosen a policy
  with a reason; readiness code `signin-rule-unmet` and the command `pnpm signin:rules`. No migration.
- Tests that stated the old behaviour changed: `auth/signin-policy`, `auth/signin-policy-sso`,
  `auth/signin-handoff`, `sso/policy`, `sso/session`, `sso/entry`, `sso/connections`, `network/check`
  (check 8, 9), `network/sessions` (1, 9), `network/procedures` (1, save 5), `network/harden` (8),
  `api-keys/network`, `procedures/signin`, and the readiness tests (one more fact).
- Contract: `docs/contracts/tenancy.md` §6.2, §6.5, §6.9.
- Before the release, read only: `pnpm signin:rules --methods <SIGNIN_METHODS of the deployment>` against
  each target. The counts: `policy-without-key`, `network-without-key` and `sso-without-key` are workspaces
  where a rule starts to hold again; `methods`, `second-factor` and `no-method` are those where people would
  be kept outside: agree with them first. Rules that start to hold again bind new sign-ins and, for the
  accepted methods, every request; the other sessions made meanwhile keep their old limits until the policy
  is applied (its next save).
- Open: the independent review of this change and of the contract's clauses
  (`autobuild/reports/J3.review.md`); the screens (`autobuild/UI_DEFERRED.md`, J-3).
