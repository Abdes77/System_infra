Approved

T12H: independent review of the merge of main e7da8fba17 (`e944db08f0`), the cherry-pick `c858beddca` and the report. Everything below is by reading; no test ran, as the brief asks. No finding holds the merge. The proposal for the report's point 2 is **not** enough as written: see finding 1 before it goes into T12HS09b.

## Findings, by weight

### 1. Point 2 of the report: the description is too narrow, and the proposal closes only the rarer door (for T12HS09b)

Right in the report: `enter('objects')` saves the phase (`lifecycle/delete.ts:1427`) before `beginRemoval` looks at the database (`:998`, `:999`); on `off` the tick keeps `running` and clears the lease (`lifecycle/tick.ts:419-431`); `BEGUN` (`procedures/reopen.ts:39-42`) then refuses the opening, and `cancelOperation` refuses too.

What it leaves out:

- **The same row arises without any error, and that is the likelier way.** (a) The slice ends for want of time right after `enter('objects')`: `if (!room()) return { more: true }` at the head of the loop leaves `running`, `objects`, no lease, no mark. (b) The process dies there: the same with a lease that ends. Then the database turns `off`. `claimOperation` passes the row by (`tick.ts`, `unreachedOf`), so no slice runs, no `TenantReachOffError` is ever thrown, and a repair that hangs on that error never acts. The window is the time between two ticks, not the milliseconds inside one slice.
- **"On main alone this ended after five attempts" holds for an automatic deletion only.** One of staff does not ask its database before the line on main (`askPosted` answers null, there is no `stillReached`): it sets the mark, fails at the closing, and the workspace can never be opened. This track is better there.
- After the mark: `off` between the commit of the mark and `closeTenantUnless` keeps the mark though nothing was removed. That refuses too much, never too little. Leaving it is right.

**Is "back to `queued` before the mark, nothing after it" safe?**

| Question | Answer |
|---|---|
| Can it start twice? | No, if the put-back is the fenced statement (`id`, `lease_until`, `state = 'running'`). The claim is one statement with `for update skip locked` and the repeated condition; `tenant_operations_open_idx` allows one open deletion. |
| Can it lose the lease fence? | No, with `fenced`. A holder that slept past its lease matches no row. An `update ... where id` alone would take the row from the new holder. |
| Can a cancelled deletion go on? | No. `reopen` and `cancel` set `cancelled`; the fence asks for `running`, the claim for `queued` or `running`. |

But `queued` is another state for five other readers, and "as `wait` does" brings two faults:

- **`not_before` must stay as it is.** `wait` writes the time of the process. In `objects` an automatic deletion asks `row.not_before <= t` on the database's clock (`mayDelete`); if the process's clock runs ahead, the look says `not_due`, and `refusedIn` waits only for one that waits for refunds: the deletion ends `cancelled` `not_due`, and the customer gets a new notice and 7 more days.
- **An export can begin while it is `queued`, and nobody looks for it again.** `exportRunning` is asked in `check` only (`delete.ts:1355`). Sequence: put back in `objects`; staff ask for an export (allowed, no deletion is `running`); its slice begins, `deletionRunning` answers no (`export.ts:593`, once per slice); the deletion is claimed, passes the line, runs `removeExports` and purges; the export's slice then finishes its file. A copy of a deleted tenant, with parts missing, stays in the ops store until `exportExpiry` (7 days). The wait for refunds has the same gap today (it goes on from `retain`); one look before `beginRemoval` closes both.
- Only phase `objects` may be put back. In `retain` and `documents` a retained file can be half written, and the cancel of a `queued` row leaves no lease, so its cleanup never runs (`operations.ts`, `cancelOperation`; `endDeletions`). Those phases do not block the opening, so they need nothing.
- The mark must be read from the row (`not removalBegunSql`), not from `claimed.cursor`, which is that of the claim.

**Recommended instead: change the question, not the row.** In `BEGUN` a `running` deletion in `objects` without mark and without `filesRemoved` counts as begun only while somebody holds it: `o.lease_until > now()` in place of `o.state = 'running'` alone. It covers all three ways into the row (off, budget, crash), needs no new state, and leaves the export, the switch and `not_before` alone. It is safe because the lease only decides what staff are told: a holder that is slow but alive takes the tenant's lock in `beginRemoval` and writes the mark by the fenced checkpoint, so either its mark is there first and `reopen` refuses, or `reopen` commits `cancelled` first and the checkpoint throws before anything is removed. A server of before the mark is held in the same way: it saves `filesRemoved` by the fenced save before its first removal. Staff still cannot cancel such a deletion, but they can open the workspace, which ends it.

It changes one row in main's case at `test/tenants/reopen.test.ts:760`: it writes `running`, `objects` with no lease, a row that nobody holds. It needs `lease_until = now() + interval '1 minute'`; its expectation (`deletion_started`) stays. That is no weakening, but it needs its line in DECISIONS and an independent review, as `reopen.ts` decides about data. `reopen.ts` and this test are not under "Owns" of T12HS09b: name them there.

**Cases for either way** (real rows, state B with a host without `OPS_*`, as `test/ops/left-out.test.ts` has it):

