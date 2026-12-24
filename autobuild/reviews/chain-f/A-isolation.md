# Review A: tenant isolation and the database

Independent review of main `b069e2035` (the working tree differs from it in documents only).
The reviewer did not see the work being made. Nothing in the product, the tests or git was
changed. One throw-away test ran once under the shared lock and was deleted from the tree
afterwards; its text is kept at
`/tmp/claude-0/s/418002599696/scratchpad/review-a/zz-review-a-c1.test.ts`.

Result: **1 proven finding (low)**, 3 suspicions not proven. Of the 57 owed lines, 33 stand,
12 stand in part (the part read is named), 12 were not judged (7 browser steps of T21C, 3 plan
reviews, T10PS09, T02BS17). No owed line itself carries the finding: it is in the rebuild, the
neighbour of TFX2S01's claim statement.

## 1. Checks of the whole database (catalog of `erp_dev`, 199 migrations applied)

Read-only catalog queries, run through the lock. All pass.

| Check | Result |
| --- | --- |
| Tables outside the platform schemas without forced row security or without the one `tenant_isolation` policy | only bookkeeping tables without tenant rows (`hosting.settings`, `jobs.failures/schedules/workers`, `lifecycle.*`, `meta.*`, `pgboss.*`, `standby.*`, `storage.defaults`) and `feed.ticks`, `jobs.due`, which have their own forced policies |
| Policies other than `tenant_isolation` | only `jobs.due` (3) and `feed.ticks` (2), as migrations 0201 and 0600 write them |
| Partitions without forced security | 0 of 64 in `tenant_part`, 0 of 73 in `tenant_time`; the 4 `feed_part.ticks_s*` parts and pgboss's parts carry no grant to an app role |
| Tenant tables whose primary key does not start with `tenant_id` | none |
| Grants to `erp_client` on a relation without forced security | `SELECT` on `lifecycle.settings` and `storage.defaults` only |
| Role attributes | no `erp_*` role is superuser, `BYPASSRLS`, `CREATEROLE` or replication; no memberships |
| `SECURITY DEFINER` functions | 182; every one sets `search_path` (pg_catalog, its own schema, pg_temp); none is executable by PUBLIC |
| Tenant migrations that create a table without `tenant_fn.protect` | only 0201 and 1120 (schemas without tenant rows) |
| Raw driver imports outside `packages/db` | tools and check fixtures only |
| Session-level `set` on a pooled connection | none in app code (`set local` only; `migrate.ts:400` and `generated/apply.ts:714` are owner commands on their own connection) |

## 2. The owed lines

"Stands" means: the code on main was read and no way from one tenant to another was found.
"Stands (in part)" means the part named was read; the rest is listed in section 5.

