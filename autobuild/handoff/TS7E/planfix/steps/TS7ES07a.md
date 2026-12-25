# TS7ES07a · Tenant data answered in the region, with a switch

## Outcome
With `REGION_READS=copies` and the stored switch on, a regional deployment gets host, tenant state, billing state, seats, quota and its own cursors from its home database, wherever in the code they are asked for. The switch turns this on and off for one tenant or for all within 30 seconds, without a deployment (Q31.66; design 2.27).

## Read
- autobuild/SPEC.md "Corrections" C1, C2, C6 to C8, C11, C16, C25; docs/design/part-31.md 2.27, 6.3
- packages/db/src/{platform-api,region-store,resolve-tenant,regions}.ts; packages/server/src/domain.ts (`workspaceResolver`), middleware/runtime.ts, billing/store.ts (`subscriptionSeats`), limits/quota.ts, usage-sweep.ts, money/fx-fetch.ts, advertising/transport/managers.ts (cursors), procedures/me.ts
- docs/contracts/tenancy.md §4.1, §4.2

## Owns
- packages/db/src/region-reads.ts (new), platform-api.ts (the one place below), index.ts; packages/server/src/billing/store.ts (seats), middleware/runtime.ts (the cache time)
- packages/db/test/regions/region-reads.test.ts, packages/server/test/regions/copies-state.test.ts
- docs/contracts/tenancy.md §4.1, §4.2, tools/contract-frozen.json, docs/DECISIONS.md; .env.example

## Do not change
- the callers of `platformApi()` (about 100 places): they get the right source without a change; packages/server/test/regions/eu-statements.test.ts; packages/*/test/contract/**; tenant-db.ts and registry.ts (TS7ES07c)

## Interfaces
- One place, `platformApi(role, env)`: each method below decides **when it is called**, not when the object is made: the role (without one the process role of that moment), `readsCopies(env)`, then the tenant's switch. Then it asks the region store instead: `resolve_host, tenant_runtime, billing_state, billing_stage, usage_add, usage_now, module_setting_preset_name, funnel_track` (only `workspace_first_opened` without a signup id: `event_add`), `sweep_region_tenants`, and `job_cursor_get`, `job_cursor_set` for the cursors a region keeps for itself (names made by `regionCursor`, and the usage sweep's per tenant). Every other cursor stays on the platform, since `money.rates.fetch` and `ads.managers.failed.*` are one for all deployments. Every other method stays there too. `platformApi(role, env, { source: 'platform' })` is the way past it.
- `readsCopies(env)`: regional, `regionHome` set with its URL from the environment (by the registry it would wait for itself, since from TS7ES07c on the registry reads the store: false, one log line `region.home_url_missing`), `REGION_READS` is `copies` (default and any other word: `platform`, one log line for another word). Role `admin` and the control plane never.
- The switch: `region.state` key `reads`, `{ all: 'copies' | 'platform', tenants: { '<id>': 'platform' } }`, kept 5 s in a process, last value kept when it cannot be read. **No key means `platform`**: the copies are read only after `pnpm region:switch` (TS7ES07b) saw every tenant copied and wrote it. A changed value drops the runtime cache: packages/db counts it (`regionReadsChanges()`, as `hostChanges()` does), and middleware/runtime.ts compares the number, since it cannot be told from there. A tenant switched off is read from the platform by every method that has its id; a host is found in the copy first and then read again there. The copies go on being filled, so switching back needs nothing.
- `tenant_runtime` and `billing_state` go through `lockedAt` and `billingAt`. No copy of the tenant: as an unknown tenant, never an empty state. In copies mode the runtime cache holds 5 s instead of 30 (`RUNTIME_TTL_MS`), so every process, not only the one that took the delivery, refuses a closed tenant within 5 s of it.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES07a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES07a.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/request-path packages/server/test/tenant-domain packages/server/test/limits packages/server/test/billing packages/server/test/usage-sweep packages/db/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch D and proven by TS7ESVD: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch D` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- region-reads.test.ts: each method gives the same value from the copy as from the platform for tenants in every state (one table of cases); a closed, locked, unknown and removed tenant; usage of a day counted partly before the switch; quota with usage not yet pushed, and at its limit `quotaRefusal` (limits/quota.ts, key `records.count`) refuses with the platform's port closed (called directly: session and template still come from the platform here; over HTTP it is a case of TS7ES08c); a shared cursor is written on the platform and a regional one is not
- the switch, for one tenant and for all, off and on again, seen by a running process within 30 s through the client API; no key; a home database without its URL in the environment reads the platform; an object made before `setDbRole` and before the switch follows both; the home database away: the error is `isDbUnavailable`, never the platform's answer for a tenant that is not switched off
- eu-statements.test.ts unchanged and green; an EU deployment, and a regional one with the default, reach the platform by the same statements
- copies-state.test.ts: host, state, `402` and `404` through the client API from copies; a preview tenant; a reserved name; a tenant with a network allow-list and no copy gives `404` from an address outside it; a copy whose grace ends in 2 s refuses after it with no delivery; a process that served the tenant a second before a close refuses within 5 s without having taken the delivery
- `pnpm test packages/server/test/regions packages/server/test/request-path packages/server/test/tenant-domain packages/server/test/limits` and `pnpm test:contract packages/db/test/contract` exit 0; tenancy §4.1 and §4.2 as design 6.3 with `- CONTRACT` lines

## Out of scope
Data of no tenant and the command (TS7ES07b), database ids and credentials (TS7ES07c), sessions (TS7ES08a). The portal's host lookup (`portal_domain_resolve`), counting of API key calls, email and route tables, and main's four functions `intake_profile_offer`, `intake_profile_offers_of`, `intake_profile_withdraw`, `intake_profiles_by_signature` (finding TS7E-F6: `SERVICE_UNAVAILABLE` while the platform is away, never a regional copy) stay on the platform; list them in the report for the documents.

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Is there a caller for which a copy up to a minute old is wrong (a decision about money, a policy just written, a procedure that writes and reads back)? It must name `source: 'platform'`. Can a copy of one tenant answer for another?