1. `off` right before the line, of staff and automatic: `tenants.get` says `deletionStarted: false`, the opening answers 200, the deletion is `cancelled` `not_closed`; when the database is reached again no tick claims it and files and rows stand.
2. The slice ends right after `enter('objects')`, then `off`: the same.
3. The holder dies in `objects` before the mark, its lease ends, then `off`: the same. While the lease lasts: `deletion_started`.
4. A holder that slept past its lease wakes after the opening committed: the checkpoint in `beginRemoval` throws, no mark, nothing removed. And one that wakes after another host claimed the row: it changes nothing.
5. The opening and the claim at the same moment, both orders: one wins, never both.
6. With the mark and no lease, database `off`: still refused, from `BEGUN` and from `removalBegun` of `delete.ts`.
7. Nobody opens it and the database comes back: it ends `done` once, one certificate, attempts not used up.
8. Closed anew after the opening: the old deletion does not run; a new one can be asked for.

**Only if the put-back is built:** 9. `not_before` unchanged, with a process clock ahead of the database's: the automatic one is not cancelled. 10. An export asked for while it is `queued`, still running when the deletion comes to the line: the deletion waits. 11. The key switched off, the retention lengthened, staff's cancel and `tenants.delete` (takes the row over) while it is `queued`. 12. Rows of case 2 and 3 are put back as well, by the claim, for databases that are `off`. 13. `test/ops/left-out.test.ts:184` and `:196` expect `running` and change; the tick's outcome stays `unreached` with the database named. 14. A put-back in `retain` with an open file does not happen.

### 2. Low to medium, main's code: one failed call keeps the other from being sent (for T12HS08b or T12HS09a)

`procedures/reopen.ts:95-107`: both `rebuildPointers` stand in one `try`. Sequence: staff open a workspace of another region; `:97` opens it as `client`, which the staff deployment (region `eu`) may not (`guardRegion`, `tenant-db.ts`: `WrongRegionError`); `:98`, repaired by this merge and allowed for every region, never runs. The same where the staff host has no address of `erp_client`. The workspace is open and the log says `tenants.reopen_events_failed`, so nothing is lost for good. Repair with the kind the report asks for: by the reach, once per topic, each with its own error. Until then `role: 'admin', topics: 'tenant'` for the first call would do in state A. Not changed here: it cannot be run here.

### 3. Low, corrected here

- `docs/RUNBOOK.md`, "tenants.reopen_events_failed": the repair named the tenant's own events only. It says `--staff` too now. (The report leaves that to T12HS19; that line is done.)
- `packages/server-admin/test/tenant-access/logged.test.ts`, `REQUEST_PATHS`: the list of staff requests that open a tenant through another package did not name `tenants.reopen` with `rebuildPointers`. Added. The regular expression `OPENER` does not know `rebuildPointers`, so no test would have said it.

## What was checked

1. **The merge itself.** `--remerge-diff`: ten files differ from git's own result, the nine conflicts and `reopen.ts`. For each of the 26 files that both sides changed (the four run files aside), every line added by either side is in the result, but for the count lines and comments of the two rule tests, which say both sides now. No file of either parent is missing. Test cases (lines that begin one): base 43,606, ours 43,843, main 45,049, result 45,289, which is both sides' 45,286 and the 3 of the cherry-pick. `DECISIONS.md`: no line of either side lost, none newly doubled. The cherry-picked files are those of `e4e799ebc7`.
2. **Openings of a tenant database new on the staff side:** `reopen.ts:97` and `:98`, and no other: main's staff code calls `getTenantDb`, `staffTenantDb`, `commitChange`, a pool or a walk nowhere else, and imports nothing new that does. `billing/events.ts` (`commitChange(getTenantDb(...))`) runs in the client's webhook only; no staff file or tick imports it.
3. **`topics: 'staff'`** is right: `rebuild.ts:134` takes the role for who opens and `topics` for whose events; role `admin` alone meant `tenant`. The other callers (`restore/engine.ts:696`, `tools/jobs/rebuild.ts`) name their topics.
4. **Meanings changed on one side:** `defineAlertRule` (new `databases`, `speaksFor`; main's rule needs neither), `getTenantDb` (a named role wins; a bare one follows the scope), `tenantDatabaseIds` and `listDatabases` (no new caller on main), `LifecyclePartRun`, `postedAsks`, `createExportBranchSweep`, `runOperationInline` (main's tests call them in a form that still fits).
5. **Opening against claims and the line.** `reopen` takes the tenant's row, then the table of operations; `beginRemoval` the tenant's row, then its operation; the claim, the give-back and `withdraw` hold no tenant's row: no ring. A give-back asks for `running`, so it never revives an ended deletion, though `endDeletions` keeps the same lease value. The hourly part of the automatic deletions locks the tenant before it writes, so it sees the opening. An alert closed by hand (`alerts.resolve`) is of billing only.
6. **The counts.** `FLEET_RULES` 15, one with `databases` (`signin_rule_unmet`): 14 + databases. `REACH_RULES` 3 (two with `databases`), `LIFECYCLE_RULES` 10 (two): 28 rules, 23 without a claim per database; the tick limited to tenants gives `ruleDatabasesDue` nothing for the five. Neither is looser: both stay exact numbers, each one more than ours for main's one rule.
7. **Migrations 5980 to 5989:** platform only; rights to `erp_client` and `erp_admin`; `signup_checkouts` goes with its signup (`on delete cascade`).
8. **Run files.** `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are ours byte for byte; the plan holds T12H steps only. Everything else new under `autobuild/` carries `TUI08` in its path and meets no name of ours; `FINDINGS.md` and `FABLE_OWED.md` hold both sides; `kpi.json` was changed by main only.

Commands on the final files: `pnpm typecheck` 0 (once whole, without its cache), `pnpm lint` 0 (alone), `pnpm check` 0 (264 fixtures of 47 checks).

Not verified: every test (GitHub decides), state B, the browser suites.
