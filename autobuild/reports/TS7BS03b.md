STATUS: DONE

# TS7BS03b · Signing in at the platform address to a workspace of another region

Verify: exit 0 in 1365 s

(`pnpm verify`, one full run, output in `.tmp/ts7b-verify.log`: 1531 files passed, 26 skipped; 59327 tests passed, 48 skipped. Its typecheck was answered from the
turbo cache of my own `--only typecheck` run on the same code.)

## Done when

- `pnpm verify` exits 0: `verify: ok in 1364.2 s`, `EXIT 0 in 1365 s`.
- `pnpm test packages/server/test/regions/handoff.test.ts`: exit 0, 18 passed.
  - From the EU, for a `na` and a `ca` tenant with `signin.policy`: `tenants.handoff`, `signup.status` and the sign-in options route answer and `getTenantDb` is not
    called (counted, not replaced); `workspaceMethods` is null. Control: an `eu` tenant is read once by each of the three.
  - On the `na` side the member's Google sign-in is refused by a passkey-only policy, and so is the founder's while that policy is in force.
  - A Google founder and a passkey founder get in (session `{email-code, google}` or `{email-code, passkey}`, `me.get` 200). So does the Google founder of a tenant with
    `signin.methods` only, with Google on in the EU and off on the `na` side; another member with Google gets 403 there.
  - A stored policy whose feature was taken away (version 0): the founder gets in with the same session methods in the EU and on the `na` side.
  - Refused with 403, no cookie, no session, the token spent, each in its own case: another user with the founder's signup id; a tenant that is not that signup's; version 1; an
    unverified address; a password session; a missing, malformed, repeated or unknown `signup`; the same URL in the EU (`APP_REGION` empty and `eu`). Added: a sign-in older than the limits.
  - `eu` tenants: early refusal and method list as before, and the hand-off URL has only `token`.
  - Eight changes made to the code by hand, one at a time, and put back: the regional check, the single value, the id's form, the tenant, the user, the verified address, the null
    answer of `handoffPolicyFor`, and `signup` only where no policy was computed. Each made 1 or 2 tests fail. The version check was not tried: `founderProof` checks it too.
- `pnpm test packages/server/test/handoff.test.ts packages/server/test/auth/signin-handoff.test.ts packages/server/test/auth/signin-founder.test.ts`: exit 0, 38 passed.
  `pnpm test:contract packages/server/test/contract`: exit 0, 37 passed. None of these files was changed.
- The §6.3 sentence is in `docs/contracts/tenancy.md` (the only frozen file changed) as the brief words it, recorded in `tools/contract-frozen.json` and by the `CONTRACT` line in
  docs/DECISIONS.md; five lines `- TS7BS03b: ` there, among them the founder's rule and the known limit.

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Flaky: none

Deviations:
- `packages/server/src/auth/signin-policy.ts` (not under "Owns"): `runtimeFeatures` is now exported, one word and a comment, so that `handoffPolicyFor` reads the features with the
  existing function and not with a copy. The features are read once and handed to `policyOf`, so `signin.policy` switched on in between opens no database.
- The founder's rule is `founderAtRedeem` in `auth/handoff.ts`; `redeemSelf` calls it after the refusal. The brief names no function for it.
- `signup.status` treats a workspace whose hostname does not resolve to the signup's tenant as served elsewhere (its region is unknown). That URL leads nowhere, as before. Not covered by a test.

Not tested by a case of its own: a signup that is not `provisioned` (it has no tenant, so the tenant comparison refuses it too).

Other callers of `policyOf` and `handoffPolicy`, by reading: the sign-in router, the session hook and the redeem take the tenant from a hostname behind the guard of TS7BS03;
`signin-apply.ts` runs from `signin.policySet` and from the outbox handler of `signin.policy_changed`, and I did not check in which region that handler runs.

Skipped: none

Reuse (rule 14): platform-specific, nothing searched. Reused: `servedHere`, `policyOf`, `founderProof`, `handoffRefusal`, `addressVerified`, `ID_PATTERN` of `@erp/config`.

UI deferred: none

For docs: ARCHITECTURE, sign-in and hand-off: `handoffPolicyFor(tenantId, region, auth)` answers null for a workspace served elsewhere that has `signin.policy`; then `tenants.handoff` skips its early refusal, `GET /api/signin/options?workspace=` answers `workspaceMethods: null` and `signup.status` carries the proof as it is; `signup.status` adds `&signup=<signup id>` for every workspace served elsewhere, and `founderAtRedeem` judges the founder once more there (tenancy.md §6.3). RUNBOOK "Add a region" and the settings of the North American project: it gets the EU's `SIGNIN_METHODS` and the Google and Microsoft keys (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`); where a method is missing there, members who use it get a 403 at the redeem and only the founder of a workspace without a stored policy gets in. Known limit: a member refused by a workspace elsewhere sees the plain 403 and signs in at the workspace's own address.
For HUMAN_TODO: none
For THREAT_MODEL: the URL parameter `signup` at `GET /api/handoff/redeem` is chosen by the caller; it counts only in a regional deployment, after the policy refused, as one id of the provisioned signup of this host's tenant and the hand-off's own user, with policy version 0, a verified address and a carried passkey, Google or Microsoft sign-in, so it gives a founder what `signup.status` gives in the EU and nobody else anything; the token is spent on every refusal. The EU's platform address no longer opens the database of a workspace served elsewhere on these three ways (the first point TS7BS03 left open).
