# Review of T12H's merge of main 4cdcc8344

Changes needed

The merge as text is right: nothing of either side is lost. Finding 1 is a gap that only the two sides together make.
Read against HEAD 321955d16 and MERGE_HEAD 4cdcc8344, with read-only queries on the local test database. No test suite
was run and no file but this one was changed.

## Findings

1. **Medium.** `packages/db/migrations/tenant/4531_payments.sql:144` and
   `packages/db/migrations/tenant/4533_payment_refunds.sql:56`: the guard triggers of `tenant.payments` and
   `tenant.payment_refunds` bind the roles they name, `erp_client` and `erp_admin`, and let every other role pass.
   `erp_ops` holds the same table rights as `erp_admin` (state A) but is not named, so the guards do not bind it.
   `ops-reach.ts` compares rights and policies, never a role named in the body of a function, so no migrate run mends or
   reports it. Nothing uses it today: no process opens a tenant by its reach for payments, and no staff code writes these
   tables. To do, in this merge or at the latest before the first tick runs as `erp_ops` (T12HS04a): a new tenant
   migration that replaces both functions so that they bind `erp_ops` too (or let `erp_migrator` alone pass); `ops`
   beside `client` and `admin` in `packages/db/test/payments-tables.test.ts` (lines 214, 433, 697, 813, 976); and a test
   or check that refuses a tenant function whose body names `erp_admin` without `erp_ops`.
2. **Low.** `docs/DECISIONS.md:14800`: the list of clauses leaves out §3. The merged file differs from main's there too
   (line 65, who may execute). Add "§3 (who may execute)"; the rest of the line is right.
3. **Low.** `4531_payments.sql:92`, `4532_payment_events.sql:17`, `4533_payment_refunds.sql:30` take rights from
   `erp_admin` by name, not through `staff_reach.staff_role()`. Right in state A and for a database flipped after them.
   In a database already in state B when they run, `erp_ops` would keep the rights the lines mean to take, from the
   default privileges of schema `tenant`. Only a local database with `OPS_REACH_GATE=open` can be there now. The check
   planned in T12HS05 has to list these three files as applied before it.
4. **Nit, from main.** `docs/contracts/tenancy.md:42`: "every `platform_api` function except those that are
   `erp_client`'s alone" does not cover `meter_limits_changed`, which no application role may call. §3 (line 65) says
   "`erp_client` and `erp_admin` only", while `door_*` is of `erp_client` alone. For a later change of the contract.

## What was checked

1. **tenancy.md.** A merge of the two sides word by word, made anew from the merge base, has no conflict and equals the
   staged file. Line 1.7 holds main's exception, then our text. Our sentences stay true: in the platform database
   `erp_ops` may execute exactly `database_endpoint`, `database_touch`, `databases_list`, `staff_reach_seen`,
   `sweep_tenants` and `tenant_runtime`, none of `door_*`, `meter_*`, `revenue_*` or `payment_account_*`, and holds nothing
   on a table of `platform`, `auth` or `staff`. The GRANT lines of 0670, 4312, 4530, 4578 and 4579 never name it.
2. **DECISIONS.md.** The hashes are those of the files in git: 03493954 (d71d79971), 66e7d228 (3ff535588), 164b3f1a (merge
   base), 559a1140 (HEAD), 54433a40 (main), a1dbd52a (staged). Main's merge lines 14443 and 14496 name 164b3f1a and 54433a40
   as a parent, as the reasons say. Apart from the rewritten line 13760, no line of either side is lost.
   `node tools/checks/frozen.mjs`: exit 0, 54 files. With `--reviewed` it names six merge lines (10841, 14437, 14443,
   14449, 14496, 14801) for want of a merge commit in the history of HEAD: five are main's, the last is this merge. Run
   it again after the merge is committed, as a real merge commit.
3. **The four resolved files.** `contract.ts`: main's change whole, plus the role `ops` and the reasons.
   `client-functions.test.ts`: both sides' entries; its list of 12 functions that are not the client's equals the
   database. `platform-api.test.ts`: equal to the merge made anew; its hash is a merge line of both parents.
   `contract-frozen.json`: only the two hashes differ, both those of the staged files. The other files changed on both
   sides equal the merge made anew.
