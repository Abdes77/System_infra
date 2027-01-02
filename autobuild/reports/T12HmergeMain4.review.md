# Review: T12H, merge of main 13d894911 (commit b1a85b39d)

**Approved**, with two small corrections (1 and 2 below, both done, in the working tree). The frozen file this merge
changes is `docs/contracts/tenancy.md`; it was read against both parents and against the code (below).

## Findings

1. **LOW, done. A database of another region counted as asleep while its worker had it open.**
   `packages/server-admin/src/ops/look.ts` (`awakeFor`), `packages/jobs/src/lane.ts` (`servesCursor`). Main gave the note
   "I serve these databases" one cursor per region (`jobs.serves:worker.na`); T12H's look read the cursor of its own
   region, the EU, for every database. No conflict showed it, and the merger's report does not name it.
   Sequence: `na1` is dedicated and may sleep; the client worker of North America has it open; the staff side puts it to
   sleep; the look asks `jobs.serves:worker`, does not find `na1` there and says "asleep": no opening, no evidence, state
   `unknown`. The harm was small: a sleep ends within an hour and evidence counts for 75 minutes, so no false alert came.
   Repair: `servesCursor(kind, region)`, and the look takes the region that serves the database. The staff side is one for
   all regions and keeps its cursor. New case in `packages/server-admin/test/ops/signal.test.ts` ("of another region is
   awake while the client worker of that region has it open"); it failed before.

2. **LOW, done. `totals-plan.test.ts` "plan-key-back-on" is main's own fault, not this merge's.**
   `packages/server/test/background/totals-support.ts`, `auditOf`: it promises "oldest first" and had no `order by`. The
   plan is a sequential scan of `tenant.audit_log`, so the last row was whichever lay last in the table; once a purge and a
   vacuum free space in it, a newer row can lie before an older one. The merge touches neither the test nor the code of the
   totals. Shown on `erp_test` in a transaction that was rolled back: two rows stored newest first came back newest first,
   and with the order oldest first. The helper sorts by `at, id` now, as its sibling in `records-formula-support.ts` does.
   No expectation changed. That this caused the one red run is the likely reading; the run itself was not reproduced.

3. **NOTE, open, no change asked. The mark after a database that turns `off` between the mark and the closing.** The
   operation keeps its attempts, but `removalStartedAt` stays until a host reaches the database; until then the workspace
   cannot be opened again though nothing was closed. This is T12H's own decision (T12HS04a in `docs/DECISIONS.md`), not the
   merge's. I ran it with a refund that comes in at that very moment: outcome `unreached`, 0 attempts, mark set, tenant not
   closed; the next host that reaches it: `waiting`, 0 attempts, mark gone, phase `retain`. So no refund is lost.

4. **NOTE, open. Wording of the merger's second addition in §4.1.** "The roles of the staff side, `admin` and `ops`, reach
   the databases of every region" is true of the region guard. In state B `erp_admin` holds nothing in any database, which
   §1.7 has to say when T12HS15 changes it; that step should then look at this sentence too.

## 1. Tenant isolation and permissions

- **Region guard.** `guardRegion` asks the role `client` alone, in `openTenantPool`, twice in `sealedPool`, in `tenantPool`
  and for the reporting copy. All openings by the reach go through `openTenantPool` as `ops` or `admin`. A handle that names
  `client` is refused also inside `withTickReach`.
- **Role check.** `role-check.ts` holds the whole check of `erp_ops` as the track had it, line by line, with main's time
  limit. A client URL that signs in as `erp_ops` is refused (`wrong-role`) for sealed regional credentials and reporting
  copies too, since both ask `unsafeReason`. `role-safety.ts` keeps the order of reasons and main's `checkClient`.
- **No role has more.** `erp_ops` keeps its six platform functions; main's `database_region` is not granted, and only the
  client's guard and lists ask it. Main's new tenant tables reach `erp_ops` only by the pass that copies `erp_admin`.
- **`off` and other regions.** `staffDatabaseIds` lists `na1` without a credential too; the reach then says `off` and every
  opening throws `TenantReachOffError`. On the real target `regions` the staff side of the EU reaches `main` and `na1` as
  `ops`, and `assertSafeDbRole` accepts `ops` and `admin`. `isStaffSide` in the lists is right.
- **Deletion.** `tenantIsOpen` answers false only for `TENANT_MOVING`; `off` and any other failure are thrown. `keep` is asked
  once. `openRefundsOf` lets `TenantReachOffError` through, so the claim is no attempt. The openings that still name `admin`
  (`countPosted`, `payments.refunds.*`) are requests and belong to later steps, as the merger says.
- **Jobs.** `drain.ts`, `lane.ts`, `run.ts`, `worker.ts` and `rebuild.ts` hold both sides. `settles` never applies to staff
  jobs; `jobs:rebuild --staff` names a database that is `off`.

## 2. `docs/contracts/tenancy.md`

- Compared word by word with both parents: every clause and table row of both is there; the only new text is the
  merger's two additions in §4.1.
- First addition (which names count for `commandEnv`): needed, because T12H's "no other name counts" is false beside main's
  `holdsRegionalUrls`. Checked by running `commandEnv` for 12 names in 5 settings of `APP_REGION`: exactly the names of the
  sentence count, and with one of them set a missing `OPS_` name is the error.
- Second addition: right and useful, see finding 4.
- Record lines in `docs/DECISIONS.md`: the merge line names the two parents' hashes; the change record names the clause and
  the reason. The older merge line that became a change record keeps its hash and its text's review, and the reason given (a
  hash can be a merge parent once) is the rule of `docs/HOWTO.md`.

## 3. Nothing lost, nothing loosened

- For all 80 files both sides changed, each line a side added or removed was compared with the result by a script. What is
  missing is reworded, moved to `role-check.ts`, or replaced by the reach. No test case and no list entry is gone.
- Changed expectations are counts that follow from the join: 27 rules of which 5 have a claim per database (22), eleven
  targets, four credentials of `na1`, nine addresses. `grants.test.ts` names its one exception exactly.
- `autobuild/kpi.json` is main's, so the track's newer readings of 30 December stand in `docs/KPI_LOG.md` only.

The merger's report was opened after the design, the contract and the main sources, but before the review was complete (not
strictly last, as the brief asked). It agrees with the code; finding 1 is missing in it.

## Commands

| Command | Result |
|---|---|
| `vitest run packages/server-admin/test/ops packages/db/test/regions/reach.test.ts packages/db/test/tenant/reach.test.ts packages/server-admin/test/lifecycle/refunds.test.ts` (before any change) | 0: 9 files, 118 tests |
| `vitest run` totals plan, check, sync; `server-admin/test/ops`; `jobs/test`; `db/test/{regions,ops-role,registry,write-path,tenant}`, `env-urls` | 0: 86 files passed, 1 skipped; 1124 tests passed, 3 skipped |
| `vitest run packages/server-admin/test/{lifecycle,tenant-access,fleet} packages/server/test/isolation tools/{jobs,dev/test,checks/test}` | 0: 149 files, 5992 tests |
| `pnpm test:contract packages/db/test/contract` | 0: 7 files, 1551 tests |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0 each |
| `node tools/checks/frozen.mjs --reviewed` | run after this file was written; its result is in the hand-over |

Not run: a whole `pnpm verify`, the browser suites, the slow tests, `ERP_TEST_ENV=split`, the shared databases in state B.
