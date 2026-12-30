# TS7BS03b review · Signing in at the platform address to a workspace of another region

No changes needed.

One security problem that is older than this step was found and is NOT fixed (see "Outside this step"). It needs a step of its own.

Frozen contract files changed by the step: `docs/contracts/tenancy.md` (§6.3, one sentence appended, word for word the brief's; its sha256 equals the one in
`tools/contract-frozen.json` and in the `CONTRACT` line of `docs/DECISIONS.md`). No file under `packages/*/test/contract/` changed.

## Can `signup` give anybody a session today's code refuses them?

By reading: only the founder, as the brief intends, and nobody else.

- `founderAtRedeem` runs after the token was redeemed, the tenant compared, membership or invitation checked, rule R-A (an authenticator) applied and the policy
  refused. It needs a regional deployment, exactly one id, a provisioned signup of the hand-off's own tenant and user, version 0 and a verified address.
- It adds only `email-code`, through the unchanged `founderProof`, and asks `handoffRefusal` again. A sign-in too old, or one that lacks a required second factor,
  already has an accepted first factor or is refused again for its age. The session hook then reads the policy once more.
- A policy stored between the check and the session can still meet the added `email-code`. The EU has the same gap for the 60 seconds of a hand-off.
- The rule also reaches a founder who is only invited (removed, then invited again), whom `signup.status` first answers without a hand-off. It gives no more than the
  EU does, because of the older problem below. When that is fixed, the rule should ask for membership too.

## Checked, no change

- Callers of `policyOf` and `handoffPolicy`: the router, the session hook, the redeem and the options route's own host take the tenant from the hostname, behind the
  guard of TS7BS03. `applyPolicy` runs from `signin.policySet` (a tenant host) and from the outbox handler in `cron.ts`; which tenant databases a region's dispatcher
  gets is its own configuration (TS7BS12). The three places of the brief use `handoffPolicyFor`.
- `signup.status` resolves the hostname without a cache, so a workspace just made is not taken for one served elsewhere. When the name does not resolve, the hand-off
  URL answers 404 with or without this step. No test covers that branch.
- `eu` tenants: same policy read, same early refusal, no `signup` in the URL. `tenants.mine` still answers without the region. The client follows the hand-off URL whole
  (`redeemUrl`), and nothing outside the server reads `workspaceMethods`.
- `runtimeFeatures` was exported instead of copied: right. No second implementation found.
- Tests: `getTenantDb` is counted and the `eu` control shows that the count works. With the `version` and `provisioned` conditions both taken out of `founderAtRedeem`,
  all 18 tests still pass: `founderProof` checks the version again, and `signup.tenantId` is set only when a signup becomes provisioned. Both are second
  layers, so no test was added. (I put the file back with `git checkout-index` on that one file; the index was not changed.)

## Outside this step: a removed founder can get back in as administrator

Serious, in the code before this step (`packages/server/src/procedures/signup.ts` `status`, `packages/server/src/provision.ts`). When a provisioned signup's founder is no longer
a member, `ready()` is false and `status` calls `resumeProvision`. After 15 seconds a second call runs `provision` again, which adds the founder as a member and gives
the `admin` role back.

- Confirmed with a temporary test, now deleted: member row removed by SQL, `signup.status` called twice with the clock moved on. The second answer held a hand-off URL and
  `isMember` was true. The role part is from reading. I did not try the removal through `members.remove`.
- For a workspace of another region the same call opens its database from the EU.
- Not fixed here: it changes how an interrupted provisioning resumes, which the brief does not name. Suggested: resume a signup that is already `provisioned` only while its
  organization or first configuration is missing, never because the founder is not a member; with a test that removes the founder.

## Commands

- `pnpm test` on `packages/server/test/regions/handoff.test.ts`, `packages/server/test/handoff.test.ts`, `packages/server/test/auth/signin-handoff.test.ts`,
  `packages/server/test/auth/signin-founder.test.ts` and `packages/server/test/signup`: exit 0, 92 passed.
- `pnpm test:contract packages/server/test/contract`: exit 0, 37 passed.
- `node tools/verify.mjs --only typecheck` (answered in 0.3 s, so from the turbo cache), `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says: the gate runs it.
