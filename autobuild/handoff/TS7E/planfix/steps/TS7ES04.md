# TS7ES04 · The sender: marks become signed deliveries

## Outcome
Within about a minute every change is in the region that serves the tenant; a region that is down gets it when it answers again; the whole state is compared once an hour; staff actions somebody waits for are delivered at once (Q31.63; design 2.24).

## Read
- autobuild/SPEC.md "Corrections" C4, C9, C12, C13, C20 to C22, C24; docs/design/part-31.md 2.24, 4.5
- packages/regions/src/*.ts (`createEnvelope`, `sendEnvelope`, `loadPrivateKey`, `loadPublicKeys`); docs/HOWTO.md "Make and rotate the region signing keys", "Loop over tenants or databases in client code"
- `RegionSnapshot` in packages/db/src/contract.ts; the reports of TS7ES02a and 02b
- packages/server/src/cron.ts, routes/cron.ts, and packages/server/test/regions/cron-run.ts
- packages/server-admin/src/procedures/tenants.ts (`tenantsClose` and the deletion), packages/server-admin/src/lifecycle/delete.ts
- tools/standby/test/watch.slow.test.ts and tools/standby/config.mjs (the one heartbeat there is; server code calls none yet)

## Owns
- packages/server/src/regions/{sync-sweep,endpoints}.ts (new); packages/server/src/{cron,routes/cron,index}.ts (added lines)
- packages/server-admin/src/procedures/tenants.ts (`tenantsClose`) and lifecycle/delete.ts (the end of `deleteTenant`): one call each, after the commit
- packages/server/test/regions/{sender,sender-scale}.test.ts; .env.example

## Do not change
- packages/regions/**; packages/db/migrations/**; the refusal `other_region` of `tenants.delete` and of the runner, and packages/server-admin/test/lifecycle/other-region.test.ts

## Interfaces
- `endpoints.ts`, the one reader of these variables for the whole track:
  - `REGION_ENDPOINTS`: `na=https://…,ap=https://…`; `regionEndpoint(region)`
  - `CONTROL_PLANE_SIGNING_KEY`: one `<kid>:<key>`; `controlPlaneKey()`
  - `CONTROL_PLANE_PUBLIC_KEYS`: `<kid>:<key>,<kid>:<key>`; `controlPlanePublicKeys()` (TS7ES05)
  - `REGION_PUBLIC_KEYS`: per region, `na=<kid>:<key>,<kid>:<key>;ap=<kid>:<key>`; `regionPublicKeys(kid)` returns `{ region, keys }`, the keys of that one region; a key id under two regions makes the variable unfit (TS7ES09)
  Without `REGION_ENDPOINTS` nothing is sent, asked or logged. Set but unfit, or without a key: null, one log line `region.sync_not_configured` per process, nothing sent. No start is refused, and none of these joins the settings that answer `503` (`settingsRefusal`).
- `regionSyncPass(budgetMs, deps?)`: control plane only. It is the deployment's work, not a tenant's, so it is not in `jobs` (which runs per tenant): the cron route starts it beside the drain, for at most 10 s, once per call, and waits for it only before it answers, so the sweep and the pass over `webhooks` (which needs 12 s of the 20) begin when they do today. It claims 50 rows, delivers 8 tenants at a time, the kinds of one tenant one after another in the order claimed, and claims again until none is due or the time is up. The parts of one set go one after another with one version and count as delivered together; a part that fails starts the set again; parts are sized to fit, so `too_large` is an error like any other. A snapshot that says `removed` is sent as kind `removed`; one that is null (kind `removed`, but the region serves the tenant) is settled without sending. Kind `databases` has `tenantId` null in the envelope and the nil uuid in the queue. Each row is sent inside its own `try`, one send at most 3 s. After two sends in a row to one region that ended in a timeout or a network error, with none answered between, that region counts as down for this pass: its other claimed rows are settled with `region_pending_failed` (`region_down`) unsent, so they hold neither a lane nor the round of the others. One slow tenant alone does not do that.
- A `200` whose body has `result` `applied`, `stale` or `duplicate` settles (`region_pending_done`, for `revocations` with the ids sent, or null when the body was `removed`, and `region_setup_done` when the answer says `setup: 'done'`); anything else is `region_pending_failed` with a fixed code and the log line `region.delivery_failed` (region, kind, code; no body, no URL query).
- Reconciliation: cursor `regions.reconcile` with the hour it began; the next page of 500 tenants is marked while `untried_round` is under 500 and `untried_change_s` at most 60, so a region that is down stops no other one's round; a round that takes more than an hour logs `region.reconcile_late`.
- Heartbeat: `REGION_SYNC_HEARTBEAT_URL` after a pass when `change_s` is at most 300 and `round_s` at most 3,600. The address is a secret: it stands in no log and no error.
- Stop without a deployment: `job_cursor` `regions.deliveries` = `off` ends the pass before a claim (set by `pnpm region:switch`, TS7ES07b).
- `regionSyncNow(tenantId, kinds, {timeoutMs = 10_000})` returns `{ delivered: boolean, reason? }`; `timeoutMs` is one limit for all kinds together. It takes `region_pending_claim_tenant`, which names the region also after a deletion, sends in the order of the queue, settles as above, asks for `databases` only in a process of the client role (staff code may not read them, TS7ES02b), and never throws for a region that does not answer (the mark stays). `tenants.close` (`tenant`, `revocations`) and `deleteTenant` (`removed`) call it after their commit; the console cannot delete a regional tenant yet (`other_region` stays), `deleteTenant` itself can. A deletion that is undone (`SHELF_BUSY`, main's shelf of import profiles is held) committed nothing and calls nothing. There is no staff procedure that suspends a tenant or removes a member today: say so in the report; the export stands ready.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES04: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/background packages/server/test/jobs packages/server/test/usage-sweep packages/server/test/domains packages/server/test/billing packages/server/test/webhooks packages/server/test/feed packages/server-admin/test packages/db/test/contract packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch C and proven by TS7ESVC: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch C` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- sender.test.ts, with a local receiver: a change arrives and its mark is gone; a receiver that fails, hangs or is not there is retried with back-off, and the other region's deliveries and round go on, also with 600 rows of the hanging region waiting: in the same pass the other region gets its fresh changes, and the next page of the round is marked; one tenant that times out does not stop its region; a change during a delivery is delivered again; two passes at once send no row twice within the lease; a pass killed after sending and before settling sends again; a `200` with another body settles nothing; a tenant that moved away and back before the pass keeps its sessions; a tenant whose body is too large is one failed row and the next is delivered; `off` sends nothing and `on` sends all that waited; a regional deployment never sends
- the heartbeat stops after 5 minutes of a moved clock with a region that is down and a change every minute
- `regionSyncNow`: `tenants.close`, and `deleteTenant` called directly for a regional tenant, reach the receiver before they answer; one total limit with a receiver that hangs
- the cron answers within its 20 s with a receiver that hangs, and the drain, the sweep and the pass over `webhooks` still run, also with a sync pass that uses its whole 10 s; without `REGION_ENDPOINTS` a cron call makes 0 statements more and logs nothing; with it and no regional tenant at most 5
- sender-scale.test.ts: 5,000 regional tenants (rows made in one SQL statement), a receiver that answers after 100 ms, 100 fresh marks waiting beside the round: at least 500 deliveries in one pass of 10 s, so a round of 15,000 takes at most 30 passes (one a minute); the removals and revocations among the fresh marks are the first deliveries
- `pnpm test packages/server-admin/test/tenants packages/server-admin/test/lifecycle packages/server/test/regions` exits 0

## Out of scope
The route that receives (TS7ES05); provisioning (TS7ES06b).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Follow one mark through a crash at every line of the pass. Can a delivery be lost, or an old state be the last to arrive? Can one tenant or one region starve the others?
