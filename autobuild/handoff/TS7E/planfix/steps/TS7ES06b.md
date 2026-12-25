# TS7ES06b · A regional workspace is made in its region; the guard has no exception left

## Outcome
For a tenant of another region the EU writes only the platform half and sends the setup; the region makes the rest; `signup.status` says `provisioned` only then. No client process opens a database of another region any more, not even here (Q31.65; design 2.26).

## Read
- autobuild/SPEC.md "Corrections" C9, C10, C15, C30; docs/design/part-31.md 2.26, 6.3
- packages/server/src/{provision,provision-tenant}.ts, regions/{sync-sweep,apply-route}.ts
- packages/db/src/region-scope.ts, tenant-db.ts (`guardRegion`), packages/server/test/regions/{cross-region-callers,provision}.test.ts, packages/db/test/regions/guard.test.ts
- tools/dev/regions-stack.mjs, tools/dev/test/regions-{stack.test,signup.slow.test}.ts; docs/contracts/tenancy.md §4.1

## Owns
- packages/server/src/provision.ts, regions/{sync-sweep,apply-route,offered}.ts, billing/{hooks,events}.ts (`onPaid`, `checkoutCompleted`), signup procedure if its states change; packages/server-admin/src/procedures/tenants.ts (`tenantsCreate`); packages/server/test/billing/webhooks.test.ts (added cases)
- packages/server/test/{signup/region,regions/closed}.test.ts, packages/server-admin/test/tenants/{region,region-closed}.test.ts: only to give their cases the variables of `na`; no assertion is loosened
- packages/db/src/region-scope.ts (deleted), tenant-db.ts and index.ts (its uses), packages/db/test/{regions/guard,write-path/exports}.test.ts, packages/server/test/regions/{cross-region-callers,provision,handoff}.test.ts, packages/server/test/isolation/regions.test.ts
- tools/dev/regions-stack.mjs and its tests; docs/contracts/tenancy.md §4.1, tools/contract-frozen.json, docs/DECISIONS.md; one added line in autobuild/specs/TS7B-JOIN.md that `withCrossRegion` is gone (the merge of TS6B reads it)

## Do not change
- the rules of `guardRegion` other than the exception; packages/*/test/contract/**

## Interfaces
- `provision` for a tenant not served here: platform half, `region_setup_put`, `attachWorkspaceHost`, then `regionSyncNow(tenantId, ['databases', 'tenant', 'members'], { timeoutMs })`, from the staff project only `tenant` and `members`: one limit for all together, the smaller of 15 s and what is left of 25 s since `provision` began (the hosting provider may have taken 10 s a call; nothing left: not sent), since the call runs inside `signup.status`, `signup.verify` and the payment webhook, whose function ends after 30 s (tools/build/functions.mjs). Done when `region_setup_state` is `done`; otherwise it ends with `ProvisionError('region_waiting')`, which is no failure of the signup: the sweep delivers the same setup, and `resumeProvision` looks again.
- The payment webhook never loses the subscription: Stripe's repeat of an event id does nothing, so what the first call leaves out stays out. `onPaid` takes `region_waiting` as done; and when it throws anything else, `checkoutCompleted` first runs its lines after it (the subscription is retrieved and kept where the organization exists), then throws.
- `provisionState` of such a tenant asks `region_setup_state`, never the tenant's database. A tenant made before this track has no row: `none` with an existing organization and an owner counts as done.
- until `setup_done` the copy does not give out the address (`region.resolve_host`, TS7ES03a).
- the receiver, for a `tenant` body with `setup`: applies, runs `provisionTenantDatabase` unless the copy says it is done, calls `setup_done`, answers `{ result, setup: 'done' }`; a failure is `500` with the copies kept, and the next delivery finishes it. Also when `result` is `stale`.
- the staff project provisions too (`tenants.create`), with the same variables; the entries of the databases reach the region with the client's cron. On `region_waiting` it answers with the summary of the tenant that was made, not `500`: a second try would meet its own subdomain.
- `regionsOffered` leaves out a region without `regionEndpoint` or `controlPlaneKey` (one log line `regions.not_configured`, as for its other two reasons), so neither a customer nor staff begin a workspace nobody can finish.
- `regions-stack`: fixed local key pairs (public, named so) in the formats of regions/endpoints.ts: `CONTROL_PLANE_SIGNING_KEY`, `CONTROL_PLANE_PUBLIC_KEYS`, `REGION_SIGNING_KEY`, `REGION_PUBLIC_KEYS`; `REGION_ENDPOINTS`, `CONTROL_PLANE_URL`, `REGION_HOME_DATABASE=na1` with its URL, and a cron call every 5 s for both APIs. North America stays closed on hosted databases (`OPENING_WAITS_FOR` unchanged).

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES06b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES06b.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/signup packages/server/test/billing packages/server/test/scim packages/server/test/tenant-domain packages/server/test/provision-tenant.test.ts packages/db/test packages/server-admin/test tools/dev/test/regions-stack.test.ts packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch D and proven by TS7ESVD: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch D` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- provision.test.ts: a North American signup is made while the EU process has no connection to `na1` (`clientSessions`); the region down, then up: finished by the sweep without anybody asking; killed after each part and resumed, and until then `region.resolve_host` finds nothing for its address; a region that takes the call and hangs: the signup call answers `region_waiting` within 20 s, and with hosting calls that took 14 s the region gets 11 (a moved clock); delivered twice; a removed founder stays out; `tenants.create` by staff, with the region down: `200` with the tenant, finished by the cron; without the variables `region_closed` and no signup, for staff and for `signup.start`
- webhooks.test.ts: a North American signup is paid with the region down, and once with a hosting provider that fails: the subscription is stored after the one event, and its repeat changes nothing
- `git grep -n withCrossRegion -- packages apps tools` finds only the test that keeps it out; guard.test.ts proves that the client role is refused in every scope
- `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` exits 0 (KRG3, over HTTP: there is no Playwright project for it)
- tenancy §4.1 has the sentence of design 6.3 with its `- CONTRACT` line; `pnpm test:contract packages/db/test/contract packages/server/test/contract` exits 0
- `pnpm test packages/server/test/regions packages/db/test/regions packages/server-admin/test/tenants packages/server/test/signup packages/server/test/billing` and `pnpm kpi:k1 --gate` exit 0

## Out of scope
The request path (TS7ES07a on).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Look for any other way a client process reaches a foreign database. Can a setup be replayed onto a finished workspace, or name an owner who is not the signup's? What does a customer see while the region is away?
