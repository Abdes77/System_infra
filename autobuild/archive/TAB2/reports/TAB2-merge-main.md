# TAB2: merge of main (dcf8366bc)

Branch `claude/final-build-tab2-e`, head before the merge 52f11cdcf, merge base 3f1acce9c. The merge is not committed: everything is staged, the track session commits.

## Conflicts (18 files) and how they were solved

- **Lists, catalogs, tests** (both sides, main's lines first): `packages/db/src/schema/tenant.ts`, `packages/server-admin/src/audit.ts`, `src/fleet/{alert-rules.ts,tick.ts,locales/en.json}`, `test/fleet/{alert-rules,text}.test.ts`, `test/tenant-access/logged.test.ts`, `packages/server/test/isolation/client-functions.test.ts`.
- **Exact numbers, counted from the merged code**: `packages/db/test/tenant-tables.test.ts` 56 restore, 65 keep (63 without the two feed tables), 2 counters, 5 transient, 3 guard. The `rules` part of the fleet tick evaluates 12 rules (`test/lifecycle/alert-rules.test.ts`: main 11; `test/fleet/alert-rules.test.ts`, `FLEET_RULES` alone: 7, both sides had 6). The fleet parts gain `revenue`.
- **Documents**: both sides. `docs/ARCHITECTURE.md` has main's rows and this track's `tests_read` row with `report`, `forecast`. `autobuild/kpi.json` is main's plus the five readings only this branch has (KTB10, KTB5, KTB6, KTB2-results, KTB4-tick).
- `pnpm-lock.yaml`: main's, then `pnpm install`. `autobuild/tracks/part-*.json`: never changed by this branch, so git took main's files; for part 43 the only difference is `priority`.
- `packages/server-admin/src/procedures/delete.ts`: main's file; this track's behaviour moved to `src/lifecycle/delete.ts` (below).

**No line lost.** For nine files (ARCHITECTURE, DECISIONS, HUMAN_TODO, RUNBOOK, KPI_LOG, HOWTO, THREAT_MODEL, contracts/tenancy.md, kpi.json) the lines of each parent were compared as multisets with the merged file, and every missing line looked up in the other parent. Of main: nothing missing but three lines this track itself had replaced in ARCHITECTURE. Of this branch: only lines main had replaced, and seven of this track's own that the merge made untrue and that were rewritten (six in ARCHITECTURE, one in RUNBOOK), and one CONTRACT line (next section).

## Found although git saw no conflict

1. **A record line of a frozen contract stood twice.** This branch held `tenancy.md` fa8a2356… as a merge line; main holds the same hash as a change record since bundle 6. Both together fail the check `frozen` (a hash is the parent of one merge line only). This branch's line is prose now, with its hashes; main's record stands. After that `pnpm contract:record` asks for nothing: `tenancy.md` is main's unchanged, `platform-api.test.ts` is this track's with its own record.
2. **Import order.** `lifecycle/delete.ts` importing `revenue/before-delete.ts` would have closed a circle through `fleet/tick.ts`. `before-delete.ts` takes `fleetErrorCode` from `fleet/budget.ts`, main's file that imports nothing.
3. **Text**: "a sixth rule beside the five above" (main added one), and where the last reading takes place.
4. **Checked, nothing to do**: `experiments.report` and `forecast` go through `lookInto` and so through main's new refusal `deletion_running` (cases in `logged.test.ts`); no file of this track uses fast-check; the certificate counts `tenant.experiment_totals` by itself (`purge_order` reads the catalog) and the export holds the table; `platform.revenue_entries` is in neither, and nothing is left there under the tenant's id; `platform.experiment_totals` names no tenant.

## What changed on the way of a deletion

Order now: `check` (cancels the subscriptions), `retain`, `objects`, `purge`, then in `platform` **first the last reading of the paid invoices**, then `deleteTenant`, whose one transaction removes `auth.subscription`, `platform.signups` and `platform.tenants` and after them empties `tenant_id` of `platform.revenue_entries`.

- The place is late on purpose: hours may lie between `check` and `platform`, and what is paid meanwhile counts too. Everything `revenue_put` needs is there until that transaction. The tenant's own database is empty by then; the reading does not use it.
- Every path: staff's `tenants.delete` and the automatic deletion share the runner; tools and tests that call `deleteTenant` have the reading in it. The runner passes `revenue: false` to `deleteTenant`, so nothing is read twice. `cancelSubscriptions: false` means no reading unless a client is given.
- **In slices** (`storeRevenueSlice`). A slice of the tick may have less than 10 seconds left (the request has 8 in all). The 10 seconds are those of all slices together, kept in `cursor.revenue`; a slice counts for at least one second, so there are ten at most. Only running out of time leads to another slice; another failure is reported once and the deletion goes on.
- **When killed**: the cursor is written before and after each slice. The next process reads again and passes over the invoices that have rows; `revenue_put` writes a row once by its key. After two processes died in the reading it is left out and reported as `cut_off`, so it cannot use up the operation's five attempts. A holder that lost its lease stops at its next write. If the final transaction fails, the finished reading is not repeated.
- What can hold a deletion up at most: 10 seconds of reading, plus the waits for the next tick, plus up to two slices whose process was killed.

New tests, `packages/server-admin/test/revenue/deletion.test.ts` (7): the automatic deletion with the product's own part and runner (rows complete, an ended subscription read too, a second deletion stores nothing); Stripe that fails; Stripe that hangs (ten slices, then deleted); a process that dies in the reading while another takes over (each row once, one certificate); staff's `tenants.delete`; slices that go on; the two deaths.

## Commands

| Command | Result |
| --- | --- |
| `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | exit 0 each |
| `pnpm contract:record` | nothing to record |
| `node tools/checks/findings.mjs --report --write`, `pnpm api:openapi` | exit 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (last run after every change) |
| `pnpm test packages/db packages/experiment-rules packages/experiments packages/server/test/billing packages/server/test/experiments packages/server/test/isolation packages/server-admin`, first run | exit 1: 1 failed (the 6 that is 7 now), 11,418 passed, 8 skipped |
| the same, after the repair | exit 0: 462 files, 11,419 passed, 8 skipped, 847 s |
| `pnpm test` of the fleet, revenue, lifecycle and export-delete tests, `api-keys/leak`, `tools/{billing,stripe-mock,db,accept}`, three files of `tools/kpi/test` | exit 0: 821 passed |
| `ERP_SLOW_TESTS=1 vitest run` of `lifecycle/{delete-all,stack,export-full}.slow.test.ts` | exit 0: 16 passed |
| `node autobuild/steps/tab2-checks.mjs types …` | exit 0 |

The skipped tests are the ones of main: live tests without a key, the split target, the split record layout.

## Not verified

- The full `pnpm verify`, `pnpm test:e2e`, and every KPI (KTB10 calls `deleteTenant` directly, so it measures that reading, not the slices of the runner).
- `node tools/checks/frozen.mjs --reviewed` cannot pass before the merge is committed: it looks for main's merge commits in the history of HEAD. It names eleven lines now, all of them main's. Run it after the commit.
- The real Stripe: only the stand-in was used.
- `pnpm rehearse:restore` and `rehearse:upgrade`, which delete tenants, were not run.

## For an independent reviewer

- **Money**: `src/revenue/before-delete.ts` (`goesOn`, `outOfTime`, the count of `cut`), and that no row is lost or doubled when two processes overlap. A payment that arrives after the reading and before the transaction is stored only when its webhook comes before the transaction.
- **Tenant isolation**: the update of `platform.revenue_entries` stands after the delete of the tenant's row and touches that tenant only; the reading asks Stripe only for subscriptions whose `reference_id` is the tenant.
- **Staff access**: the reading opens no tenant database, so it needs no row in the tenant's log; `experiments.report` and `forecast` under main's `staffTenantDb` with `deletion_running`.
- `cursor.revenue` holds numbers only, no id of Stripe; the reports hold a code and a count.