| Track | Step | Verdict | Read |
| --- | --- | --- | --- |
| T04 | S15 | stands (in part) | `packages/config/src/server/tenant-store.ts:100-175`, `loader.ts:70-160, 250-300` (caches keyed by template id and version, or by tenant, version, audience, features, roles); the kind checks themselves not read |
| T04 | S16 | stands (in part) | same files; the merge logic (`packages/config/src/merge.ts`, `diff.ts`) not read |
| T04 | S17 | stands | `packages/db/online/0401_config_overrides.ts`, statements of `packages/config/src/server/convert.ts` (every one names `tx.tenantId`, state row locked `for update`) |
| T10P | S03 | stands (in part) | `packages/print/src/html/escape.ts` (whole); `build.ts` not read |
| T10P | S09 | not judged | the renderer adapter (`packages/server/src/adapters/pdf.ts`) only skimmed; outside the database area |
| TOBS | 02 | stands | `packages/jobs/src/report.ts` (whole); see suspicion S2 |
| TOBS | 03 | stands (in part) | wiring in `packages/server-admin/src/jobs/index.ts:14`, `packages/jobs/src/run.ts:180, 446-449`, `worker.ts:118-152`, `drain.ts:97`; the K1 cases not rerun |
| TOBS | 04 | stands (in part) | `packages/server-admin/src/app.ts:403-435` (cron reports through `reportableError`); the oRPC interceptor not read |
| T07C | S01 | stands | `packages/db/migrations/tenant/0720_comments.sql`, `0721_activity.sql` |
| T07C | S03 | stands | `packages/server/src/comments/store.ts` (whole): every read and write behind `store.get` |
| T07C | S04 | stands | `packages/server/src/comments/recipients.ts`, `jobs/comments-notify.ts` (whole) |
| T07C | S06 | stands | `packages/server/src/procedures/comments.ts` (whole) |
| TFX1 | S02 | stands | `packages/db/src/platform-api.ts:189-245` (`pingDb`: reads no table; the connection returns to the pool only after the cancel settled) |
| TFX1 | S03 | stands | `packages/permissions/src/server/org.ts:228-285` (`closureAdd`, `closureMove`: every sub-select names the tenant) |
| TFX1 | S05 | stands | `packages/db/src/isolation-probe.ts:1-120` (read only, local settings); it examines the `tenant*` schemas only, by design |
| TFX2 | S01 | stands | `packages/db/src/queue.ts` (`CLAIM_DUE`, `scopeClaimStatement`): `for no key update skip locked`, no double claim. Finding F-A1 is in the rebuild beside it, not in this step |
| TFX2 | S02 | stands | `packages/server/src/adapters/email-provider.ts:80-135, 322-324, 509-512`, `email.ts:150-225` (the fake's public secret is refused with Resend and outside a local run; the inbox reader is called from `testing.ts` only) |
| T06A | S01 | stands | `packages/db/migrations/tenant/0600_change_feed.sql` (whole) |
| T06A | S02 | stands | `packages/db/src/write-path.ts` (`writeFeed`), `change-feed.ts` (whole) |
| T06A | S03 | stands | `packages/server/src/feed/since.ts`, `filter.ts:1-140`, `heads.ts` (epochs keyed by database, then tenant) |
| T06A | S04 | stands | `packages/server/src/procedures/changes.ts` (changes shown only through the caller's own `getMany`) |
| T06A | S05 | stands | `packages/records/src/store/totals.ts`, `totals-memory.ts` (whole) |
| T06A | S06 | stands | `packages/server/src/context.ts:85-130, 200-340` (one memory; key = tenant, type, config version, SHA-256 of every statement part, parameters and sorted hidden fields; 60 s) |
| T21C | S01 | stands | `packages/server/src/device/check.ts` (whole): ids checked only through the caller's `getMany` |
| T21C | S02b, S06c, S09d, S09e, S09f, S10a, S13a | not judged (7 lines) | browser code of the offline flow; outside the database area; already second-looked on Fable on 23 December per `FABLE_OWED.md` |
| T02B | S03 | stands | `packages/records/src/sql/field-sql.ts` (whole), the `tableOf` seam in the store, `org.ts` as above |
| T02B | S04 | stands (in part) | the converted isolation tests not rerun |
| T02B | S07 | stands | `packages/db/src/records-split.ts:1-200` and its three `tenantDbFor(…, 'migrator')` sites (639, 935, 1013); no raw pool, no security switched off |
| T02B | S08 | stands (in part) | `records-split.ts:1013-1030` (revert under the tenant handle); the body of the revert not read line by line |
| T02B | S17 | not judged | the staff procedure `recordStorage.tenant` not read |
| T02B | S18a | stands | `packages/db/migrations/tenant/0250_records_storage_state.sql` (guard trigger, invoker, tenant from the setting) and the copy statements of `records-split.ts:1-200` |
| T02B | S20 | stands (in part) | attack cases not rerun |
| TS7A | S03, S06, S11 | stands (in part, 3 lines) | `packages/db/migrations/tenant/3101_standby.sql` (two one-row tables, `standby.beat` definer with a fixed path, no tenant rows); switch-over code not read again (done on Fable 22 December) |
| TS7D | plan review | not judged | plan documents are outside this review |
| TS7D | S01 | stands | `packages/regions/src/sign.ts`, `envelope.ts`, `keys.ts`, `read.ts`, `seen.ts` (whole): size before parsing, one data-dependent exit before `crypto.verify`, no text comparison of signatures, canonical base64url, recipient and time inside the signed bytes |
| TS9A | S01, S02, S03, S05, S07 | stands (5 lines) | `packages/db/src/tenant-db.ts` (all 1184 lines): `transactionOn` prologue, `routedTransaction`, the one rerun on main, `runWriteTransaction` refuses a reporting handle |
| TS9B | S01 | stands | `packages/db/migrations/tenant/3200_totals_rollups.sql` (whole) |
| TS9B | S06 | stands | `packages/records/src/store/rollup/store-totals.ts`, `answer.ts`, `directory.ts` (whole), `sync.ts:1-120` |
| TS9B | S16 | stands | the same, with `packages/server/src/context.ts` (`rollups` only for a request with the feature) |
| TS9M | plan review | not judged | plan documents are outside this review |
| TS9M | S08 | stands | `packages/records/src/rollup/constraints.ts` (whole: `toConstraints`, `intersect`, `holds`); the text order and the time order of a dateTime literal agree, because `fits` (`expr/check.ts`) accepts only the `toISOString` form |
| TS9M | S02 | stands | `packages/records/src/rollup/match.ts`, `types.ts`, `constants.ts` (whole) |
| TVSP | plan review | not judged | plan documents are outside this review |
| TVSP | S04 | stands | `packages/db/src/testing.ts:63-80, 275-290, 500-610`, `local-superuser.ts`, `tools/db/lib.mjs:1-140`, `vitest.config.ts:1-80`: the superuser is a local account; `snapshot-fake.ts:133-158` refuses production and any host that is not local; no product module imports `@erp/db/testing` |
| TVSP | S05a | stands (in part) | `withTempObjects` read; the other helpers not |

Also read, not owed: `hosting.enter` and `hosting.set_state` (3001), `purge_tenant_batch` (1135),
`restore_stage_*` (3810), `command-log.ts`, `dated-parts.ts:255-330`, `schedules.ts`,
`enqueue.ts`, `dispatch.ts`, `run.ts`, `rebuild.ts`, `inbox_route_claim` (platform 3600). Sound,
except the finding below.

## 3. Proven finding

### F-A1 (low): the admin rebuild writes the staff pointer the database refuses to the client role

- **Where.** `packages/jobs/src/rebuild.ts:44-48` (`topicFilter('admin')`) and `:83`
  (`writePointer`); callers `packages/server-admin/src/restore/engine.ts:603` (after every
  restore swap) and `tools/jobs/rebuild.ts` (`pnpm jobs:rebuild --staff`). The rule it defeats:
  `packages/db/migrations/tenant/0201_jobs_tables.sql:27-33` (policy `due_insert`: the client
  role never writes a pointer of topic `job.staff.*`, "such a pointer starts a job that runs
  as the admin role").
- **Scenario.** `erp_client` holds `SELECT, INSERT, UPDATE, DELETE` on `tenant.outbox`,
  `tenant.outbox_v2` and `tenant.jobs_done`, with no rule on the topic. SQL that runs as
  `erp_client` (the actor of `docs/contracts/tenancy.md` §1.3, "residual risk") inserts an
  outbox row with topic `job.staff.<name>` and a payload of its choice in a tenant. Nothing
  happens until the admin rebuild runs for that tenant: it selects every open outbox row whose
  topic starts with `job.staff.` and writes its pointer as `erp_admin`. The dispatcher sends it
  to the `staff` queue and the staff worker runs the job as `erp_admin` with the planted
  payload. The same role can also reopen a finished staff row (`processed_at = null`, delete
  its `jobs_done` row).
- **Why low.** It needs SQL as `erp_client` first, and the only staff job today,
  `staff.tenant_restore.run`, reads its run with `id = runId and tenant_id = <the job's
  tenant>` and stops for ended states (`packages/server-admin/src/jobs/tenant-restore.ts:52-66`),
  so a planted job can at most push forward or (feature off) fail a restore run of the same
  tenant. The wall of migration 0201 is the thing that is broken: every later staff job that
  trusts its payload inherits the hole. No tenant's data reaches another tenant through it
  today.
- **Proof.** One vitest file, run once through the lock against the test databases, 1 test
  passed (6.8 s). It asserts, in a tenant of its own: (1) the direct insert into `jobs.due`
  with topic `job.staff.reviewa.<x>` as `erp_client` fails with `42501`; (2) the insert of the
  outbox row with that topic as `erp_client` commits and no pointer exists; (3)
  `rebuildPointers({ tenantId, role: 'admin' })` leaves exactly that pointer in `jobs.due`;
  (4) a staff worker pass runs the job once with payload `{ planted: true }` on a handle that
  can `select` from `tenant.audit_log` (which `erp_client` cannot). The tenant was purged and
  the scratch queue dropped by the test.
- **Smallest repair.** An additive tenant migration with a restrictive policy on
  `tenant.outbox` and `tenant.outbox_v2` (and its parts, through `tenant_fn.protect`'s
  successor or by hand) for `erp_client`: `using (topic not like 'job.staff.%') with check
  (topic not like 'job.staff.%')` for insert, update and delete, so the client role can neither
  write, retarget nor reopen a staff row; plus a K1 case for it. `enqueue.ts:24` already
  refuses it in code, so no caller changes. This touches tenant isolation rules: independent
  review needed.

## 4. Suspicions not proven

- **S1 (queue, harmless).** `CLAIM_DUE` (`packages/db/src/queue.ts`) limits inside `seq in
  (select … limit $1 … skip locked)`; under a nested-loop plan PostgreSQL may run the
  sub-select more than once and claim more than `limit` pointers in one call. No double claim
  follows (the row lock decides). Not run.
- **S2 (TOBS02, theoretical).** `framesOf` (`packages/jobs/src/report.ts:37-62`): when an
  error's `message` is replaced after construction by text that occurs in the first line of
  its stack, later lines of the original message that look like `    at …` are kept as frame
  lines of the report. No code path that does this was found.
- **S3 (T07C, not tenant isolation).** `comments/store.ts` checks the record with `store.get`
  in one transaction and writes the comment in the next; a read right revoked between the two
  still lets that one comment through. Not run.

## 5. Not looked at

- The staff procedure of T02BS17 (`recordStorage.tenant`), the bodies of the split copy and
  revert beyond `records-split.ts:1-200`, `packages/db/src/reporting.ts`, `tenant-work.ts`,
  `logs.ts` beyond the outbox source, purge migration 0003.
- T04 S15/S16 logic (`merge.ts`, `diff.ts`, the object store), T10P (`html/build.ts`, the
  renderer), the oRPC interceptor of TOBS04, the browser code of T21C (7 lines), the three plan
  reviews (TS7D, TS9M, TVSP), the switch-over code of TS7A.
- The callers of the id-keyed `platform_api` functions (`email_send_find`, `inbox_route_find`,
  `oauth_state_take`, `portal_domain_resolve`, `handoff_*`, `script_run_target` and others):
  only `inbox_route_claim` was read. This sweep is not done.
- `advanceRun` of the restore engine for every state (the impact line of F-A1 rests on the
  handler's head only).
- No existing suite was rerun; no differential fuzz of `toConstraints` against `evaluate`.
- `docs/THREAT_MODEL.md` was read by headings and by search, not row by row.
