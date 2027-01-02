Approved

Independent review of `d250216231` (merge of main 44b7b2e62 into e892db477) and `750d11c39c` (repairs). By reading, scripts and the checks without a database. **No test ran**, so the new and changed cases are still unproven; the first run with databases decides on them.

## Findings

No MUST and no SHOULD in the merge or its repairs.

Small, corrected here:

1. `packages/server-admin/test/tenant-access/logged.test.ts:641`: the case that proves the guard reports an unlisted opener did not try the three names the repair added, so dropping one from `OPENER` again would have been noticed for `hasFunds` and `settleFundsForDeletion` only by a stale entry, and for `forgetPersonal` not at all. Three calls added.
2. `docs/ARCHITECTURE.md:9744` said that whatever goes wrong with the money, the deletion waits an hour. One sentence added: a database this process does not reach is no such wait.

Open, not of this merge:

3. (main's own, low) `apps/admin/server/worker.ts` never calls `startFundsPort`. Sequence: the lifecycle tick in the staff worker settles the money of a deletion, Stripe refuses the refund, `fundsAlarm` has no listener (`advertising/funds/alarm.ts:42`) and only logs, so there is no row in `platform.ads_alarms` and no `ads_funds_alarm`. Staff hear of it after 14 days by `deletion_advertising`. Repair: call it at the start of that worker; for chain C or T12HS09b, as the report says.
4. (note) No case covers a database that turns off between `hasFunds` and a later statement of `settleFundsForDeletion`. By reading it is right: `isFailure` takes Stripe's errors and `NotChargeable` only, so the error reaches `settleFunds`, which throws it on; when Stripe fails in another lane first, the next read of the tenant throws it.
5. (note) The six procedures of `advertisingFunds` open the tenant with the role of the process (`erp_admin`). In a database in state B they fail. They need their step before any database changes its state; the report says so.

## What was checked

**1. Nothing lost.**
- Of the 39 files both sides changed, a script compared every added and removed line with both parents: only the six conflicted code and test files differ, each explained by its resolution. `docs/DECISIONS.md`: no line of either side missing, none doubled, no conflict marker in the tree.
- Files that only one side changed are as on that side, except `open-funds.ts` (repair) and `own-tenants.ts`.
- `git diff --no-renames --stat origin/main -- autobuild/archive` is empty. Plan, state, SPEC, PLAN_REVIEW and steps are as at e892db477 (the uncommitted edits in `autobuild/steps/` are the other agent's).
- `own-tenants.ts` is rightly gone: it filtered a query over active tenants that `templates.versions` and `upgrades.candidates` no longer make (T12HS06), and nothing names it but the documents. Both of main's cases in `upgrades.test.ts` stay. The number of cases in the five conflicted test files is main's; of the expectations only `narrowed + 2` went, with the query it counted.

**2. The repairs.**
- *Deletion on a host that does not reach the database.* `check` or `objects` calls `mayHaveFunds`, which throws `TenantReachOffError`; `runSlice` (`lifecycle/tick.ts:419`) sets the lease to null and takes the attempt back, leaves `not_before`, cursor and progress alone and answers `unreached`. The next claim leaves the database out (`tick.ts:241`), so with no host that reaches it nothing is handed on for ever: at most until the kept reach (60 s) is forgotten. The operation holds up no other database.
- *No removal while money is open.* In `objects` the look at the money comes before the mark. If the database turns off after the mark, the next host skips that look, but `endWritesUnless` asks `fundsUnsettled` in the closing transaction, finds the tenant open and undoes the closing.
- *4580.* State A: `staff_role()` is `erp_admin`, which lacks both rights since 4105, and `erp_ops` was made equal in the transaction of 4105, so nothing changes. State B: 4105's `grant` to `erp_admin` is moved to `erp_ops` by `followInStateB`, the default privileges leave `erp_ops` update and delete, 4580 takes them and `writeList` takes them from the record. It sorts after 4105 and 4107 to 4109, on a new database and on one migrated earlier. Only a revoke. The tick only inserts into and reads `ads_funds`; the purge runs as the owner. The number is spare in part 45 (`docs/design/part-45.md:155`) and used on no branch known here.
- *Request id.* The first call and each repeat send the page's id, a call without one sends none, and `staffTask` is never kept for the next call.
- *Guard.* Replayed as a script: 62 entries, none unlisted, none stale. A search of what the staff packages import from `@erp/server`, `config`, `records` and `jobs` found no further function that opens a tenant by its id.

**3. Tenant isolation.**
- 4105 and 4700: five tables, each with `tenant_id` first in its key and `tenant_fn.protect`. 4107 to 4109 change columns and a check only. None names `erp_ops` or asks `current_user`.
- Only 4105 takes a right by name; in state A `erp_ops` follows `erp_admin` in the same transaction.
- Restore manifest: the four money tables `keep`, `personal_users` `restore` and left out of the export.
- New openings, searched in main's whole diff: three places in `procedures/advertising/funds.ts` (six procedures), `deletion.ts` (two), `sync.ts`, `alarmed.ts`, `personal/forget.ts`. The report's list is complete. Main's new jobs run on the queues `automation` and `bulk` as the client, none on `staff`; its new alert rules read the platform only.

**4. Counts.** Fleet 17, reach 3, lifecycle 11, together 31. Five have a claim per database (`signin_rule_unmet`, two of the reach, `partitions_short`, `default_rows`). So 16 and one per database in the fleet test, and 26 in the tick limited to tenants. The fleet tick has 8 parts. No expectation was loosened.

## Commands, after the corrections

`pnpm typecheck` 0; `pnpm lint` 0 (64 warnings, as before). Every script of `tools/checks/index.json` except `deploy-build` (makes a database) and `selftest` exit 0 before the corrections; `markers`, `db-access`, `ops-role`, `frozen`, `migrations` and `claude-md` again after them.
