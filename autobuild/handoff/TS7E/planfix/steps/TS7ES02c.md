# TS7ES02c · Platform functions: what a region reports back

## Outcome
The control plane can take a region's usage, session extensions, sign-outs and first-open events in one step, only for tenants of that region, and a report sent twice or late changes nothing (Q31.61, third part; design 2.29).

## Read
- autobuild/SPEC.md "Corrections" C3, C7, C8, C23; docs/design/part-31.md 2.29, 3.4
- packages/db/migrations/platform/{3120_region_sync,3122_region_queue_functions,3123_region_snapshot_functions}.sql; `usage_add`, `funnel_track` (0090), `signin_session_touch` (0501); packages/server/src/usage-sweep.ts (the metrics written with `set`)
- packages/server-admin/src/tenant-lock.ts (the order of locks: the tenant's row first) and `deleteTenant` in lifecycle/delete.ts
- how TS7ES02a and 02b wired their functions: their reports in autobuild/reports

## Owns
- packages/db/migrations/platform/3124_region_report_functions.sql; packages/db/src/{contract,platform-api}.ts (added lines)
- packages/db/test/regions/report-functions.test.ts; the same wiring and contract files as TS7ES02b

## Do not change
- 3120, 3122, 3123; packages/*/test/contract/**

## Interfaces
- `platform_api.region_report(p_region text, p_issued_at timestamptz, p_report jsonb)` returns `applied` or `stale`, for `erp_client` only (taken from `erp_admin` by name, as in 4101; the parts from both). `p_report` is `{usage, touches, ended, events}`, each at most 1,000 items (`INVALID_LIMIT`). In one transaction, under one advisory lock per region, it runs `region_inbound_accept` (design 3.4; false: `stale`, nothing changes), then **locks the rows of `platform.tenants` its items name**, in one statement, in the order of the id, `for key share`, then the four below in the order of `deleteTenant`: events, touches, ended, usage, the rows of each in the order of their key. The lock comes first because `deleteTenant` now holds the tenant's row `for update` from its first statement (`lockTenant`), and a new row of `usage_daily` asks for that row by its foreign key: without it a report that has changed a session waits for the deletion, which waits for the session. A tenant deleted meanwhile is skipped; it sets `erp.region_quiet`, so nothing it writes is sent back. A report that was slow can therefore never write its older values over a newer one, and one that fails leaves nothing, not even its time. One crossing is left: a deletion also deletes the sessions of other tenants whose `active_organization_id` is the deleted one, and holds no lock on their tenants: PostgreSQL then ends one of the two (`40P01`), and both can be run again as they are (the region sends its report again, TS7ES09; the deletion is resumed).
The parts are plain functions of schema `platform` without a grant (no definer function may lie there) and take only tenants served by `p_region`; other items are skipped. A session is found by `id` **and** `tenant_id = tenantId`, so an own tenant's id with somebody else's session id finds nothing; a session without a tenant (the platform address) is never touched:
- usage, items `{tenantId, day, metric, value, set}`; `value` is the region's own total of that day. `set` true (`seats`, `records`, `storage_bytes`): `usage_daily.value = value`, and `region_usage_seen` is not written. `set` false: `usage_daily.value` grows by `value` minus what `region_usage_seen` holds for this tenant, `p_region`, day and metric, which then becomes `value`. So usage counted in the control plane earlier that day is kept, and a repeat adds 0. The same checks as `usage_add`
- touches, items `{tenantId, sessionId, expiresAt}`: a null `absolute_expires_at` is first set by the rule of `signin_session_touch`; then the time is cut to `absolute_expires_at` and to `idle_seconds` from the database's now, and taken when it is later than the row's; not for a support session, not for a row that does not exist. A row whose expiry has passed while the region was cut off is extended all the same
- ended, items `{tenantId, sessionId}`: the sessions signed out in the region are deleted; no revocation is written
- events, items `{tenantId, event}` through `funnel_track`; only `workspace_first_opened`

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES02c: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES02c.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch B and proven by TS7ESVB: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch B` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- `pnpm db:migrate` exits 0 twice
- report-functions.test.ts: the same report twice, and with a later time, gives the same tables; usage of a day that already had a platform total; a `set` metric reported twice; a smaller value later (the region lost rows) never makes the day negative; a tenant that moves from `na` to another region and back on one day: the day is the sum of what both counted; a report held back until a newer one is applied changes nothing; two callers at once; a failure in the last part leaves the time and every table as before
- against `deleteTenant` of the same tenant, on two connections, stopped after each statement of either in turn, with two sessions, one usage row, a usage day that has no row yet and one event: neither gets `40P01` (red without the lock of the tenant's row); with two sessions of another reported tenant whose `active_organization_id` is the deleted one, locked crosswise: whichever is ended is run again, and the tables are those of a deletion
- sessions: a support session and a deleted session are not extended, and an expiry past a limit is cut to it; after a policy shortened the idle limit no report leaves `expires_at` later than the smaller of now plus the limit and the total limit; an ended session is gone; a session without a total limit has one after its first item. An item with an own tenant's id and the session id of an EU tenant, of another region's tenant and of the platform address, in `touches` and in `ended`, changes no row: seen red without the comparison of `tenant_id`
- another region's tenant is skipped (a case `regions: …`); a report with all four parts leaves no row in `region_marks`, `region_pending` or `region_revocations`
- extras, `SURFACE`, isolation inputs, tenancy §3 row with its `- CONTRACT` line; `pnpm test:contract packages/db/test/contract` exits 0

## Out of scope
The route and the push (TS7ES09).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- These functions let a region lengthen sessions and move usage that is billed. Try to extend a revoked, a support or a foreign session, to lower or raise another tenant's usage, and to win with two calls at once.
