# TADMS05a · Tasks: review

**Migration 4122 was changed: a lane built on it must take the new file** (sha256 `956b0b54107d…`, before `4ba338832f84…`) and undo and
apply it again; the migrator refuses a changed file. In lane 6 it was undone and applied again in `erp_dev` and `erp_test`; both
`db:migrate` commands afterwards: 0 files. The exact change (comments apart):

- `ads_task_put`, after the check for null arguments:
  ```sql
  if p_tenant_id is not null then
    perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
    if not found then
      raise exception 'TENANT_NOT_FOUND';
    end if;
  end if;
  ```
  Its handler `exception when foreign_key_violation then raise exception 'TENANT_NOT_FOUND'` is gone: the lock makes it unreachable.
- `ads_task_end`, before its update: `perform 1 from platform.tenants t where t.id = p_tenant_id for key share;`

No signature, column, constraint, index or right changed. One answer changed: a put with the zero uuid says `TENANT_NOT_FOUND`, before 23514.

Changed in the lane before the full run: `packages/db/migrations/platform/4122_ads_tasks.sql`, `packages/db/test/ads-tasks.test.ts`, `packages/server-admin/src/procedures/delete.ts` (a comment only), `packages/server-admin/test/export-delete/ads-tasks-races.test.ts` (new), `docs/THREAT_MODEL.md` (the row of this step), `autobuild/kpi.json` (written by `pnpm kpi:k1`)

## Problems found and mended

