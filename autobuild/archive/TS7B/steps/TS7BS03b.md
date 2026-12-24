# TS7BS03b · Signing in at the platform address to a workspace of another region

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

The platform address `app.<domain>` stays in the EU and must lead people into a workspace of another region without opening that workspace's database (Q31.43; design 2.18). Three places read a workspace's own sign-in policy there today; after this step none does for a workspace served elsewhere, and the workspace's own side decides.
A founder keeps what they have today: a hand-off into the workspace their signup just made.

## Read

- packages/server/src/auth/handoff.ts lines 170 to 252 (`handoffPolicy`, `founderProof` and why its `version` matters), `policyOf` in packages/server/src/auth/signin-policy.ts
- packages/server/src/procedures/tenants.ts, packages/server/src/procedures/signup.ts lines 240 to 295 (`status`), packages/server/src/routes/signin.ts lines 60 to 92, packages/server/src/routes/handoff.ts lines 80 to 135; packages/server/src/regions/guard.ts
- packages/server/test/handoff.test.ts lines 1 to 80, packages/server/test/auth/signin-founder.test.ts; docs/contracts/tenancy.md §6.3

## Owns

- packages/server/src/auth/{handoff,index}.ts, packages/server/src/procedures/{tenants,signup}.ts, packages/server/src/routes/signin.ts, packages/server/src/routes/handoff.ts (`redeemSelf` only)
- packages/server/test/regions/handoff.test.ts (new); docs/contracts/tenancy.md §6.3, tools/contract-frozen.json, docs/DECISIONS.md

## Do not change

- packages/server/test/handoff.test.ts, packages/server/test/auth/signin-handoff.test.ts, packages/server/test/auth/signin-founder.test.ts, packages/*/test/contract/**; the body of `founderProof`, the support hand-off

## Interfaces

- `handoffPolicyFor(tenantId, region, auth): Promise<PolicyOf | null>`: as `handoffPolicy` when the region is served here, or when the tenant has no `signin.policy` (then only its features are read, from the platform); `null` when it is served elsewhere and has that feature. The callers know the region from `resolveWorkspace(host)`.
- With `null`: `tenants.handoff` leaves out its early refusal (everything before it stays: member or invited, full session, host confirmed); the sign-in options route answers `workspaceMethods: null`, which its type allows; `signup.status` carries the session's proof **as it is**.
- `signup.status` adds `&signup=<signup id>` to the hand-off URL **whenever the workspace's region is not served here**, also when `handoffPolicyFor` answered a policy: that policy is computed from the EU's `SIGNIN_METHODS` and provider keys, the workspace's side computes it from its own, and where those lack a method the founder would be locked out. It widens nothing: the redeem decides by the conditions below. `For docs:` says that the North American project gets the EU's `SIGNIN_METHODS` and the Google and Microsoft keys.
- **The founder's rule at the redeem**, the narrowest that lets a founder in: `redeemSelf`, only in a regional deployment (`isRegionalDeployment()`; the EU ignores the parameter), only after `handoffRefusal(policy, carried)` refused, and only when all of these hold: `signup` is one UUID; `signup_get` answers a `provisioned` signup whose `tenantId` is this host's tenant **and** whose `userId` is the hand-off's user; the policy's `version` is 0; `addressVerified(user)`.
  Then `founderProof(policy, proof, true, version)` and the refusal is asked once more. It gives nothing `signup.status` does not give a founder in the EU today. Anything else: the same `403` as now, the token spent.
- Known limit, written down and not built: when a workspace elsewhere refuses a member's hand-off, they see the plain `403` instead of `SIGNIN_REQUIRED` with its reasons, and sign in at the workspace's own address.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS03b: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- The contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, then `pnpm contract:record`, then its
  line at the end of docs/DECISIONS.md, form `- CONTRACT <date> | file: … | sha256: … | clause: … | reason: … | review: autobuild/reports/TS7BS03b.review.md`. Clause: §6.3, appended: "In a deployment of another region than the control plane's, a `self` hand-off that the policy refuses because of its first factor is judged once more with the emailed code counted as proven when `signup=<id>` names the provisioned signup of this tenant and this user, the user's address is verified, the carried sign-in was a passkey, Google or Microsoft, and no stored sign-in policy of the tenant is in force (policy version 0, §6.5) (S7)."
- Tenants of another region as in TS7BS03 (`region = 'na'` by hand, `vi.stubEnv('APP_REGION', …)`).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/server/test/regions/handoff.test.ts`: from the EU, for a `na` tenant with `signin.policy`: `tenants.handoff`, `signup.status` and the sign-in options route answer without a read of the tenant's database (spy on `getTenantDb`); on the `na` side a member's sign-in the policy does not accept is refused; a Google founder and a passkey founder get in; so does a Google founder of a tenant with `signin.methods` only, with Google deployed in the EU and not on the `na` side, while another member with Google gets 403 there; a stored policy whose feature was taken away (version 0): the same answer as the EU gives.
  Refused, each with its own case: another user with the founder's signup id; a tenant that is not that signup's; a stored policy in force (version 1); an unverified address; a password session; a malformed, repeated or unknown `signup`; the same URL in the EU deployment. For `eu` tenants nothing changed
- `pnpm test packages/server/test/handoff.test.ts packages/server/test/auth/signin-handoff.test.ts packages/server/test/auth/signin-founder.test.ts` and `pnpm test:contract packages/server/test/contract` pass unchanged
- the §6.3 sentence with its record line; docs/DECISIONS.md: the founder's rule and the known limit

## Out of scope

The host stage (TS7BS03), the pools (TS7BS12), staff support hand-offs. Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- This is sign-in (docs/REQUIREMENTS.md section 12). Look at every caller, not only the three: `git grep -n "policyOf(\|handoffPolicy(" packages/server/src`. Can the parameter `signup` give anybody a session today's code refuses them? List docs/contracts/tenancy.md by its full path.
