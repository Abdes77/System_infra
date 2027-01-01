# TS7ES05 · The receiver: a region takes signed orders

## Outcome
A regional deployment applies what the control plane signed for it, and nothing else (Q31.64; design 2.25).

## Read
- autobuild/SPEC.md "Corrections" C14, C24; docs/design/part-31.md 2.25, 5.5
- packages/regions/src/{envelope,read,seen}.ts (their headers name the receiver's duties), packages/regions/test/vector.json
- packages/server/src/regions/endpoints.ts (`controlPlanePublicKeys`); docs/HOWTO.md "Add an open webhook route", "Put the route limiter in front of a new open route"
- packages/server/src/routes/{index,types,inbox-hooks}.ts; packages/server/test/isolation/regions.test.ts (the fixed list of open routes)

## Owns
- packages/server/src/regions/apply-route.ts (new); packages/server/src/routes/index.ts (one line); packages/server/test/regions/apply-route.test.ts
- packages/server/src/middleware/route-limiter.ts and packages/server/test/request-path/route-limiter.test.ts (one row); packages/server/test/isolation/regions.test.ts (one line of the list and the case below); .env.example

## Do not change
- packages/regions/**; packages/db/migrations/**

## Interfaces
`POST /api/internal/region/apply`, stage `open`:
- a row in `OPEN_ROUTE_LIMITS`, of this exact path: 6,000 calls a minute per address (not `SIGNED_ROUTE_LIMITS`, which counts refused signatures only: a flood of well signed old envelopes would pass it uncounted). The usual 600 would stop the sender, whose one pass may send 800 from one address (TS7ES04)
- `404` like an unknown path in the control plane's deployment, and without `REGION_HOME_DATABASE` or `CONTROL_PLANE_PUBLIC_KEYS`
- reads at most 1 MiB + 1 byte (`readLimited`), then `verifyEnvelope` with `expectTo: appRegion()` **and `expectFrom: CONTROL_PLANE_REGION`**; refused: `401 { code }` and `region.message_refused` (code and key id only); more bytes than that (`readLimited` gives null): `413`, logged as `too_large` without a key id
- a kind other than `tenant`, `members`, `sessions`, `revocations`, `removed`, `databases`, or a null `tenantId` with any but `databases`: `400`, nothing written
- one call of `region.apply` through the store, which refuses a home database that is not of this region (`HOME_WRONG_REGION`, TS7ES03c): `409`, so the sender keeps the marks and its heartbeat stops; `200 { result }` with `applied`, `stale` or `duplicate`; `unknown_tenant` and `version_ahead` are `409`, so the sender keeps the mark; the home database away is `503`
- after an `applied` body of kind `tenant` or `removed` it drops this process's caches (`noteHostChange` for hosts, `noteBillingChange` of billing/grace.ts for the state of tenants; the runtime cache itself cannot be reached), so a closed tenant is refused at once in this process
- the kinds stand in one list, so that TS7ES07b can add `switches`
- a hook `onSetup(tenantId, setup)` for TS7ES06b, not used yet; the route names no feature key: say why in docs/DECISIONS.md, as the cron route's line does

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES05: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch (orders 1214, 1263; ORCHESTRATOR_NOTES.md, "Proofs"). While you work, run your own test files. When all below holds and no file but your report will change any more: `node autobuild/steps/ts7e-batch.mjs run TS7ES05`, nothing heavy beside it, then `node autobuild/steps/ts7e-batch.mjs wait TS7ES05` until it has ended. It runs typecheck, lint and check in one lane and beside them every vitest project of packages/server/test/{regions,request-path,front-door,routes}; of all of packages/server/test/isolation and packages/{db,server,records,permissions,config,server-admin,blocks}/test/contract; and of the folders of whatever else you changed (`node autobuild/steps/ts7e-batch.mjs plan TS7ES05` prints the list, and names changed code no test folder has the name of: run the tests of that code by hand before the run, and write `By hand: <those test files, from the root>, exit 0` into the report, alone on its line, or `By hand: none` when the script names nothing; the gate refuses without it). The packages that use this code are more than 90 % of all tests: the whole run of the batch has them, not this one. It must end with exit 0, with no test skipped that was not skipped before (autobuild/steps/ts7e-tests.json) and no file left out; copy its line `Selection: exit 0 …` into the report. The gate takes this run while no file but the report and the review changed, and makes it again otherwise. A command named below that this run contains needs no second run. The whole run is owed by batch D and proven by TS7ESVD, with the other steps of the batch: do not run `pnpm verify` (this stands in place of builder rule 7), and call the step built, not finished. The report has the line `Full verify: owed by batch D` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then make the run once more; when it is red again, stop and report BLOCKED
- apply-route.test.ts: every refusal of design 5.5 case 1 (bad signature, unknown key, other recipient, **a valid envelope signed by another region's key** (`unknown_key`), **one whose `from` is `na`, signed with a key of `CONTROL_PLANE_PUBLIC_KEYS`** (`wrong_sender`; red without `expectFrom`), old and future time, a valid envelope of kind `usage`, seen id, changed body, too large, no header) leaves all `region` tables equal, compared row by row; each kind applied; `REGION_HOME_DATABASE` set to an EU database with its URL: `tenant`, `removed` and `databases` are `409` and every table of its schema `region` stays empty; with the right one a `tenant` before the first `databases` is `409` and after it `applied`; the EU answers `404`; two equal deliveries at once give one `applied` and one `duplicate`; `hostChanges()` and `billingChanges()` have grown after an `applied` `tenant` and `removed`, and not after `stale`, `duplicate` or a refusal
- the route limiter stands in front of it, tested with a client address in the header the host sets (a call without one is not counted): call 601 of a minute passes, call 6,001 is `429` (`Date` faked at the start of a minute, as the 601-call case there, `issuedAt` by the same clock); no refused call reaches the database (`recording.ts`)
- packages/server/test/isolation/regions.test.ts passes with the route beside the cron in its fixed list (`DELIVERIES` wants `404` in the other region and an answer in the tenant's own; this route is `404` in the EU for everybody), and a case `regions: …`: the EU answers `404`, an envelope to another region is refused, and neither changes a row
- a test sends with TS7ES04's sender to this route and finds the copies equal to the snapshot

## Out of scope
Provisioning (TS7ES06b), the control plane's own route (TS7ES09).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not `ts7e-batch.mjs run`, a `kpi:` command or the full `pnpm verify`; and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The gate after you takes the builder's run when you changed no file but your report; a correction of yours, also in docs/, makes it run the tests again. The batch's last step runs the whole.
- Try to get anything written without the control plane's key, and to make the route do database work before the signature is checked. Is every code of `verifyEnvelope` mapped, and does a refusal tell an attacker nothing useful?
