# Review of TAB2S09, and the isolation and permission review of track TAB2 (Review F)

Model: fable

I did not see the work. First the product code alone, as it is now: migrations 4310, 4311 and 4312; `tenant-measure.ts`, `totals.ts`, `tenant-report.ts`, `tenant-baseline.ts`, `figures.ts`, `tenant-tick.ts` with its steps, `measure.ts`, `stored-figures.ts`, `staff-read.ts` and the guards of `tenant-store.ts` in packages/server/src/experiments; `figures.ts`, `report.ts`, `baseline.ts`, `totals.ts` and `staff-read.ts` in packages/server-admin/src/experiments; the two procedures; `billing/revenue.ts`, `revenue/before-delete.ts`, `procedures/delete.ts`; the job runner (`packages/jobs/src/run.ts`) for what `ctx.commit` does. Then the tests of this step, each to answer a question, and the rights as the local database holds them (`pg_class.relacl`, `pg_proc.proacl` and `proconfig`, `pg_policy`).

**No attack reaches another tenant, and no finding is high.** One gap between a case and what it claims was closed with a case. No product code changed.

## Problems found and what I changed

| # | Seriousness | Problem | Change |
| --- | --- | --- | --- |
| 1 | low | Finding F4 of the builder ("a new line of a known invoice, sent under another subscription, goes to the company of that subscription, and a later refund takes the company of the invoice's first line") was read in the SQL and never run. The case that stands for it sends the **same** line again, and its title says the invoice "becomes nobody else's", which a new line does not keep. The brief asks for what is trusted to be written down with a case. | New case in `packages/server/test/isolation/experiment-figures.test.ts`: `TAB2 attack 4: a new line of B's invoice under A's subscription is a row of A: B's line stays B's, and a refund follows the first line`. It stores a line that sorts after B's own line and one that sorts before it, and shows: both are rows of A; no row of B changes (`untouched`); a refund of the invoice is B's while B's line is the first, and A's once the forged line is the first; every answer is two counts. It passes, so the builder's reading of 4312 is right as written. The behaviour stays accepted (line in `docs/DECISIONS.md`, row CF-7 (TAB2S09) in `docs/THREAT_MODEL.md`): it needs SQL as `erp_client` and the Stripe invoice id of another company, and whoever has both can store a forged refund for that company directly. |

Nothing else was changed. `autobuild/kpi.json` was written by `pnpm kpi:k1 --gate` (2628 cases instead of 2627), and `docs/KPI_LOG.md` has one row more for that reading.

## The frozen contract file

`packages/db/test/contract/platform-api.test.ts` was not changed by this step (TAB2S02a added `revenue_put` to its list `FUNCTIONS`; record line of 23 December 2026 in `docs/DECISIONS.md`, and the merge line after it; `pnpm check:frozen` passes inside `--only check`). **Adding `revenue_put` to the list is right.** The list is the inventory of what `erp_client` may execute in `platform_api`, and the Stripe webhook that stores what a company paid runs in the client process. In the database the grants are exactly that: `revenue_put` for `erp_client` and `erp_admin`, `revenue_of` and `revenue_workspaces_of` for `erp_admin` alone, nothing for `public`; the two readers are rightly not in the list. The function takes no tenant, user or signup id from its caller (an eleventh key refuses the batch), answers two counts, and is `security definer` with `search_path = pg_catalog, platform, pg_temp`. This review changed no frozen file.

## TAB2S09 (this step): right, one case added

- The repair F1 (`withOwnCommits` in `tenant-tick.ts`) is right. `ctx.commit` records the event done inside the first change (`recordEventDone` in `run.ts`), and `decide` skips a run whose event is done, so a continuation or a retry of an event-started run was skipped. With `commitChange(ctx.db, …)` the runner records the event when the run ends without `again`. The handle is the job's own `ctx.db`, so a run stays in its tenant; the event's payload is never read. Other jobs of the server commit the same way.
- The existing cases the step touched lost nothing: `TAB1 attack 8` counts four tables instead of three because 4311 added one, and plants a row so that the fourth is attacked like the others; the helpers of `experiments.test.ts` and `permissions.test.ts` moved to shared files word for word. `placesOf` now passes over a table that is gone when it looks (42P01): the tables a case names are still asserted to have been looked at, and "tables nobody could read" is still empty.
- The cases are honest: each plants what it then looks for (attack 7 first proves the mark and the figure are in A's rows), compares fingerprints of the tenants, and reads errors with all their fields. The staff cases use the real procedures and the real record; only the failure of a half is injected.
- Done when: `tab2-checks.mjs attacks 1 9 …` passes; `passed 35` on the two files passes (27 and 8); `pnpm kpi:k1 --gate` exit 0, `K1: 0 leaks (2628 cases, 0 failed; tenant tables covered 100 of 100; tenant procedures covered 225 of 225; tenant jobs covered 50 of 50)`; `pnpm kpi:k2 --gate` exit 0, `K2: 100% (13003 of 13003 matrix cases pass, 0 fail)`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 each, after my change. I did not run the full `pnpm verify` (the track's rule for reviewers; TAB2S11's run covers the new case).
- The findings F1 to F5 are rated rightly as low; `docs/security/findings.json` needs no entry.

## TAB2S02a (the functions and rights of 4312): right, nothing changed

- Rights and `search_path`: as above. Every table and type in the three functions is written with its schema; functions and operators resolve in `pg_catalog`, which stands first. Temporary objects of the caller are never reached (attack 5 proves it for tables, types and functions).
- What it reveals: `added` and `unknown`, and `INVALID_BATCH`. `unknown` tells whether a subscription id is a company's (F3, accepted). No statement after the checks can fail on a constraint of the table: each constraint is checked before, and the insert is `on conflict do nothing`. `auth.subscription.reference_id` is a `uuid` and `stripe_subscription_id` is unique, so the lookup cannot fail on a cast or find two companies.
- Locks against `deleteTenant`: no deadlock that I can construct. `revenue_put` waits only for a tenant's row (`for key share`); the deletion waits only for that row and reads or updates nothing a waiting `revenue_put` holds (its uncommitted rows are invisible and unlocked for the deletion's update). A second `key share` on a row the call already holds does not queue behind a waiting deletion. The order holds in both directions: a row written before the deletion is seen by its update (a new statement in read committed), and a call that comes later finds no tenant. Attack 6 runs it with 8 companies in a loop.
- Residual, low, not changed: a client-role process that keeps a transaction open after `revenue_put` holds a key-share lock on a tenant's row and delays that tenant's deletion. Same trust as the rest of CF-7.

