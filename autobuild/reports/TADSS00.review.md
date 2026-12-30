# Review of TADSS00

One fault in the code, two gaps in the documents, two places where tests proved too little. No way was found for one tenant to read, change or learn of
another, and no cycle of locks between live paths. Nothing in the migrations needs a change. No frozen file was changed.

## Found and changed

1. **Low now, serious if met: a page of figures could be stored without the lock on its account.** This step made `storePage` lock through
   `lockAccounts`, which leaves out an id that is not in small letters. `beginRead` accepted such an id, so every page after it was
   stored with no lock and no error, beside the cleaning that archives spending by place in the table. `beginRead` now writes the id as
   the rows do. New test in `figures-store.test.ts`; it fails without the change.
2. **Medium: the runbook misled staff at night.** That a stop pauses nothing yet stood in its last sentence. It is said first now, with
   what to do: pause by hand at the platform. Also new: which environment to set, and that without it the command works on the
   local dev databases and says `done`; and that `show` does not say whether the pauses are through before a `seal`.
3. **Low: `docs/ARCHITECTURE.md`.** Added: `tenant_fn.purge_tenant` deletes in the order of table names, against our order (only a closed
   tenant; at worst PostgreSQL ends one of the two, and a deletion can be repeated); why the two orders in the platform database do
   not meet; how a new account gets its share (`openLimit`, then `budgetShareChanged` after the commit); that no job calls anything yet.
   Corrected: why the cleaning and a reading cannot block each other, because a reading does wake waiting changes.
4. **Tests.** `free-half.test.ts` did not look whether the other tenant's old figures were still there after the cleaning. New in
   `share.test.ts`: an only account that came after a closed one gets the free budget once with two calls at the same moment, and an
   account after it gets nothing.

Changed files:
`packages/server/src/advertising/sync/figures-store.ts`, `packages/server/test/advertising/sync/figures-store.test.ts`,
`packages/server/test/advertising/limits/share.test.ts`, `packages/server/test/advertising/free-half.test.ts`, `docs/ARCHITECTURE.md`,
`docs/RUNBOOK.md`, `autobuild/FABLE_OWED.md` (the ordered line), `autobuild/reports/TADSS00.review.md`.

## Judged

- **Tenant isolation.** Every statement of the folder names the tenant. An account id of another tenant reads as one that does not exist.
  The one thing a tenant learns of others is `account_in_use`, as ordered. The functions of 4115, 4117 and 4119 answer nothing of another
  tenant but two things for our own code: ids to the scheduler, and the holder of a route, which no caller passes on.
- **Locks.** Read in all of `advertising/`, migrations 4115, 4117, 4119, `platformSwitch` and `tenants.delete`. The exceptions are harmless:
  `openLimit` (limit after account) under the tenant's lock; old readings after changes, because the changes held there have ended;
  `purge_tenant`, above.
- **`notBookedMinor`.** Right. It can only show less left than before, and the guard does not use it.
- **`rescaleLimits`.** Right: under the tenant's lock, once, never more than the total, also without a rate and after a change of total.
  `closed` is final, so no old limit comes back beside it. **One thing stays open**: a new account gets the whole budget although a closed
  one spent of it this month. For managed accounts the guard counts the closed one; for connected ones Q41.1135 leaves it out, so the
  tenant's budget could be spent twice in a month, on its own account at the platform. That was so before this step whenever the total
  changed or somebody split by hand; now it also happens by itself. Line for TADSS13 below.
- **`clearFigures`.** The same days as before. The old and the new bound were compared for 3,001 days, two days to each side, with the
  session in Kiritimati and in Pago Pago: no difference. The bound comes from the UTC day of `now`, as in the report and `accountSpent`.
- **Archived months.** Two limits, neither from this step: figures that nobody booked in 25 months go to the archive and drop out of what
  is not booked (line for TADSS22c); and the archive takes the account's own figure also where its campaigns were higher.
- **`free-half.test.ts`** proves the outcome of the brief. The stop in it is written by the owner of the table, not by `pnpm ads:switch`.

## Plan changes, checked

| Point of the builder | Verdict |
|---|---|
| Every `for update` into `LISTED` | right, incomplete: an update without `for update` is not in the list |
| Many rows into `linear.test.ts` | right |
| TADSS11b | **wrong as written**: in the same transaction months and funding come after the account, and the rates lack its currency |
| TADSS13 | right; the preview of TADSS18a needs it too |
| TADSS15c, TADSS18c, TADSS33 | right |
| TADSS22c | right; the open question is answered below, and one line is missing |
| TADSS25c | right; decided below |
| TADSS26a | right |
| Missing | TADSS12b, TADSS18b, closed connected accounts in TADSS13 |

Lines to copy:

