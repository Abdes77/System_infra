# Review A: tenant isolation and the database

Independent review of main `b069e2035` (the working tree differs from it in documents only).
The reviewer did not see the work being made. Nothing in the product, the tests or git was
changed. The review has two parts: the first (sections 1 to 5) and the gaps it named, closed
afterwards on the coordinator's order (section 6, and the changed rows and sections marked
"second part"). Four throw-away vitest files ran under the shared lock, each alone (seven runs
in all), and were deleted from the tree afterwards; their texts are kept in
`/tmp/claude-0/s/418002599696/scratchpad/review-a/`.

Result: **2 proven findings, both low** (F-A1 the staff pointer through the admin rebuild;
F-A2 a comment written on a record removed between the check and the write). Neither lets one
tenant reach another. Of the three suspicions of the first part, one became F-A2, two were
dropped as findings by their runs (kept as hardening notes). Of the 57 owed lines: 40 stand,
1 stands for tenant isolation and carries F-A2 (T07C S03), 6 stand in part (the part not read
is named), 10 were skipped by order (7 browser steps of T21C, 3 plan reviews).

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
| T04 | S15 | stands (in part) | `packages/config/src/server/tenant-store.ts:100-175`, `loader.ts:70-160, 250-300` (caches keyed by template id and version, or by tenant, version, audience, features, roles); the kind checks themselves not read. Second part: `packages/config/src/server/object-store.ts` read by statement (every statement names `tx.tenantId`, every write is one `commitChange`, every read `db.read`); `packages/config/test/contract/format.test.ts` rerun, 158 passed. The kind checks (`format/`, `ops.ts`) still not read. |
| T04 | S16 | stands (in part) | same files; the merge logic (`packages/config/src/merge.ts`, `diff.ts`) not read. Second part: `packages/config/src/diff.ts:1-60, 100-135, 186-335` (`planUpgrade` is pure: the layers and the document of one tenant in, a plan out; a choice may only name an item merged in that plan) and `packages/server-admin/src/config/upgrade.ts:150-240` read (each tenant is opened by its own handle, planned with its own entry of the choices only, written with one `commitVersion`); `packages/config/test/upgrade-merge.test.ts` rerun, 11 passed. `merge.ts` (1,986 lines, pure) read by outline only. |
| T04 | S17 | stands | `packages/db/online/0401_config_overrides.ts`, statements of `packages/config/src/server/convert.ts` (every one names `tx.tenantId`, state row locked `for update`) |
| T10P | S03 | stands | `packages/print/src/html/escape.ts` (whole). Second part: `html/build.ts` read whole (every text through `escapeHtml`, every number through a clamp, every name through an own-key lookup, images only as `data:` of four raster types with checked base64); `packages/print/test/escape.test.ts` rerun, 189 passed |
| T10P | S09 | stands (in part) | Second part: `packages/server/src/adapters/pdf.ts:1-215` (the Gotenberg path: the form holds the three documents, paper numbers, `pdfa` and embeds only; the address is `PDF_RENDERER_URL` of the operator; `redirect: 'error'`), `html/build.ts:42-45, 340-351, 430-480` (the policy `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:` in the document, the header and the footer; no element or attribute that loads), `svg/serialize.ts:60-80`; `packages/print/test/html.test.ts` rerun, 36 passed. Not rerun: the Chromium run itself (`render.spec.ts`, `tools/print/hostile.mjs`), a browser suite |
| TOBS | 02 | stands | `packages/jobs/src/report.ts` (whole); see suspicion S2 |
| TOBS | 03 | stands | wiring in `packages/server-admin/src/jobs/index.ts:14`, `packages/jobs/src/run.ts:180, 446-449`, `worker.ts:118-152`, `drain.ts:97`; the K1 cases not rerun. Second part: `packages/server-admin/test/report/jobs-report.test.ts` rerun, 1 passed. |
| TOBS | 04 | stands | `packages/server-admin/src/app.ts:403-435` (cron reports through `reportableError`). Second part: `app.ts:255-263, 305-313, 479-507` read (the oRPC interceptor and `onError` hand the error to `reportError` of the server with the request id only; an answer below 500 is not reported); `packages/server-admin/test/report/api-report.test.ts` rerun, 6 passed |
| T07C | S01 | stands | `packages/db/migrations/tenant/0720_comments.sql`, `0721_activity.sql` |
| T07C | S03 | stands for isolation; finding F-A2 (low) | `packages/server/src/comments/store.ts` (whole): every read and write behind `store.get`. Second part: suspicion S3 proven by a run, see F-A2 (same tenant, not isolation). |
| T07C | S04 | stands | `packages/server/src/comments/recipients.ts`, `jobs/comments-notify.ts` (whole) |
| T07C | S06 | stands | `packages/server/src/procedures/comments.ts` (whole) |
| TFX1 | S02 | stands | `packages/db/src/platform-api.ts:189-245` (`pingDb`: reads no table; the connection returns to the pool only after the cancel settled) |
| TFX1 | S03 | stands | `packages/permissions/src/server/org.ts:228-285` (`closureAdd`, `closureMove`: every sub-select names the tenant) |
| TFX1 | S05 | stands | `packages/db/src/isolation-probe.ts:1-120` (read only, local settings); it examines the `tenant*` schemas only, by design |
| TFX2 | S01 | stands | `packages/db/src/queue.ts` (`CLAIM_DUE`, `scopeClaimStatement`): `for no key update skip locked`, no double claim. Finding F-A1 is in the rebuild beside it, not in this step. Second part: the limit of the claim, see S1 in section 4. |
| TFX2 | S02 | stands | `packages/server/src/adapters/email-provider.ts:80-135, 322-324, 509-512`, `email.ts:150-225` (the fake's public secret is refused with Resend and outside a local run; the inbox reader is called from `testing.ts` only) |
| T06A | S01 | stands | `packages/db/migrations/tenant/0600_change_feed.sql` (whole) |
| T06A | S02 | stands | `packages/db/src/write-path.ts` (`writeFeed`), `change-feed.ts` (whole) |
| T06A | S03 | stands | `packages/server/src/feed/since.ts`, `filter.ts:1-140`, `heads.ts` (epochs keyed by database, then tenant) |
| T06A | S04 | stands | `packages/server/src/procedures/changes.ts` (changes shown only through the caller's own `getMany`) |
| T06A | S05 | stands | `packages/records/src/store/totals.ts`, `totals-memory.ts` (whole) |
| T06A | S06 | stands | `packages/server/src/context.ts:85-130, 200-340` (one memory; key = tenant, type, config version, SHA-256 of every statement part, parameters and sorted hidden fields; 60 s) |
| T21C | S01 | stands | `packages/server/src/device/check.ts` (whole): ids checked only through the caller's `getMany` |
| T21C | S02b, S06c, S09d, S09e, S09f, S10a, S13a | skipped by order (7 lines) | browser code of the offline flow; the coordinator's order for the second part says to skip it; already second-looked on Fable on 23 December per `FABLE_OWED.md` |
| T02B | S03 | stands | `packages/records/src/sql/field-sql.ts` (whole), the `tableOf` seam in the store, `org.ts` as above |
| T02B | S04 | stands | Second part: `packages/server/test/isolation/tables.test.ts` rerun on the split layout, 520 passed; see also section 6.5 |
| T02B | S07 | stands | `packages/db/src/records-split.ts:1-200` and its three `tenantDbFor(…, 'migrator')` sites (639, 935, 1013); no raw pool, no security switched off |
| T02B | S08 | stands | Second part: `records-split.ts:200-1079` read whole (copy, catch-up, flip, check, repair, adopt, revert: every statement names `$1::uuid` as the tenant, runs on the tenant's own migrator handle under `commitChange` and the exclusive lock `erp.records:<tenant>`); `packages/db/test/records-revert.test.ts` rerun, 4 passed |
| T02B | S17 | stands | Second part: `packages/server-admin/src/procedures/record-storage.ts` (whole), `tenant-access.ts` (`staffTenantDb`: the tenant's `staff_access.storage_read` row is committed before a handle is given), contract `api-contract-admin/src/contract.ts:1093-1095` (`tenants.read`). One read transaction on the handle of the tenant asked for; counts and open index fields only, no record value; an unknown tenant is `NOT_FOUND`. `packages/server-admin/test/record-storage.test.ts` rerun, 6 passed (one case: never the rows of another tenant) |
| T02B | S18a | stands | `packages/db/migrations/tenant/0250_records_storage_state.sql` (guard trigger, invoker, tenant from the setting) and the copy statements of `records-split.ts:1-200` |
| T02B | S20 | stands | Second part: `packages/server/test/isolation/record-storage.test.ts` rerun, 7 passed |
| TS7A | S03, S06, S11 | stands (in part, 3 lines) | `packages/db/migrations/tenant/3101_standby.sql` (two one-row tables, `standby.beat` definer with a fixed path, no tenant rows); switch-over code not read again (done on Fable 22 December). Second part: `packages/db/test/migrate/standby-refusal.test.ts` rerun, 3 passed; the switch-over code still not read again. |
| TS7D | plan review | skipped by order | plan document; the coordinator's order for the second part says to skip it |
| TS7D | S01 | stands | `packages/regions/src/sign.ts`, `envelope.ts`, `keys.ts`, `read.ts`, `seen.ts` (whole): size before parsing, one data-dependent exit before `crypto.verify`, no text comparison of signatures, canonical base64url, recipient and time inside the signed bytes |
| TS9A | S01, S02, S03, S05, S07 | stands (5 lines) | `packages/db/src/tenant-db.ts` (all 1184 lines): `transactionOn` prologue, `routedTransaction`, the one rerun on main, `runWriteTransaction` refuses a reporting handle. Second part: `packages/db/src/reporting.ts` read whole, see 6.2. |
| TS9B | S01 | stands | `packages/db/migrations/tenant/3200_totals_rollups.sql` (whole) |
| TS9B | S06 | stands | `packages/records/src/store/rollup/store-totals.ts`, `answer.ts`, `directory.ts` (whole), `sync.ts:1-120` |
| TS9B | S16 | stands | the same, with `packages/server/src/context.ts` (`rollups` only for a request with the feature) |
| TS9M | plan review | skipped by order | plan document; the coordinator's order for the second part says to skip it |
| TS9M | S08 | stands | `packages/records/src/rollup/constraints.ts` (whole: `toConstraints`, `intersect`, `holds`); the text order and the time order of a dateTime literal agree, because `fits` (`expr/check.ts`) accepts only the `toISOString` form. Second part: the fuzz of 6.3 against the SQL, no difference. |
| TS9M | S02 | stands | `packages/records/src/rollup/match.ts`, `types.ts`, `constants.ts` (whole) |
| TVSP | plan review | skipped by order | plan document; the coordinator's order for the second part says to skip it |
| TVSP | S04 | stands | `packages/db/src/testing.ts:63-80, 275-290, 500-610`, `local-superuser.ts`, `tools/db/lib.mjs:1-140`, `vitest.config.ts:1-80`: the superuser is a local account; `snapshot-fake.ts:133-158` refuses production and any host that is not local; no product module imports `@erp/db/testing` |
| TVSP | S05a | stands | `withTempObjects` read. Second part: the changes of commit `8288033f` to the four named helpers read (`world.ts`, `permissions/support.ts`, `matrix/part-03.test.ts`, `email/tenant-support.ts`; `f95aecb4` changes none of them) and `packages/db/test/held-conn.ts` (whole): the fingerprint of a tenant is now one statement per database instead of one per table, still under the setting of that tenant; the helpers keep one connection open between reads; every use opens and ends its own transaction, the tenant is set with `set_config(…, true)` (transaction only), runs take turns and a failed run closes the connection, so no tenant setting reaches the next case. `packages/db/test/security/with-temp-objects.test.ts` rerun, 20 passed |

Also read, not owed: `hosting.enter` and `hosting.set_state` (3001), `purge_tenant_batch` (1135),
`restore_stage_*` (3810), `command-log.ts`, `dated-parts.ts:255-330`, `schedules.ts`,
`enqueue.ts`, `dispatch.ts`, `run.ts`, `rebuild.ts`, `inbox_route_claim` (platform 3600). Sound,
except the finding below.

## 3. Proven findings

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
- **Why low (impact corrected in the second part, `advanceRun` traced for every state).** It
  needs SQL as `erp_client` first. The only staff job today is `staff.tenant_restore.run`
  (`packages/server-admin/src/jobs/tenant-restore.ts:52-88`); what a planted job
  `{ runId }` can do, by the state of the run:
  - no run of that id in the job's own tenant: the job fails `wrong_tenant` (`:60-65`);
    another tenant's run is never read;
  - `done`, `failed`, `cancelled`, `needs_command`: the handler returns before any write
    (`:66`). A planted job can therefore not resume a swap that waits for the staff command,
    although `RESTORE_PHASES.needs_command` is the swap phase (`restore/engine.ts:633`);
  - `requested`, `snapshot`, `checking`, `counting`, `staging`, `swapping`, `auth`,
    `finishing`: `claimRun` (`engine.ts:870-883`) hands the run over only when no other owner
    holds a live lease (60 s, renewed with every save; the real job returns after 1 s under
    its own owner). While the real job is alive the planted job changes nothing and asks
    again. When the real job has been away for more than 60 s (dead after its retries, a
    stopped queue) the planted job runs the same phases with the parameters of the run row:
    this includes carrying out the swap of a real run that staff started, and `auth` and
    `finishing` of a run stuck after its swap, which otherwise wait for staff;
  - the tenant's feature `tenant_restore` off: `failRun` ends a dry run or a run before its
    swap as `failed` with `feature_off` (`engine.ts:997-1003`), which the real job does too.
  It cannot create a run, change its restore point, its dry-run flag or its tenant, and it
  cannot touch an ended run. So the impact is: take over the driving of a restore run of the
  same tenant that staff already started, once the real job's lease has lapsed. The planted
  row has to be an open outbox row when the admin rebuild runs: `finishing` of every real
  restore (`engine.ts:599-603`) or `pnpm jobs:rebuild --staff`. The wall of migration 0201 is
  the thing that is broken: every later staff job that trusts its payload inherits the hole.
  No tenant's data reaches another tenant through it today.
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

### F-A2 (low, second part): a comment is written on a record removed between the check and the write

- **Where.** `packages/server/src/comments/store.ts:503` (`createComment` calls `readRecord`,
  `:91-106`, which is `store.get` in a transaction of its own) and `:511-562` (the
  `commitChange` that follows: `authorize` claims the command id only, `validate` checks the
  body and the parent, `apply` inserts; none reads the record again). `readableComment`
  (`:582-589`) checks the same way before `editComment` and `deleteComment`; those two were
  not run.
- **Scenario.** Member A may read a deal and posts a comment. Between A's check and A's write
  another member removes the deal (or A's read right is taken away, the same gap). A's comment
  is committed on a record that `get` no longer answers for A (the write path adds its audit
  row and event, `apply` queues `comments.notify`). Nobody can list it (the list checks the
  record first), so what remains is a comment row, an audit entry and one `comments.notify`
  job for a record that is gone. Same tenant throughout: this is a permission gap of a few
  milliseconds, not tenant isolation. The rule it bends is the store's own ("the comment
  store answers exactly when `get` answers", `store.ts:86-89`).
- **Proof.** One vitest file (text kept as `s3-comment.test.ts` in the scratch folder), run
  once through the lock, 1 test passed. In a comment workspace of its own it wraps the
  caller's store so that, right after the caller's `get` answered the deal, the admin member
  removes that deal through the record store (`remove` with the expected version), then lets
  `createComment` go on. It asserts: the removal ran once, `get` of the deal as the caller is
  `null` afterwards, `createComment` answered a comment, and `tenant.comments` holds exactly
  one row for the removed record. (A first run failed on a mistake of the test itself, the
  wrong member name of `RemoveInput`; nothing was removed in it.)
- **Smallest repair.** Check inside the write: in `apply` (or `validate`) of the three
  comment writes, read the record once more on the transaction of the write (the record
  store's read bound to `tx`, so that the access rule is evaluated again, with the row held
  `for key share` until the commit) and answer `NotFoundError` when it is gone. Add the case
  above as a test. It touches permissions: independent review needed.

## 4. The three suspicions of the first part (second part: each run)

- **S1 (queue): dropped as a finding, kept as a hardening note.** `CLAIM_DUE`
  (`packages/db/src/queue.ts:952-961`) limits inside `seq in (select … limit $1 … for no key
  update skip locked)`. Runs (one throw-away vitest file in a tenant of its own with 400 and,
  again, 4 due pointers, statements rolled back; then read-only `explain` of the prepared
  statement in `erp_test` and `erp_dev`):
  - through `claimDue` with the default planner: limits 1, 5 and 50 gave 1, 5 and 50;
  - as text, default planner and two reduced settings: limits 1 and 3 gave 1 and 3; the plans
    put the sub-select under `HashAggregate`, `Unique` or `Hash`, so it runs once;
  - only with `enable_hashagg`, `enable_hashjoin`, `enable_mergejoin`, `enable_material` and
    `enable_sort` all off did PostgreSQL choose `Nested Loop Semi Join` with the sub-select as
    the inner side and run it again for every outer row: limit 1 claimed 344 of 400 pointers
    (and 4 of 4). The mechanism is real; no code sets these switches;
  - custom and generic plans of the prepared statement, with 0 and 279 rows in the table, all
    ran the sub-select once.
  Where it would happen it is not an isolation matter and not a double run (every claimed
  pointer is returned to the one caller, the tenant filter stays in the sub-select); the
  batch would be larger than asked. Hardening, one line: `with picked as materialized (select
  … limit $1 for no key update skip locked) update … where d.seq in (select seq from picked)`.
- **S2 (TOBS02): dropped.** `framesOf` (`packages/jobs/src/report.ts:37-62`) run on nine
  made-up errors (plain `tsx`, no database; text kept as `s2-frames.ts`): a message of
  several lines with a frame-shaped line; the same in a subclass that sets its name late; an
  error rewritten by `scrubUrlError`; a message prefixed after construction, before and after
  the stack was read; a message replaced after the stack was read; a message cut to its first
  line before the stack was read: in these seven no line of the message reached the report.
  In two it did: a message cut to its first line after the stack was read, and an error-like
  object with a hand-written stack whose data line has the shape of a frame. The only code of
  the product that rewrites a message in place (`packages/db/src/url-scrub.ts:54-63`)
  rewrites the stack the same way (covered, no leak), and no product code writes a stack that
  holds data (`server/src/ai/builder-help.ts:161` writes parsed frames only). No path reaches
  it.
  `packages/jobs/test/report.test.ts` was not rerun.
- **S3 (T07C): proven, now F-A2** (section 3).

## 5. Not looked at (as it stands after the second part)

- Skipped by order: the browser code of T21C (7 lines) and the three plan reviews (TS7D, TS9M,
  TVSP).
- Still not read: the body of `packages/config/src/merge.ts` and the kind checks of
  `packages/config/src/format/` and `ops.ts` (T04 S15/S16; their tests were rerun), the
  switch-over code of TS7A (done on Fable on 22 December), `logs.ts` beyond the outbox
  source, purge migration 0003, `world.ts` outside the changes of the TVSPS05a commit.
- Not rerun: the Chromium render suite of T10PS09 and every other browser suite; every
  `*.slow.test.ts`; `pnpm verify`. Of the existing suites, 18 files were rerun (6.5): one for
  every line that stood in part or was not judged, and six more. For the other lines that
  stand by reading, 26 files were queued and not run for want of time on the shared lock.
- The sweep of 6.1 judged the tenant-keyed call sites by the expression handed in and by the
  entry point it comes from, not by following every variable at each of the 1,689 lines.
- The fuzz of 6.3 covers JSON storage and the values the store accepts; table-storage types
  and `via` rules are not in it.
- `docs/THREAT_MODEL.md` was read by headings and by search, not row by row.

## 6. Second part: the gaps of the first part, closed in the order given

### 6.1 The callers of every `platform_api` function

All 170 `SECURITY DEFINER` functions of `platform_api` were listed from the catalog and every
call site in product code was dumped with its context (1,689 lines, kept as `calls.txt`); the
`auth_*` functions, which are called through SQL text in the sign-in adapter, were found by
their text. Question asked of each: can a caller hand in an id of another tenant and get or
change something?

| Group | Functions | Open |
| --- | --- | --- |
| `auth_*`: the store of the sign-in library, reached only through the adapter (`auth/adapter-functions.ts`) and the tenant-bound helpers of `auth/members.ts` (every list and find names the tenant as the organization); of the organization plugin's routes only `POST /organization/accept-invitation` is let through (`auth/allow-list.ts`) | 54 | 0 |
| `signin_*`: keyed by the user of the session or by a member found in the tenant of the host first (`procedures/signin.ts:340, 480-508`; `signin_session_end_one` deletes only where `user_id` is the caller's) | 13 | 0 |
| With a tenant parameter: the argument is the tenant of the request (decided by the host name, `middleware/host.ts`; the preview header only under `previewAllowed()`), of the job, of a signed webhook's route, or of the signup of the signed-in user (`procedures/signup.ts:142-146`). The one client handler that takes a tenant id from its input, `tenants.handoff`, requires membership or an open invitation (`procedures/tenants.ts:60-150`) | 49 | 0 |
| Keyed by a secret or an outside id (hand-off code, OAuth state, widget key, route, provider message id, portal domain): each caller compares the tenant of the row found with the tenant of the request before it acts (`routes/handoff.ts:108, 226, 284-300`, `connectors/oauth/callback.ts:150-276`, `inbox/widget/service.ts:392-410`), or the request is a signed webhook (`routes/email-events.ts:134`, `routes/schedule-hooks.ts:70-73`); `inbox_route_claim` refuses a taken route (`platform/3600_inbox_routes.sql`) | about 17 | 0 |
| Shared data without tenant rows (catalogues, settings, plans, health) | about 37 (54 with the row above) | 0 |
| **All** | **170** | **0** |

Seven of them have no caller in product code, only their wrapper in `platform-api.ts`:
`branding_set`, `experiment_off`, `finder_catalogue_clean`, `inbox_route_release`,
`record_type_moves_for`, `script_run_target`, `scripts_of_tenant`. The staff API names any
tenant by design (for example `server-admin/src/procedures/trials.ts:307`); it is behind the
staff gate and not part of this count. `moveInvitation` (`auth/members.ts`) checks no tenant
itself; its four callers hand it invitations listed from the tenant of the request.

Depth, said plainly: the 49 tenant-keyed functions have several hundred call sites
(`tenant_runtime` 87, `billing_state` 22, `email_tenant_info` 19, `usage_add` 19). These were
judged by the expression handed in (`tenantId`, `ctx.tenantId`, `db.tenantId`, `t.tenant.id`,
the ids of a job or a sweep) and by the entry point it comes from, not by following each
variable back at every site.

### 6.2 `reporting.ts`, `tenant-work.ts`, the split copy and revert

- `packages/db/src/reporting.ts` (whole, 278 lines): stands. The copy is used only after its
  identity is proven (user, database name, system identifier), and row security applies on
  the copy as on the main database. One observation, not a leak: `systemIdOf` answers `null`
  when the role may not call `pg_control_system()` (errors 42501, 42883); when both sides
  answer `null` the comparison holds and the proof rests on user and database name. The
  copy's address is the operator's configuration.
- `packages/db/src/tenant-work.ts` (whole, 220 lines): stands. The work limit is kept per
  tenant id; one tenant's load does not use another's allowance.
- `packages/db/src/records-split.ts:200-1079`: stands (see T02B S08 in the table).

### 6.3 Fuzz of `toConstraints` against `evaluate` and the SQL

One throw-away vitest file (kept as `fuzz.test.ts`, result as `fuzz-result.json`), run once
through the lock for 110 s (1 test passed, 117 s with setup). Fixed seed 2707300390
(`0xa15e2026`, mulberry32), own generator: a JSON-storage record type with 16 fields (text,
number, date, date-time, boolean, choice, reference, user, money, multi-choice, email, long
text, org unit) and the system fields; values from pools of edge cases, stored the way the
store stores them (`normalizeValue`) and read back from PostgreSQL; eight random filters per
statement, compiled with `compileExpr` and `fieldSql`, run as the client role.

| Compared | Pairs | Differences |
| --- | --- | --- |
| `evaluate` (memory) against SQL, per filter and row | 3,356,520 (1,109,386 true in SQL) | 0 |
| `holds(toConstraints(filter))` against SQL, for the 101,710 reducible filters | 2,034,200 (672,093 true) | 0 |
| `intersect` of two neighbouring reduced filters against SQL `and` | 1,081,700 (118,997 true) | 0 |

20,983 statements, 167,826 filters; 38 were refused by the checker and each was refused by
`evaluate` too; no SQL error. **No row too many and none missing.** A short trial of 8 s
before it also showed none.

### 6.4 The suspicions and F-A1

See section 4 (S1 and S2 dropped as findings, S3 proven as F-A2) and the corrected impact
line of F-A1 in section 3.

### 6.5 Existing tests rerun

Each file alone through the lock, on the test databases (`ERP_CONTRACT=1`). All passed.

| For | File | Result |
| --- | --- | --- |
| T04 S15 | `packages/config/test/contract/format.test.ts` | 158 passed (158) |
| T02B S17 | `packages/server-admin/test/record-storage.test.ts` | 6 passed (6) |
| T02B S20 | `packages/server/test/isolation/record-storage.test.ts` | 7 passed (7) |
| T02B S08 | `packages/db/test/records-revert.test.ts` | 4 passed (4) |
| T02B S04 | `packages/server/test/isolation/tables.test.ts` | 520 passed (520) |
| TOBS 03 | `packages/server-admin/test/report/jobs-report.test.ts` | 1 passed (1) |
| TOBS 04 | `packages/server-admin/test/report/api-report.test.ts` | 6 passed (6) |
| T04 S16 | `packages/config/test/upgrade-merge.test.ts` | 11 passed (11) |
| T10P S03 | `packages/print/test/escape.test.ts` | 189 passed (189) |
| T10P S09 | `packages/print/test/html.test.ts` | 36 passed (36) |
| TS7A S03, S06, S11 | `packages/db/test/migrate/standby-refusal.test.ts` | 3 passed (3) |
| TVSP S05a | `packages/db/test/security/with-temp-objects.test.ts` | 20 passed (20) |
| T02B S04, S20 (K1 catalog) | `packages/db/test/contract/rls-catalog.test.ts` | 1 passed (1) |
| TFX2 S01, F-A1 (the rebuild) | `packages/jobs/test/rebuild.test.ts` | 2 passed (2) |
| T07C S03 (F-A2) | `packages/server/test/comments/store.test.ts` | 12 passed (12) |
| TS9B S16 | `packages/records/test/rollup/isolation.test.ts` | 10 passed (10) |
| TS9A S05 | `packages/server/test/isolation/reporting-copy.test.ts` | 8 passed (8) |
| TFX2 S01 (S1, the queue) | `packages/db/test/queue.test.ts` | 22 passed (22) |

Queued and not run, 26 files: `packages/server/test/isolation/changes.test.ts`,
`packages/server/test/isolation/comments.test.ts`, `packages/db/test/feed-roles.test.ts`,
`packages/db/test/change-feed.test.ts`, `packages/db/test/records-split.test.ts`,
`packages/db/test/storage-state.test.ts`, `packages/db/test/reporting.test.ts`,
`packages/db/test/reporting-identity.test.ts`, `packages/db/test/totals-tables.test.ts`,
`packages/records/test/rollup/oracle.test.ts`, `packages/records/test/rollup/generated.test.ts`,
`packages/records/test/rollup/match-generated.test.ts`,
`packages/server/test/totals/request.test.ts`, `packages/server/test/feed/totals.test.ts`,
`packages/server/test/feed/since.test.ts`, `packages/db/test/comments-tables.test.ts`,
`packages/server/test/comments/notify.test.ts`, `packages/server/test/offline/check.test.ts`,
`packages/db/test/ping.test.ts`, `packages/permissions/test/org/units.test.ts`,
`packages/db/test/isolation-probe.test.ts`, `packages/server/test/adapters/fake-inbox.test.ts`,
`packages/regions/test/sign.test.ts`, `packages/jobs/test/report.test.ts`,
`tools/config/test/online.test.ts`, `tools/db/global-setup.test.ts`. Each covers a line that
stands by reading. The lock was shared with eight or more waiting runs of other reviewers, and
for more than 20 minutes one full `pnpm verify` of another session held it; the 18 files above
took 110 minutes, and the runner was stopped then (no test was cut off while running).

T10PS09 and T02BS17, not judged in the first part, are judged in the table of section 2.
