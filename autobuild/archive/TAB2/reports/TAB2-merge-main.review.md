Model: fable

# TAB2 merge of main (dcf8366bc), commit c043bd9f1: independent review

Reviewer did not see the work. Parents: 52f11cdcf (TAB2), dcf8366bc (main); merge base 3f1acce9c.
Subjects: money figures, tenant isolation, staff access; what the merge changed and how the two
sides act together. The code was judged before the builder's report was opened. Reviewed 24
December 2026, 22:05 to 22:32 UTC.

## Verdict

Changes needed: one medium finding (1). Four low findings.

The medium one is not in the lines the merge wrote. It is in how this track's baseline of revenue
acts with main's automatic deletion, which this branch did not have before the merge.

The last reading of the paid invoices in the lifecycle tick (question 1) is sound. No kill point,
overlap, lost lease or late answer I tried doubles a row, stores a row under a deleted company,
stops a deletion or runs without an end. Tenant isolation, staff access, the grants and the
contract record: no finding.

## Findings

1. **Medium. The baseline of revenue loses everybody who never paid, once main's automatic
   deletion has run.** `packages/server-admin/src/experiments/baseline.ts:33-38` (`SIGNED_UP`),
   `:41-51` (`signupsPerDay`), `:54-77` (`revenueSample`);
   `packages/server-admin/src/lifecycle/delete.ts:203`; `packages/server-admin/src/lifecycle/auto.ts:31`.
   - The sample is "who signed up in the last 180 days": the rows of `platform.signups`, plus,
     for a deleted company, what its `revenue_entries` remember. A deleted company that never paid
     has neither: `deleteTenant` deletes its signup and it has no entry.
   - Before the merge only staff deleted a company, so this was rare (the builder's report
     TAB2S06b names it: "the share that pays reads a little too high"). Main now deletes every
     closed company 30 days after it closed (`autoDeletions`), and a trial without a card that
     ends unpaid is closed by `billing_advance` (migration `0644`, lines 86 to 91). So every
     unpaid trial leaves the sample about two months after its signup. Of a window of 180 days
     most of the people who paid nothing are then gone, and all who paid are still there.
   - Shown by a real test (deleted again): ten people signed up, one paid 3000, goal
     `revenue_30d`. Before the deletions `baselineOf` answers `n` 10, `mean` 300, `hitShare` 0.1,
     `unitsPerDay` 0.0836. After `deleteTenant` of the ten companies it answers `n` 1, `mean`
     3000, `spread` 0, `hitShare` 1, `unitsPerDay` 0.00836. With a `fallback` the same.
   - What goes wrong: `experiments.forecast` and the forecast a start stores (`startForecast`,
     `store.ts`) work the days out from these figures. A kind that takes the baseline of its
     revenue goal from them, as `baseline.test.ts` does ("the goal made from them"), carries the
     error into the verdict: its band is `tolerance × baseline`
     (`packages/experiment-rules/src/verdict.ts:71`). No kind of the product has a revenue goal
     yet, so no stored figure is wrong today.
   - Repair: the transaction of `deleteTenant` keeps what the baseline needs before it deletes
     the signups: for each signup of the tenant with a user, `user_id` and `created_at`, in a
     small platform table without the tenant's id (the same two values `revenue_entries` keeps
     for a company that paid), cleared after 180 days by the daily reading. `SIGNED_UP` and
     `revenue_workspaces_of` read it as a third source. Test: the case above must answer `n` 10
     and `mean` 300 after the deletions. If no id of a person may stay, a count per UTC day is
     enough for `signupsPerDay` and for the zeros of the sample.