- **TADSS14, 15b, 15c, 15d, 16, 17, 18a, 18b, 19c, 19d, 22b, 22c, 23:** `Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone.`
- **TADSS13, 14, 14b, 15b, 15c, 20a, 23:** `Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in".`
- **TADSS11b:** `The commit that writes a connected account calls openLimit after the insert; after that commit budgetShareChanged(db) is called, whether or not it is the tenant's first account: it gives an only account all, once, and writes nothing else while the total is the same. Never rescaleLimits in the commit of the account: the months and the funding would be locked after it, and limitRates asked before the insert lacks its currency. If the process ends in between, the limit stays 0 until the next call. In locks.test.ts name ads_limits as "beside" for this path.`
- **TADSS12b:** `The transaction that puts a budget in force calls lockSettings, limitRates to the new currency, readFunds(tx, null) and the share port's view (a first budgetTotal does both when a budget stands in that currency) BEFORE it writes the row of ads_limits; then budgetTotal again and rescaleLimits. Else the funding and the shares are locked after the limits.`
- **TADSS13, in place of "A preview may read without the lock":** `budgetTotal locks ads_months, ads_funding and finder_shares and needs a writing transaction, so a preview takes the same locks as a claim, in the same order, and rolls back: commitUnless with a NoChange that carries the answer, as settledAccounts in accounts/routes.ts does.`
- **TADSS13:** `A connected account closed in this or the last calendar month is passed too, as closed managed ones are, when it has a figure in these months: its spending counts against the total. Else a tenant that closes one account and connects another spends its budget twice in a month. This goes beyond Q41.1135, 1: one line in docs/DECISIONS.md. If the kernel cannot take a closed connected account, report it.`
- **TADSS18a:** `previewPlan takes the locks and rolls back (TADSS13); "writes nothing" is proven by comparing the tables, the frozen rates of ads_months among them.`
- **TADSS15c, line 47:** `The order is ads_settings, ads_months, ads_funding, finder_shares, ads_limits, ads_accounts, ads_changes, ads_objects (docs/ARCHITECTURE.md, "One order of locks").`
- **TADSS18b:** `ads_plans is locked last, after ads_changes and ads_objects (docs/ARCHITECTURE.md; clearOld does so too): read the plan without a lock under lockSettings, write changes and objects, then lock and write the plan. savePlan takes lockSettings first as well.`
- **TADSS18c, line 36:** `locks.test.ts compares every path with the order. Add the paths that have no case yet, and read those that lock through a port.`
- **TADSS22c:** `What is booked for a day is the higher of its campaigns together and the account's own figure: one rule, used by notBookedMinor (limits/funds.ts) and bookDays; make it one function or one SQL text. notBookedMinor counts no correction of a booked day: that is wanted, so bookDays books corrections in the same run that read them.`
- **TADSS22c:** `clearOld deletes figures after 25 months, booked or not. A managed account whose booked_through is more than 24 months back raises an alarm, because its unbooked days are about to go.`
- **TADSS25c:** `DaysNotKeptError becomes an error of the input with the code DAYS_NOT_KEPT and its firstKept, a day and no text. feeMinor, feePercent and termsVersion of budget.get are null while no fee is known, never 0.`
- **TADSS25c:** `Owns also packages/api-contract/src/schemas/advertising.ts and report/report.ts: (a) ceilingMinor becomes ceiling: { amountMinor (0 or more), currency }, in the budget's currency, without a budget in the ceiling's own; (b) results gets customersKnown: boolean, true when gives of outcomesOf holds customers; (c) a row gets known: boolean, false when no figure was read for it (Line.read), and is then shown without an amount. Before any screen uses them.`
- **TADSS26a:** `Owns also packages/api-contract-admin/src/advertising/schemas.ts: limits.setCeiling takes { tenantId, ceiling: { amountMinor, currency } | null }; null gives back the ceiling every tenant has.`
- **TADSS19c:** `When the pause job is in place, remove the paragraph "Today a stop alone pauses nothing" from docs/RUNBOOK.md, "Stop, seal or start advertising", and "(see above: not yet)" in its table; if the pauses also need TADSS23, that step does it.`
- **TADSS33, lines 15 and 32:** `The section "Advertising: the server core (track TADS)" and the runbook entry "Stop, seal or start advertising" exist: add to them. For TADM: after registerManagedAccount, openLimit in a commit under lockSettings, then budgetShareChanged.`

## Run on the final code, in lane 3

- `pnpm test packages/server/test/advertising`: 24 files, 629 passed, exit 0. `node autobuild/steps/phases.mjs`: typecheck, lint, check exit 0.
- `tads-checks.mjs` `tests` (as in the brief), `free`, `contract`, `clean`, `attacks` (51 of 182 run), `scope`, `attacks --step TADSS00`: exit 0.
- Before a last change of layout only (one import in a test, line breaks in a document): `packages/server/test/isolation`, the three files of
  `packages/db/test` on `ads_due`, routes and platform state, `ads-platform-switch.test.ts` and `export-delete`: 2,872 passed;
  `pnpm kpi:k2 --gate`: 100%.
- Not run: all of `pnpm test packages/db packages/jobs`, where nothing changed; by order `pnpm kpi:k1`, the full `pnpm verify` and `save`.
- Not checked again: the merge notes (the other branches were not looked at) and the times measured with 500,000 rows.

## Orchestrator

The code of the step is the code this review left. In the main checkout, on databases made anew: `pnpm kpi:k1 --gate` exit 0, 0 leaks in 2,620 cases; the full verify exit 0, 1,016 s, 60,578 tests. The lines under "Plan changes, checked" are written into the briefs.