## TAB2S02b (4310, 4311): right, nothing changed

`tenant.experiment_totals` starts its key with `tenant_id`, has row security enabled and forced with the one policy of `tenant_fn.protect` for every command, and both app roles hold the four verbs. `platform.experiment_totals` gives `erp_client` nothing. `tenant_fn.purge_tenant` walks every tenant table, so a deleted tenant's totals go. A `source` of a platform test may be a tenant's id and stays after that tenant is deleted: this is the migration's own decision (a sum whose figures must not change), the staff answer tells only how many sources there are, and I leave it as it is.

## TAB2S03b (results of units in a tenant): right, nothing changed

Every statement of `tenant-measure.ts` begins with `tenant_id = $1` of the handle, in the joins and sub-selects too. A test id of another tenant finds no row and nothing due, and no kind is asked. The write is one transaction (totals and units together) under a lock on the test's row and on the units by primary key, so a process killed at any line leaves both or neither. A commit of another tenant handed in beside the handle writes nothing: row security hides the test in that transaction.

## TAB2S04b (`putTenantTotals`): right, nothing changed

The actor is checked before anything is read; a person of the tenant is refused. The test is found by tenant and id under `for share`; the advisory lock names tenant, test and source; delete and insert name the tenant. The audit holds source, seq and a count, never a figure; a refusal holds paths and codes. `putPlatformTotals` reaches only `platform.experiment_totals`, by test id and source as text: a tenant's id as source is a text like any other.

## TAB2S04c (the tenant's verdict and report): right, nothing changed

`FIGURES` reads test, totals, units and events in one statement, each sub-select with the tenant of the handle. The verdict is one change whose audit and event hold codes only. A figure the rules refuse is reported by kind and path, not by value.

## TAB2S07b (the tenant's tick): right after F1, nothing changed

- Between two tenants in one process: `toldOn` and `failedAt` are keyed by tenant and test; the throttle of reports is keyed by kind and code and only delays a report. Nothing else is kept.
- Reports of the tick name a kind and a code; the frames of a kind's error are kept, its message is not (attack 7 plants a mark in message, code, detail and stack). One report outside `figures.ts` names a tenant's test by id (`goal_key` in `measure.ts`), as TAB1's index report does; an id is no figure, unit or name, and the staff index holds it already. Not changed.
- No line connects TAB3's watch yet; the place is marked in `judge`.
- For later steps, low: a commit made through `withOwnCommits` that is under way when the run is cut off after 20 seconds still lands (`ctx.commit` would refuse it up to its last step and wait for it). Every change of this job is safe to make again and holds its rows, so nothing is counted twice. A change TAB3 adds here must have the same property.

## TAB2S08 (staff read the figures): right, nothing changed

Both procedures are `adminProcedure('experiments.read')`. For a tenant's test the handler checks the ids, then that the tenant exists, then awaits `noteStaffRead` (the tenant's change, then the staff audit), and only then reads: a half that fails answers 500 without a figure, also for ten reads at once, and twenty reads at once leave one record per member and half (advisory lock, then a statement of its own). The answer tells the totals summed over sources and how many sources, never which. A test asked for in the wrong home is `NOT_FOUND`; a session of the client app or a support session inside the tenant reaches neither procedure.

## TAB2S10c (what it repaired): nothing to review for isolation

Its two commits changed `tools/kpi/experiments-child.ts`, `tools/kpi/experiments.mjs` and their test only: the measuring harness, no product code, no table and no right.

## What I did not do

- No full `pnpm verify`.
- The deadlock question is answered by reading the two transactions and by the builder's loop of 8 companies, not by a search over interleavings.
- F2 (a platform test whose units are companies) was not run by the builder or by me: no kind has such units yet. It stays for the step that builds the first one.

Rule 7: the step copied no file; `THIRD_PARTY.md` needs no row.