2. **Low. A company as a unit counts 0 once it is deleted (rules M13 and M15 with main's
   automatic deletion).** `packages/server/src/billing/revenue-window.ts:106-108`;
   `packages/server-admin/src/lifecycle/delete.ts:238-241`.
   - A unit that is a company finds its rows by `tenant_id`. The deletion empties `tenant_id`
     (the track's own test holds `revenue_of([], [tenant])` to be empty afterwards).
   - Case: a test with companies as units and the goal `revenue_60d` with a trial of 14 days
     reads a unit on day 74. A company that paid a month and closed on day 30 is deleted on day
     60. On day 74 its revenue and `paid` read 0. Before the merge this needed staff to delete
     the company by hand.
   - No kind uses companies as units with a revenue goal yet. Repair, to be decided as a rule
     (M13): either the phase `platform` settles the due and open units of the company before its
     rows lose the id, or the rule says that a deleted company counts 0 and kinds with company
     units are told so.

3. **Low. A reading that did not finish leaves nothing that names the deletion.**
   `packages/server-admin/src/revenue/before-delete.ts:31-40`, `:140`, `:184-187`;
   `packages/jobs/src/report.ts:16`.
   - The only trace is an error report without an id, one per code and process in 10 minutes.
     The cursor holds `{ spentMs, cut, done: true }` for a finished and an unfinished reading
     alike; the operation's result, the staff audit row and the certificate say nothing of it.
   - Case: Stripe is away for ten minutes while the tick deletes due companies one after the
     other (main makes up to 500 due an hour). Each reading fails, each deletion goes on, one
     report is sent. Nobody can tell afterwards which deletions went without their reading.
   - What is lost is small: only an invoice that neither the webhook nor the daily reading
     stored. Repair: keep the outcome in the cursor (`complete`, else the code and the
     subscriptions left; codes and numbers only) and write it into the operation's `result` and
     the detail of the `lifecycle.delete` staff audit row.

4. **Low. The reading measures its time with the wall clock.**
   `packages/server-admin/src/revenue/before-delete.ts:59-65`.
   - Case (real test, deleted again): the clock steps an hour ahead during a slice that has the
     whole 10 seconds. The reading ends after 23 ms as `out_of_time`, is not tried again, three
     invoices stay unstored, one report. In short slices (4 s each) the next slice goes on and
     stores them.
   - A step back does no harm: the timer of the race ends the reading on time and sets
     `outOfTime`, so no further call begins.
   - Repair: `performance.now()` for `end` and `left()`, as the tick does. The same line stood
     before the merge.

5. **Low, note, not from this merge.** `lookInto` (`packages/server-admin/src/procedures/experiments.ts:129-135`)
   writes the record of the look (`noteStaffRead`) after `staffTenantDb` looked for a running
   deletion the second time. A deletion claimed in between may keep the log's tail before that
   row commits. `experiments.report` and `forecast` share this with `list`, `get` and `events`,
   which main has already.

## Question 1: the last reading in phase `platform`

Read: `lifecycle/delete.ts` (all), `revenue/before-delete.ts`, `lifecycle/tick.ts`,
`lifecycle/operations.ts`, `auth/tenant-data.ts`, `revenue/stored.ts`,
`packages/server/src/billing/revenue.ts`, migration `4312`.

- **No row twice, none under a deleted company.** A row has the key (source, source id, line)
  and is written once. `revenue_put` locks the tenant's row before it writes the id; the
  deletion empties `tenant_id` after it deleted that row, in the same transaction. A write that
  is still under way when a slice ended (the race leaves `readAll` running) either commits
  before the deletion and is emptied, or finds no company and stores nothing.
- **Kill points, by real tests on the product's runner** (probe file, deleted again):
  - Two processes hang in the reading, each until its lease ended; the third leaves the reading
    out. Cursor after the first `{ spentMs: 0, cut: 1 }`, after the second `cut: 2`, attempts 2.
    The third tick ends `done`: one certificate, nothing left under the id, one report `cut_off`.
    The two late processes end `lease_lost` and store nothing. The invoice is not stored,
    although Stripe answered again by the third tick: that is the design, and it is documented.
  - The transaction after a finished reading fails once (Stripe refuses the second cancel): the
    slice ends `retry`, the cursor holds `done: true`, the row is there with the company's id.
    The next tick asks Stripe for no invoice, deletes, and the row stays without the id.
  - The builder's own cases (a process that dies while another takes over, Stripe that fails,
    Stripe that hangs, slices that go on) pass.
- **An end.** Every finished slice adds at least 1 s to `spentMs`, so at most ten; between two
  finished slices at most two cut ones. Only `save` can throw, and it throws only a lost lease
  or a database error, which the tick's own attempts count.
