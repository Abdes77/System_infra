# TS7ES02a · Platform functions: the queue of what a region must be told

## Outcome
Through definer functions the sender claims what is waiting, removals first and fresh changes before the hourly round, and settles exactly what it sent (Q31.61, first part; design 2.24, 3.4).

## Read
- autobuild/SPEC.md "Corrections" C9, C20 to C22; docs/design/part-31.md 2.24, 3.4; packages/db/migrations/platform/3120_region_sync.sql
- docs/HOWTO.md "How to add a definer function", "How to change a frozen contract"; docs/contracts/tenancy.md §1.3 and the table of §3
- `billing_notices_claim_region` in 3110_regions.sql with its lines in packages/db/src/{contract,platform-api}.ts (the pattern)
- packages/server/test/isolation/{platform-api,client-functions}.test.ts, packages/server/test/isolation-inputs/platform-api.ts

## Owns
- packages/db/migrations/platform/3122_region_queue_functions.sql; packages/db/src/{contract,platform-api}.ts (added lines)
- packages/db/src/schema/platform.ts (`region_usage_seen.region`); packages/db/test/regions/{triggers.test,mark-triggers,marks.test}.ts (tightened and added to only: no case, column or reason is taken out)
- packages/db/test/regions/queue-functions.test.ts; packages/db/test/client-role.extras.json; the isolation files named above (added cases)
- docs/contracts/tenancy.md §3 (rows), tools/contract-frozen.json (by the command), docs/DECISIONS.md

