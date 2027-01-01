# TS7ES06a · Provisioning in two halves

## Outcome
Making a workspace is two functions: the platform half, and the tenant half that needs only the tenant's own database. Behaviour is unchanged for every region (Q31.65, first half; design 2.26).

## Read
- autobuild/SPEC.md "Corrections" C10; docs/design/part-31.md 2.26
- packages/server/src/provision.ts (all); packages/server/src/auth/index.ts (`provisionOrganization`, `addOrganizationMember`); packages/server/src/auth/instance.ts (the organization hooks); packages/server/src/auth/changes.ts (`recordChange`)
- packages/server/test/regions/provision.test.ts; packages/server/test/signup

## Owns
- packages/server/src/provision.ts, packages/server/src/provision-tenant.ts (new), packages/server/src/auth/{instance,index,changes}.ts; packages/server/test/provision-tenant.test.ts (new)

## Do not change
- packages/server/test/regions/provision.test.ts, packages/server/test/signup/** and packages/*/test/contract/**: they pass as they are

## Interfaces
- `interface TenantSetup { ownerUserId, companyName, template: { templateId, version }, configStorage?: 1 | 2, organization: { id, host }, memberId, requestId }`: plain JSON, no secret
- `provisionTenantDatabase(tenantId, setup)` in provision-tenant.ts: the audit rows and events `organization.create` and `member.add` (once: one transaction that first takes an advisory lock of the tenant, then skips what the tenant's log holds, then writes; two runs at once, which two processes make today and two deliveries from TS7ES06b on, would both find nothing and write twice; the other parts have their lock or their conflict already), the owner's `admin` role under the lock with the `AlreadyDone` rule, the default legal entity, and last the first configuration version. It returns `done` when that version exists and then changes nothing. It calls neither the sign-in library nor `auth` data.
- While `provisioning` runs with `auditLater: true`, the hooks for organization and member write nothing into the tenant's database. Any other creation audits as today.
- What main has by now stays: `regionAt` (the region of the tenant its hostname names), `signupProvisionState` (used by the billing events) and `provisionState(tenantId, region)`; `addOrganizationMember` takes `seats` and records the invitations it closes, which provisioning does not use.
- `provision` calls `provision_tenant`, `attachWorkspaceHost`, the rest of the platform half (organization, owner), as today, so with the hosting down there is no organization, then `provisionTenantDatabase`, for the EU and, still inside `withCrossRegion`, for another region.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES06a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch (orders 1214, 1263; ORCHESTRATOR_NOTES.md, "Proofs"). While you work, run your own test files. When all below holds and no file but your report will change any more: `node autobuild/steps/ts7e-batch.mjs run TS7ES06a`, nothing heavy beside it, then `node autobuild/steps/ts7e-batch.mjs wait TS7ES06a` until it has ended. It runs typecheck, lint and check in one lane and beside them every vitest project of packages/server/test/{auth,signup,regions,scim,sso,tenant-domain,billing}, packages/server/test/provision-tenant.test.ts (yours: without it the run refuses to start), packages/server-admin/test/tenants; of all of packages/server/test/isolation and packages/{db,server,records,permissions,config,server-admin,blocks}/test/contract; and of the folders of whatever else you changed (`node autobuild/steps/ts7e-batch.mjs plan TS7ES06a` prints the list, and names changed code no test folder has the name of: run the tests of that code by hand before the run, and write `By hand: <those test files, from the root>, exit 0` into the report, alone on its line, or `By hand: none` when the script names nothing; the gate refuses without it). The packages that use this code are more than 90 % of all tests: the whole run of the batch has them, not this one. It must end with exit 0, with no test skipped that was not skipped before (autobuild/steps/ts7e-tests.json) and no file left out; copy its line `Selection: exit 0 …` into the report. The gate takes this run while no file but the report and the review changed, and makes it again otherwise. A command named below that this run contains needs no second run. The whole run is owed by batch D and proven by TS7ESVD, with the other steps of the batch: do not run `pnpm verify` (this stands in place of builder rule 7), and call the step built, not finished. The report has the line `Full verify: owed by batch D` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then make the run once more; when it is red again, stop and report BLOCKED
- provision-tenant.test.ts: stopped after each of its parts and run again gives the same rows as one run, with one audit row of each kind; run twice at once, both held by a third connection on that lock and then let go: one audit row and one event of each kind (red without the lock); a founder removed or demoted after the end stays so
- the audit log and outbox of a new workspace hold the same actions, objects and actors as before the change (compared with a list written in the test)
- `pnpm test packages/server/test/regions packages/server/test/signup packages/server-admin/test/tenants` exits 0 without a changed assertion
- `pnpm test:contract packages/server/test/contract` exits 0

## Out of scope
Sending the setup to a region (TS7ES06b).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not `ts7e-batch.mjs run`, a `kpi:` command or the full `pnpm verify`; and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The gate after you takes the builder's run when you changed no file but your report; a correction of yours, also in docs/, makes it run the tests again. The batch's last step runs the whole.
- Is an audit row lost or doubled on any path (interrupted, two runs, an old half-made workspace from before this change)? Can anybody but the owner of the setup get the `admin` role, or get it back after losing it?
