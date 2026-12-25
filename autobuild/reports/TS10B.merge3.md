# TS10B.merge3: merge of origin/main (f4948a84c) into claude/final-build-ts10b-e

Merge commit `1dd183f66` (parents `e31299aff`, `f4948a84c`; merge base `b069e2035`; 2,312 files, most of them the
advertising packages and archives). One conflict, no repair of product code, no migration, no new record line.

## The conflict

`tools/contract-frozen.json`: main changed `records.md` and `configuration.md`, this branch `tenancy.md`; the two lines of
the conflict stand side by side. `pnpm contract:record` says "nothing to record": each file has the hash its own side
recorded, so no merge line is due. `DECISIONS.md`, `KPI_LOG.md` and `FINDINGS.md` hold every line of both parents.
In `ARCHITECTURE.md` four lines of one parent are gone, each because the other parent had changed it.

## Silent problems looked for

| Looked at | Result |
|---|---|
| Copies of `utcText`, `afterSql`, `exactTime`, `Atom` in our part | none; our part writes no time as text and compares no cursor with a time. `move/sql.ts` copies by id and takes the columns as they are, so microseconds survive |
| `URL.canParse` in our part | none |
| "No record table has a second index over all its rows" | holds for generated tables: the primary key is `(tenant_id, id)`, every other index has `where deleted_at is null` (`_i<n>u` also the limit on the length). `checkRenderedSql` and `CREATE_INDEX` in `apply.ts` refuse an index without it, and `render.test.ts` pins the texts. The test of `main` reads `erp_test`, where no generated table is |
| The new statement of `list` (`unnest(array(...))`, lookup by id) | built inside its transaction and through `tableOf`, `rowColumns` and `fieldSql`; nothing of ours reads its text |
| New writers or readers of record rows | none in product code; two tests of main insert rows of their own |
| New jobs, store errors, API errors | none (`ads.text` is an AI task no caller uses yet); the public API document did not change |
| Tenant locks | main's `packages/server-admin/src/tenant-lock.ts` locks the row of `platform.tenants`; ours, `packages/db/src/tenant-lock.ts`, is the records lock of a tenant database. Same file name, no shared key. The deletion of a tenant now locks that row first; `record_type_move_report` (3300) also takes the tenant first, and `writeMirror` only updates its own row (by reading) |
| `currencyDigits` now from `@erp/money` | `store/computed.ts` takes it through `formula/values.ts` as before |
| Restore rule | main brings no migration and no tenant table; `rule.test.ts` passes, no 3815. 3302 and 3811 to 3814 are byte for byte those of `e31299aff` |
| `request-path/access-attributes.test.ts` | main changed its `LIST_PAGE`; it passes here unchanged |

## Briefs

TS10BS14 and TS10BS15: the section on orders 448 and 450 says that the repair is here and that a moved type uses the same
functions; the test that pinned the wrong result is gone, and each has one title for exact pages by `createdAt` and
`updatedAt` (`plan.json`; the smallest number of tests of TS10BS14 is 28, was 27). TS10BS19 and TS10BS33a find this merge
by their own `git log`. No other undone brief names a path that is missing and is not made by an earlier step.
`RUN.md`: the hold is removed.

For TS10S: a staff transaction that writes a request into `platform.record_type_moves` calls `lockTenant` of
`packages/server-admin/src/tenant-lock.ts` first (main's rule for rows that name a tenant).

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`; `pnpm contract:record`; `pnpm api:openapi` | 0, 0, 0 | nothing to record, API document unchanged |
| `pnpm db:setup`; `pnpm db:migrate`; `--target test`; `--target moved --no-generated` | 0 | nothing to apply |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time | 0, 0, 0 | 102, 36 and 118 s |
| `ERP_CONTRACT=1 vitest run` (one process), see below | **1** | 460 files and 14,076 tests passed, 3 tests in 2 files failed, 7 tests skipped by the suites; 929 s |
| `totals-tenant-parallel.test.ts` alone, twice | 0, 0 | 6 passed; two cases had failed (no parallel worker started): known red of main |
| `packages/records/test/rollup/store-answer.test.ts` alone, twice | 0, 0 | 47 passed; "memory-separate", table storage, had reached its 5,000 ms, alone it takes 0.1 s. Not on the list of known reds; cause not proven |
| `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | |
| `node autobuild/ab.mjs validate` | 0 | no error |

The run held `packages/db`, `records`, `jobs`, `api-contract`; `packages/server/test/` `isolation`, `request-path`,
`records-moving`, `inbox/time-paging.test.ts`, `portal/records.test.ts`; `packages/server-admin/test/` `restore`, `trials`,
`lifecycle`, `rollouts/rollback.test.ts`; `test/contract` of `config` and `permissions`. With `ERP_CONTRACT=1` this is
`pnpm test:contract` for these folders.

## Not run

The full `pnpm verify` (TS10BS14 runs one), `pnpm test:legacy`, `pnpm test:contract:indexed`, `pnpm test:split`, browser
suites, KPIs. Nothing was pushed; no hosted database was used.
