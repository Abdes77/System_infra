# TS7ES09 · Reports to the control plane, and the regional cron

## Outcome
Usage, session touches, sign-outs and first openings made in a region reach the control plane; the region's cron keeps its copies clean and works while the EU is away (Q31.68, Q31.69; design 2.29, 2.30).

## Read
- autobuild/SPEC.md "Corrections" C7, C8, C12, C14, C23, C24, C27, C29; docs/design/part-31.md 2.29, 2.30, 5.5
- packages/server/src/regions/{sync-sweep,apply-route,endpoints}.ts, cron.ts, routes/cron.ts and each job of `jobs`; docs/HOWTO.md "Put the route limiter in front of a new open route"; packages/jobs/src/{run,schedules,drain}.ts
- `region_report` in packages/db/migrations/platform/3124_region_report_functions.sql; `push_take`, `push_done`, `lease_take` in packages/db/migrations/tenant/3125_region_store_functions.sql; tools/regions/tcp-gate.mjs

## Owns
- packages/server/src/regions/{push,usage-route}.ts (new), routes/index.ts, routes/cron.ts, the jobs that must not stop the call; middleware/route-limiter.ts and packages/server/test/request-path/route-limiter.test.ts (one row); .env.example
- packages/server/test/regions/{push,regional-cron}.test.ts; packages/server/test/isolation/regions.test.ts (its list and cases)

## Do not change
- apply-route.ts; packages/db/migrations/**; packages/*/test/contract/**

## Interfaces
- `regionPushPass(budgetMs)`, regional only, beside the drain and awaited only before the answer, as TS7ES04's pass: every call sends touches, ended sessions and events; usage once an hour. The reason for every minute: a policy may end an idle session after 15 minutes, and an hourly push would let the platform's row run out under someone who is working. One envelope of kind `usage`, `tenantId` null, body `{ usage, touches, ended, events }` (the `p_report` of `region_report`, at most 1,000 each), signed with `REGION_SIGNING_KEY` (one `<kid>:<key>`), to `CONTROL_PLANE_URL/api/internal/region/usage`; more rows, another envelope with a later `issuedAt`. `push_done` only after `200` with `{ result: 'applied' }`. One push at a time per region: `lease_take('push', 60)` before `push_take`, so older values never travel under a newer time.
- `POST /api/internal/region/usage`, control plane only (`404` elsewhere and without a fit `REGION_PUBLIC_KEYS`), behind a row in `OPEN_ROUTE_LIMITS` (600 a minute per address), reads at most 1 MiB + 1 byte (`readLimited`; more: `413`), both before any database work: `regionPublicKeys` with the key id of the signature gives one region and only its keys; `verifyEnvelope` with these keys, `expectTo` the control plane and `expectFrom` that region. A kind other than `usage` is `400`; a region named in the body is never read. Then one call of `region_report` (`stale`: `409`, and the region sends again with a new time). A failure is `500`, a deadlock with a deletion (`40P01`) among them, and the repeat adds nothing.
- The regional cron also calls `region.housekeeping()` and `sharedRefresh`, and its own `REGION_SYNC_HEARTBEAT_URL` while `last_delivery` is less than 2 hours old (the round comes every hour); older: `region.copies_stale` once per call. The copies go on being served without a limit of age, by choice (C27).
- Sweep and cursors come from the region store (TS7ES07a). A job that needs the platform (domains, email domains, billing advance, rates) fails alone: one log line per job and call, the next job runs, and after the first `isDbUnavailable` of a call the platform jobs are left out for the rest of it, so a silent platform does not use up the 20 s.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES09: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/request-path packages/server/test/background packages/server/test/jobs packages/server/test/usage-sweep packages/server/test/domains packages/server/test/webhooks packages/jobs/test packages/db/test/contract packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch F and proven by TS7ESVF: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch F` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- push.test.ts: a push repeated, cut off before the answer, and sent twice at once changes no total; two passes at once send one after the other; usage written during `push_take` goes with the next push; touches survive a refused one; a set read before a report and delivered after `push_done` neither shortens nor ends the session somebody works in; usage of a day begun in the control plane; a touch keeps a session with a 15-minute limit alive for 2 hours of a moved clock on both sides; a sign-out made while the EU was away ends the platform's row; nothing of the push marks a delivery back
- the route refuses: an unsigned body, a signed envelope of another kind, the control plane's own key, region A's key with region B's name, an older time, a foreign tenant's rows (skipped, the others applied), an own tenant's id with a foreign session id (no row changes), any call in a regional deployment; a key id under two regions closes it; a body of 1 MiB + 1 byte is `413` and call 601 of a minute from one address `429`, and no refused call makes a statement on the platform pool (`recording.ts`)
- regional-cron.test.ts, with the platform refused and with it silent (`stall`): the outbox of North American tenants is delivered, jobs and housekeeping run, the answer comes within 20 s; no delivery for 2 hours stops the heartbeat; the platform back: the next call pushes what waited
- the fixed list of packages/server/test/isolation/regions.test.ts has the route beside the cron and TS7ES05's, with a case of its own; `pnpm test packages/server/test/isolation/regions.test.ts packages/server/test/request-path/route-limiter.test.ts packages/jobs/test packages/server/test/background` exits 0

## Out of scope
Measuring (TS7ES10a).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- With region A's private key, what can be changed in the control plane? It must be its own tenants' usage and unrevoked sessions, no more. Is any row lost or counted twice when the process dies between each two lines of the push?