4. **Openings of a tenant database**: the list below.
5. **New tenant migrations.** 4311, 4540 to 4543 and 4620 name no role. 4531 to 4533: findings 1 and 3. Every new table
   has only the policy `tenant_isolation`, for PUBLIC; none names `erp_admin`. On the seven new tables both roles hold the
   same rights.

## Openings of a tenant database by staff or background code

The list covers main's new or changed code and what it calls, not every opening of the staff side.

"Fails" means: with no right of `erp_admin` there and all of them with `erp_ops`. Main adds no new line in
`packages/server-admin/src` that opens a tenant database, and changes nothing in `packages/jobs/src`. It adds work behind
openings that were there.

**Tick or worker, as `erp_admin` by name: each fails**

- `packages/server-admin/src/experiments/close.ts:32`, `:45`, `experiments/steps/upkeep.ts:24`,
  `experiments/steps/mend-index.ts:34`: called by the walk main changed (`experiments/walk.ts`, `visit`). The walk reports
  the failure, passes the tenant by until its next pass and ends as done: tests stay open, old units stay.
- `packages/server-admin/src/lifecycle/delete.ts:952`: the deletion stops.
- `packages/server-admin/src/lifecycle/export.ts:220` (used at `:429`), `lifecycle/branch.ts:232`: the export stops.
- `packages/server-admin/src/restore/engine.ts:271`, `:568`, `:609` (`rebuildPointers` with `role: 'admin'`),
  `restore/swap.ts:642` (main's two new hooks, `restore/knowledge-replay.ts` and `restore/voice.ts`, run in its
  transaction), `restore/stage.ts:237`, `restore/count.ts:95`, `restore/access.ts:52`: the restore stops.

**Tick or worker, by the reach already: work**

- `packages/server-admin/src/lifecycle/delete.ts:272`, `:964`, `:997` (`purgeTenantData`, `purgeOrder`,
  `purgeTenantBatch`); `restore/engine.ts:615`, `:843`, `:1025` and `restore/stage.ts:221`, `:222`, `:263`
  (`restoreStage*`; an error at `engine.ts:843` and `:1025` is swallowed); `restore/engine.ts:808` and
  `lifecycle/branch.ts:239` (`snapshotTenantDb`, the role by the copy's catalog).
- `packages/jobs/src/run.ts:185`, `rebuild.ts:151`, `dead.ts:103`: by the reach only with `tenantRole: 'reach'`, which
  `apps/admin/server/worker.ts:45` does not pass yet. Until then a job of queue `staff` fails.

**Staff request handler: each fails**

- `packages/server-admin/src/procedures/experiments.ts:122` (`staffTenantDb`), used at `:131` by main's new
  `experiments.report` (`:400`) and `experiments.forecast` (`:416`), and at `:462`, `:483`, `:513`, `:551`; the start
  now also reads for its forecast there. `experiments/staff-read.ts:56`, called at `procedures/experiments.ts:133`.
- `packages/server-admin/src/procedures/tenant-config.ts:71`: main changed only a comment.

**The tenant's own side, as `erp_client`: not touched**

- Request handlers: `packages/server/src/tenant-payments/events.ts:153` (payment webhook),
  `tenant-payments/open.ts:76`, `:115` (pay page), `middleware/rpc.ts:298` (its `ctx.db` serves main's new procedures).
- Tenant's jobs through `ctx.db`: `tenant-payments/look.ts:280`, `:297`, `:414`, `:502`, `tenant-payments/notices.ts:76`,
  `jobs/voice-recordings-sweep.ts:95`, `experiments/tenant-tick.ts:38`, `:64`, `knowledge/crawl-job.ts:319`,
  `knowledge/extract-gate.ts:23`.
- Helpers called with a tenant id: `knowledge/look-up.ts:141`, `knowledge/retrieve.ts:44`, `:61`, `money/rates.ts:274`.
- Cron of the client app: `billing/advance-job.ts:122`.

**Main's new background code that opens no tenant database**: `packages/server-admin/src/revenue/*`,
`experiments/{baseline,figures,measure,report,totals}.ts` and the rule `experiment_figures_missing` of server-admin;
`billing/meter-job.ts` and `sites/door/clean-job.ts` of server. Platform only, so not touched.
