STATUS: DONE

Full verify: owed by batch B

Migration `packages/db/migrations/platform/3122_region_queue_functions.sql`: six functions of `platform_api`, two helpers of `platform` (`region_queue_lock`, `region_queue_fold`), and the three repairs of 3120. One method each on `PlatformApi`. Nothing calls them yet.

## Done when

**The run of the step.** `node autobuild/steps/ts7e-batch.mjs run TS7ES02a`, then `wait TS7ES02a`: `exit 0 after 4500 s, 101519 passed, 0 failed, 89 skipped`. It was the only run made.

Packages: exit 0 in 4500 s (3219 test files, 101519 passed, 89 skipped, none new; apps/admin apps/client apps/portal apps/worker apps/workspace packages/ai-evals packages/api-contract packages/api-contract-admin packages/blocks packages/blocks-staff packages/builder packages/config packages/db packages/formula packages/inbox-widget-chat packages/industry-packs packages/intake-docs packages/jobs packages/module-registry packages/permissions packages/print packages/records packages/regions packages/runtime packages/script-sandbox packages/script-sdk packages/server packages/server-admin packages/site packages/ui tools)

The step's files in that run (`.tmp/ts7e-batch/TS7ES02a/vitest.json`), all passed:

| File | Tests | Time |
| --- | --- | --- |
| packages/db/test/regions/queue-functions.test.ts (new) | 30 | 1.8 s |
| packages/db/test/regions/marks.test.ts | 27 | 5.0 s |
| packages/db/test/regions/triggers.test.ts | 5 | 0.1 s |
| packages/jobs/test/region-databases.test.ts | 14 | 2.6 s |
| packages/server/test/isolation/platform-api.test.ts | 946 | 26.1 s |
| packages/server/test/isolation/client-functions.test.ts | 24 | 1.1 s |
| packages/server/test/isolation/client-role.test.ts | 1 | 0.1 s |
| packages/db/test/security/definer-functions.test.ts, definer-rules.test.ts | 51 | 0.2 s |

`platform-api.test.ts` was longer than 20 s before this step too; its new case is one of the 946.

**queue-functions.test.ts, leases and settling.** All in `claiming`, `claiming what waits for one tenant`, `settling` and `two connections at once`:
- four claimers at once get 80 different rows; a lease that ran out is claimed again; `done` keeps a row marked again; back-off 1, 2, 4 … 256, 300, 300; a row claimed and settled through `PlatformApi` is gone; `removed` of a deleted tenant is found; 20,001 marks leave one, then none, with 20,001 rows in the queue.
- the sweep that stands still half-way through a tenant: with the advisory lock taken out (a temporary `create or replace` in the test's own database) exactly this case was red, `PostgresError: deadlock detected`, 29 others green.
- the mark committed between claim and `done` by an older transaction is delivered next.

**Late commits.** "a late mark that is older than the row moves the row on all the same". With a fold that takes only the latest time (the same way) exactly this case was red: `expected true to be false`.

**Revocations.** 4,500 go out as 2,000, 2,000, 500, each id once; one committed between snapshot and `done` by an older transaction is still there and sent next. `region_snapshot` is TS7ES02b, so the test reads the oldest 2,000 rows itself.

**marks.test.ts, "that moves".** Three cases added: the setup goes along or goes with `eu`; a session ended before the move stays noted, `done` with null ids clears it for the old region and leaves a tenant that is served alone, and a `done` of the new region leaves the old one's row, also with its id in `p_ids`; `serving_region` cannot be changed with a tenant or with a database in the region, and can without.

**triggers.test.ts.** `NOT_SENT` names every column of the five tables no `when` compares, with its reason; `auth.session.frozen_at` gives `auth.session.frozen_at: not classified`; a column that is gone, or is both compared and named, is an issue too. A table read without an alias, or under one that names no column, is an issue, `select seats from auth.subscription where cancel_at is null` among the cases. Today's functions have none. The existing case with `platform.service_credits c` has one line more in its expected list for this reason.

**Order.** With 1,500 rows of the round waiting, the new removal, revocation and member change are the first three, the last out of a back-off of 256 s; a region that fails holds up neither the changes nor the round of another; the ages of `change_s` in the three situations the brief names.

**Surfaces.** The six functions are in client-role.extras.json, `SURFACE` and the isolation inputs; the three named ones are in `ACROSS_TENANTS` with one common case. tenancy §3 has six rows, three of them "Executable by `erp_client` only", §1.7 its sentence; the `- CONTRACT` line names both clauses. Its review, `autobuild/reports/TS7ES02a.review.md`, has to contain the path `docs/contracts/tenancy.md`.

**`pnpm test:contract packages/db/test/contract`**: exit 0, 7 files, 1,555 tests passed.

**packages/jobs/test/region-databases.test.ts.** The case "writes none while its region is unfit" records every statement with its parameters, first for a fit region, where it hears `["jobs.serves:worker.na"]`, then for the unfit one, where no parameter holds the value. Seen red once with `appRegionProblem() !== null` taken out of `servedByWorker`: the parameter was `jobs.serves:worker.` followed by the unfit value. The condition was put back; `packages/jobs/src/drain.ts` has no change.

Before the run, `node tools/verify.mjs --only check`, `--only lint` and `--only typecheck` each ended with exit 0.

## For the reviewer

- Only the three cases above were seen red against a changed function or a changed drain. The other new cases were seen green only.
- Yes, the client role can drop another tenant's pending removal: see `For THREAT_MODEL`.
- `region_pending_failed` has no `marked_at` in its interface. A row marked again and folded during a delivery that then fails waits for the back-off (300 s at most) until the next mark or a `region_pending_claim_tenant`; the change itself is not lost.
- The speed with 15,000 rows waiting was not measured; that is `sender-scale.test.ts` of TS7ES04.

Deviations:
- The migration's own name is the brief's (`3122_region_queue_functions.sql`); design 3.4 calls it `3122_region_sync_functions.sql`.
- Details the brief left open are in docs/DECISIONS.md (eight lines): `done` answers true for a row that is gone already; the age of a `revocations` row that stays; `done` skips a revocation another transaction holds; the back-off begins with 1 second; a code that does not fit becomes `unknown`; the lease counts from `clock_timestamp()`; unfolded marks in `region_pending_oldest`; the limit of `region_reconcile_mark`, 1 to 1000.
- For `revocations` marked again, `first_marked_at` is the oldest `revoked_at` that remains when that is older than `marked_at`, where the brief says `marked_at`: else the alarm would not see the older ones.
- Existing code (rule 14): not searched, the step is platform-specific.

Skipped: none

For docs: docs/design/part-31.md 3.4 describes `region_pending_done`, `region_pending_oldest`, `region_reconcile_mark` and the grants as first planned; docs/contracts/tenancy.md §3 holds what was built. docs/ARCHITECTURE.md may name the queue (marks, fold, claim, settle) once the sender exists.

For HUMAN_TODO: none

For THREAT_MODEL: `erp_client` may settle any tenant's row with `region_pending_done`, `removed` and `revocations` among them, after reading its `marked_at` with a claim; it may also hold rows with claims or put them off with `region_pending_failed`. A suspension, a removal or an ended session would then not reach the region by that delivery. The hourly round repairs `tenant`, `members` and `sessions`; nothing repeats a dropped `removed` or `revocations`. It learns tenant ids with kind, region, time and count, nothing else of a tenant. The rows stand as `recommended` under CF-8 in `SURFACE`; `erp_admin` can do the same with the three functions it has. For TS7ES11.