1. **Medium: deadlock with `deleteTenant` when a transaction makes a second call.** Both functions locked the task and not the tenant. A
   put of an open task, or an end, holds the task; the deletion holds the tenant's row and waits for the task; the next call of the same
   transaction (a put of a new task, whose foreign key locks the tenant's row, or `ads_slot_take`) waits for the deletion. Reproduced with
   the real `deleteTenant` as 40P01 in both orders, in four combinations: put + new put, end + put, put + take, end + take. Either side
   could be the one that is ended, so a deletion could fail too. One call by itself never deadlocked. The builder's reason for having no
   lock ("could deadlock with `deleteTenant`") was the wrong way round: tenant first, then task, is the order of the deletion and of the
   contract, section 3. Test: `ads-tasks-races.test.ts`, 21 cases; 10 were red before, all green now.
2. **Low: the threat model did not say what a refused put tells.** The 23514 for "somebody else" tells who gives a known tenant id whom the
   open task is for. That is inside what the row admits (the id is trusted); it now says so.

The sentences of the builder's report that this made false are corrected.

## K1: the unknown case

It is not one case and not a leak: cases without a time limit of their own exceed Vitest's 5 seconds while other lanes load the machine
(4 cores, load about 10 to 16). I kept the JSON report of each red run:

| run of `pnpm kpi:k1 --gate` | result |
|---|---|
| 1, my typecheck, lint and check beside it | 1 failed: `offline.test.ts`, "T21B grants: each of the nine procedures …", timed out in 5000 ms |
| 2, other lanes beside it | 1 failed: `config-conversion.test.ts`, "online steps 0400_config_object_rows and 0401_config_overrides …", timed out in 5000 ms |
| 3, other lanes beside it | 1 failed: `reports.test.ts`, "T10B case 3 …", timed out in 5000 ms; the two above passed in 3.8 and 3.5 s |
| 4, other lanes beside it | exit 0: `0 leaks (2569 cases, 0 failed; …)` |

None of the three cases calls anything of this step. The builder's case was most likely the second one: his log has a deadlock
between `purge_tenant` and `delete from tenant.config_draft_entries`. That file deletes its tenants in `afterAll`, and the code that the case runs
makes that delete, so the two meet when the case has timed out and still runs. This is an inference; his report file is gone.
I did not raise the limits: the files are other tracks'.

## What I checked

- **Deletion against the functions**, real `deleteTenant`, two connections: put of a new and of an open task, end, and the four combinations; the
  function first, and the deletion first, held once before and once after it deletes the tasks. Every time both end, the function
  answers `TENANT_NOT_FOUND` (an end: false), and no task, place or tenant is left. Also with `ERP_TEST_ENV=split`, together with
  `ads-slots-races.test.ts`: 30 passed.
- **Random run**, 40 seconds, 8 connections, 6 tenants and none, up to 6 tasks in a transaction, a place taken first in some, and the
  deletion's SQL beside them: no error but `TENANT_NOT_FOUND`. A first form, in which each transaction wrote its tasks in a random order
  and took the place at any point, had 39 deadlocks in 4397 calls. I read these as two clients of one tenant with their tasks in opposite
  orders, which the tenant's lock (`key share`) does not prevent, and did not take each one apart. It is a rule for callers, below. The script is deleted.
- **Reading a staff task as a tenant:** `ads_tasks_of` filters by tenant, `for` and state, shows code, platform and params only, and gives nothing
  for null, for the zero uuid or for another tenant. An open staff task cannot become the tenant's or the reverse.
- **Another tenant's task:** put and end reach one row by the exact key; null, `''`, the zero uuid and a foreign id reach no other row. The
  same subject under two tenants is two tasks.
- **Null tenant and platform:** the unique index holds through the function and for direct writes; `ads_task_end` tells null from the zero uuid.
- **Definer functions:** `search_path` with `pg_temp` last, execute taken from `public` and granted by name, `erp_client` 42501 on the table, null
  arguments 22004, a JSON `null`, an array or too large params 23514 also on an open task.
- **The brief:** columns, checks and indexes against Q41.1202; `ads_due` untouched; no check ties a code to a subject; `RESTORE_OUTSIDE`; no entry in
  `ACROSS_TENANTS`; the null tenant's case by hand. The 20 puts run over 8 connections: the first 8 overlap, which is what the case needs.
- Nothing is copied from elsewhere, so `THIRD_PARTY.md` needs no row. Frozen contract files changed: none.

## Commands

- `tadm-checks.mjs tests` on the plan's five files: 678 passed. `free`, `contract`, `attacks --step TADMS05a`, `scope TADMS05a`, `report`: ok.
- `pnpm test packages/db`: 110 files, 3100 passed. `export-delete`, `restore` and `prune-test-tenants.test.ts`: 176 passed.
- `phases.sh`: typecheck, lint, check exit 0. `pnpm kpi:k1 --gate`: exit 0 (fourth run, above).
- Not run: the full `pnpm verify`, as told.

Lines for docs/DECISIONS.md:
- TADMS05a (review): `ads_task_put` and `ads_task_end` lock the tenant's row (`for key share`) before the task, so that several calls in one transaction cannot deadlock with `deleteTenant`; a put for a tenant that is not there, the zero uuid included, is `TENANT_NOT_FOUND`. (The builder's lines in `TADMS05a.md` are corrected to match.)

Lines for autobuild/FINDINGS.md:
- TADM-F9: `pnpm kpi:k1 --gate` fails now and then in a lane (24 December 2026: 3 of 4 runs, a different case each time) because cases without a time limit of their own exceed Vitest's 5 s under load: `offline.test.ts` "T21B grants", `config-conversion.test.ts` "online steps 0400 … 0401", `reports.test.ts` "T10B case 3". No leak. Proposal: give these three a limit of 30 s, and let `tools/kpi/k1.mjs` print the titles of the failed cases before the JSON report is deleted.

For later steps:
- TADMS05b, TADMS05c, TADMS06a and every lane with the old 4122: take the new file, undo and apply it again.
- TADMS05b, TADMS13c, TADMS23b: `ads_task_put` and `ads_task_end` now lock the tenant's row themselves, so they may be called in any number in a transaction. `ads_slot_used` and `ads_slot_free` do not: a transaction that calls one of them and then writes a task or takes a place must lock the tenant's row before (`ads_slot_take` or a task call first), or it can deadlock with `deleteTenant`.
- TADMS12a, TADMS13c, TADMS23b, TADMS24: a transaction that writes several tasks writes them in a fixed order (by code, then subject), and calls `ads_slot_take` before them. Tasks without a tenant have no tenant's row to lock, so there the order is all there is.
- TADMS26: staff code that ends a task by a direct `update` and then calls a platform function for the same tenant locks the tenant's row first.