- **Limits of the tick.** A slice of the reading has `min(10 s − spent, ctx.left() − 1.5 s)`,
  and `ctx.left()` already leaves the parts their 5 s. The lease is renewed before and after and
  lasts 60 s. The request of `tenants.delete` (8 s) is bounded the same way. The transaction
  begins only with the reserve left, as on main.
- **Nothing it needs goes earlier.** `auth.subscription`, `platform.signups` and
  `platform.tenants` are removed only in the transaction of `deleteTenant`. `check` cancels at
  Stripe only; `retain`, `objects` and `purge` touch the tenant's database and the stores.
- **Every path.** The product deletes a tenant only through `deleteTenant`; the runner is its
  only caller in `src` and reads before it. Tools that call `deleteTenant` read inside it.
  `cancelSubscriptions: false` (local test tenants) reads nothing, as said.
- **No Stripe customer or subscription.** One query, no call to Stripe, `complete`.
- `cancelTenantSubscriptions` now makes a client even when there is nothing to cancel.
  `createStripeClient` never throws in production, so nothing follows.

## Question 2: after a deletion

- `revenue_entries` keeps source id, line, `user_id`, `signed_up_at`, amounts and times;
  `tenant_id` is null (tests `leftOf`, `rowsOf`; main's leftover scan in `stack.slow.test.ts`
  looks at every platform table with a `tenant_id` and passes).
- The certificate holds the name, the subdomain, dates, rows per tenant table, files, retained
  files and the Stripe ids. It says nothing of platform rows, so nothing untrue.
  `tenant.experiment_totals` is counted by `purge_order`. The runbook says that the rows stay
  without the company's id and that an unfinished reading is lost.
- `user_id` of a deleted account stays on the rows for up to 400 days after the payment (M15).
  No document of main says it is gone.

## Question 3: staff access, tables and ticks

- `experiments.report` and `experiments.forecast` open a tenant only through `lookInto`: the
  tenant exists, `staffTenantDb` (the look for a running deletion, the log row, the second
  look), then the record of the look. Both only read (`db.read`). Main's cases "while the
  deletion of the tenant runs" run over `CASES`, which holds both: refused, unlogged, unopened.
  Both are in `READ_ONLY_PROCEDURES`, need `experiments.read`, and `support` holds it.
- The reading before a deletion opens no tenant database: Stripe, `auth.subscription` and
  `platform.revenue_entries` only.
- `tenant.experiment_totals`: `keep` in `TENANT_TABLES` like the other three tables of tests; a
  row factory in `tenant-rows.ts`; purged and counted by the catalog; in the export.
  `platform.revenue_entries` is `keep` in `restore/outside.ts`. `platform.experiment_totals` has
  no tenant column.
- This track's steps of the staff tick (`due-units`, `verdicts`, `revenue`) read and write
  platform tables only. Main changed nothing in `packages/server/src/{billing,experiments}`,
  `server-admin/src/{experiments,revenue}` or `packages/jobs` that these depend on, beyond
  `again.loop`.

## Question 4: roles, functions, the contract

- Asked of the migrated databases (`erp_test_platform`, `erp_test`): `erp_finder_import` and
  `erp_dispatch` hold nothing on `platform.revenue_entries`, on either `experiment_totals`, and
  may run none of `revenue_put`, `revenue_of`, `revenue_workspaces_of`. `erp_client` runs
  `revenue_put` only. `erp_admin` has `SELECT` and `UPDATE (tenant_id, user_id)` on
  `revenue_entries`. All three functions are `security definer`, owned by `erp_migrator`, with
  `search_path = pg_catalog, platform, pg_temp`. That is what `docs/contracts/tenancy.md` §1.4,
  §1.5, §1.7, §1.10 and §3 say. `finder-import-role.test.ts` and `registry/grants.test.ts` pass.
- The four rows of the functions of tests in §3 match the functions as they are (arguments and
  results read from the catalog). This track's migrations 4310 to 4313 replace none of them.
- The record line: right. `tenancy.md` is main's file (3c8c2417…), recorded by main. The hash
  fa8a2356… stands on main as a change record with its review. This branch's merge line for the
  same hash named 371461f1… as a parent, which is the parent of TS9B's merge line already; both
  lines together fail the check. `node tools/checks/frozen.mjs --reviewed` passes on the commit.

## Question 5: tests the merge changed