## Do not change
- 3120_region_sync.sql; packages/*/test/contract/**

## Interfaces
All in `platform_api`, never overloaded, for `erp_client`; `erp_admin` also gets `region_pending_claim_tenant`, `region_pending_done` and `region_pending_failed` (`regionSyncNow` after `tenants.close` and a deletion); the others are taken from it by name, since schema `platform_api` gives it each new function (0001; 4101 does the same). A claimed row is `(tenant_id, kind, region, marked_at, attempts)`.
- Folding, done first by both claims (`region_pending_claim_tenant` folds only the marks of its tenant, and those of the nil uuid when asked for `databases`, so it never holds rows a sweep waits for): rows of `region_marks` are deleted (`for update skip locked`) and upserted into `region_pending` in the order tenant, kind, region: `marked_at` is `greatest(<latest mark>, <the row's own> + interval '1 microsecond')`, so every fold moves it on, also one of an older mark (a mark has the time of its insert, not of its commit; with the latest alone `done` would delete the row and lose that change), `first_marked_at` the earliest and kept, but a row of the round takes the mark's time, `round` false, `next_at = now()` also for a row in back-off, `attempts` unchanged. A mark not committed yet is folded by a later claim, so none is lost.
- `region_pending_claim(p_limit int)`: rows with `next_at <= now()`, `for update skip locked`, lease 30 s, `INVALID_LIMIT` outside 1 to 200. Order: changes before the round; rows without a failure before rows that failed, so one region that is down cannot hold up another; then by kind `removed`, `revocations`, `databases`, `tenant`, `members`, `sessions` (a region refuses members of a tenant it does not know yet); then the oldest `first_marked_at`.
- `region_pending_claim_tenant(p_tenant_id uuid, p_kinds text[])`: the waiting rows of one tenant, also under a lease or in back-off, also when the tenant is deleted; `databases` means the row of the tenant's region.
- `region_pending_done(p_tenant_id uuid, p_kind text, p_region text, p_marked_at timestamptz, p_ids uuid[])` boolean: deletes the row when `marked_at` is unchanged. When it was marked again it stays with `first_marked_at = marked_at` and `attempts` 0, due at once, false. For `revocations` it deletes exactly the rows of `p_ids`, and while others of the tenant and region remain the row stays, due at once. With `p_ids` null and a tenant that `p_region` no longer serves (the body was `removed`, which ends every session there) it deletes all of that tenant and region; else the row would be due for ever after a move.
- `region_pending_failed(p_tenant_id uuid, p_kind text, p_region text, p_code text)`: back-off as design 3.4; `last_error` holds a code of `[a-z0-9_]{1,60}`, never text of an answer.
- `region_pending_oldest()` returns one row of seconds and a count: `change_s` and `round_s` (oldest `first_marked_at`, unfolded marks are changes), `untried_change_s` (rows without a failure), `untried_round` (how many).
- `region_reconcile_mark(p_after uuid, p_limit int, p_region text default null)`: `tenant`, `members`, `sessions` of the next regional tenants (of one region when given) with `round` true, returning their ids, `databases` of each region when `p_after` is null, inserted in the order of the fold; a row that is there is not touched.
Repairs of 3120, in 3122 (3120 itself stays as it is; its functions keep their grants with `create or replace`):
- a tenant that moves to another serving region: `platform_api.region_mark_tenants()`, taken whole from 3120, also gives its row of `region_setups` the new region, or deletes it when that is `eu`. Its rows of `region_revocations` stay until `done` takes them: deleted at the move, a session ended just before would live on when the tenant comes back before the delivery
- `region_usage_seen` (empty) gets `region text not null default ''`, and its primary key becomes `(tenant_id, region, day, metric)`: each region counts its own total, so after a move the day neither falls nor counts twice when the tenant comes back
- `platform.regions`: trigger `regions_serving_fixed`, `before update of serving_region`, raises `REGION_IN_USE` while a tenant or a database has the region, as `databases_region_fixed` (3111): nobody would tell the old region `removed`. A region that gets its own deployment is a track of its own
A helper two functions share is a plain function of schema `platform`, not a definer one (case CF-1 of client-functions.test.ts), and no name begins with `region_mark` (marks.test.ts counts those).

TypeScript: one method each on `PlatformApi`. They read and pass `marked_at` as text (`marked_at::text`), never as a `Date`: a `Date` has milliseconds, so `done` would always see "marked again" and nothing would ever be settled.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES02a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES02a.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch B and proven by TS7ESVB: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch B` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- queue-functions.test.ts, leases and settling: two claimers never get the same row; a lease that ran out is claimed again (a worker killed half-way); `done` keeps a row marked again meanwhile; a mark committed between claim and `done` by a transaction that began earlier is delivered next; back-off up to 300 s; a row claimed and settled through `PlatformApi` is gone; two connections, one sweeping and one claiming a tenant, with marks of three tenants, never deadlock; `claim_tenant` finds `removed` of a deleted tenant
- late commits: A marks `members` of T and stays open; B marks it later and commits; the row is claimed; A commits; `region_pending_claim_tenant(T, '{removed}')` folds A's mark; then `done` with the claimed `marked_at` is false and the row is claimed again (red when the fold takes only the latest time)
- revocations: 4,500 of one tenant go out in three rounds, each id once; one committed between snapshot and `done` by an older transaction is still there and sent next
- marks.test.ts, "that moves": the setup goes along, or goes with `eu`; a session ended before the move is still noted, `done` with null ids clears it for the old region and leaves a tenant that is served alone; `serving_region` cannot be changed with a tenant or a database in the region, and can without
- triggers.test.ts: for `auth.session`, `auth."user"`, `auth.member`, `platform.databases` and `platform.database_credentials` every column of the catalog is compared by a `when` or named in `NOT_SENT` with its reason (a new column `auth.session.frozen_at` gives `auth.session.frozen_at: not classified`); a table named without an alias, or whose alias names no column, is an issue of its own (`select seats from auth.subscription where cancel_at is null` gives a non-empty list)
- order: with 1,500 rows of the round waiting, a new removal, revocation and member change are claimed first, also when their row was in back-off; a region that fails does not delay another; a row that fails and is marked again every minute shows its first age in `change_s`; a change folded into a row of the round that waited 50 minutes has the age of the change, and a row marked again during a good delivery is no longer among those that failed
- every new function is in extras, `SURFACE` and the isolation inputs; `region_pending_claim`, `region_pending_oldest` and `region_reconcile_mark` stand in `ACROSS_TENANTS` with their case; tenancy §3 has a row per function with its `- CONTRACT` line
- `pnpm test:contract packages/db/test/contract` exits 0

## Out of scope
The bodies (TS7ES02b), what a region reports back (TS7ES02c), the sender (TS7ES04).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Look for a mark, a revocation or a `removed` that is deleted without being sent: late commits, two claimers, a worker that dies between any two calls. Can the client role drop another tenant's pending removal with these functions, and is that written down (TS7ES11 does the threat model)?