- `tenant-tables.test.ts`: 65 keep, 63 without the two feed tables, five transient, three guard.
  Main had 64 and 62; this track adds `experiment_totals`. Exact numbers, counted from the
  catalog; passes.
- `fleet/alert-rules.test.ts`: 7 units (five of T11D, the canary, the missing figures).
  `lifecycle/alert-rules.test.ts`: 12 (those 7 and five of T11F). Both follow from `FLEET_RULES`
  and `LIFECYCLE_RULES`; exact.
- `fleet/text.test.ts`, `client-functions.test.ts`, `logged.test.ts`: the lists of both sides,
  still exact and sorted where they were.
- `revenue/deletion.test.ts` is new; its assertions are exact counts and rows.
  `export-delete.test.ts` and `before-delete.test.ts` are this track's, unchanged by the merge.
- Nothing loosened.

## The builder's report (read afterwards)

It agrees with the code on the place of the reading, the slices, the kill points, the record
line and the import order. It does not name findings 1 and 2. `frozen --reviewed`, which it
could not run before the commit, exits 0 now. It says itself that the full `pnpm verify` did not
run.

## Commands (from the repository root; `pg_ctlcluster 16 main start` first)

| Command | Exit |
| --- | --- |
| `pnpm vitest run packages/server-admin/test/revenue/{deletion,before-delete}.test.ts` (19 tests) | 0 |
| `pnpm vitest run` of 22 files: `server-admin/test/lifecycle/{delete,procedures,auto,alert-rules,tick}.test.ts`, `export-delete/*`, `tenant-access/logged`, `experiments/{permissions,figures-permissions}`, `fleet/{alert-rules,text}`, `restore/outside`, `gate/gate`, `db/test/{tenant-tables,revenue-entries,experiment-totals}`, `db/test/platform/finder-import-role`, `db/test/registry/grants`, `server/test/isolation/client-functions`, `api-contract-admin/test/contract` (411 tests) | 0 |
| `ERP_SLOW_TESTS=1 pnpm vitest run packages/server-admin/test/lifecycle/{stack,delete-all}.slow.test.ts` (15 tests) | 0 |
| `pnpm vitest run packages/server-admin/test/revenue` (51 tests) | 0 |
| `pnpm vitest run packages/server-admin/test/experiments` (498 tests) | 0 |
| `pnpm vitest run packages/server/test/billing/revenue-{webhook,window,amounts}.test.ts packages/server/test/experiments/goals-revenue.test.ts` (150 tests) | 0 |
| probe `test/revenue/zz-review-probe.test.ts`: two deaths, a failed transaction, a payment in between (3 tests; first run exit 1 for a fault of the probe itself) | 0 |
| the same file with the two clock cases (2 tests) | 0 |
| probe `test/experiments/zz-review-baseline-probe.test.ts` (finding 1; 1 test) | 0 |
| `node tools/checks/frozen.mjs --reviewed` | 0 |
| `node tools/verify.mjs --only check` (40 checks and their selftest) | 0 |
| `node tools/verify.mjs --only typecheck` (0.3 s: answered from the cache) | 0 |
| `psql` as `postgres`: the rights of every `erp_*` role on the tables and functions of 4310 to 4313 | 0 |

One run of four folders at once ended without a result: the container restarted. The folders
were then run one after the other (rows 4 to 6). The probe files are deleted; the working tree
holds this report only.

## Not looked at

- The full `pnpm verify`, `pnpm lint`, `pnpm test:e2e`, the KPIs, the real Stripe, a hosted
  database, `pnpm rehearse:restore` and `rehearse:upgrade`.
- What was reviewed before the merge: the arithmetic of M1 to M13, the webhook, the daily
  reading and the command for the past, the figures and the verdict, `revenue_put` beyond its
  locks and its owner.
- Main's own deletion beyond where the reading meets it: the long timeouts of the cancelling,
  two holders in `deleteTenant`, the retained files, the notices.
- The tenant's hourly job while a deletion purges its tables: the job runner is main's, and
  this track adds one step to a job that was there.
- `apps/*`, `tools/*` other than `tools/checks/frozen.mjs`, `autobuild/kpi.json`,
  `pnpm-lock.yaml`, and the documents beyond the passages named above.
- How large the error of finding 1 is on real numbers: there are none yet.
